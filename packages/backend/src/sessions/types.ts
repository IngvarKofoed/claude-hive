// The session runner sits behind this interface, so tests replace it with a fake that replays scripted SDK
// messages (packages/backend/CLAUDE.md, Testing). Everything SDK-specific lives in sdkRunner.ts.
import type { SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Brief, ChecklistItem, ChecklistStatus, ModelTokens, TokensSubagent } from "@hive/shared";
import type { ApiError } from "./apiError";

export type { ApiError } from "./apiError";

/** A change the session made to its own task list (docs/specs/2026-11-28-build-lane-checklist.md). */
export type ChecklistChange =
  /** `TodoWrite`: the whole list. */
  | { kind: "replace"; items: ChecklistItem[] }
  /** `TaskCreate`, once its result gives the new task's id. */
  | { kind: "add"; id: string; text: string }
  /** `TaskUpdate`. */
  | { kind: "update"; id: string; text?: string; status?: ChecklistStatus | "deleted" };

/** How hard a session thinks, in the SDK's own `EffortLevel` names (docs/specs/2026-12-30-set-effort-per-role.md). */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export interface Role {
  name: string;
  /** The front matter's `lane:`, which only the Role prompts page reads. */
  lane?: string;
  model: string;
  /** The front matter's `effort:`, passed as the SDK's `effort` option; absent, your settings' effort applies. */
  effort?: Effort;
  kind: string;
  /** The front matter's `description:`, one line on what the role does; shown on Role prompts and in the rulebook. */
  description?: string;
  instructions: string;
}

/** What canUseTool returns, in the SDK's own shape. */
export type ToolDecision =
  | { behavior: "allow"; updatedInput: Record<string, unknown> }
  | { behavior: "deny"; message: string; interrupt?: boolean };

export interface TurnHandlers {
  /** A piece of the text block being written. */
  onTextDelta(text: string): void;
  /** A finished text block from the session (not from a subagent), or the API's narration summary of one. */
  onTextBlock(text: string): void;
  /** A passing activity line ("reading src/market.ts…"), or null to clear it. */
  onActivity(text: string | null): void;
  /** The session (not a subagent) changed its own task list. */
  onChecklist(change: ChecklistChange): void;
  /** The session now exists on disk, so a later turn must `resume` it. */
  onSessionCreated(): void;
  /**
   * An assistant or user message arrived, the session's or a subagent's: its transcript has grown
   * (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md).
   */
  onMessage(): void;
  canUseTool(toolName: string, input: Record<string, unknown>, signal: AbortSignal): Promise<ToolDecision>;
}

/** The hive's own tools, offered to the session through the in-process `hive` MCP server. Each role gets its own. */
export interface HiveTools {
  /** Replace the card's brief. Returns the text the tool hands back to the session. */
  writeBrief?(brief: Brief): Promise<string>;
  /** Copy git-ignored paths from the checkout into the card's worktree, under the hive's guards. */
  copyLocalFiles?(paths: string[]): Promise<string>;
  /** Name the card's current mockup: a page in its folder, or an https link. Returns the text handed back. */
  setMockup?(input: { page?: string; link?: string }): Promise<string>;
  /** Say whether the talk lane's work is ready, or waits for the person's reply. Returns the text handed back. */
  setStatus?(input: { status: "ready" | "waiting"; waitingFor?: string }): Promise<string>;
  /**
   * A project chat's idea tools (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md): each answers in
   * text, a refusal as "Not done: <reason>".
   */
  listCards?(): Promise<string>;
  /** Read one card of the project as text; reading changes nothing and leaves no line in the chat. */
  readCard?(input: { card: string }): Promise<string>;
  makeIdea?(input: MakeIdeaInput | MakeCardIdeaInput): Promise<string>;
  makePhases?(input: MakePhasesInput | MakeCardPhasesInput): Promise<string>;
  startIdea?(input: { card: string }): Promise<string>;
  editIdea?(input: EditIdeaInput): Promise<string>;
  /**
   * "card": makeIdea and makePhases are a card session's, offered with the card's description and input
   * (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md). Left out, they're a project chat's.
   */
  ideasFor?: "card";
}

/** A card session's make_idea. */
export interface MakeCardIdeaInput {
  title: string;
  text: string;
  waitsForThisCard?: boolean;
}

/** A card session's make_phases: the phases after this card, which stays phase 1. */
export interface MakeCardPhasesInput {
  phases: { title: string; text: string }[];
}

export interface MakeIdeaInput {
  title: string;
  text: string;
  waitsFor?: string;
  start?: boolean;
  /** Paths in the chat's scratch folder whose pictures go with the idea. */
  images?: string[];
}

export interface MakePhasesInput {
  phases: { title: string; text: string; images?: string[] }[];
  waitsFor?: string;
  start?: boolean;
}

export interface EditIdeaInput {
  card: string;
  title?: string;
  text?: string;
  /** null clears it; left out, it stays. */
  waitsFor?: string | null;
}

