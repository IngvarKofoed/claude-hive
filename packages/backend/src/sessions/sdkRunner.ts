// The real session runner on the Claude Agent SDK. Each turn is one query() call with the options
// docs/architecture/sessions.md fixes; the options here were checked against the SDK's own type definitions.
import { createSdkMcpServer, getSessionMessages, query, tool } from "@anthropic-ai/claude-agent-sdk";
import type {
  HookCallbackMatcher, HookEvent, McpServerConfig, SDKAssistantMessageError, SDKMessage, SDKRateLimitInfo, SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { relative } from "node:path";
import { classifyApiError, type ApiError } from "./apiError";
import { BackgroundWork, transcriptTailReader, type ReadTail } from "./backgroundWork";
import { ChecklistReader } from "./checklist";
import { readWord } from "@hive/shared";
import { HIVE_TOOLS, READ_WORDS_LEAD } from "./hiveTools";
import { TestClock } from "./testRuns";
import { TokenCounter } from "./tokenCounter";
import { toUserContent, type AttachmentReader } from "./userContent";
import type { HiveTools, RunningTurn, SessionRunner, TurnHandlers, TurnOutcome, TurnRequest } from "./types";

export const SETTING_SOURCES = ["user", "project", "local"] as const;

/**
 * How long a turn's background work may go with no news (no task reporting, no turn of the session's own) before it's
 * stopped (docs/specs/2026-12-25-hands-off-turns-wait-for-their-backgroun.md, The cap). `HIVE_BACKGROUND_WAIT_MS`
 * shortens it, only for checking this.
 */
export const BACKGROUND_WAIT_MS = 60 * 60_000;

/** Appended to every turn that owes a report, after the role's instructions and any extra ones. */
export const BACKGROUND_WORK_RULE = [
  "The hive waits for background work you start. If you're told to call StructuredOutput while background work whose",
  "result you still need is running (a command or a subagent), leave it running: don't stop or kill it. Report `blocked`,",
  "with a reason that starts \"Waiting for background work\", and you'll be woken when it reports; then carry on and",
  "report again. If all that still runs is a server or watcher, stop it and give your final report. Don't use",
  "ScheduleWakeup, CronCreate or /loop to wait.",
].join(" ");

export const BACKGROUND_DONE_ASK = "Your background work has finished. Carry on, then end with your report.";

/** The wait's timings; tests shorten them. */
export interface BackgroundWaitOptions {
  backgroundWaitMs?: number;
  /** How often a waiting turn refreshes its line and checks the cap and silent stops. */
  checkEveryMs?: number;
  /** How long after the work ends with no turn of the session's own before it's asked for its report. */
  askAfterMs?: number;
  /** How long after a final report the process may take to exit before it's closed. */
  closeAfterMs?: number;
  /** The same, after a Stop during a wait. */
  stopCloseAfterMs?: number;
  /** A subagent's transcript tail, for the silent-stop check; by default read from Claude Code's projects folder. */
  readTail?: (cwd: string, sessionId: string) => ReadTail;
}

const clock = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/**
 * The Bash hooks that feed a card turn's test clock. They only watch: each returns `{ continue: true }` at once, and
 * never blocks or changes a call. A subagent's calls come through them too, with `agent_id` set.
 */
export function testHooks(clock: TestClock): Partial<Record<HookEvent, HookCallbackMatcher[]>> {
  const watch = (cb: (input: Record<string, unknown>) => void): HookCallbackMatcher[] => [{
    matcher: "Bash",
    hooks: [async (input) => {
      try {
        cb(input as unknown as Record<string, unknown>);
      } catch {
        // Timing must never get in the way of a call.
      }
      return { continue: true };
    }],
  }];
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const field = (v: unknown, key: string) => (v !== null && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined);
  const close = (input: Record<string, unknown>) => {
    const id = str(input.tool_use_id);
    if (id) clock.post(id, Date.now(), num(input.duration_ms), str(field(input.tool_response, "backgroundTaskId")));
  };
  return {
    PreToolUse: watch((input) => {
      const id = str(input.tool_use_id);
      const command = str(field(input.tool_input, "command"));
      if (!id || command === null) return;
      clock.pre(id, str(input.agent_id), command, field(input.tool_input, "run_in_background") === true, Date.now());
    }),
    PostToolUse: watch(close),
    PostToolUseFailure: watch(close),
  };
}

export function capNotice(descriptions: string[], capMs: number): string {
  const minutes = Math.round(capMs / 60_000);
  return `Your background work went ${minutes} minutes without news and was stopped:\n${descriptions.join("\n")}\nEnd with your report.`;
}

export function silentStopNotice(description: string, at: number, why: string): string {
  return `Your background subagent “${description}” stopped at ${clock(at)} without reporting (${why}). No result will come from it: check what it left in the worktree and carry on.`;
}

/**
 * An async iterable the query reads its prompt from; messages pushed mid-turn join the running turn. With an image
 * reader, a message's `[[image:<id>]]` markers go as the images themselves, whether the message starts the turn or joins
 * it (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, To the session); without one, as they are. A message
 * whose first word is `/hive:list` or `/hive:read` goes after `READ_WORDS_LEAD` and a blank line, so Claude Code doesn't
 * read it as a command; only what goes to Claude Code changes, never the stored message
 * (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md).
 */
export class InputQueue implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = [];
  private waiting: ((r: IteratorResult<SDKUserMessage>) => void) | null = null;
  private ended = false;

  constructor(private readonly read?: AttachmentReader) {}

  /** Queue a message; false once the input has ended, when nothing will read it any more. */
  push(text: string): boolean {
    if (this.ended) return false;
    const prompt = readWord(text) !== null ? `${READ_WORDS_LEAD}\n\n${text}` : text;
    const message: SDKUserMessage = {
      type: "user",
      message: { role: "user", content: this.read ? toUserContent(prompt, this.read) : prompt },
      parent_tool_use_id: null,
    };
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve({ value: message, done: false });
    } else {
      this.items.push(message);
    }
    return true;
  }

  end(): void {
    this.ended = true;
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve({ value: undefined, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const item = this.items.shift();
        if (item) return Promise.resolve({ value: item, done: false });
        if (this.ended) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => (this.waiting = resolve));
      },
    };
  }
}

