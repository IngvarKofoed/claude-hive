// buildFeed (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, Building the feed), on transcripts shaped as the
// SDK's getSessionMessages returns them.
import { describe, expect, it } from "vitest";
import type { FeedEntry } from "@hive/shared";
import type { TurnRow } from "../db";
import { buildFeed, INPUT_CHARS, newestModel, RESULT_LINES } from "./feed";
import { toUserContent } from "./userContent";
import type { TranscriptMessage } from "./types";

let seq = 0;
const at = (minute: number, second = 0) => `2026-11-29T10:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}.000Z`;

function msg(type: TranscriptMessage["type"], message: unknown, over: Partial<TranscriptMessage> = {}): TranscriptMessage {
  return { type, uuid: `u${++seq}`, session_id: "s1", parent_tool_use_id: null, parent_agent_id: null, message, ...over };
}
const user = (content: unknown, over: Partial<TranscriptMessage> = {}) => msg("user", { role: "user", content }, over);
const assistant = (content: unknown[], over: Partial<TranscriptMessage> = {}, model = "claude-opus-5-5") =>
  msg("assistant", { role: "assistant", model, content }, over);
const text = (t: string, over: Partial<TranscriptMessage> = {}) => assistant([{ type: "text", text: t }], over);
const call = (id: string, name: string, input: Record<string, unknown>, over: Partial<TranscriptMessage> = {}) =>
  assistant([{ type: "tool_use", id, name, input }], over);
const result = (id: string, content: unknown, over: Partial<TranscriptMessage> & { isError?: boolean } = {}) => {
  const { isError, ...rest } = over;
  return user([{ type: "tool_result", tool_use_id: id, content, ...(isError ? { is_error: true } : {}) }], rest);
};
const turn = (n: number, startedAt: string, over: Partial<TurnRow> = {}): TurnRow => ({
  id: `t${n}`, sessionId: "s1", n, startedAt, endedAt: null, origin: "hive", label: null, outcome: null, visitId: null, usage: null,
  ...over,
});

const kinds = (entries: FeedEntry[]) => entries.map((e) => e.kind);
const only = <K extends FeedEntry["kind"]>(entries: FeedEntry[], kind: K) =>
  entries.filter((e): e is Extract<FeedEntry, { kind: K }> => e.kind === kind);

