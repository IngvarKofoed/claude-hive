// A session's feed, built from its Claude Code transcript and the turns the hive recorded
// (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, Building the feed). Pure: no SDK, no database, no clock.
// Every entry's id is the same on every build of a growing transcript, so the page keeps what you opened.
import { relative } from "node:path";
import type { FeedAsk, FeedEntry, FeedToolStatus, ToolResultView } from "@hive/shared";
import type { TurnRow } from "../db";
import type { TranscriptMessage } from "./types";

/** A tool result's text is cut past this many lines; the entry keeps the full count. */
export const RESULT_LINES = 500;
/** Any string in a tool's input is cut past this many characters. */
export const INPUT_CHARS = 20_000;

export interface FeedOptions {
  /** A turn runs in the session now: its open tool calls are `running`, not `no-result`. */
  running: boolean;
  /** The folder the session ran in: paths under it are shown relative to it in a tool's one-line argument. */
  cwd?: string | null;
  /**
   * What you wrote in the card's chat, which `deliver()` sends to the session unchanged. A prompt no recorded turn
   * covers is yours only when it's one of these (or several, joined as a follow-up turn joins them); else the hive's.
   */
  yours?: string[];
}

type Block = Record<string, unknown> & { type?: string };
type Turn = Pick<TurnRow, "id" | "n" | "startedAt" | "endedAt" | "origin" | "label" | "outcome">;
type ToolResult = { content: unknown; isError: boolean };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

function contentOf(m: TranscriptMessage): unknown {
  return isObject(m.message) ? m.message.content : undefined;
}

function blocksOf(m: TranscriptMessage): Block[] {
  const content = contentOf(m);
  return Array.isArray(content) ? content.filter(isObject) : [];
}

function isCompaction(m: TranscriptMessage): boolean {
  const inner = isObject(m.message) ? m.message.subtype : undefined;
  return m.isCompactSummary === true
    || (m.type === "system" && (m.subtype === "compact_boundary" || inner === "compact_boundary"));
}

/** A user message's own text (not its tool results), or null when it has none. */
function promptText(m: TranscriptMessage): string | null {
  const content = contentOf(m);
  if (typeof content === "string") return content.trim() ? content : null;
  const parts: string[] = [];
  for (const b of blocksOf(m)) {
    if (b.type === "text" && typeof b.text === "string" && b.text.trim()) parts.push(b.text);
    if (b.type === "image") parts.push("[image]");
  }
  return parts.length ? parts.join("\n\n") : null;
}

/**
 * The prompt is a message you wrote in the card's chat, or several of them joined by a blank line, as the messages that
 * missed a closing turn are when they start their own.
 */
function writtenByYou(text: string, yours: Set<string>): boolean {
  let rest = text.trim();
  while (rest) {
    if (yours.has(rest)) return true;
    const first = [...yours].find((t) => rest.startsWith(`${t}\n\n`));
    if (!first) return false;
    rest = rest.slice(first.length).trim();
  }
  return false;
}

/**
 * A notice Claude Code put in the conversation itself, as a user message: a `<task-notification>` when a background
 * Bash task or subagent ends. It joins a running turn like your messages do, but it's neither yours nor the hive's.
 */
function noticeOf(text: string): { title: string; summary: string | null; text: string } | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith("<task-notification>")) return null;
  const tag = (name: string) => trimmed.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim() || null;
  const status = tag("status")?.toLowerCase();
  const title = status === "failed" ? "Background task failed"
    : status === "killed" || status === "stopped" ? "Background task stopped"
      : "Background task finished";
  return { title, summary: tag("summary"), text: cutString(trimmed) };
}

/** Strings over INPUT_CHARS cut, anywhere in a tool's input. */
function cutStrings(v: unknown): unknown {
  if (typeof v === "string") return cutString(v);
  if (Array.isArray(v)) return v.map(cutStrings);
  if (isObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cutStrings(x)]));
  return v;
}