/** The hive's tools a session is offered: only those its role was given. */
function hiveToolList(tools: HiveTools) {
  const list = [];
  if (tools.writeBrief) {
    const writeBrief = tools.writeBrief;
    const { description, shape } = HIVE_TOOLS.write_brief;
    list.push(tool(
      "write_brief",
      description,
      shape,
      async (args) => ({ content: [{ type: "text" as const, text: await writeBrief(args) }] }),
    ));
  }
  if (tools.copyLocalFiles) {
    const copy = tools.copyLocalFiles;
    const { description, shape } = HIVE_TOOLS.copy_local_files;
    list.push(tool(
      "copy_local_files",
      description,
      shape,
      async (args) => ({ content: [{ type: "text" as const, text: await copy(args.paths) }] }),
    ));
  }
  if (tools.setMockup) {
    const setMockup = tools.setMockup;
    const { description, shape } = HIVE_TOOLS.set_mockup;
    list.push(tool(
      "set_mockup",
      description,
      shape,
      async (args) => ({ content: [{ type: "text" as const, text: await setMockup(args) }] }),
    ));
  }
  if (tools.setStatus) {
    const setStatus = tools.setStatus;
    const { description, shape } = HIVE_TOOLS.set_status;
    list.push(tool(
      "set_status",
      description,
      shape,
      async (args) => ({ content: [{ type: "text" as const, text: await setStatus(args) }] }),
    ));
  }
  if (tools.listCards) {
    const listCards = tools.listCards;
    const { description, shape } = HIVE_TOOLS.list_cards;
    list.push(tool(
      "list_cards",
      description,
      shape,
      async () => ({ content: [{ type: "text" as const, text: await listCards() }] }),
    ));
  }
  if (tools.readCard) {
    const readCard = tools.readCard;
    const { description, shape } = HIVE_TOOLS.read_card;
    list.push(tool(
      "read_card",
      description,
      shape,
      async (args) => ({ content: [{ type: "text" as const, text: await readCard(args) }] }),
    ));
  }
  if (tools.makeIdea) {
    const makeIdea = tools.makeIdea;
    const { description, shape } = tools.ideasFor === "card" ? HIVE_TOOLS.make_idea.card : HIVE_TOOLS.make_idea;
    list.push(tool(
      "make_idea",
      description,
      shape,
      async (args) => ({ content: [{ type: "text" as const, text: await makeIdea(args) }] }),
    ));
  }
  if (tools.makePhases) {
    const makePhases = tools.makePhases;
    const { description, shape } = tools.ideasFor === "card" ? HIVE_TOOLS.make_phases.card : HIVE_TOOLS.make_phases;
    list.push(tool(
      "make_phases",
      description,
      shape,
      async (args) => ({ content: [{ type: "text" as const, text: await makePhases(args) }] }),
    ));
  }
  if (tools.startIdea) {
    const startIdea = tools.startIdea;
    const { description, shape } = HIVE_TOOLS.start_idea;
    list.push(tool(
      "start_idea",
      description,
      shape,
      async (args) => ({ content: [{ type: "text" as const, text: await startIdea(args) }] }),
    ));
  }
  if (tools.editIdea) {
    const editIdea = tools.editIdea;
    const { description, shape } = HIVE_TOOLS.edit_idea;
    list.push(tool(
      "edit_idea",
      description,
      shape,
      async (args) => ({ content: [{ type: "text" as const, text: await editIdea(args) }] }),
    ));
  }
  return list;
}

