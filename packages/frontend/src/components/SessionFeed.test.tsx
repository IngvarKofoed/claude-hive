import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedEntry, SessionFeed as Feed } from "@hive/shared";
import { SessionFeed } from "./SessionFeed";
import { feedOf } from "./sessionFixtures";

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  vi.restoreAllMocks();
});

const view = (feed: Feed, streaming = "", activity: string | null = null) => (
  <SessionFeed feed={feed} streaming={streaming} activity={activity} />
);
const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n");
const tool = (over: Partial<Extract<FeedEntry, { kind: "tool" }>> = {}): FeedEntry => ({
  kind: "tool", id: "t1", name: "Read", arg: "src/a.ts", input: '{\n  "file_path": "src/a.ts"\n}',
  result: { text: "ok", lines: 1, cut: false, image: false }, status: "done", ...over,
});

describe("SessionFeed", () => {
  it("words a turn and how it ended", () => {
    render(
      view(
        feedOf([
          { kind: "turn", id: "u1", n: 3, at: "2026-11-29T10:42:00", label: "Spec keeper · blocked build" },
          { kind: "turn-end", id: "u2", n: 3, durationMs: 400_000, outcome: "report: done" },
          { kind: "turn-end", id: "u3", n: 4, durationMs: null, outcome: null },
          { kind: "turn-end", id: "u4", n: 5, durationMs: 22_000, outcome: null },
          { kind: "turn-end", id: "u5", n: 6, durationMs: 3_900_000, outcome: "failed: boom" },
          { kind: "compacted", id: "k", at: null },
        ]),
      ),
    );
    expect(screen.getByText("Turn 3 · 29 Nov 10:42")).toBeInTheDocument();
    expect(screen.getByText("Spec keeper · blocked build")).toBeInTheDocument();
    expect(screen.getByText("Turn 3 ended after 6 min 40 s · report: done")).toBeInTheDocument();
    expect(screen.getByText("Turn 4 ended")).toBeInTheDocument();
    expect(screen.getByText("Turn 5 ended after 22 s")).toBeInTheDocument();
    expect(screen.getByText("Turn 6 ended after 1 h 5 min · failed: boom")).toBeInTheDocument();
    expect(screen.getByText("Context compacted")).toBeInTheDocument();
  });

  it("labels prompts and text, clamps a long prompt, and opens thinking", () => {
    const long = lines(8);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
    render(
      view(
        feedOf([
          { kind: "prompt", id: "p1", from: "hive", text: "short" },
          { kind: "prompt", id: "p2", from: "you", text: long },
          { kind: "thinking", id: "th", text: "Considering the clamp" },
          { kind: "text", id: "x1", text: "Both **fixed**" },
        ]),
      ),
    );
    expect(screen.getByText("Hive")).toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();
    expect(screen.getByText("Reviewer")).toBeInTheDocument();
    expect(screen.getByText("fixed").tagName).toBe("STRONG");
    expect(screen.getByText("Thinking").closest("details")).toHaveAttribute("open");
    // Only the long prompt has Show all.
    expect(document.querySelectorAll("[data-clamped]")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
    expect(document.querySelector("[data-clamped]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.getByRole("button", { name: "Show all" })).toBeInTheDocument();
    expect(document.querySelectorAll("[data-clamped]")).toHaveLength(1);
    fireEvent.click(screen.getByText("Thinking"));
    expect(screen.getByText("Thinking").closest("details")).not.toHaveAttribute("open");
  });

  it("shows a long prompt whole when it fits the clamp height", () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
    render(view(feedOf([{ kind: "prompt", id: "p", from: "you", text: lines(8) }])));
    expect(document.querySelector("[data-clamped]")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Show (all|less)$/ })).toBeNull();
  });

  it("renders prompts, thinking and text as Markdown", () => {
    render(
      view(
        feedOf([
          { kind: "prompt", id: "p", from: "you", text: "# Plan\n\n- one\n- two" },
          { kind: "thinking", id: "th", text: "Try `foo()` first" },
          { kind: "text", id: "x", text: "## Done\n\n```\nlet a = 1\n```" },
        ]),
      ),
    );
    expect(screen.getByRole("heading", { name: "Plan" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("foo()").tagName).toBe("CODE");
    expect(screen.getByText("foo()").closest("details")).not.toBeNull();
    expect(screen.getByRole("heading", { name: "Done" })).toBeInTheDocument();
    expect(screen.getByText("let a = 1").closest("pre")).not.toBeNull();
  });

  it("keeps a tool's input hidden until you ask, and says how it went", () => {
    render(view(feedOf([tool(), tool({ id: "t2", status: "error" }), tool({ id: "t3", status: "running", result: null }), tool({ id: "t4", status: "no-result", result: null }), tool({ id: "t5", result: { text: lines(3), lines: 3, cut: false, image: false } })])));
    expect(screen.queryByText(/"file_path"/)).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Input" })[0]!);
    expect(screen.getByText(/"file_path"/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide input" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Hide input" }));
    expect(screen.queryByText(/"file_path"/)).not.toBeInTheDocument();
    for (const word of ["done", "error", "running", "no result", "3 lines"]) expect(screen.getByText(word)).toBeInTheDocument();
  });

  it("collapses a 9-line result, and says how much a cut one has", () => {
    render(
      view(
        feedOf([
          tool({ id: "n9", result: { text: lines(9), lines: 9, cut: false, image: false } }),
          tool({ id: "cut", result: { text: lines(500), lines: 600, cut: true, image: false } }),
          tool({ id: "n8", result: { text: lines(8), lines: 8, cut: false, image: false } }),
        ]),
      ),
    );
    expect(screen.getAllByRole("button", { name: /^Show all/ })).toHaveLength(2);
    const more = screen.getByRole("button", { name: "Show all 9 lines" });
    expect(more.closest("[data-collapsed]")).not.toBeNull();
    fireEvent.click(more);
    expect(screen.getByRole("button", { name: "Show less" }).closest("[data-collapsed]")).toBeNull();
    expect(screen.getByRole("button", { name: "Show all 600 lines" })).toBeInTheDocument();
    expect(screen.getByText(/of 600 lines/)).toBeInTheDocument();
  });

  it("shows an Edit's lines and a question's options with the answer picked", () => {
    render(
      view(
        feedOf([
          tool({ id: "e", name: "Edit", arg: "a.ts", edit: { removed: ["old"], added: ["new"] }, result: { text: "edited", lines: 1, cut: false, image: false } }),
          tool({
            id: "q", name: "AskUserQuestion", arg: "", result: null,
            ask: [{ question: "Which size?", options: ["12", "14"], answer: "12" }],
          }),
        ]),
      ),
    );
    expect(screen.getByText("- old")).toBeInTheDocument();
    expect(screen.getByText("+ new")).toBeInTheDocument();
    expect(screen.queryByText("edited")).not.toBeInTheDocument();
    expect(screen.getByText("12")).toHaveAttribute("data-picked", "true");
    expect(screen.getByText("14")).not.toHaveAttribute("data-picked");
    expect(screen.getByText("answered")).toBeInTheDocument();
  });

  const agent = (children: FeedEntry[]): FeedEntry => ({
    kind: "agent", id: "ag", agentType: "Explore", description: "Find the clamp", model: "claude-sonnet-5-5",
    prompt: "Look for clampFontSize", children, result: { text: "Found it", lines: 1, cut: false, image: false },
    status: "done", toolCalls: 2, durationMs: 41_000,
  });

  it("nests an Agent call's steps, labelled, and lets you hide them", () => {
    render(view(feedOf([agent([{ kind: "text", id: "ax", text: "Looking now" }, tool({ id: "at" })])])));
    expect(screen.getByText("Explore · Find the clamp")).toBeInTheDocument();
    expect(screen.getByText("2 tool calls · 41 s")).toBeInTheDocument();
    expect(screen.getByText("Subagent · Explore · Sonnet")).toBeInTheDocument();
    // The subagent's prompt is labelled with the parent session's role, its text with the agent type.
    expect(screen.getByText("Reviewer")).toBeInTheDocument();
    expect(screen.getByText("Look for clampFontSize")).toBeInTheDocument();
    expect(screen.getAllByText("Explore")).toHaveLength(1);
    expect(screen.getByText("Looking now")).toBeInTheDocument();
    expect(screen.getByText("Found it")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide steps" }));
    expect(screen.queryByText("Looking now")).not.toBeInTheDocument();
    expect(screen.queryByText("Subagent · Explore · Sonnet")).not.toBeInTheDocument();
    expect(screen.getByText("Found it")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show steps" }));
    expect(screen.getByText("Looking now")).toBeInTheDocument();
  });

  it("keeps what you opened across a refetch that replaces the entries", () => {
    const entries = () => [agent([tool({ id: "at" })]), tool({ id: "big", result: { text: lines(9), lines: 9, cut: false, image: false } }), tool({ id: "in" })];
    const { rerender } = render(view(feedOf(entries())));
    fireEvent.click(screen.getByRole("button", { name: "Hide steps" }));
    fireEvent.click(screen.getByRole("button", { name: "Show all 9 lines" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Input" }).at(-1)!);
    rerender(view(feedOf([...entries(), { kind: "text", id: "later", text: "more" }])));
    expect(screen.getByRole("button", { name: "Show steps" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide input" })).toBeInTheDocument();
  });

  it("ends a running feed in a moving line, and a still one while the session waits for your answer", () => {
    const running = feedOf([{ kind: "text", id: "a", text: "first" }], {}, { running: true });
    const { rerender } = render(view(running));
    const thinking = screen.getByText("Thinking…").closest("p")!;
    expect(thinking).toHaveAttribute("data-working");
    expect(thinking.querySelector("svg")).not.toBeNull();
    rerender(view(running, "", "Reading labels.ts…"));
    expect(screen.getByText("Reading labels.ts…").closest("p")).toHaveAttribute("data-working");
    const asking = feedOf([{ kind: "text", id: "a", text: "first" }], {}, { running: true, asking: true });
    rerender(view(asking, "", "Reading labels.ts…"));
    const still = screen.getByText("Reading labels.ts…").closest("p")!;
    expect(still).not.toHaveAttribute("data-working");
    expect(still.querySelector("svg")).toBeNull();
  });

  it("ends a running feed with the streaming text and the activity line, or Thinking…", () => {
    const running = feedOf([{ kind: "text", id: "a", text: "first" }], {}, { running: true });
    const { rerender } = render(view(running));
    expect(screen.getByText("Thinking…")).toBeInTheDocument();
    rerender(view(running, "", "Reading labels.ts…"));
    expect(screen.getByText("Reading labels.ts…")).toBeInTheDocument();
    expect(screen.queryByText("Thinking…")).not.toBeInTheDocument();
    rerender(view(running, "Writing the rep", null));
    const bubble = screen.getByText("Writing the rep").closest("[data-streaming]");
    expect(bubble).toHaveAttribute("data-streaming", "true");
    expect(screen.queryByText("Thinking…")).not.toBeInTheDocument();
    // Over: neither shows.
    rerender(view(feedOf([{ kind: "text", id: "a", text: "first" }]), "", "stale"));
    expect(screen.queryByText("stale")).not.toBeInTheDocument();
    expect(screen.queryByText("Thinking…")).not.toBeInTheDocument();
  });

  it("words a transcript that is gone or was never written in place of the feed", () => {
    const { rerender } = render(view(feedOf([], {}, { transcript: "gone" })));
    expect(screen.getByText("This session's transcript is gone")).toBeInTheDocument();
    rerender(view(feedOf([], {}, { transcript: "never-written" })));
    expect(screen.getByText("This session's transcript was never written")).toBeInTheDocument();
    expect(screen.getByText(/ended before Claude Code wrote anything/)).toBeInTheDocument();
  });

  it("scrolls new entries into view at the bottom, and offers ↓ New activity when you're reading above", () => {
    const first = feedOf([{ kind: "text", id: "a", text: "one" }]);
    const second = feedOf([{ kind: "text", id: "a", text: "one" }, { kind: "text", id: "b", text: "two" }]);
    const third = feedOf([...second.entries, { kind: "text", id: "c", text: "three" }]);
    const { rerender } = render(view(first));
    rerender(view(second));
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("↓ New activity")).not.toBeInTheDocument();

    // Scrolled up: the page is taller than the window and the top is showing.
    Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, value: 5000 });
    try {
      fireEvent.scroll(window);
      rerender(view(third));
      expect(window.scrollTo).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole("button", { name: "↓ New activity" }));
      expect(window.scrollTo).toHaveBeenCalledTimes(2);
      expect(screen.queryByText("↓ New activity")).not.toBeInTheDocument();
    } finally {
      delete (document.documentElement as unknown as Record<string, unknown>).scrollHeight;
    }
    expect(within(document.body).getByText("three")).toBeInTheDocument();
  });

  it("follows a subagent's new steps and a result arriving, which add no entry at the top level", () => {
    const agent = (children: FeedEntry[]): FeedEntry => ({
      kind: "agent", id: "a1", agentType: "Explore", description: "Find the fonts", model: null, prompt: "Find them.",
      children, result: null, status: "running", toolCalls: children.length, durationMs: null,
    });
    const { rerender } = render(view(feedOf([agent([])], {}, { running: true })));
    rerender(view(feedOf([agent([tool({ id: "s1", status: "running", result: null })])], {}, { running: true })));
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    // The same step gets its result: still one entry, but the feed grew.
    rerender(view(feedOf([agent([tool({ id: "s1" })])], {}, { running: true })));
    expect(window.scrollTo).toHaveBeenCalledTimes(2);

    // Reading above: a new step offers ↓ New activity instead.
    Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, value: 5000 });
    try {
      fireEvent.scroll(window);
      rerender(view(feedOf([agent([tool({ id: "s1" }), tool({ id: "s2" })])], {}, { running: true })));
      expect(window.scrollTo).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: "↓ New activity" })).toBeInTheDocument();
    } finally {
      delete (document.documentElement as unknown as Record<string, unknown>).scrollHeight;
    }
  });

  it("shows Claude Code's notice as a quiet line, its text on demand, never as a prompt", () => {
    render(
      view(
        feedOf([
          {
            kind: "notice", id: "n1", title: "Background task finished", summary: 'Agent "Build the page" finished',
            text: "<task-notification>\n<status>completed</status>\n</task-notification>",
          },
        ]),
      ),
    );
    const notice = screen.getByText(/Background task finished/).closest("details")!;
    expect(notice).toHaveTextContent('Claude Code · Background task finished: Agent "Build the page" finished');
    expect(notice).not.toHaveAttribute("open");
    expect(screen.queryByText("You")).not.toBeInTheDocument();
    expect(screen.queryByText("Hive")).not.toBeInTheDocument();
    fireEvent.click(within(notice).getByText(/Claude Code/));
    expect(notice).toHaveAttribute("open");
    expect(within(notice).getByText(/<status>completed<\/status>/)).toBeInTheDocument();
  });

  it("shows what an AskUserQuestion got back when it wasn't an answer, and not the result of one that was", () => {
    const ask = (over: Partial<Extract<FeedEntry, { kind: "tool" }>>): FeedEntry =>
      tool({
        name: "AskUserQuestion", arg: "", input: "{}",
        ask: [{ question: "What size for existing printers?", options: ["12 pt", "10 pt"], answer: null }],
        ...over,
      });
    render(
      view(
        feedOf([
          ask({
            id: "q1", status: "error",
            result: { text: "The person didn't answer. They want to talk it over first, and wrote: Why not 14?", lines: 1, cut: false, image: false },
          }),
          ask({
            id: "q2", status: "done",
            ask: [{ question: "Labels too?", options: ["Yes", "No"], answer: "Yes" }],
            result: { text: 'User has answered your questions: "Labels too?"="Yes".', lines: 1, cut: false, image: false },
          }),
        ]),
      ),
    );
    expect(screen.getByText(/They want to talk it over first, and wrote: Why not 14\?/)).toBeInTheDocument();
    expect(screen.queryByText(/User has answered your questions/)).not.toBeInTheDocument();
    expect(screen.getByText("answered")).toBeInTheDocument();
  });
});
