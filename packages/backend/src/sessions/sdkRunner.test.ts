// The runner's activity line, driven through a mocked query(): the tests never call the real Claude API.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { READ_WORDS_LEAD } from "./hiveTools";
import {
  BACKGROUND_DONE_ASK, BACKGROUND_WORK_RULE, SdkRunner, describeTool, hiveToolNames, mcpOptions,
} from "./sdkRunner";
import type { TurnHandlers, TurnRequest } from "./types";

const script = vi.hoisted(() => ({
  messages: [] as unknown[],
  // What the SDK's interrupt does; a test sets it, and the default resolves.
  interrupt: (async () => {}) as () => Promise<void>,
  // A promise the generator waits on before it yields, so a test holds the turn open; null runs straight through.
  gate: null as Promise<void> | null,
  // Called when the generator starts, which is after the runner has set its current query.
  started: (() => {}) as () => void,
  // A live session a test drives message by message; null runs `messages` straight through.
  live: null as null | {
    next: () => Promise<IteratorResult<unknown>>;
    stopTask: (id: string) => Promise<void>;
    close: () => void;
    read: (prompt: AsyncIterable<{ message: { content: unknown } }>) => void;
  },
}));

vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: vi.fn((params: { prompt: AsyncIterable<{ message: { content: unknown } }> }) => {
    const live = script.live;
    if (live) {
      live.read(params.prompt);
      const generator = (async function* () {
        script.started();
        for (;;) {
          const r = await live.next();
          if (r.done) return;
          yield r.value;
        }
      })();
      return Object.assign(generator, {
        interrupt: vi.fn(() => script.interrupt()),
        stopTask: vi.fn((id: string) => live.stopTask(id)),
        close: vi.fn(() => live.close()),
      });
    }
    const messages = script.messages;
    const { gate, started } = script;
    const generator = (async function* () {
      started();
      if (gate) await gate;
      for (const m of messages) yield m;
    })();
    return Object.assign(generator, { interrupt: vi.fn(() => script.interrupt()) });
  }),
  getSessionMessages: vi.fn(async () => []),
  createSdkMcpServer: vi.fn(),
  tool: vi.fn(),
}));

const toolUse = (id: string, name: string, input: Record<string, unknown>, parent: string | null = null) =>
  ({
    type: "assistant", parent_tool_use_id: parent, uuid: "u", session_id: "s",
    message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] },
  }) as unknown as SDKMessage;

const toolUses = (...calls: Array<[string, string, Record<string, unknown>]>) =>
  ({
    type: "assistant", parent_tool_use_id: null, uuid: "u", session_id: "s",
    message: { role: "assistant", content: calls.map(([id, name, input]) => ({ type: "tool_use", id, name, input })) },
  }) as unknown as SDKMessage;

const toolResult = (id: string, parent: string | null = null) =>
  ({
    type: "user", parent_tool_use_id: parent, session_id: "s",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
  }) as unknown as SDKMessage;

const resultMessage = { type: "result", subtype: "success", is_error: false, session_id: "s" } as unknown as SDKMessage;

describe("SdkRunner activity line", () => {
  const request: TurnRequest = {
    sessionId: "s", resume: false, cwd: "/work", message: "hi",
    role: { name: "product-owner", model: "opus", kind: "conversation", instructions: "Be a product owner." },
  };
  let onActivity: Mock<(text: string | null) => void>;
  let onMessage: Mock<() => void>;

  const run = async (...messages: SDKMessage[]) => {
    script.messages = [...messages, resultMessage];
    const handlers: TurnHandlers = {
      onTextDelta: () => {}, onTextBlock: () => {}, onActivity, onChecklist: () => {}, onSessionCreated: () => {},
      onMessage, canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
    };
    await new SdkRunner().start(request, handlers).done;
    return onActivity.mock.calls.map((c) => c[0]);
  };

  beforeEach(() => {
    onActivity = vi.fn<(text: string | null) => void>();
    onMessage = vi.fn<() => void>();
  });

  it("ends a tool's line with its result", async () => {
    const calls = await run(toolUse("t1", "Read", { file_path: "/work/a.ts" }), toolResult("t1"));
    // The line, its result's null, and the turn's own null.
    expect(calls).toEqual(["reading a.ts…", null, null]);
  });

  it("keeps the line while parallel calls in one message are open, and clears it on the last result", async () => {
    const calls = await run(
      toolUses(["t1", "Read", { file_path: "/work/a.ts" }], ["t2", "Read", { file_path: "/work/b.ts" }]),
      toolResult("t1"),
      toolResult("t2"),
    );
    expect(calls).toEqual(["reading a.ts…", "reading b.ts…", null, null]);
  });

  it("counts parallel calls across messages", async () => {
    const calls = await run(
      toolUse("t1", "Read", { file_path: "/work/a.ts" }),
      toolUse("t2", "Read", { file_path: "/work/b.ts" }),
      toolResult("t1"),
      toolResult("t2"),
    );
    expect(calls).toEqual(["reading a.ts…", "reading b.ts…", null, null]);
  });

  it("ignores a subagent's calls and results, and still clears at the turn's end", async () => {
    const calls = await run(
      toolUse("sub1", "Read", { file_path: "/work/a.ts" }, "parent"),
      toolResult("sub1", "parent"),
    );
    expect(calls).toEqual([null]);
  });

  // The session feed refetches on it (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, API and live updates).
  it("reports every assistant and user message, the session's and its subagents', but no stream or result", async () => {
    const delta = {
      type: "stream_event", parent_tool_use_id: null, session_id: "s",
      event: { type: "content_block_delta", delta: { type: "text_delta", text: "hi" } },
    } as unknown as SDKMessage;
    await run(
      delta,
      toolUse("t1", "Read", { file_path: "/work/a.ts" }),
      toolResult("t1"),
      toolUse("sub1", "Read", { file_path: "/work/b.ts" }, "t9"),
      toolResult("sub1", "t9"),
    );
    expect(onMessage).toHaveBeenCalledTimes(4);
  });
});