/** The allowed tool names for a set of hive tools, so they never wait on a permission check. */
export function hiveToolNames(tools: HiveTools): string[] {
  return [
    ...(tools.writeBrief ? ["mcp__hive__write_brief"] : []),
    ...(tools.copyLocalFiles ? ["mcp__hive__copy_local_files"] : []),
    ...(tools.setMockup ? ["mcp__hive__set_mockup"] : []),
    ...(tools.setStatus ? ["mcp__hive__set_status"] : []),
    ...(tools.listCards ? ["mcp__hive__list_cards"] : []),
    ...(tools.readCard ? ["mcp__hive__read_card"] : []),
    ...(tools.makeIdea ? ["mcp__hive__make_idea"] : []),
    ...(tools.makePhases ? ["mcp__hive__make_phases"] : []),
    ...(tools.startIdea ? ["mcp__hive__start_idea"] : []),
    ...(tools.editIdea ? ["mcp__hive__edit_idea"] : []),
  ];
}

/**
 * The turn's MCP servers and the tools they're allowed without a permission check: the hive's own, then any stdio
 * servers the request adds, all of whose tools are allowed (`mcp__<name>`). `strictMcp` keeps every server from the
 * person's settings out (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, The browser).
 */
export function mcpOptions(request: Pick<TurnRequest, "hiveTools" | "mcp" | "strictMcp">): {
  mcpServers?: Record<string, McpServerConfig>;
  allowedTools?: string[];
  strictMcpConfig?: boolean;
} {
  const added = Object.entries(request.mcp ?? {});
  const servers: Record<string, McpServerConfig> = {
    ...(request.hiveTools ? { hive: hiveServer(request.hiveTools) } : {}),
    ...Object.fromEntries(added),
  };
  const allowed = [
    ...(request.hiveTools ? hiveToolNames(request.hiveTools) : []),
    ...added.map(([name]) => `mcp__${name}`),
  ];
  return {
    ...(Object.keys(servers).length > 0 ? { mcpServers: servers, allowedTools: allowed } : {}),
    ...(request.strictMcp ? { strictMcpConfig: true } : {}),
  };
}

export function hiveServer(tools: HiveTools) {
  return createSdkMcpServer({ name: "hive", version: "0.1.0", tools: hiveToolList(tools) });
}