describe("buildFeed", () => {
  it("pairs each tool call with its result by tool_use_id, error from is_error", () => {
    const feed = buildFeed([
      call("c1", "Read", { file_path: "/work/src/a.ts" }),
      call("c2", "Bash", { command: "npm test\nmore" }),
      result("c2", "1 failed", { isError: true }),
      result("c1", "export const a = 1;"),
    ], [], { running: false, cwd: "/work" });
    const [read, bash] = only(feed, "tool");
    expect(read).toMatchObject({ id: "c1", name: "Read", arg: "src/a.ts", status: "done", result: { text: "export const a = 1;", lines: 1, cut: false, image: false } });
    expect(JSON.parse(read!.input)).toEqual({ file_path: "/work/src/a.ts" });
    expect(bash).toMatchObject({ id: "c2", arg: "npm test", status: "error", result: { text: "1 failed" } });
  });

  it("marks a call with no result running while the turn runs, and no-result once it's over", () => {
    const messages = [call("c1", "Bash", { command: "sleep 9" })];
    expect(only(buildFeed(messages, [], { running: true }), "tool")[0]).toMatchObject({ status: "running", result: null });
    expect(only(buildFeed(messages, [], { running: false }), "tool")[0]).toMatchObject({ status: "no-result", result: null });
  });

  it("nests a subagent's steps under its Agent call, two levels deep", () => {
    const feed = buildFeed([
      call("a1", "Agent", { subagent_type: "Explore", description: "Find the fonts", prompt: "Find every font." }, { timestamp: at(0) }),
      // The subagent's messages, as getSubagentMessages returns them after the main ones.
      user("Find every font.", { parent_tool_use_id: "a1", timestamp: at(0, 1) }),
      call("s1", "Grep", { pattern: "font" }, { parent_tool_use_id: "a1", timestamp: at(0, 2) }),
      result("s1", "a.ts:1", { parent_tool_use_id: "a1", timestamp: at(0, 3) }),
      call("a2", "Agent", { subagent_type: "general-purpose", description: "Read one", prompt: "Read a.ts." }, { parent_tool_use_id: "a1", timestamp: at(0, 4) }),
      call("s2", "Read", { file_path: "a.ts" }, { parent_tool_use_id: "a2", timestamp: at(0, 5) }),
      result("s2", "x", { parent_tool_use_id: "a2" }),
      assistant([{ type: "text", text: "a.ts sets it." }], { parent_tool_use_id: "a2", timestamp: at(0, 6) }, "claude-haiku-5-5"),
      result("a2", [{ type: "text", text: "a.ts sets it." }], { parent_tool_use_id: "a1" }),
      text("One place.", { parent_tool_use_id: "a1", timestamp: at(0, 48) }),
      result("a1", [{ type: "text", text: "One place." }]),
    ], [], { running: false });
    expect(kinds(feed)).toEqual(["agent"]);
    const agent = only(feed, "agent")[0]!;
    expect(agent).toMatchObject({
      id: "a1", agentType: "Explore", description: "Find the fonts", prompt: "Find every font.", status: "done",
      toolCalls: 2, durationMs: 47_000, result: { text: "One place." },
    });
    // The subagent's first message is the prompt, shown once, on the Agent entry.
    expect(kinds(agent.children)).toEqual(["tool", "agent", "text"]);
    const inner = only(agent.children, "agent")[0]!;
    expect(inner).toMatchObject({ id: "a2", agentType: "general-purpose", model: "claude-haiku-5-5", toolCalls: 1 });
    expect(only(inner.children, "tool")[0]).toMatchObject({ id: "s2", status: "done" });
  });

  it("marks a subagent's open calls running while it works: until its call has a result, or the turn ends for a background one", () => {
    const messages = (background: boolean) => [
      call("a1", "Agent", { subagent_type: "general-purpose", description: "Build a chunk", prompt: "Build it.", ...(background ? { run_in_background: true } : {}) }),
      // A background call has its launch result at once; a foreground one, only once the subagent is done.
      result("a1", "Async agent launched successfully."),
      call("s1", "Bash", { command: "npm test" }, { parent_tool_use_id: "a1" }),
    ];
    const children = (feed: FeedEntry[]) => only(only(feed, "agent")[0]!.children, "tool").map((t) => t.status);
    expect(children(buildFeed(messages(true), [], { running: true }))).toEqual(["running"]);
    expect(children(buildFeed(messages(true), [], { running: false }))).toEqual(["no-result"]);
    // A foreground call with its result: the subagent has finished, so its open call never got one.
    expect(children(buildFeed(messages(false), [], { running: true }))).toEqual(["no-result"]);
    // A foreground call still waiting: its subagent works.
    const waiting = messages(false).filter((m) => m.type !== "user");
    expect(children(buildFeed(waiting, [], { running: true }))).toEqual(["running"]);
  });

  it("places turn and end lines by timestamp, the first prompt by the turn's origin and later ones as yours", () => {
    const feed = buildFeed([
      user("Write the spec.", { timestamp: at(0, 1) }),
      text("Written.", { timestamp: at(0, 30) }),
      user("Max 24, not 32.", { timestamp: at(5, 1) }),
      user("And round half points up.", { timestamp: at(5, 10) }),
      text("Done.", { timestamp: at(5, 20) }),
    ], [
      turn(1, at(0), { endedAt: at(1), outcome: "ended" }),
      turn(2, at(5), { origin: "you", endedAt: at(5, 22), outcome: "ended" }),
      turn(3, at(9), { label: "Spec keeper · batch" }),
    ], { running: true });
    expect(feed.map((e) => [e.kind, e.kind === "prompt" ? e.from : e.kind === "turn" || e.kind === "turn-end" ? e.n : ""])).toEqual([
      ["turn", 1], ["prompt", "hive"], ["text", ""], ["turn-end", 1],
      ["turn", 2], ["prompt", "you"], ["prompt", "you"], ["text", ""], ["turn-end", 2],
      ["turn", 3],
    ]);
    expect(feed[0]).toEqual({ kind: "turn", id: "t1", n: 1, at: at(0), label: null });
    expect(only(feed, "turn-end")[1]).toEqual({ kind: "turn-end", id: "t2:end", n: 2, durationMs: 22_000, outcome: "ended" });
    expect(only(feed, "turn")[2]).toMatchObject({ label: "Spec keeper · batch" });
  });

  it("shows Claude Code's task notifications as notices, never as a prompt, and never as the turn's first", () => {
    const notification = (summary: string, status = "completed") =>
      `<task-notification>\n<task-id>b1</task-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>`;
    const feed = buildFeed([
      // Left over from a background task of the turn before, it arrives first in this one.
      user(notification("Background command \"npm test\" completed"), { timestamp: at(5, 1) }),
      user("Fix the bugs.", { timestamp: at(5, 2) }),
      user(notification("Agent \"Build the page\" finished"), { timestamp: at(5, 3) }),
      user(notification("Background command \"vite\" failed", "failed"), { timestamp: at(5, 4) }),
      text("Fixed.", { timestamp: at(5, 5) }),
    ], [turn(1, at(5))], { running: false });
    expect(feed.map((e) => (e.kind === "prompt" ? `prompt ${e.from}` : e.kind))).toEqual([
      "turn", "notice", "prompt hive", "notice", "notice", "text",
    ]);
    const [first, second, third] = only(feed, "notice");
    expect(first).toMatchObject({ title: "Background task finished", summary: "Background command \"npm test\" completed" });
    expect(first!.text).toContain("<task-id>b1</task-id>");
    expect(second).toMatchObject({ title: "Background task finished", summary: "Agent \"Build the page\" finished" });
    expect(third).toMatchObject({ title: "Background task failed" });
    // A subagent's own notice is a notice too.
    const sub = buildFeed([
      call("a1", "Agent", { subagent_type: "general-purpose", description: "x", prompt: "Go." }),
      user(notification("Background command \"ls\" completed"), { parent_tool_use_id: "a1" }),
    ], [], { running: false });
    expect(only(sub, "agent")[0]!.children.map((e) => e.kind)).toEqual(["notice"]);
  });

  it("shows a turn that wrote nothing between the turns around it", () => {
    const feed = buildFeed([
      user("One.", { timestamp: at(0, 1) }),
      user("Three.", { timestamp: at(9, 1) }),
    ], [
      turn(1, at(0), { endedAt: at(1), outcome: "ended" }),
      turn(2, at(5), { endedAt: at(5, 1), outcome: "failed: overloaded" }),
      turn(3, at(9), { endedAt: at(9, 5), outcome: "ended" }),
    ], { running: false });
    expect(feed.map((e) => (e.kind === "turn" || e.kind === "turn-end" ? `${e.kind} ${e.n}` : e.kind))).toEqual([
      "turn 1", "prompt", "turn-end 1", "turn 2", "turn-end 2", "turn 3", "prompt", "turn-end 3",
    ]);
  });

  it("credits a prompt no recorded turn covers to you only when you wrote it in the card's chat", () => {
    const messages = [
      user("Build the card to its plan."),
      user("Check round 1 found bugs in the branch. Fix them, then end with your report."),
      user("Per printer, please."),
      // Two messages that missed a closing turn start the next one together.
      user("Max 24.\n\nAnd round half points up."),
      user("Landing the card on main stopped: conflicts."),
    ];
    const yours = ["Per printer, please.", "  Max 24.  ", "And round half points up."];
    const froms = (feed: FeedEntry[]) => only(feed, "prompt").map((p) => p.from);
    // A session from before turns were recorded.
    expect(froms(buildFeed(messages, [], { running: false, yours }))).toEqual(["hive", "hive", "you", "you", "hive"]);
    // Nothing you wrote: every prompt is the hive's, however late in the session.
    expect(froms(buildFeed(messages, [], { running: false }))).toEqual(["hive", "hive", "hive", "hive", "hive"]);
  });

  it("uses your chat only before the first recorded turn, and the turn's own rule inside it", () => {
    const feed = buildFeed([
      user("Write the spec.", { timestamp: at(0, 1) }),
      user("Per printer, please.", { timestamp: at(0, 2) }),
      user("Sent by the hive in a recorded turn.", { timestamp: at(5, 1) }),
      user("Joined the running turn.", { timestamp: at(5, 2) }),
    ], [turn(1, at(5))], { running: true, yours: ["Per printer, please."] });
    expect(only(feed, "prompt").map((p) => [p.text, p.from])).toEqual([
      ["Write the spec.", "hive"],
      ["Per printer, please.", "you"],
      ["Sent by the hive in a recorded turn.", "hive"],
      ["Joined the running turn.", "you"],
    ]);
  });

  it("has no turn lines without timestamps, and is otherwise whole", () => {
    const feed = buildFeed([user("Go."), text("Gone.")], [turn(1, at(0), { endedAt: at(1), outcome: "ended" })], { running: false });
    expect(kinds(feed)).toEqual(["prompt", "text"]);
  });

  it("only marks calls running in the turn that runs", () => {
    const feed = buildFeed([
      call("old", "Bash", { command: "a" }, { timestamp: at(0, 1) }),
      call("new", "Bash", { command: "b" }, { timestamp: at(5, 1) }),
    ], [turn(1, at(0), { endedAt: at(1), outcome: "stopped" }), turn(2, at(5))], { running: true });
    expect(only(feed, "tool").map((t) => t.status)).toEqual(["no-result", "running"]);
  });

  it("leaves out meta messages, system notices and empty thinking", () => {
    const feed = buildFeed([
      user("<command-name>/clear</command-name>", { is_meta: true }),
      msg("system", { content: "Notice" }),
      assistant([{ type: "thinking", thinking: "" }, { type: "thinking", thinking: "Read it first." }, { type: "text", text: "  " }]),
    ], [], { running: false });
    expect(feed).toEqual([{ kind: "thinking", id: expect.stringMatching(/:1$/), text: "Read it first." }]);
  });

  it("shows a result that is only images as [image]", () => {
    const feed = buildFeed([
      call("c1", "Read", { file_path: "shot.png" }),
      result("c1", [{ type: "image", source: { type: "base64", data: "…" } }]),
    ], [], { running: false });
    expect(only(feed, "tool")[0]!.result).toEqual({ text: "[image]", lines: 1, cut: false, image: true });
  });

  // docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md: the Sessions page shows a pasted image as [image].
  it("shows a pasted image in your message as [image], beside its words", () => {
    const id = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
    const content = toUserContent(`It crashes here.\n\n[[image:${id}]]`, () => ({ mediaType: "image/png", bytes: Buffer.from("x") }));
    const feed = buildFeed([user(content, { timestamp: at(0, 1) })], [turn(1, at(0))], { running: true });
    expect(only(feed, "prompt")[0]).toMatchObject({ text: "It crashes here.\n\n[image]" });
  });

  it("shows result blocks with no text of their own as a short line, never as an empty result", () => {
    const feed = buildFeed([
      call("c1", "ToolSearch", { query: "select:mcp__hive__write_brief" }),
      result("c1", [{ type: "tool_reference", tool_name: "mcp__hive__write_brief" }]),
      call("c2", "Read", { file_path: "shot.png" }),
      result("c2", [{ type: "text", text: "A screenshot:" }, { type: "image", source: { type: "base64", data: "…" } }]),
    ], [], { running: false });
    expect(only(feed, "tool").map((t) => t.result!.text)).toEqual(["[tool: mcp__hive__write_brief]", "A screenshot:\n[image]"]);
  });

  it("adds one compaction line at a compact boundary", () => {
    const feed = buildFeed([
      text("Before."),
      msg("system", undefined, { subtype: "compact_boundary", timestamp: at(3) }),
      user("This session is being continued from a previous conversation…", { isCompactSummary: true, is_meta: true }),
      text("After."),
    ], [], { running: false });
    expect(kinds(feed)).toEqual(["text", "compacted", "text"]);
    expect(only(feed, "compacted")[0]!.at).toBe(at(3));
    // The SDK may pass only the summary on.
    expect(kinds(buildFeed([user("Summary", { isCompactSummary: true, is_meta: true })], [], { running: false }))).toEqual(["compacted"]);
  });

  it("cuts a result past 500 lines, keeping the full count, and any input string past 20,000 characters", () => {
    const long = Array.from({ length: 600 }, (_, i) => `line ${i + 1}`).join("\n");
    const feed = buildFeed([
      call("c1", "Write", { file_path: "big.txt", content: "x".repeat(INPUT_CHARS + 5) }),
      result("c1", long),
    ], [], { running: false });
    const tool = only(feed, "tool")[0]!;
    expect(tool.result).toMatchObject({ lines: 600, cut: true });
    expect(tool.result!.text.split("\n")).toHaveLength(RESULT_LINES);
    const content = JSON.parse(tool.input).content as string;
    expect(content.startsWith("x".repeat(INPUT_CHARS))).toBe(true);
    expect(content).toContain(`[cut: ${INPUT_CHARS + 5} characters in all]`);
  });

  it("shows an Edit as − and + lines, and an AskUserQuestion's questions with the answer", () => {
    const feed = buildFeed([
      call("e1", "Edit", { file_path: "spec.md", old_string: "6 and 32", new_string: "6 and 24\nwhole points" }),
      result("e1", "The file spec.md has been updated."),
      call("q1", "AskUserQuestion", {
        questions: [{ question: "What size for existing printers?", header: "Size", multiSelect: false,
          options: [{ label: "12 pt", description: "" }, { label: "10 pt", description: "" }] }],
      }),
      result("q1", 'User has answered your questions: "What size for existing printers?"="12 pt". You can now continue with the user\'s answers in mind.'),
    ], [], { running: false });
    const [edit, ask] = only(feed, "tool");
    expect(edit!.edit).toEqual({ removed: ["6 and 32"], added: ["6 and 24", "whole points"] });
    expect(ask!.ask).toEqual([{ question: "What size for existing printers?", options: ["12 pt", "10 pt"], answer: "12 pt" }]);
  });

  it("gives the earlier entries the same ids when the transcript has grown", () => {
    const first = [
      user("Go.", { timestamp: at(0, 1) }),
      assistant([{ type: "thinking", thinking: "Hmm." }, { type: "text", text: "Reading." }], { timestamp: at(0, 2) }),
      call("c1", "Read", { file_path: "a.ts" }, { timestamp: at(0, 3) }),
    ];
    const turns = [turn(1, at(0))];
    const before = buildFeed(first, turns, { running: true });
    const after = buildFeed(
      [...first, result("c1", "x", { timestamp: at(0, 4) }), text("Done.", { timestamp: at(0, 5) })],
      [turn(1, at(0), { endedAt: at(1), outcome: "ended" })],
      { running: false },
    );
    expect(after.slice(0, before.length).map((e) => e.id)).toEqual(before.map((e) => e.id));
    expect(new Set(after.map((e) => e.id)).size).toBe(after.length);
  });
});

describe("newestModel", () => {
  it("gives the newest assistant message's model, leaving out synthetic ones", () => {
    expect(newestModel([text("a"), assistant([{ type: "text", text: "b" }], {}, "claude-sonnet-5-5"), assistant([], {}, "<synthetic>")]))
      .toBe("claude-sonnet-5-5");
    expect(newestModel([user("hi")])).toBeNull();
  });
});