// The turn's tokens (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md, Counting a turn).
describe("SdkRunner token count", () => {
  const request: TurnRequest = {
    sessionId: "s", resume: false, cwd: "/work", message: "hi",
    role: { name: "developer", model: "opus", kind: "work", instructions: "Build it." },
  };
  const opus = { input: 10, cacheWrite: 100, cacheWrite1h: 0, cacheRead: 1000, output: 5 };
  const reply = (id: string, parent: string | null, model: string, text: string) =>
    ({
      type: "assistant", parent_tool_use_id: parent, uuid: `u-${id}`, session_id: "s",
      message: {
        id, model, role: "assistant", content: [{ type: "text", text }],
        usage: { input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 5 },
      },
    }) as unknown as SDKMessage;
  let onTextBlock: Mock<(text: string) => void>;

  const start = (messages: unknown[], { interrupt = false } = {}) => {
    script.messages = messages;
    onTextBlock = vi.fn<(text: string) => void>();
    const handlers: TurnHandlers = {
      onTextDelta: () => {}, onTextBlock, onActivity: () => {}, onChecklist: () => {}, onSessionCreated: () => {},
      onMessage: () => {}, canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
    };
    const turn = new SdkRunner().start(request, handlers);
    if (interrupt) void turn.interrupt();
    return turn.done;
  };

  it("asks the SDK to forward subagents' text, so their usage arrives", async () => {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    await start([resultMessage]);
    const options = (query as unknown as Mock).mock.calls.at(-1)![0].options;
    expect(options.forwardSubagentText).toBe(true);
    expect(options.includePartialMessages).toBe(true);
  });

  it("puts the usage on a successful turn's outcome", async () => {
    const outcome = await start([reply("m1", null, "claude-opus-5-5", "Done."), resultMessage]);
    expect(outcome).toMatchObject({ kind: "ok", usage: { own: { "claude-opus-5-5": opus }, subagents: [] } });
  });

  it("puts the usage on a stopped turn's outcome", async () => {
    const outcome = await start([reply("m1", null, "claude-opus-5-5", "Working…"), resultMessage], { interrupt: true });
    expect(outcome).toMatchObject({ kind: "ok", interrupted: true, usage: { own: { "claude-opus-5-5": opus } } });
  });

  it("puts the usage on a failed turn's outcome, and on one whose stream threw", async () => {
    const failed = { type: "result", subtype: "error_during_execution", errors: ["boom"], session_id: "s" };
    expect(await start([reply("m1", null, "claude-opus-5-5", "…"), failed])).toMatchObject({
      kind: "error", message: "boom", usage: { own: { "claude-opus-5-5": opus } },
    });
    const throwing = {
      get type(): string {
        throw new Error("stream broke");
      },
    };
    expect(await start([reply("m1", null, "claude-opus-5-5", "…"), throwing])).toMatchObject({
      kind: "error", message: "stream broke", usage: { own: { "claude-opus-5-5": opus } },
    });
  });

  it("counts a subagent's text-only message, which never reaches the chat", async () => {
    const outcome = await start([
      reply("m1", null, "claude-opus-5-5", "Starting a subagent."),
      reply("s1", "t1", "claude-sonnet-5-5", "The subagent's findings."),
      resultMessage,
    ]);
    expect(onTextBlock.mock.calls.map((c) => c[0])).toEqual(["Starting a subagent."]);
    expect(outcome).toMatchObject({
      kind: "ok",
      usage: { own: { "claude-opus-5-5": opus }, subagents: [{ id: "t1", label: "Subagent", type: null, models: { "claude-sonnet-5-5": opus } }] },
    });
  });
});

// API failures (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, Recognising the failure).
describe("SdkRunner chat text", () => {
  const request: TurnRequest = {
    sessionId: "s", resume: false, cwd: "/work", message: "hi",
    role: { name: "product-owner", model: "opus", kind: "conversation", instructions: "Be a product owner." },
  };
  const assistant = (content: unknown[], extra: Record<string, unknown> = {}, parent: string | null = null) =>
    ({
      type: "assistant", parent_tool_use_id: parent, uuid: "u", session_id: "s",
      message: { role: "assistant", content }, ...extra,
    }) as unknown as SDKMessage;
  const setStatus = { type: "tool_use", id: "t1", name: "mcp__hive__set_status", input: { status: "ready" } };

  const texts = async (...messages: SDKMessage[]) => {
    script.messages = [...messages, resultMessage];
    const onTextBlock = vi.fn<(text: string) => void>();
    const handlers: TurnHandlers = {
      onTextDelta: () => {}, onTextBlock, onActivity: () => {}, onChecklist: () => {}, onSessionCreated: () => {},
      onMessage: () => {}, canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
    };
    await new SdkRunner().start(request, handlers).done;
    return onTextBlock.mock.calls.map((c) => c[0]);
  };

  it("puts the API's narration summary in the chat as the session's words, and leaves its thinking out", async () => {
    expect(await texts(
      assistant([{ type: "thinking", thinking: "", signature: "a" }]),
      assistant(
        [{ type: "thinking", thinking: "Not cleared yet: nothing in Check touches the data.\n\n", signature: "b" }, setStatus],
        { narration_block_indexes: [0] },
      ),
      assistant([{ type: "thinking", thinking: "The session's own reasoning.", signature: "c" }]),
      assistant([{ type: "text", text: "The brief has one more open point." }]),
    )).toEqual(["Not cleared yet: nothing in Check touches the data.", "The brief has one more open point."]);
  });

  it("leaves out an empty narration block, an index that isn't a thinking block, and a subagent's narration", async () => {
    expect(await texts(
      assistant([{ type: "thinking", thinking: "", signature: "a" }, setStatus], { narration_block_indexes: [0, 1] }),
      assistant([{ type: "thinking", thinking: "The subagent's summary.", signature: "b" }], { narration_block_indexes: [0] }, "t9"),
      assistant([{ type: "thinking", thinking: "Listed by something else.", signature: "c" }], { narration_block_indexes: "0" }),
    )).toEqual([]);
  });
});

describe("SdkRunner command output", () => {
  const request: TurnRequest = {
    sessionId: "s", resume: false, cwd: "/work", message: "/context",
    role: { name: "product-owner", model: "opus", kind: "conversation", instructions: "Be a product owner." },
  };
  const run = async (...messages: unknown[]) => {
    script.messages = [...messages, resultMessage];
    const onTextBlock = vi.fn<(text: string) => void>();
    const handlers: TurnHandlers = {
      onTextDelta: () => {}, onTextBlock, onActivity: () => {}, onChecklist: () => {}, onSessionCreated: () => {},
      onMessage: () => {}, canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
    };
    const outcome = await new SdkRunner().start(request, handlers).done;
    return { texts: onTextBlock.mock.calls.map((c) => c[0]), outcome };
  };
  const output = (content: string) => ({ type: "system", subtype: "local_command_output", content, uuid: "u", session_id: "s" });

  it("puts a command's output in the chat as the session's words, and a blank one nowhere", async () => {
    const { texts, outcome } = await run(output("Context: 12% used"), output("  \n"));
    expect(texts).toEqual(["Context: 12% used"]);
    expect(JSON.stringify(outcome)).not.toMatch(/Context/);
  });

  it("counts no tokens for it", async () => {
    const { outcome } = await run(output("Context: 12% used"));
    const withNone = await run();
    expect(outcome).toEqual(withNone.outcome);
  });

  it("still shows a <synthetic> assistant text that carries no error", async () => {
    const synthetic = {
      type: "assistant", parent_tool_use_id: null, uuid: "u", session_id: "s",
      message: { id: "m", model: "<synthetic>", role: "assistant", content: [{ type: "text", text: "Compacted." }] },
    };
    expect((await run(synthetic)).texts).toEqual(["Compacted."]);
  });
});