/** The passing activity line for a tool call, or null for calls that show up some other way. */
export function describeTool(name: string, input: Record<string, unknown>, cwd: string): string | null {
  const path = (p: unknown) => (typeof p === "string" ? relative(cwd, p) || p : "");
  switch (name) {
    case "AskUserQuestion":
      return null;
    case "mcp__hive__write_brief":
      return "updating the brief…";
    case "mcp__hive__copy_local_files":
      return "copying local files…";
    case "mcp__hive__set_mockup":
      return "updating the mockup…";
    case "mcp__hive__list_cards":
      return "reading the board…";
    case "mcp__hive__read_card":
      return "reading a card…";
    case "mcp__hive__make_idea":
      return "making an idea…";
    case "mcp__hive__make_phases":
      return "making phases…";
    case "mcp__hive__start_idea":
      return "starting an idea…";
    case "mcp__hive__edit_idea":
      return "changing an idea…";
    case "Read":
      return `reading ${path(input.file_path)}…`;
    case "Glob":
    case "Grep":
      return `searching for ${String(input.pattern ?? "")}…`;
    case "Bash":
      return `running ${String(input.command ?? "").slice(0, 80)}…`;
    case "TodoWrite":
    case "TaskCreate":
    case "TaskUpdate":
      return "updating its checklist…";
    default:
      return `using ${name}…`;
  }
}

/**
 * The failure a turn ended on, from what the stream showed (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md):
 * the session's own failed message, the turn's last rejected rate-limit event, and the result's text. Null when the
 * stream showed no API failure.
 */
export function apiErrorOf(
  cause: { error: SDKAssistantMessageError; text: string } | null,
  rateLimit: SDKRateLimitInfo | null,
  resultText: string,
): ApiError | undefined {
  if (cause) return classifyApiError({ error: cause.error, text: cause.text || resultText, rateLimit });
  // No failed message: a rejected event, or Claude Code's words for a limit, still make it a limit.
  const fallback = classifyApiError({ error: "rate_limit", text: resultText, rateLimit });
  return fallback.kind === "limit" ? fallback : undefined;
}

/** The failed message's rate-limit details: transcripts carry them as `apiErrorParams`, which the SDK's type doesn't declare. */
function rateLimitOnMessage(m: unknown): SDKRateLimitInfo | null {
  const info = (m as { apiErrorParams?: { rate_limit_info?: SDKRateLimitInfo } }).apiErrorParams?.rate_limit_info;
  return info && info.status === "rejected" ? info : null;
}

/**
 * Which of an assistant message's blocks are narration: thinking blocks that hold the API's summary of what the session
 * wrote between tool calls, which Claude Code shows as the session's words. Claude Code lists them in
 * `narration_block_indexes`, beside `message`, which the SDK's type doesn't declare; anything else lists none.
 */
function narrationIndexes(m: unknown): Set<number> {
  const indexes = (m as { narration_block_indexes?: unknown }).narration_block_indexes;
  return new Set(Array.isArray(indexes) ? indexes.filter((i): i is number => Number.isInteger(i)) : []);
}

const HOOK_BLOCKED = "UserPromptSubmit operation blocked by hook:";

/**
 * The reason a UserPromptSubmit hook gave for blocking a message, or null for any other message. Claude Code sends it
 * as an informational line whose `prompt_submit_outcome` (beside `content`, not declared by the SDK's type) holds the
 * reason. Its `content` ends with the blocked message itself, which may hold the very secret the hook caught, so only
 * the first line before "Original prompt:" is ever read from it.
 */
export function hookBlockReason(m: SDKMessage): string | null {
  if (m.type !== "system" || m.subtype !== "informational") return null;
  const outcome = (m as { prompt_submit_outcome?: { kind?: unknown; reason?: unknown } }).prompt_submit_outcome;
  const blocked = outcome?.kind === "blocked_by_hook";
  if (!blocked && !m.content.startsWith(HOOK_BLOCKED)) return null;
  if (blocked && typeof outcome.reason === "string" && outcome.reason.trim()) return outcome.reason.trim();
  const words = m.content.startsWith(HOOK_BLOCKED) ? m.content.slice(HOOK_BLOCKED.length) : "";
  return words.split(/Original prompt:/)[0]!.trim().split("\n")[0]!.trim() || "the hook gave no reason";
}

async function sessionHasMessages(sessionId: string, cwd: string): Promise<boolean> {
  try {
    return (await getSessionMessages(sessionId, { dir: cwd })).length > 0;
  } catch {
    return false;
  }
}

export class SdkRunner implements SessionRunner {
  /**
   * `read` gives a message's images their bytes: ImageStore.read. Without it, markers go as words. `log` is where a
   * stop the session never answered is written (docs/specs/2026-12-15-a-turn-s-late-stop-crashes-the-hive.md).
   */
  constructor(
    private readonly read?: AttachmentReader,
    private readonly log: (line: string) => void = (line) => console.log(line),
    private readonly wait: BackgroundWaitOptions = {},
  ) {}