function cutString(s: string): string {
  return s.length > INPUT_CHARS ? `${s.slice(0, INPUT_CHARS)}… [cut: ${s.length} characters in all]` : s;
}

function resultView(content: unknown): ToolResultView {
  let text: string;
  let image = false;
  if (typeof content === "string") {
    text = content;
  } else if (Array.isArray(content)) {
    const parts = content.filter(isObject);
    const images = parts.filter((p) => p.type === "image").length;
    if (images > 0 && images === parts.length) {
      text = "[image]";
      image = true;
    } else {
      // Blocks with no text of their own (an image beside text, ToolSearch's tool references) show as one short line.
      text = parts.map((p) => {
        if (p.type === "text") return typeof p.text === "string" ? p.text : "";
        if (p.type === "tool_reference" && typeof p.tool_name === "string") return `[tool: ${p.tool_name}]`;
        return `[${typeof p.type === "string" ? p.type : "block"}]`;
      }).join("\n");
    }
  } else {
    text = "";
  }
  const all = text.split("\n");
  const cut = all.length > RESULT_LINES;
  return { text: cut ? all.slice(0, RESULT_LINES).join("\n") : text, lines: all.length, cut, image };
}

/** The tool's one-line argument: its path, command or pattern, or else its first short string. */
function argOf(input: Record<string, unknown>, cwd: string | null | undefined): string {
  const path = (p: string) => (cwd && p.startsWith(cwd) ? relative(cwd, p) || p : p);
  const filled = (v: string | null): v is string => v !== null && v.trim() !== "";
  const pick = (...keys: string[]) => keys.map((k) => str(input[k])).find(filled);
  const file = pick("file_path", "notebook_path", "path");
  const arg = (file !== undefined ? path(file) : undefined)
    ?? pick("command", "pattern", "url", "query", "subject", "description", "title", "prompt")
    ?? (typeof input.taskId === "string" || typeof input.taskId === "number" ? `#${input.taskId}` : undefined)
    ?? Object.values(input).map(str).find(filled)
    ?? "";
  const line = arg.split("\n")[0]!.trim();
  return line.length > 200 ? `${line.slice(0, 200)}…` : line;
}

/** The answer to one question, from AskUserQuestion's result: `"<question>"="<answer>"`. */
function answerTo(question: string, result: ToolResult | undefined): string | null {
  if (!result || result.isError) return null;
  const text = resultView(result.content).text;
  const marker = `"${question}"="`;
  const start = text.indexOf(marker);
  if (start < 0) return null;
  const rest = text.slice(start + marker.length);
  const end = rest.search(/"(?:, "|\. |\.?$|\s*$)/);
  return end < 0 ? rest : rest.slice(0, end);
}

function askOf(input: Record<string, unknown>, result: ToolResult | undefined): FeedAsk[] | undefined {
  if (!Array.isArray(input.questions)) return undefined;
  return input.questions.filter(isObject).map((q) => {
    const question = str(q.question) ?? "";
    const options = Array.isArray(q.options)
      ? q.options.map((o) => (isObject(o) ? str(o.label) ?? "" : str(o) ?? "")).filter((o) => o !== "")
      : [];
    return { question, options, answer: answerTo(question, result) };
  });
}

function statusOf(result: ToolResult | undefined, running: boolean): FeedToolStatus {
  if (result) return result.isError ? "error" : "done";
  return running ? "running" : "no-result";
}

const time = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/** `message.model` of the newest assistant message, leaving out Claude Code's own synthetic ones. */
export function newestModel(messages: TranscriptMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.type !== "assistant" || !isObject(m.message)) continue;
    const model = str(m.message.model);
    if (model && !model.startsWith("<")) return model;
  }
  return null;
}