describe("SdkRunner API failures", () => {
  const request: TurnRequest = {
    sessionId: "s", resume: false, cwd: "/work", message: "hi",
    role: { name: "reviewer", model: "opus", kind: "work", instructions: "Review it." },
  };
  const LIMIT = "You've hit your 5-hour limit · resets 3:50pm (Europe/Copenhagen)";
  const failed = (error: string, text: string, parent: string | null = null) =>
    ({
      type: "assistant", parent_tool_use_id: parent, uuid: "u-e", session_id: "s", error,
      message: { id: "e1", model: "<synthetic>", role: "assistant", content: [{ type: "text", text }] },
    }) as unknown as SDKMessage;
  const rateLimitEvent = (status: string, rateLimitType: string, resetsAt: number) =>
    ({ type: "rate_limit_event", uuid: "u-r", session_id: "s", rate_limit_info: { status, rateLimitType, resetsAt } }) as unknown as SDKMessage;
  const errorResult = (result: string) =>
    ({ type: "result", subtype: "success", is_error: true, result, session_id: "s" }) as unknown as SDKMessage;
  const throwing = (message: string) => ({
    get type(): string {
      throw new Error(message);
    },
  });
  let onTextBlock: Mock<(text: string) => void>;

  const start = (messages: unknown[]) => {
    script.messages = messages;
    onTextBlock = vi.fn<(text: string) => void>();
    const handlers: TurnHandlers = {
      onTextDelta: () => {}, onTextBlock, onActivity: () => {}, onChecklist: () => {}, onSessionCreated: () => {},
      onMessage: () => {}, canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
    };
    return new SdkRunner().start(request, handlers).done;
  };

  it("keeps the failed message out of the chat, and reads the limit from the last rejected event", async () => {
    const outcome = await start([
      rateLimitEvent("allowed_warning", "five_hour", 1_000),
      rateLimitEvent("rejected", "seven_day", 2_000),
      rateLimitEvent("rejected", "five_hour", Date.UTC(2026, 10, 30, 14, 50) / 1000),
      failed("rate_limit", LIMIT),
      errorResult(LIMIT),
    ]);
    expect(onTextBlock).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      kind: "error",
      message: LIMIT,
      apiError: { kind: "limit", error: "rate_limit", text: LIMIT, limit: { type: "five_hour", resetsAt: "2026-11-30T14:50:00.000Z" } },
    });
  });

  it("ends the turn on the error result at once, and a later throw keeps its cause", async () => {
    const outcome = await start([
      failed("overloaded", "API Error: Overloaded"),
      errorResult("API Error: Overloaded"),
      throwing("Claude Code returned an error result: API Error: Overloaded"),
    ]);
    expect(outcome).toMatchObject({ kind: "error", message: "API Error: Overloaded", apiError: { kind: "passing", error: "overloaded" } });
  });

  it("gives a limit from Claude Code's words when no event came", async () => {
    const outcome = await start([failed("rate_limit", LIMIT), errorResult(LIMIT)]);
    expect(outcome).toMatchObject({ apiError: { kind: "limit", limit: { type: "unknown", resetsAt: null } } });
  });

  it("reads the failed message's own rate-limit details when no event came", async () => {
    const message = {
      ...(failed("rate_limit", LIMIT) as object),
      apiErrorParams: { rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: Date.UTC(2026, 10, 30, 14, 50) / 1000 } },
    };
    const outcome = await start([message, errorResult(LIMIT)]);
    expect(outcome).toMatchObject({ apiError: { kind: "limit", limit: { type: "five_hour", resetsAt: "2026-11-30T14:50:00.000Z" } } });
  });

  it("reads authentication_failed as other, with one line of text", async () => {
    const outcome = await start([failed("authentication_failed", "Not logged in · Please run /login"), errorResult("Not logged in · Please run /login")]);
    expect(outcome).toMatchObject({ kind: "error", message: "Not logged in · Please run /login", apiError: { kind: "other" } });
    expect(onTextBlock).not.toHaveBeenCalled();
  });

  it("keeps the cause when the stream throws without a result", async () => {
    const outcome = await start([failed("server_error", "API Error: Can't reach the API server"), throwing("stream broke")]);
    expect(outcome).toMatchObject({ kind: "error", message: "stream broke", apiError: { kind: "passing", error: "server_error" } });
  });

  it("leaves a subagent's failed message alone, and an ordinary failure has no apiError", async () => {
    const outcome = await start([
      failed("overloaded", "API Error: Overloaded", "t1"),
      { type: "result", subtype: "error_during_execution", is_error: true, errors: ["boom"], session_id: "s" },
    ]);
    expect(outcome).toEqual(expect.objectContaining({ kind: "error", message: "boom" }));
    expect(outcome).not.toHaveProperty("apiError");
  });

  // docs/changelog/2026-12-10-prompt-blocked-by-a-hook.md. Shaped as Claude Code 2.1.332 sent it, for a hook's JSON
  // "block" and for its exit code 2 alike.
  const blockedLine = (reason: string, words: string, structured = true) =>
    ({
      type: "system", subtype: "informational", level: "warning", prevent_continuation: true, uuid: "u-i", session_id: "s",
      content: `UserPromptSubmit operation blocked by hook:\n${words}\n\nOriginal prompt: Fetch with Bearer 3Kxi970Ny0tT363`,
      ...(structured ? { prompt_submit_outcome: { kind: "blocked_by_hook", prompt_kept: false, reason } } : {}),
    }) as unknown as SDKMessage;
  const noTurns = { type: "result", subtype: "success", is_error: false, num_turns: 0, session_id: "s" } as unknown as SDKMessage;

  it("fails a turn whose message a hook blocked, with the hook's reason and none of the message", async () => {
    const outcome = await start([blockedLine("Sonar detected secrets in prompt", "Sonar detected secrets in prompt"), noTurns]);
    expect(outcome).toMatchObject({
      kind: "error",
      message: "A UserPromptSubmit hook blocked the message: Sonar detected secrets in prompt",
      blockedByHook: "Sonar detected secrets in prompt",
    });
    expect(JSON.stringify(outcome)).not.toContain("3Kxi970Ny0tT363");
  });

  it("reads the reason from the line's first words when the outcome field is missing, never the message", async () => {
    const outcome = await start([blockedLine("", "[sonar hook]: Blocked via exit 2\nmore", false), noTurns]);
    expect(outcome).toMatchObject({ kind: "error", blockedByHook: "[sonar hook]: Blocked via exit 2" });
    expect(JSON.stringify(outcome)).not.toContain("3Kxi970Ny0tT363");
  });

  it("keeps a report an earlier result brought, and other informational lines change nothing", async () => {
    const other = { type: "system", subtype: "informational", level: "info", content: "Compacting…", uuid: "u-n", session_id: "s" };
    const reported = { type: "result", subtype: "success", is_error: false, structured_output: { status: "done" }, session_id: "s" };
    expect(await start([other, reported])).toMatchObject({ kind: "ok", report: { status: "done" } });
    expect(await start([reported, blockedLine("No secrets", "No secrets"), noTurns])).toMatchObject({ kind: "ok", report: { status: "done" } });
  });
});