  start(request: TurnRequest, handlers: TurnHandlers): RunningTurn {
    const input = new InputQueue(this.read);
    input.push(request.message);
    let current: ReturnType<typeof query> | null = null;
    let interruptRequested = false;
    // A turn that owes a report waits for its background work (docs/specs/2026-12-25-hands-off-turns-wait-for-their-backgroun.md).
    const bg = request.outputFormat ? new BackgroundWork() : null;
    const capMs = this.wait.backgroundWaitMs ?? BACKGROUND_WAIT_MS;
    const checkEveryMs = this.wait.checkEveryMs ?? 60_000;
    const askAfterMs = this.wait.askAfterMs ?? 2 * 60_000;
    const closeAfterMs = this.wait.closeAfterMs ?? 30_000;
    const stopCloseAfterMs = this.wait.stopCloseAfterMs ?? 10_000;
    const readTail = (this.wait.readTail ?? transcriptTailReader)(request.cwd, request.sessionId);
    // A card turn times its runs of the setup's test command (docs/specs/2026-12-25-measure-how-much-time-tests-take.md).
    const testClock = request.testCommand !== undefined ? new TestClock(request.testCommand) : null;
    const turnStart = Date.now();
    let waiting = false; // past a result, with the input kept open for the background work
    let finishing = false; // a final report or a stop: the input is ended and live work stopped
    let stoppedWork = false; // finishing stopped live work, whose notices may still wake the session
    let ended = false; // the iterator ended: the process has exited
    let asked = false; // the ask for a report went in, and no report has come since
    let inTurn = false; // during a wait, the session is working in a turn of its own
    let tick: ReturnType<typeof setInterval> | null = null;
    let askTimer: ReturnType<typeof setTimeout> | null = null;
    let closeTimer: ReturnType<typeof setTimeout> | null = null;
    let openToolCount = () => 0;
    const stopLive = (q: ReturnType<typeof query>, ids: Iterable<string>) => {
      for (const id of ids) {
        void q.stopTask(id).catch((error: unknown) =>
          this.log(`Stopping background task ${id} of session ${request.sessionId} failed: ${error instanceof Error ? error.message : String(error)}`));
      }
    };
    const clearTimers = () => {
      if (tick) clearInterval(tick);
      if (askTimer) clearTimeout(askTimer);
      tick = null;
      askTimer = null;
    };
    // The turn is over: stop what still runs, end the input, and close the process if it hasn't exited in time.
    const finish = (q: ReturnType<typeof query>, afterMs: number) => {
      if (finishing) return;
      finishing = true;
      waiting = false;
      clearTimers();
      if (bg?.busy) {
        stoppedWork = true;
        stopLive(q, [...bg.live.keys()]);
      }
      input.end();
      if (!ended) closeTimer = setTimeout(() => { if (!ended) q.close(); }, afterMs);
    };
    const cancelAsk = () => {
      if (askTimer) clearTimeout(askTimer);
      askTimer = null;
    };
    const startAsk = () => {
      if (askTimer || finishing) return;
      askTimer = setTimeout(() => {
        askTimer = null;
        if (finishing || bg?.busy) return;
        asked = true;
        input.push(BACKGROUND_DONE_ASK);
      }, askAfterMs);
    };
    // Asks the session to stop and never rejects: the SDK rejects a stop the session didn't answer (the turn ended
    // first, Claude Code exited), and that is only logged.
    const stop = (q: ReturnType<typeof query>) =>
      q.interrupt().then(
        () => undefined,
        (error: unknown) =>
          this.log(`Stopping session ${request.sessionId} got no answer: ${error instanceof Error ? error.message : String(error)}`),
      );

    const done = (async (): Promise<TurnOutcome> => {
      // A first turn that failed before creating the session can still start; one that got as far as
      // writing the transcript must resume it (spec: Failures).
      const kept = request.persist !== false;
      const resume = kept && (request.resume || (await sessionHasMessages(request.sessionId, request.cwd)));
      const instructions = request.extraInstructions
        ? `${request.role.instructions}\n\n${request.extraInstructions}`
        : request.role.instructions;
      const append = request.outputFormat ? `${instructions}\n\n${BACKGROUND_WORK_RULE}` : instructions;
      // A riding turn's own role's effort wins over the session's role (docs/specs/2026-12-30-set-effort-per-role.md).
      const effort = request.effort ?? request.role.effort;
      const q = query({
        prompt: input,
        options: {
          cwd: request.cwd,
          model: request.role.model,
          ...(effort ? { effort } : {}),
          systemPrompt: { type: "preset", preset: "claude_code", append },
          permissionMode: "auto",
          settingSources: [...SETTING_SOURCES],
          includePartialMessages: true,
          // Without it the SDK drops a subagent's text-only messages, and their usage with them: the token count needs
          // every response (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md, Counting a turn).
          forwardSubagentText: true,
          ...mcpOptions(request),
          ...(request.addDirs?.length ? { additionalDirectories: request.addDirs } : {}),
          ...(request.outputFormat ? { outputFormat: { type: "json_schema", schema: request.outputFormat } } : {}),
          ...(kept ? {} : { persistSession: false }),
          // An SDK session gets no task-list tools unless this is set; naming them in `tools` would replace the default
          // tool set instead. `env` replaces the whole environment, so the hive's own is passed on with it.
          ...(request.taskTools ? { env: { ...process.env, CLAUDE_CODE_ENABLE_TODO_TOOLS: "1" } } : {}),
          ...(testClock ? { hooks: testHooks(testClock) } : {}),
          canUseTool: (toolName, toolInput, { signal }) =>
            handlers.canUseTool(toolName, toolInput, signal),
          ...(resume ? { resume: request.sessionId } : { sessionId: request.sessionId }),
        },
      });
      current = q;
      if (interruptRequested) void stop(q); // the runner logs a stop the session never answered
      let created = false;
      const markCreated = () => {
        if (!created) {
          created = true;
          handlers.onSessionCreated();
        }
      };
      let outcome: TurnOutcome = { kind: "error", message: "The turn ended without a result." };
      // The session's own message that carried an API failure, and the turn's last rejected rate-limit event.
      let cause: { error: SDKAssistantMessageError; text: string } | null = null;
      let rateLimit: SDKRateLimitInfo | null = null;
      let messageRateLimit: SDKRateLimitInfo | null = null;
      // The turn ended on an error result: a later throw from the iterator doesn't replace it.
      let failedOnResult = false;
      // A UserPromptSubmit hook's reason for blocking the message the next result answers.
      let hookBlock: string | null = null;
      const checklist = new ChecklistReader();
      const tokens = new TokenCounter();
      const openTools = new Set<string>(); // the session's own tool calls still waiting for a result
      openToolCount = () => openTools.size;
      // Every minute of a wait: the line, the cap, and the subagents that stopped without reporting.
      const check = () => {
        if (!bg || finishing) return;
        const now = Date.now();
        if (bg.busy && !inTurn && openToolCount() === 0) handlers.onActivity(bg.waitingLine(now));
        if (bg.capReached(now, capMs)) {
          const words = bg.descriptions();
          stopLive(q, [...bg.live.keys()]);
          bg.ownTurn(now); // the notice is the news: no second one while the stops land
          input.push(capNotice(words, capMs));
        }
        for (const stop of bg.silentStops(now, readTail)) {
          if (stop.live) stopLive(q, [stop.taskId]);
          input.push(silentStopNotice(stop.description, stop.at, stop.why));
        }
      };
      const startWaiting = () => {
        if (!bg || finishing) return;
        // The no-news clock starts when the turn first waits, not when the work started during the turn.
        if (!waiting) bg.ownTurn(Date.now());
        waiting = true;
        if (!tick) tick = setInterval(check, checkEveryMs);
        if (bg.busy && openTools.size === 0) handlers.onActivity(bg.waitingLine(Date.now()));
      };
      try {
        for await (const m of q as AsyncIterable<SDKMessage>) {
          // Every message, the subagents' included, before anything below skips them.
          tokens.message(m);
          // A background test run ends with its task, whether or not the turn waits for background work.
          if (testClock && m.type === "system" && m.subtype === "task_notification") testClock.taskEnded(m.task_id, Date.now());
          if (m.type === "stream_event") {
            const e = m.event as { type: string; delta?: { type: string; text?: string } };
            if (m.parent_tool_use_id === null && e.type === "content_block_delta" && e.delta?.type === "text_delta") {
              handlers.onTextDelta(e.delta.text ?? "");
            }
          } else if (m.type === "assistant") {
            // The transcript grew, the subagents' included: the open feed refetches.
            handlers.onMessage();
            if (m.parent_tool_use_id !== null) continue; // a subagent's message, not the session's
            markCreated();
            if (m.error) {
              // The failure itself, a <synthetic> message in Claude Code's words: kept as the cause, never a chat bubble.
              const text = m.message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
              cause = { error: m.error, text };
              messageRateLimit = rateLimitOnMessage(m) ?? messageRateLimit;
              continue;
            }
            const narration = narrationIndexes(m);
            for (const [index, block] of m.message.content.entries()) {
              if (block.type === "text" && block.text.trim()) handlers.onTextBlock(block.text);
              // What the session wrote before a tool call can arrive only as the API's summary of it: still its words.
              if (block.type === "thinking" && narration.has(index) && block.thinking.trim()) {
                handlers.onTextBlock(block.thinking.trim());
              }
              if (block.type === "tool_use") {
                const input = block.input as Record<string, unknown>;
                handlers.onActivity(describeTool(block.name, input, request.cwd));
                openTools.add(block.id);
                const change = checklist.toolUse(block.name, block.id, input);
                if (change) handlers.onChecklist(change);
              }
            }
          } else if (m.type === "system" && m.subtype === "local_command_output") {
            // A command's own output (`/compact`, `/context`): the session's words in the chat, with no tokens.
            if (m.content.trim()) handlers.onTextBlock(m.content);
          } else if (m.type === "user") {
            handlers.onMessage();
            // Tool results: only a held TaskCreate's or TaskUpdate's matters (docs/specs/2026-11-28-build-lane-checklist.md).
            if (m.parent_tool_use_id !== null || typeof m.message.content === "string") continue;
            const results = m.message.content.flatMap((block) => (block.type === "tool_result" ? [block] : []));
            for (const block of results) {
              // The structured result belongs to the message's one tool result; with several, it can't be told apart,
              // and the reader falls back on the result's text.
              const structured = results.length === 1 ? m.tool_use_result : undefined;
              const resultText = typeof block.content === "string"
                ? block.content
                : (block.content ?? []).map((part) => (part.type === "text" ? part.text : "")).join("\n");
              const change = checklist.toolResult(block.tool_use_id, structured, block.is_error === true, resultText);
              if (change) handlers.onChecklist(change);
            }
            // A tool's line ends with its result, once no call of the session's own is still open.
            for (const block of results) openTools.delete(block.tool_use_id);
            if (results.length > 0 && openTools.size === 0) handlers.onActivity(null);
          } else if (bg && m.type === "system" && m.subtype === "background_tasks_changed") {
            const wasBusy = bg.busy;
            bg.levelChanged(m.tasks, Date.now());
            // The work ended while the turn waits: ask for the report unless the session takes a turn of its own.
            if (waiting && wasBusy && !bg.busy) startAsk();
            if (waiting && bg.busy && !inTurn && openTools.size === 0) handlers.onActivity(bg.waitingLine(Date.now()));
          } else if (bg && m.type === "system" && m.subtype === "task_started") {
            bg.started(m);
          } else if (bg && m.type === "system" && m.subtype === "task_notification") {
            bg.notified(m, Date.now());
          } else if (bg && m.type === "system" && m.subtype === "init") {
            // Every turn after the first starts with one: Claude Code woke the session, or a message went in.
            if (waiting) {
              inTurn = true;
              bg.ownTurn(Date.now());
              cancelAsk();
            }
          } else if (m.type === "rate_limit_event") {
            // The last rejected one counts: it names the limit and when it resets.
            if (m.rate_limit_info.status === "rejected") rateLimit = m.rate_limit_info;
          } else if (m.type === "system" && m.subtype === "informational") {
            hookBlock = hookBlockReason(m) ?? hookBlock;
          } else if (m.type === "result") {
            // Past a final report, the session may still wake for the notices of the work it stopped: that changes
            // nothing about the turn's outcome.
            if (stoppedWork && !interruptRequested) continue;
            const blockedBy = hookBlock;
            hookBlock = null;
            inTurn = false;
            if (interruptRequested) {
              outcome = { kind: "ok", interrupted: true };
            } else if (blockedBy !== null) {
              // The message never reached the session, so this result, a "success" of no turns, carries no work. A
              // report an earlier result of the turn brought stands (docs/changelog/2026-12-10-prompt-blocked-by-a-hook.md).
              markCreated();
              if (!(outcome.kind === "ok" && outcome.report !== undefined)) {
                outcome = { kind: "error", message: `A UserPromptSubmit hook blocked the message: ${blockedBy}`, blockedByHook: blockedBy };
                failedOnResult = true;
              }
            } else if (m.subtype === "success" && !m.is_error) {
              markCreated();
              // Only structured_output counts as a report: a session that can't fill the schema still ends in
              // "success" with none (docs/architecture/sessions.md, Role reports). A report an earlier result of the
              // turn brought stands when a later one, such as a queued follow-up's, brings none
              // (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, To the session).
              const earlier: unknown = outcome.kind === "ok" ? outcome.report : undefined;
              outcome = { kind: "ok", report: m.structured_output !== undefined ? m.structured_output : earlier };
            } else {
              // An error result ends the turn as an error at once: "success" with is_error carries an API error's text.
              const text = m.subtype === "success" ? m.result : m.errors?.join("; ") || m.subtype;
              const apiError = apiErrorOf(cause, rateLimit ?? messageRateLimit, text);
              outcome = { kind: "error", message: text || cause?.text || m.subtype, ...(apiError ? { apiError } : {}) };
              failedOnResult = true;
            }
            // Messages sent mid-turn may still be queued, each producing its own result.
            if (m.queued_turn_count) continue;
            if (!bg || interruptRequested) {
              input.end();
              continue;
            }
            // A turn that owes a report: is this one final, or does the turn wait for its background work?
            const report = m.type === "result" && m.subtype === "success" && !m.is_error && blockedBy === null
              ? m.structured_output
              : undefined;
            const status = report !== null && typeof report === "object" ? (report as { status?: unknown }).status : undefined;
            if (outcome.kind === "error") {
              finish(q, closeAfterMs);
            } else if (report !== undefined) {
              asked = false;
              cancelAsk();
              if (status === "blocked" && bg.busy) startWaiting();
              else finish(q, closeAfterMs);
            } else if (bg.busy) {
              // A self-started turn that brought no report: the work still runs.
              startWaiting();
            } else if (waiting && !asked) {
              // The work has ended: the session is asked for its report unless it takes a turn of its own.
              startAsk();
            } else {
              finish(q, closeAfterMs);
            }
          }
        }
        // A Stop during a wait ends the process with no result to answer it.
        if (bg && interruptRequested) outcome = { kind: "ok", interrupted: true };
      } catch (error) {
        if (interruptRequested) {
          outcome = { kind: "ok", interrupted: true };
        } else if (!failedOnResult) {
          // "Claude Code returned an error result: …" after the error result keeps the result's outcome and its cause.
          const message = error instanceof Error ? error.message : String(error);
          const apiError = cause ? apiErrorOf(cause, rateLimit ?? messageRateLimit, message) : undefined;
          outcome = { kind: "error", message, ...(apiError ? { apiError } : {}) };
        }
      } finally {
        ended = true;
        clearTimers();
        if (closeTimer) clearTimeout(closeTimer);
        input.end();
        handlers.onActivity(null);
      }
      // A stopped or failed turn records what it streamed too.
      return {
        ...outcome,
        usage: tokens.usage(),
        ...(testClock ? { testMs: testClock.finish(turnStart, Date.now()) } : {}),
      };
    })();

    return {
      push: (text) => input.push(text),
      interrupt: async () => {
        interruptRequested = true;
        if (!current) return;
        const q = current;
        const stopped = stop(q);
        // During a wait no result answers the stop: the work is stopped and the process closed here.
        if (bg && (waiting || bg.busy)) finish(q, stopCloseAfterMs);
        await stopped;
      },
      done,
    };
  }
}