/**
 * The feed: the session's own messages in order, with a turn line before each turn and an end line after it, and each
 * subagent's messages nested under the Agent call that started it. Turn lines are placed by the messages' timestamps:
 * a message belongs to the last turn that started at or before it. Without timestamps there are no turn lines.
 */
export function buildFeed(messages: TranscriptMessage[], turns: Turn[], opts: FeedOptions): FeedEntry[] {
  const results = new Map<string, ToolResult>();
  const children = new Map<string, TranscriptMessage[]>();
  const yours = new Set((opts.yours ?? []).map((t) => t.trim()).filter((t) => t !== ""));
  const main: TranscriptMessage[] = [];
  for (const m of messages) {
    if (m.parent_tool_use_id) children.set(m.parent_tool_use_id, [...(children.get(m.parent_tool_use_id) ?? []), m]);
    else main.push(m);
    if (m.type !== "user") continue;
    for (const b of blocksOf(m)) {
      if (b.type === "tool_result" && typeof b.tool_use_id === "string") {
        results.set(b.tool_use_id, { content: b.content, isError: b.is_error === true });
      }
    }
  }

  const ordered = [...turns].sort((a, b) => a.n - b.n);
  const timed = main.some((m) => time(m.timestamp) !== null) && ordered.length > 0;
  const turnAt = (m: TranscriptMessage): Turn | null | undefined => {
    const t = time(m.timestamp);
    if (t === null) return undefined; // stays in the turn it's in
    let found: Turn | null = null;
    for (const turn of ordered) if ((time(turn.startedAt) ?? Infinity) <= t) found = turn;
    return found;
  };
  const lastTurn = ordered.at(-1) ?? null;

  const entries: FeedEntry[] = [];
  // Assigned inside build(): typed by hand so the checks after it don't narrow it to null.
  let current = null as Turn | null;
  let prompts = 0; // text prompts in the current turn
  const opened = new Set<string>();
  const endTurn = (turn: Turn | null) => {
    if (!turn || !turn.endedAt) return;
    const start = time(turn.startedAt);
    const end = time(turn.endedAt);
    entries.push({
      kind: "turn-end", id: `${turn.id}:end`, n: turn.n,
      durationMs: start !== null && end !== null ? end - start : null, outcome: turn.outcome,
    });
  };
  const openTurn = (turn: Turn) => {
    // Turns with no messages of their own (one that failed before Claude Code wrote anything) still show.
    for (const t of ordered) {
      if (t.n >= turn.n) break;
      if (opened.has(t.id)) continue;
      opened.add(t.id);
      entries.push({ kind: "turn", id: t.id, n: t.n, at: t.startedAt, label: t.label });
      endTurn(t);
    }
    opened.add(turn.id);
    entries.push({ kind: "turn", id: turn.id, n: turn.n, at: turn.startedAt, label: turn.label });
  };

  const build = (list: TranscriptMessage[], ctx: { running: boolean; subagentPrompt?: string }, out: FeedEntry[], top: boolean) => {
    for (const m of list) {
      if (top && timed) {
        const turn = turnAt(m);
        if (turn !== undefined && turn !== current && turn !== null && !opened.has(turn.id)) {
          endTurn(current);
          openTurn(turn);
          current = turn;
          prompts = 0;
        }
      }
      const running = top ? opts.running && (!timed || current === lastTurn) : ctx.running;

      if (isCompaction(m)) {
        if (out.at(-1)?.kind !== "compacted") out.push({ kind: "compacted", id: `${m.uuid}:compact`, at: m.timestamp ?? null });
        continue;
      }
      if (m.is_meta === true || m.type === "system") continue;

      if (m.type === "user") {
        const text = promptText(m);
        if (text === null) continue;
        // Claude Code's own notice: shown as such, and never counted as the turn's first prompt.
        const notice = noticeOf(text);
        if (notice) {
          out.push({ kind: "notice", id: `${m.uuid}:0`, ...notice });
          continue;
        }
        if (!top) {
          // A subagent's first message is the Agent call's prompt, which the Agent entry shows already.
          if (ctx.subagentPrompt !== undefined && text.trim() === ctx.subagentPrompt.trim()) continue;
          out.push({ kind: "prompt", id: `${m.uuid}:0`, from: "hive", text });
          continue;
        }
        // Inside a recorded turn, its first prompt is the turn's origin and any later one joined it from you. A prompt no
        // recorded turn covers (a session from before turns were recorded, or before its first recorded turn) is yours
        // only when you wrote it in the card's chat.
        const from = timed && current
          ? (prompts === 0 ? current.origin : "you")
          : writtenByYou(text, yours) ? "you" : "hive";
        out.push({ kind: "prompt", id: `${m.uuid}:0`, from, text });
        prompts++;
        continue;
      }

      if (m.type !== "assistant") continue;
      blocksOf(m).forEach((b, index) => {
        if (b.type === "text" && typeof b.text === "string" && b.text.trim()) {
          out.push({ kind: "text", id: `${m.uuid}:${index}`, text: b.text });
        } else if (b.type === "thinking" && typeof b.thinking === "string" && b.thinking.trim()) {
          out.push({ kind: "thinking", id: `${m.uuid}:${index}`, text: b.thinking });
        } else if (b.type === "tool_use" && typeof b.id === "string") {
          out.push(toolEntry(b, running));
        }
      });
    }
  };

  const toolEntry = (b: Block, running: boolean): FeedEntry => {
    const id = b.id as string;
    const name = str(b.name) ?? "tool";
    const input = isObject(b.input) ? b.input : {};
    const result = results.get(id);
    const status = statusOf(result, running);
    if (name === "Agent" || name === "Task") {
      const prompt = cutString(str(input.prompt) ?? "");
      const own = children.get(id) ?? [];
      const nested: FeedEntry[] = [];
      // The subagent works while its call waits for a result, or, for a background call (which has its launch result
      // at once), for as long as the turn it was started in runs.
      const subagentRunning = running && (status === "running" || input.run_in_background === true);
      build(own, { running: subagentRunning, subagentPrompt: str(input.prompt) ?? undefined }, nested, false);
      const times = own.map((m) => time(m.timestamp)).filter((t): t is number => t !== null);
      return {
        kind: "agent", id,
        agentType: str(input.subagent_type) ?? "general-purpose",
        description: str(input.description) ?? "",
        model: newestModel(own) ?? str(input.model),
        prompt,
        children: nested,
        result: result ? resultView(result.content) : null,
        status,
        toolCalls: own.reduce((n, m) => n + (m.type === "assistant" ? blocksOf(m).filter((x) => x.type === "tool_use").length : 0), 0),
        durationMs: times.length ? Math.max(...times) - Math.min(...times) : null,
      };
    }
    const cut = cutStrings(input) as Record<string, unknown>;
    const edit = name === "Edit" && typeof cut.old_string === "string" && typeof cut.new_string === "string"
      ? { removed: cut.old_string.split("\n"), added: cut.new_string.split("\n") }
      : undefined;
    const ask = name === "AskUserQuestion" ? askOf(input, result) : undefined;
    return {
      kind: "tool", id, name, arg: argOf(input, opts.cwd), input: JSON.stringify(cut, null, 2),
      result: result ? resultView(result.content) : null, status,
      ...(edit ? { edit } : {}),
      ...(ask ? { ask } : {}),
    };
  };

  build(main, { running: opts.running }, entries, true);
  if (timed) {
    endTurn(current);
    // Turns after the last message: one still starting, or one that wrote nothing.
    for (const t of ordered) {
      if (opened.has(t.id)) continue;
      if (current && t.n < current.n) continue;
      opened.add(t.id);
      entries.push({ kind: "turn", id: t.id, n: t.n, at: t.startedAt, label: t.label });
      endTurn(t);
    }
  }
  return entries;
}