// The tester's own browser (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, The browser).
describe("SdkRunner added MCP servers", () => {
  const browser = { type: "stdio" as const, command: "/usr/local/bin/node", args: ["cli.js", "--headless"] };
  const optionsFor = async (extra: Partial<TurnRequest>) => {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    script.messages = [resultMessage];
    const handlers: TurnHandlers = {
      onTextDelta: () => {}, onTextBlock: () => {}, onActivity: () => {}, onChecklist: () => {}, onSessionCreated: () => {},
      onMessage: () => {}, canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
    };
    await new SdkRunner().start({
      sessionId: "s", resume: false, cwd: "/work", message: "hi",
      role: { name: "tester", model: "sonnet", kind: "work", instructions: "Test it." }, ...extra,
    }, handlers).done;
    return (query as unknown as Mock).mock.calls.at(-1)![0].options;
  };

  it("runs the browser beside the hive's own server, allows all its tools, and keeps the person's servers out", async () => {
    const options = await optionsFor({ mcp: { browser }, strictMcp: true, hiveTools: { setStatus: async () => "ok" } });
    expect(options.strictMcpConfig).toBe(true);
    expect(Object.keys(options.mcpServers)).toEqual(["hive", "browser"]);
    expect(options.mcpServers.browser).toEqual(browser);
    expect(options.allowedTools).toEqual(["mcp__hive__set_status", "mcp__browser"]);
  });

  it("runs the browser alone when the role has no hive tools", async () => {
    const options = await optionsFor({ mcp: { browser }, strictMcp: true });
    expect(options.mcpServers).toEqual({ browser });
    expect(options.allowedTools).toEqual(["mcp__browser"]);
  });

  it("leaves a turn without them as it was", async () => {
    const options = await optionsFor({});
    expect(options.mcpServers).toBeUndefined();
    expect(options.allowedTools).toBeUndefined();
    expect(options.strictMcpConfig).toBeUndefined();
  });

  // A project chat's scratch folder (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md).
  it("passes addDirs as additionalDirectories, and leaves the option out without them", async () => {
    expect((await optionsFor({ addDirs: ["/data/chats/c1"] })).additionalDirectories).toEqual(["/data/chats/c1"]);
    expect(await optionsFor({})).not.toHaveProperty("additionalDirectories");
  });

  // docs/specs/2026-12-30-set-effort-per-role.md, Passing it.
  it("passes the role's effort, lets the request's override it, and passes none when neither sets one", async () => {
    const tester = { name: "tester", model: "sonnet", kind: "work", instructions: "Test it." } as const;
    expect((await optionsFor({ role: { ...tester, effort: "xhigh" } })).effort).toBe("xhigh");
    expect((await optionsFor({ role: { ...tester, effort: "xhigh" }, effort: "high" })).effort).toBe("high");
    expect((await optionsFor({ effort: "low" })).effort).toBe("low");
    expect(await optionsFor({})).not.toHaveProperty("effort");
  });
});

// A project chat's idea tools (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md, The tools).
describe("SdkRunner idea tools", () => {
  const ideaTools = {
    listCards: async () => "", readCard: async () => "", makeIdea: async () => "", makePhases: async () => "", startIdea: async () => "",
    editIdea: async () => "",
  };
  const names = [
    "mcp__hive__list_cards", "mcp__hive__read_card", "mcp__hive__make_idea", "mcp__hive__make_phases",
    "mcp__hive__start_idea", "mcp__hive__edit_idea",
  ];

  it("allows exactly the six idea tools when they're bound, and builds each on the hive's server", async () => {
    const { tool } = await import("@anthropic-ai/claude-agent-sdk");
    (tool as unknown as Mock).mockClear();
    expect(hiveToolNames(ideaTools)).toEqual(names);
    const options = mcpOptions({ hiveTools: ideaTools });
    expect(Object.keys(options.mcpServers!)).toEqual(["hive"]);
    expect(options.allowedTools).toEqual(names);
    expect((tool as unknown as Mock).mock.calls.map((c) => c[0])).toEqual(
      ["list_cards", "read_card", "make_idea", "make_phases", "start_idea", "edit_idea"]);
  });

  // A card session's variant (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md).
  it("builds make_idea and make_phases with the card's description and shape when ideasFor is card, the chat's otherwise", async () => {
    const { tool } = await import("@anthropic-ai/claude-agent-sdk");
    const built = (tools: object) => {
      (tool as unknown as Mock).mockClear();
      mcpOptions({ hiveTools: tools });
      return Object.fromEntries((tool as unknown as Mock).mock.calls.map((c) => [c[0], { description: c[1], keys: Object.keys(c[2]) }]));
    };
    const card = built({ makeIdea: ideaTools.makeIdea, makePhases: ideaTools.makePhases, ideasFor: "card" });
    expect(card.make_idea.keys).toEqual(["title", "text", "waitsForThisCard"]);
    expect(card.make_idea.description).toContain("this card");
    expect(card.make_phases.keys).toEqual(["phases"]);
    expect(card.make_phases.description).toContain("this card stays phase 1");
    const chat = built({ makeIdea: ideaTools.makeIdea, makePhases: ideaTools.makePhases });
    expect(chat.make_idea.keys).toEqual(["title", "text", "waitsFor", "start", "images"]);
    expect(chat.make_phases.keys).toEqual(["phases", "waitsFor", "start"]);
    expect(hiveToolNames({ makeIdea: ideaTools.makeIdea, ideasFor: "card" })).toEqual(["mcp__hive__make_idea"]);
  });

  it("allows only the tools that are bound", () => {
    expect(hiveToolNames({ makeIdea: ideaTools.makeIdea, setStatus: async () => "" }))
      .toEqual(["mcp__hive__set_status", "mcp__hive__make_idea"]);
  });

  it("gives each its activity line", () => {
    expect(names.map((name) => describeTool(name, {}, "/work"))).toEqual([
      "reading the board…", "reading a card…", "making an idea…", "making phases…", "starting an idea…", "changing an idea…",
    ]);
  });
});

