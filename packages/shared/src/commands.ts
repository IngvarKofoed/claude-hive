// Commands in a chat box's `/` list (docs/specs/2026-12-14-commands-in-all-chats.md): Claude Code's own list for a
// folder, read without a turn by the backend and matched by the page, and the hive's lane actions named `hive:<name>`.
import type { Lane } from "./index";
import type { LaneActionId } from "./laneActions";

/** One command Claude Code reports for a folder (its `SlashCommand`), as `GET …/commands` answers it. */
export interface ClaudeCommand {
  /** Without the leading `/`. */
  name: string;
  description: string;
  /** "<file>", or "" when the command takes none. */
  argumentHint: string;
  aliases: string[];
  /** Claude Code's own ("Claude Code" in the list); false for your skills and commands ("Yours"). */
  builtin: boolean;
}

/** Which folder's commands a box lists: a card's worktree, or a project's checkout, where its chats run. */
export type CommandSource = { cardId: string } | { projectId: string };

/** `GET /api/cards/:id/commands` and `GET /api/projects/:id/commands`. */
export interface CommandList {
  commands: ClaudeCommand[];
}

/**
 * `GET /api/cards/:id/readable-cards` and `GET /api/projects/:id/readable-cards`: the cards a box's `/hive:read` may
 * name, newest first by `at`, equal times in board order
 * (docs/specs/2026-12-15-hive-read-card-list-newest-first-with-da.md).
 */
export interface ReadableCards {
  cards: {
    id: string;
    title: string;
    lane: Lane;
    /** An ISO time: a Done card's last `landed` event, or when the card was made (`created_at`) for any other card. */
    at: string;
  }[];
}

/**
 * The two words that ask a session to list or read the project's cards
 * (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md). They're in the `/` list, but to the hive they're
 * words, never commands or buttons.
 */
export const HIVE_LIST_COMMAND = "hive:list";
export const HIVE_READ_COMMAND = "hive:read";

const FIRST_WORD = /^\s*\/([A-Za-z0-9_.:-]+)(?=\s|$)/;

/**
 * `hive:list` or `hive:read` when a message's first word is `/hive:list` or `/hive:read`, in any case, read the way
 * `commandWord` reads a word; null for anything else, so `/hive:readme` is none.
 */
export function readWord(text: string): typeof HIVE_LIST_COMMAND | typeof HIVE_READ_COMMAND | null {
  const m = FIRST_WORD.exec(text);
  const name = m ? m[1]!.toLowerCase() : null;
  return name === HIVE_LIST_COMMAND || name === HIVE_READ_COMMAND ? name : null;
}

/**
 * The command a message starts with, as Claude Code reads one: leading whitespace, `/`, a name of letters, digits,
 * `-`, `_`, `.` and `:`, then whitespace or the end. Null for anything else, so `/Users/me/x` is none and
 * `/tmp is full` is `tmp`. Null too for `/hive:list` and `/hive:read` (`readWord`): to the hive those two are words,
 * so every rule for words applies to a message that starts with one.
 */
export function commandWord(text: string): string | null {
  if (readWord(text) !== null) return null;
  const m = FIRST_WORD.exec(text);
  return m ? m[1]! : null;
}

/** A `hive:` name is one of the hive's actions, picked from the list and never sent to a session. */
export function isHiveWord(name: string): boolean {
  return name.startsWith("hive:");
}

/** Why the `/` list leaves a command out. */
export type HiddenKind =
  /** Ends, resets or switches the session, or changes settings outside the card: the server refuses it. */
  | "refused"
  /** Terminal-only, by Claude Code's own `terminal_slash_commands`. */
  | "terminal"
  /** Sets something that ends with the turn's Claude Code process. */
  | "process";

export interface HiddenCommand {
  name: string;
  aliases: readonly string[];
  kind: HiddenKind;
  /**
   * Why it's left out. A refused one's is the refusal after "/<name> ", with `{who}` the session ("the product owner",
   * "this chat") and `{keeps}` what keeps it (", which the card keeps for the whole lane", or nothing).
   */
  why: string;
}

const TERMINAL = "only works in a terminal.";
const PROCESS = "sets something that ends with the turn's Claude Code process, so it's gone at the next turn.";