export interface TurnRequest {
  sessionId: string;
  /** False on the first turn: pass the hive's `sessionId`. True after: `resume` it. */
  resume: boolean;
  cwd: string;
  role: Role;
  message: string;
  /** The hive's own tools (write_brief), for roles that use them. */
  hiveTools?: HiveTools;
  /** A JSON schema the turn's fixed-format report must match (`outputFormat`); the report comes back on the outcome. */
  outputFormat?: Record<string, unknown>;
  /** False for a one-off session that isn't kept (`persistSession: false`). */
  persist?: boolean;
  /** Appended to the role's instructions in the system prompt, e.g. the spec format. Fixed at the first turn. */
  extraInstructions?: string;
  /** Switch on Claude Code's task-list tools, which an SDK session doesn't get by default. */
  taskTools?: boolean;
  /**
   * Stdio MCP servers to run beside the hive's own, by name, e.g. the tester's `browser`: every tool of each is allowed
   * without a permission check (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, The browser).
   */
  mcp?: Record<string, StdioServer>;
  /** Only the hive's servers and `mcp` reach the session, none from the person's settings (`strictMcpConfig`). */
  strictMcp?: boolean;
  /**
   * Folders the session may work in beside `cwd` (the SDK's `additionalDirectories`): a project chat's scratch folder
   * (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md). Absolute paths.
   */
  addDirs?: string[];
  /**
   * A card session's turn: the card setup's test command, or null when the setup isn't done or found none. Present
   * (null included) switches on the Bash hooks that time the turn's test runs; absent, as for a project chat or the
   * usage read, the turn gets no hooks and no `testMs` (docs/specs/2026-12-25-measure-how-much-time-tests-take.md).
   */
  testCommand?: string | null;
  /**
   * Overrides `role.effort`, for a turn that rides in another role's session: the spec keeper, feedback reader and
   * spec amender in the spec writer's, a draft in a project chat's (docs/specs/2026-12-30-set-effort-per-role.md).
   */
  effort?: Effort;
}

/** A stdio MCP server the hive asks Claude Code to run for a session. */
export interface StdioServer {
  type: "stdio";
  command: string;
  args: string[];
}

/**
 * What a turn used, counted from the SDK's message stream: the session's own tokens by model, and each subagent's
 * (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md, Counting a turn).
 */
export interface TurnUsage {
  own: ModelTokens;
  /** In the order they were first seen. */
  subagents: TokensSubagent[];
}

export type TurnOutcome =
  /**
   * The turn ended. `report` is the fixed-format report if the turn had an `outputFormat` and produced one (only
   * `structured_output` counts, never the result's `success`). `interrupted` is set when the turn was stopped.
   * `usage` is what it streamed, a stopped or failed turn's too; missing only from a runner that doesn't count.
   * `testMs` is the wall-clock time of its runs of the setup's test command, on a card turn (`testCommand` given).
   */
  | { kind: "ok"; report?: unknown; interrupted?: boolean; usage?: TurnUsage; testMs?: number }
  /**
   * The turn failed. `apiError` is set when Claude's API failed it, read from the SDK's own fields
   * (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, Recognising the failure).
   */
  | {
      kind: "error"; message: string; usage?: TurnUsage; apiError?: ApiError;
      /** Of the turn's time, the ms its runs of the setup's test command took; set on a card turn's outcome only. */
      testMs?: number;
      /**
       * The whole failure line the hive wrote for it, which the role's handler shows in place of its own: a passing
       * failure given up after its retries, or a limit hit outside a hands-off turn.
       */
      line?: string;
      /**
       * The hook's reason, when a UserPromptSubmit hook blocked the turn's message: the session never saw it, and Retry
       * sends the same message (docs/changelog/2026-12-10-prompt-blocked-by-a-hook.md).
       */
      blockedByHook?: string;
    };

export interface RunningTurn {
  /**
   * A message you send while the turn runs joins it through the input stream. False when the turn's input has
   * already ended (its result is in, the process is exiting): the message didn't join, and needs a turn of its own.
   */
  push(text: string): boolean;
  /**
   * Asks the session to stop and resolves once the SDK has answered. It never rejects: a stop the session doesn't
   * answer (the turn ended first, Claude Code exited, the SDK failed) is the runner's to log, and the turn's `done`
   * still reads as interrupted. Callers need no `.catch`.
   */
  interrupt(): Promise<void>;
  readonly done: Promise<TurnOutcome>;
}

export interface SessionRunner {
  start(request: TurnRequest, handlers: TurnHandlers): RunningTurn;
}

/** Which CLAUDE.md files a session in `root` loads (spec: the trust probe). */
export interface TrustProbe {
  /** True if at least one memory file inside `root` was loaded. */
  loadsProjectClaudeMd(root: string): Promise<boolean>;
}

/** A summary of a long spec, for a project chat's read_card. A one-off call; it throws on any failure. */
export interface SpecSummary {
  summarize(specText: string): Promise<string>;
}

/**
 * A message of a Claude Code transcript, as the SDK's `getSessionMessages` and `getSubagentMessages` return it. The
 * fields beyond `SessionMessage` are there at runtime in SDK 0.3.332, but its type doesn't declare them, so each is
 * read as optional (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, Building the feed).
 */
export type TranscriptMessage = SessionMessage & {
  /** ISO time the message was written. */
  timestamp?: string;
  /** A message Claude Code added itself, such as a compaction's summary. */
  is_meta?: boolean;
  /** The summary that opens the conversation after a compaction. */
  isCompactSummary?: boolean;
  /** A system message's kind, e.g. `compact_boundary`, where the SDK passes it on. */
  subtype?: string;
};

/**
 * Reads a session's Claude Code transcript (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, Reading a
 * transcript). `cwd` is the folder the session ran in, where Claude Code files it. Tests use the fake in testing.ts,
 * so they never read ~/.claude/projects.
 */
export interface TranscriptReader {
  /** Claude Code's title for the session, or null when its file isn't there (or has no title). */
  info(sessionId: string, cwd: string): Promise<{ title: string } | null>;
  /** The session's messages, system messages included, then each subagent's, which keep their `parent_tool_use_id`. */
  messages(sessionId: string, cwd: string): Promise<TranscriptMessage[]>;
}