// Pasted images (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, To the session).
describe("SdkRunner images", () => {
  const A = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const read = (id: string) => (id === A ? { mediaType: "image/png", bytes: PNG } : null);
  const handlers: TurnHandlers = {
    onTextDelta: () => {}, onTextBlock: () => {}, onActivity: () => {}, onChecklist: () => {}, onSessionCreated: () => {},
    onMessage: () => {}, canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
  };
  const request = (message: string): TurnRequest => ({
    sessionId: "s", resume: false, cwd: "/work", message,
    role: { name: "product-owner", model: "opus", kind: "conversation", instructions: "Be a product owner." },
  });
  const promptOf = async () => {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    const prompt = (query as unknown as Mock).mock.calls.at(-1)![0].prompt as AsyncIterable<{ message: { content: unknown } }>;
    const contents: unknown[] = [];
    for await (const m of prompt) contents.push(m.message.content);
    return contents;
  };

  it("sends a message's markers as image blocks, the first message and one pushed mid-turn alike", async () => {
    script.messages = [resultMessage];
    const turn = new SdkRunner(read).start(request(`Look at this.\n\n[[image:${A}]]`), handlers);
    turn.push(`[[image:${A}]]`);
    await turn.done;
    const image = { type: "image", source: { type: "base64", media_type: "image/png", data: PNG.toString("base64") } };
    expect(await promptOf()).toEqual([[{ type: "text", text: "Look at this." }, image], [image]]);
  });

  it("sends a message with no markers as plain text, and markers as words without a reader", async () => {
    script.messages = [resultMessage];
    await new SdkRunner(read).start(request("Just words"), handlers).done;
    expect(await promptOf()).toEqual(["Just words"]);
    script.messages = [resultMessage];
    await new SdkRunner().start(request(`[[image:${A}]]`), handlers).done;
    expect(await promptOf()).toEqual([`[[image:${A}]]`]);
  });

  it("keeps the report an earlier result brought when a later result, a queued follow-up's, brings none", async () => {
    script.messages = [
      { ...resultMessage, structured_output: { status: "done" }, queued_turn_count: 1 },
      resultMessage,
    ];
    const outcome = await new SdkRunner(read).start(request("hi"), handlers).done;
    expect(outcome).toMatchObject({ kind: "ok", report: { status: "done" } });
  });

  it("takes a later result's own report over an earlier one", async () => {
    script.messages = [
      { ...resultMessage, structured_output: { status: "blocked" }, queued_turn_count: 1 },
      { ...resultMessage, structured_output: { status: "done" } },
    ];
    const outcome = await new SdkRunner(read).start(request("hi"), handlers).done;
    expect(outcome).toMatchObject({ kind: "ok", report: { status: "done" } });
  });
});

// /hive:list and /hive:read (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, What the session gets).
describe("SdkRunner read words", () => {
  const A = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const read = (id: string) => (id === A ? { mediaType: "image/png", bytes: PNG } : null);
  const handlers: TurnHandlers = {
    onTextDelta: () => {}, onTextBlock: () => {}, onActivity: () => {}, onChecklist: () => {}, onSessionCreated: () => {},
    onMessage: () => {}, canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
  };
  const request = (message: string): TurnRequest => ({
    sessionId: "s", resume: false, cwd: "/work", message,
    role: { name: "product-owner", model: "opus", kind: "conversation", instructions: "Be a product owner." },
  });
  const promptOf = async () => {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    const prompt = (query as unknown as Mock).mock.calls.at(-1)![0].prompt as AsyncIterable<{ message: { content: unknown } }>;
    const contents: unknown[] = [];
    for await (const m of prompt) contents.push(m.message.content);
    return contents;
  };

  it("puts the lead line before a first message and a mid-turn push that start with either word", async () => {
    script.messages = [resultMessage];
    const turn = new SdkRunner(read).start(request("/hive:read abc123 what did it settle?"), handlers);
    turn.push("  /Hive:List");
    turn.push("And the margins?");
    await turn.done;
    expect(await promptOf()).toEqual([
      `${READ_WORDS_LEAD}\n\n/hive:read abc123 what did it settle?`,
      `${READ_WORDS_LEAD}\n\n  /Hive:List`,
      "And the margins?",
    ]);
  });

  it("puts it in the leading text block of a message with an image", async () => {
    script.messages = [resultMessage];
    await new SdkRunner(read).start(request(`/hive:read abc123 like this?\n\n[[image:${A}]]`), handlers).done;
    const image = { type: "image", source: { type: "base64", media_type: "image/png", data: PNG.toString("base64") } };
    expect(await promptOf()).toEqual([[{ type: "text", text: `${READ_WORDS_LEAD}\n\n/hive:read abc123 like this?` }, image]]);
  });

  it("leaves words, /hive:readme and commands as they are", async () => {
    script.messages = [resultMessage];
    const turn = new SdkRunner(read).start(request("Read the card please"), handlers);
    turn.push("/hive:readme");
    turn.push("/context");
    turn.push("then /hive:read abc");
    turn.push("Compare with /hive:read abc123");
    await turn.done;
    expect(await promptOf()).toEqual([
      "Read the card please", "/hive:readme", "/context", "then /hive:read abc", "Compare with /hive:read abc123",
    ]);
  });

  it("words the lead line as the spec does", () => {
    expect(READ_WORDS_LEAD).toBe(
      "The person's message starts with /hive:list or /hive:read. These are the hive's words, not a command. /hive:list " +
        "asks you to call list_cards. /hive:read <card> asks you to call read_card on that card: by its id, or, when " +
        "it's named in words, after finding it with list_cards. Do that first, then answer the rest of the message.");
  });
});