/** The commands the `/` list leaves out, as of the Claude Code the hive runs on 2026-12-14. */
export const HIDDEN_COMMANDS: readonly HiddenCommand[] = [
  { name: "clear", aliases: ["reset", "new"], kind: "refused", why: "would end {who}'s session{keeps}." },
  { name: "model", aliases: [], kind: "refused", why: "would change the model {who} runs on, which the hive sets for each role." },
  { name: "resume", aliases: [], kind: "refused", why: "would switch {who} to another session." },
  { name: "continue", aliases: [], kind: "refused", why: "would switch {who} to another session." },
  { name: "exit", aliases: [], kind: "refused", why: "would end {who}'s Claude Code process in the middle of its turn." },
  { name: "quit", aliases: [], kind: "refused", why: "would end {who}'s Claude Code process in the middle of its turn." },
  { name: "login", aliases: [], kind: "refused", why: "would change your Claude login for every session." },
  { name: "logout", aliases: [], kind: "refused", why: "would change your Claude login for every session." },
  { name: "config", aliases: ["settings"], kind: "refused", why: "would change your settings for every session." },
  { name: "doctor", aliases: ["checkup"], kind: "terminal", why: TERMINAL },
  { name: "color", aliases: [], kind: "terminal", why: TERMINAL },
  { name: "focus", aliases: [], kind: "terminal", why: TERMINAL },
  { name: "reload-plugins", aliases: [], kind: "terminal", why: TERMINAL },
  { name: "effort", aliases: [], kind: "process", why: PROCESS },
  { name: "fast", aliases: [], kind: "process", why: PROCESS },
  { name: "advisor", aliases: [], kind: "process", why: PROCESS },
  { name: "output-style", aliases: [], kind: "process", why: PROCESS },
  { name: "autocompact", aliases: [], kind: "process", why: PROCESS },
  { name: "rename", aliases: ["name"], kind: "process", why: PROCESS },
  { name: "loop", aliases: ["proactive"], kind: "process", why: PROCESS },
  { name: "goal", aliases: [], kind: "process", why: PROCESS },
  { name: "mcp", aliases: [], kind: "process", why: PROCESS },
  { name: "heapdump", aliases: [], kind: "process", why: PROCESS },
  { name: "workflow-launch-exec", aliases: [], kind: "process", why: PROCESS },
];

/** The hidden command a name or alias is, case-insensitive; undefined for one the list shows. */
export function hiddenCommand(name: string): HiddenCommand | undefined {
  const n = name.toLowerCase();
  return HIDDEN_COMMANDS.find((c) => c.name === n || c.aliases.includes(n));
}

/** The refused command a name or alias is: one the server refuses when a message starts with it. */
export function refusedCommand(name: string): HiddenCommand | undefined {
  const hidden = hiddenCommand(name);
  return hidden?.kind === "refused" ? hidden : undefined;
}

/** Each lane action's `/` name. Start, Send back, Stop and Park have none: a new lane action must get one or be added here. */
export const HIVE_COMMAND_NAME: Record<Exclude<LaneActionId, "start" | "send-back" | "stop" | "park">, string> = {
  good: "hive:good",
  "skip-mockup": "hive:skip-mockup",
  keep: "hive:keep",
  "dont-keep": "hive:dont-keep",
  review: "hive:review",
  "review-signoff": "hive:review-sign-off",
  signoff: "hive:sign-off",
  resume: "hive:resume",
  retry: "hive:retry",
  "back-to-spec": "hive:back-to-spec",
  "back-to-build": "hive:back-to-build",
  "back-to-refine": "hive:back-to-refine",
  "back-to-mockup": "hive:back-to-mockup",
  "move-on": "hive:move-on",
  "accept-land": "hive:accept-and-land",
  accept: "hive:accept",
  land: "hive:land",
  "prepare-and-land": "hive:prepare-and-land",
  "commit-and-land": "hive:commit-and-land",
  "discard-and-land": "hive:discard-and-land",
  "leave-queue": "hive:leave-queue",
  "back-to-tryit": "hive:back-to-try-it",
};

/** A project chat's own `hive:` entries: Make it an idea and Make it phases. */
export const HIVE_IDEA_COMMAND = "hive:idea";
export const HIVE_PHASES_COMMAND = "hive:phases";

/** Why a message that starts with a command can't carry images, on the server's refusal and the page's greyed Send. */
export const COMMAND_WITHOUT_IMAGES = "A command goes without images. Send them in a message of their own.";

/**
 * The next turn's message off a session's follow-ups, and what stays queued: a command on its own, or every message up
 * to the next command joined with a blank line, as words have always been joined. Null when nothing waits.
 */
export function takeFollowUp(queue: readonly string[]): { message: string; rest: string[] } | null {
  if (queue.length === 0) return null;
  if (commandWord(queue[0]!) !== null) return { message: queue[0]!, rest: queue.slice(1) };
  let end = 1;
  while (end < queue.length && commandWord(queue[end]!) === null) end++;
  return { message: queue.slice(0, end).join("\n\n"), rest: queue.slice(end) };
}
