import { afterEach, describe, expect, it, vi } from "vitest";
import { SdkSpecSummary, SUMMARY_TIMEOUT_MS } from "./specSummary";

// A scripted query(): the tests never call the real Claude API.
const sdk = vi.hoisted(() => ({
  messages: [] as unknown[],
  /** Hold the messages until the call's abort, which throws. */
  hang: false,
}));

vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: vi.fn(({ options }: { options: { abortController: AbortController } }) =>
    (async function* () {
      if (sdk.hang) {
        await new Promise<void>((_, reject) => {
          options.abortController.signal.addEventListener("abort", () => reject(new Error("aborted")));
        });
      }
      for (const m of sdk.messages) yield m;
    })()),
  getSessionMessages: vi.fn(async () => []),
  createSdkMcpServer: vi.fn(),
  tool: vi.fn(),
}));

const result = (extra: object) => ({ type: "result", ...extra });

afterEach(() => {
  sdk.messages = [];
  sdk.hang = false;
  vi.useRealTimers();
});

describe("SdkSpecSummary", () => {
  it("asks Haiku with no tools, hooks, MCP servers or transcript, and returns the result's text", async () => {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    sdk.messages = [result({ subtype: "success", is_error: false, result: "  The gist.  " })];
    expect(await new SdkSpecSummary().summarize("THE WHOLE SPEC")).toBe("The gist.");
    const call = (query as unknown as { mock: { calls: { options: Record<string, unknown>; prompt: AsyncIterable<{ message: { content: string } }> }[][] } })
      .mock.calls.at(-1)![0]!;
    expect(call.options).toMatchObject({
      model: "haiku", tools: [], persistSession: false, strictMcpConfig: true, settings: { disableAllHooks: true },
    });
    const sent: string[] = [];
    for await (const m of call.prompt) sent.push(m.message.content);
    expect(sent[0]).toContain("THE WHOLE SPEC");
    expect(sent[0]).toContain("12,000");
  });

  it("throws on an error result and on empty text", async () => {
    sdk.messages = [result({ subtype: "error_during_execution", is_error: true })];
    await expect(new SdkSpecSummary().summarize("x")).rejects.toThrow("error_during_execution");
    sdk.messages = [result({ subtype: "success", is_error: false, result: "  " })];
    await expect(new SdkSpecSummary().summarize("x")).rejects.toThrow("empty");
  });

  it("aborts and throws when the deadline passes", async () => {
    vi.useFakeTimers();
    sdk.hang = true;
    const pending = new SdkSpecSummary().summarize("x");
    const assertion = expect(pending).rejects.toThrow("90 s");
    await vi.advanceTimersByTimeAsync(SUMMARY_TIMEOUT_MS);
    await assertion;
  });
});