describe("SdkRunner stop", () => {
  const request: TurnRequest = {
    sessionId: "s", resume: false, cwd: "/work", message: "hi",
    role: { name: "setup", model: "sonnet", kind: "work", instructions: "Set up." },
  };
  const handlers: TurnHandlers = {
    onTextDelta: () => {}, onTextBlock: () => {}, onActivity: () => {}, onChecklist: () => {}, onSessionCreated: () => {},
    onMessage: () => {}, canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
  };
  const noAnswer = "Stopping session s got no answer: ";
  let log: Mock<(line: string) => void>;
  let release: () => void;
  let started: Promise<void>;
  let rejectStop: (reason: unknown) => void;

  // Holds the generator open until `release`, and the SDK's interrupt until `rejectStop`.
  const hold = () => {
    started = new Promise<void>((resolve) => { script.started = resolve; });
    script.gate = new Promise<void>((resolve) => { release = resolve; });
    script.interrupt = () => new Promise<void>((_, reject) => { rejectStop = reject; });
  };

  beforeEach(() => {
    log = vi.fn<(line: string) => void>();
    script.messages = [resultMessage];
  });
  afterEach(() => {
    script.interrupt = async () => {};
    script.gate = null;
    script.started = () => {};
  });

  it("logs a stop that is rejected after the turn ended by itself, and nothing escapes", async () => {
    hold();
    const turn = new SdkRunner(undefined, log).start(request, handlers);
    await started;
    const stopped = turn.interrupt();
    release();
    expect(await turn.done).toMatchObject({ kind: "ok", interrupted: true });
    rejectStop(new Error("Query closed before response received"));
    await expect(stopped).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(`${noAnswer}Query closed before response received`);
  });

  it("resolves a stop whose session closes before it answers, and the turn reads interrupted", async () => {
    hold();
    const turn = new SdkRunner(undefined, log).start(request, handlers);
    await started;
    const stopped = turn.interrupt();
    rejectStop(new Error("Query closed before response received"));
    await expect(stopped).resolves.toBeUndefined();
    release();
    expect(await turn.done).toMatchObject({ kind: "ok", interrupted: true });
  });

  it("logs a stop asked before the query exists", async () => {
    script.interrupt = async () => { throw new Error("Query closed before response received"); };
    const turn = new SdkRunner(undefined, log).start(request, handlers);
    await expect(turn.interrupt()).resolves.toBeUndefined();
    expect(await turn.done).toMatchObject({ kind: "ok", interrupted: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(`${noAnswer}Query closed before response received`);
  });

  it("logs a rejection that isn't an Error as its text", async () => {
    hold();
    const turn = new SdkRunner(undefined, log).start(request, handlers);
    await started;
    const stopped = turn.interrupt();
    rejectStop("socket closed");
    await stopped;
    release();
    await turn.done;
    expect(log).toHaveBeenCalledWith(`${noAnswer}socket closed`);
  });

  it("logs nothing for a stop the SDK answers", async () => {
    hold();
    script.interrupt = async () => {};
    const turn = new SdkRunner(undefined, log).start(request, handlers);
    await started;
    await turn.interrupt();
    release();
    expect(await turn.done).toMatchObject({ kind: "ok", interrupted: true });
    expect(log).not.toHaveBeenCalled();
  });
});

// Hands-off turns wait for their background work (docs/specs/2026-12-25-hands-off-turns-wait-for-their-backgroun.md).
describe("SdkRunner background work", () => {
  const MIN = 60_000;
  const schema = { type: "object", properties: { status: { type: "string" } } };
  const request = (extra: Partial<TurnRequest> = {}): TurnRequest => ({
    sessionId: "s", resume: false, cwd: "/work", message: "Build it.",
    role: { name: "developer", model: "opus", kind: "work", instructions: "Be a developer." },
    outputFormat: schema,
    ...extra,
  });

  /** A session the test drives: what it emits, what went into its input, and what was stopped or closed. */
  class Session {
    private items: unknown[] = [];
    private waiter: ((r: IteratorResult<unknown>) => void) | null = null;
    private over = false;
    pushed: string[] = [];
    inputEnded = false;
    stopped: string[] = [];
    closed = false;
    /** Whether the process exits once its input ends, as it does with nothing left running. */
    exitsOnInputEnd = true;

    emit(...ms: unknown[]) {
      for (const m of ms) {
        if (this.waiter) {
          const w = this.waiter;
          this.waiter = null;
          w({ value: m, done: false });
        } else this.items.push(m);
      }
    }
    exit() {
      this.over = true;
      if (this.waiter) {
        const w = this.waiter;
        this.waiter = null;
        w({ value: undefined, done: true });
      }
    }
    install() {
      script.live = {
        next: () => {
          if (this.items.length) return Promise.resolve({ value: this.items.shift(), done: false });
          if (this.over) return Promise.resolve({ value: undefined, done: true });
          return new Promise((r) => (this.waiter = r));
        },
        stopTask: async (id) => { this.stopped.push(id); },
        close: () => { this.closed = true; this.exit(); },
        read: (prompt) => {
          void (async () => {
            for await (const m of prompt) {
              const c = m.message.content;
              this.pushed.push(typeof c === "string" ? c : JSON.stringify(c));
            }
            this.inputEnded = true;
            if (this.exitsOnInputEnd) this.exit();
          })();
        },
      };
    }
  }

  const level = (...tasks: Array<[string, string, string?]>) => ({
    type: "system", subtype: "background_tasks_changed", session_id: "s",
    tasks: tasks.map(([task_id, task_type, description]) => ({ task_id, task_type, description: description ?? `task ${task_id}` })),
  });
  const taskStarted = (id: string, description: string, type = "local_bash") =>
    ({ type: "system", subtype: "task_started", session_id: "s", task_id: id, description, task_type: type });
  const notification = (id: string, status = "completed") =>
    ({ type: "system", subtype: "task_notification", session_id: "s", task_id: id, status, output_file: "", summary: "" });
  const init = { type: "system", subtype: "init", session_id: "s" };
  const report = (structured: unknown) =>
    ({ type: "result", subtype: "success", is_error: false, session_id: "s", structured_output: structured, queued_turn_count: 0 });
  const noReport = { type: "result", subtype: "success", is_error: false, session_id: "s", result: "No response requested.", queued_turn_count: 0 };

  let session: Session;
  let activity: Array<string | null>;
  let handlers: TurnHandlers;
  const flush = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
    session = new Session();
    session.install();
    activity = [];
    handlers = {
      onTextDelta: () => {}, onTextBlock: () => {}, onActivity: (t) => activity.push(t), onChecklist: () => {},
      onSessionCreated: () => {}, onMessage: () => {},
      canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
    };
  });
  afterEach(() => {
    script.live = null;
    script.interrupt = async () => {};
    vi.useRealTimers();
  });

  const optionsOf = async () => {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    return (query as unknown as Mock).mock.calls.at(-1)![0].options as { systemPrompt: { append: string } };
  };

  it("appends the rule after the instructions and the extra ones, only for a turn that owes a report", async () => {
    session.emit(report({ status: "done" }));
    await flush();
    const turn = new SdkRunner().start(request({ extraInstructions: "Extra." }), handlers);
    await vi.runAllTimersAsync();
    await turn.done;
    expect((await optionsOf()).systemPrompt.append).toBe(`Be a developer.\n\nExtra.\n\n${BACKGROUND_WORK_RULE}`);

    session = new Session();
    session.install();
    session.emit(noReport);
    const chat = new SdkRunner().start(request({ outputFormat: undefined }), handlers);
    expect(await chat.done).toMatchObject({ kind: "ok" });
    expect((await optionsOf()).systemPrompt.append).toBe("Be a developer.");
    // As today: the input ends at the first result with no queued turns.
    expect(session.inputEnded).toBe(true);
  });

  it("words the rule as the spec does", () => {
    expect(BACKGROUND_WORK_RULE).toBe(
      "The hive waits for background work you start. If you're told to call StructuredOutput while background work whose " +
        "result you still need is running (a command or a subagent), leave it running: don't stop or kill it. Report `blocked`, " +
        "with a reason that starts \"Waiting for background work\", and you'll be woken when it reports; then carry on and " +
        "report again. If all that still runs is a server or watcher, stop it and give your final report. Don't use " +
        "ScheduleWakeup, CronCreate or /loop to wait.");
  });

  it("holds a blocked report while work runs, and ends on the report after the work reports", async () => {
    const turn = new SdkRunner().start(request(), handlers);
    let settled = false;
    void turn.done.then(() => (settled = true));
    session.emit(level(["b1", "local_bash", "baseline timing"]), taskStarted("b1", "baseline timing"));
    session.emit(report({ status: "blocked", reason: "Waiting for background work" }));
    await flush();
    expect(session.inputEnded).toBe(false);
    expect(activity.at(-1)).toBe("Waiting for 1 background task · 0 min");
    await vi.advanceTimersByTimeAsync(12 * MIN);
    expect(activity.at(-1)).toBe("Waiting for 1 background task · 12 min");
    expect(settled).toBe(false);

    session.emit(notification("b1"), level(), init, report({ status: "done" }));
    await flush();
    expect(session.inputEnded).toBe(true);
    expect(await turn.done).toMatchObject({ kind: "ok", report: { status: "done" } });
    expect(session.stopped).toEqual([]);
  });

  it.each([
    ["done", { status: "done" }],
    ["status-less", { summary: "x" }],
    ["the planner's waiting", { status: "waiting" }],
  ])("takes a %s report while work runs as final: stops the work, ends the input, and closes a process that lingers", async (_name, final) => {
    session.exitsOnInputEnd = false;
    const turn = new SdkRunner().start(request(), handlers);
    session.emit(level(["srv", "local_bash"], ["ag", "local_agent"]), report(final));
    await flush();
    expect(session.stopped).toEqual(["srv", "ag"]);
    expect(session.inputEnded).toBe(true);
    // The stopped work's notices wake the session, but the turn's report stands.
    session.emit(notification("srv", "stopped"), init, report({ status: "blocked", reason: "my server was killed" }));
    await vi.advanceTimersByTimeAsync(29_000);
    expect(session.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(session.closed).toBe(true);
    expect(await turn.done).toMatchObject({ kind: "ok", report: final });
  });

  it("returns an error result during a wait after stopping the work and ending the input", async () => {
    const turn = new SdkRunner().start(request(), handlers);
    session.emit(level(["b1", "local_bash"]), report({ status: "blocked" }));
    await flush();
    session.emit(init, { type: "result", subtype: "error_during_execution", is_error: true, session_id: "s", errors: ["API Error: overloaded"] });
    await flush();
    expect(session.stopped).toEqual(["b1"]);
    expect(session.inputEnded).toBe(true);
    expect(await turn.done).toMatchObject({ kind: "error", message: "API Error: overloaded" });
  });

  it("stops during a wait: interrupted, the work stopped, the input ended, closed 10 s later", async () => {
    session.exitsOnInputEnd = false;
    const turn = new SdkRunner().start(request(), handlers);
    session.emit(level(["b1", "local_bash"]), report({ status: "blocked" }));
    await flush();
    await turn.interrupt();
    expect(session.stopped).toEqual(["b1"]);
    expect(session.inputEnded).toBe(true);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(session.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(session.closed).toBe(true);
    expect(await turn.done).toMatchObject({ kind: "ok", interrupted: true });
  });

  it("stops work that goes past the cap with no news, tells the session, and routes on the report after", async () => {
    const turn = new SdkRunner(undefined, undefined, { backgroundWaitMs: 2 * MIN }).start(request(), handlers);
    session.emit(level(["b1", "local_bash", "sleep 3600"]), report({ status: "blocked" }));
    await flush();
    await vi.advanceTimersByTimeAsync(1 * MIN);
    expect(session.stopped).toEqual([]);
    await vi.advanceTimersByTimeAsync(1 * MIN);
    expect(session.stopped).toEqual(["b1"]);
    expect(session.pushed.at(-1)).toBe("Your background work went 2 minutes without news and was stopped:\nsleep 3600\nEnd with your report.");
    session.emit(notification("b1", "stopped"), level(), init, report({ status: "done" }));
    expect(await turn.done).toMatchObject({ kind: "ok", report: { status: "done" } });
  });

  it("starts the no-news clock when the turn first waits, not when the work started in the turn", async () => {
    const turn = new SdkRunner(undefined, undefined, { backgroundWaitMs: 5 * MIN }).start(request(), handlers);
    session.emit(level(["b1", "local_bash", "test run"]));
    await flush();
    // The session keeps working in its first turn for an hour before it's made to report.
    await vi.advanceTimersByTimeAsync(60 * MIN);
    session.emit(report({ status: "blocked" }));
    await flush();
    await vi.advanceTimersByTimeAsync(4 * MIN);
    expect(session.stopped).toEqual([]);
    await vi.advanceTimersByTimeAsync(1 * MIN);
    expect(session.stopped).toEqual(["b1"]);
    session.emit(notification("b1", "stopped"), level(), init, report({ status: "done" }));
    expect(await turn.done).toMatchObject({ kind: "ok", report: { status: "done" } });
  });

  it("leaves the waiting line off while the session works in a turn of its own", async () => {
    const turn = new SdkRunner().start(request(), handlers);
    session.emit(level(["b1", "local_bash"]), report({ status: "blocked" }));
    await flush();
    session.emit(init);
    await flush();
    activity.length = 0;
    await vi.advanceTimersByTimeAsync(3 * MIN);
    expect(activity).toEqual([]);
    session.emit(report({ status: "blocked" }));
    await flush();
    await vi.advanceTimersByTimeAsync(1 * MIN);
    expect(activity.at(-1)).toBe("Waiting for 1 background task · 4 min");
    session.emit(notification("b1"), level(), init, report({ status: "done" }));
    expect(await turn.done).toMatchObject({ kind: "ok", report: { status: "done" } });
  });

  it("tells the session once about a subagent that left with no notification, after the minute's grace", async () => {
    const turn = new SdkRunner(undefined, undefined, { readTail: () => () => null }).start(request(), handlers);
    session.emit(
      level(["ag", "local_agent", "tests"], ["b1", "local_bash"]), taskStarted("ag", "run the tests", "local_agent"),
      report({ status: "blocked" }),
    );
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    session.emit(level(["b1", "local_bash"]));
    await vi.advanceTimersByTimeAsync(30_000); // a check, but not a full minute since it left
    expect(session.pushed).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3 * MIN);
    const notices = session.pushed.filter((p) => p.startsWith("Your background subagent"));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/^Your background subagent “run the tests” stopped at \d\d:\d\d without reporting \(ended with no notification\)\. No result will come from it: check what it left in the worktree and carry on\.$/);
    session.emit(init, report({ status: "done" }));
    expect(await turn.done).toMatchObject({ kind: "ok", report: { status: "done" } });
  });

  it("asks for the report 2 minutes after the work ends with no turn of the session's own", async () => {
    const turn = new SdkRunner().start(request(), handlers);
    session.emit(level(["b1", "local_bash"]), report({ status: "blocked" }));
    await flush();
    session.emit(notification("b1"), level());
    await vi.advanceTimersByTimeAsync(2 * MIN - 1);
    expect(session.pushed).toEqual(["Build it."]);
    await vi.advanceTimersByTimeAsync(1);
    expect(session.pushed.at(-1)).toBe(BACKGROUND_DONE_ASK);
    session.emit(init, report({ status: "done" }));
    expect(await turn.done).toMatchObject({ kind: "ok", report: { status: "done" } });
  });

  it("doesn't ask when the session takes a turn of its own within the 2 minutes", async () => {
    const turn = new SdkRunner().start(request(), handlers);
    session.emit(level(["b1", "local_bash"]), report({ status: "blocked" }));
    await flush();
    session.emit(notification("b1"), level());
    await vi.advanceTimersByTimeAsync(1 * MIN);
    session.emit(init);
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(session.pushed).toEqual(["Build it."]);
    session.emit(report({ status: "done" }));
    expect(await turn.done).toMatchObject({ kind: "ok", report: { status: "done" } });
  });

  it("never ends the turn on a self-started turn that brings no report", async () => {
    const turn = new SdkRunner().start(request(), handlers);
    let settled = false;
    void turn.done.then(() => (settled = true));
    session.emit(level(["ag", "local_agent"]), noReport);
    await flush();
    session.emit(init, noReport);
    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(settled).toBe(false);
    expect(session.inputEnded).toBe(false);
    session.emit(notification("ag"), level(), init, report({ status: "done" }));
    expect(await turn.done).toMatchObject({ kind: "ok", report: { status: "done" } });
  });
});

// Time in tests (docs/specs/2026-12-25-measure-how-much-time-tests-take.md, Timing a turn's test runs).
describe("SdkRunner test clock", () => {
  type Hook = (input: Record<string, unknown>, id: string | undefined, o: { signal: AbortSignal }) => Promise<unknown>;
  const handlers: TurnHandlers = {
    onTextDelta: () => {}, onTextBlock: () => {}, onActivity: () => {}, onChecklist: () => {}, onSessionCreated: () => {},
    onMessage: () => {}, canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
  };
  const request = (extra: Partial<TurnRequest>): TurnRequest => ({
    sessionId: "s", resume: false, cwd: "/work", message: "hi",
    role: { name: "developer", model: "opus", kind: "work", instructions: "Build it." }, ...extra,
  });
  const lastOptions = async () => {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    return (query as unknown as Mock).mock.calls.at(-1)![0].options;
  };
  const hook = (options: { hooks: Record<string, { matcher: string; hooks: Hook[] }[]> }, event: string) => {
    const matchers = options.hooks[event]!;
    expect(matchers).toHaveLength(1);
    expect(matchers[0]!.matcher).toBe("Bash");
    return (input: Record<string, unknown>) => matchers[0]!.hooks[0]!(input, undefined, { signal: new AbortController().signal });
  };
  const notification = (taskId: string) => ({
    type: "system", subtype: "task_notification", task_id: taskId, status: "completed", output_file: "", summary: "",
    session_id: "s", uuid: "n",
  });

  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => {
    vi.useRealTimers();
    script.started = () => {};
    script.gate = null;
  });

  it("adds the three Bash hooks on a card turn, none on a turn without a test command, and they only watch", async () => {
    script.messages = [resultMessage];
    const plain = await new SdkRunner().start(request({}), handlers).done;
    expect((await lastOptions()).hooks).toBeUndefined();
    expect(plain).not.toHaveProperty("testMs");

    const outcome = await new SdkRunner().start(request({ testCommand: null }), handlers).done;
    const options = await lastOptions();
    expect(Object.keys(options.hooks).sort()).toEqual(["PostToolUse", "PostToolUseFailure", "PreToolUse"]);
    for (const event of ["PreToolUse", "PostToolUse", "PostToolUseFailure"]) {
      expect(await hook(options, event)({ tool_use_id: "x", tool_input: { command: "npm test" } })).toEqual({ continue: true });
    }
    expect(await hook(options, "PreToolUse")({})).toEqual({ continue: true });
    expect(outcome).toMatchObject({ kind: "ok", testMs: 0 });
  });

  it("times test calls from the hooks, and a background run to its task's notification", async () => {
    vi.setSystemTime(0);
    script.messages = [notification("t1"), resultMessage];
    let release = () => {};
    script.gate = new Promise<void>((r) => { release = r; });
    script.started = () => {
      void (async () => {
        const options = await lastOptions();
        const pre = hook(options, "PreToolUse");
        const post = hook(options, "PostToolUse");
        const failed = hook(options, "PostToolUseFailure");
        vi.setSystemTime(1000);
        await pre({ tool_use_id: "a", tool_input: { command: "timeout 600 npm test -- one.test.ts" } });
        vi.setSystemTime(4000);
        await failed({ tool_use_id: "a", duration_ms: 2000, error: "exit 1" });
        await pre({ tool_use_id: "b", agent_id: "sub", tool_input: { command: "npm run build" } });
        await post({ tool_use_id: "b", duration_ms: 100, tool_response: {} });
        vi.setSystemTime(5000);
        await pre({ tool_use_id: "c", tool_input: { command: "npm test", run_in_background: true } });
        await post({ tool_use_id: "c", duration_ms: 10, tool_response: { backgroundTaskId: "t1" } });
        vi.setSystemTime(9000);
        release();
      })();
    };
    const outcome = await new SdkRunner().start(request({ testCommand: "npm test" }), handlers).done;
    // [2000, 4000] and [5000, 9000]: the build doesn't count.
    expect(outcome).toMatchObject({ kind: "ok", testMs: 6000 });
  });

  it("keeps a background run open to the turn's end when no notification comes", async () => {
    vi.setSystemTime(0);
    script.messages = [resultMessage];
    let release = () => {};
    script.gate = new Promise<void>((r) => { release = r; });
    script.started = () => {
      void (async () => {
        const options = await lastOptions();
        vi.setSystemTime(1000);
        await hook(options, "PreToolUse")({ tool_use_id: "c", tool_input: { command: "npm test", run_in_background: true } });
        await hook(options, "PostToolUse")({ tool_use_id: "c", tool_response: { backgroundTaskId: "t9" } });
        vi.setSystemTime(3000);
        release();
      })();
    };
    const outcome = await new SdkRunner().start(request({ testCommand: "npm test" }), handlers).done;
    expect(outcome).toMatchObject({ testMs: 2000 });
  });
});
