// Reading `/usage` as a one-off Agent SDK query (docs/specs/2026-11-29-usage-status.md, Reading `/usage`). It extends
// the trust probe's pattern (sessions/trustProbe.ts). `/usage` is a local command: no model is called, it costs
// nothing, and the options were checked against the SDK's own type definitions (0.3.332).
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { SDKMessage, SDKUsageReport } from "@anthropic-ai/claude-agent-sdk";
import { tmpdir } from "node:os";
import { InputQueue, SETTING_SOURCES } from "../sessions/sdkRunner";
import type { UsageRead } from "./classify";

/** Where reads come from. Tests replace it with a fake, as they replace the session runner. */
export interface UsageSource {
  read(): Promise<UsageRead>;
}

export const USAGE_TIMEOUT_MS = 30_000;
export const USAGE_TIMEOUT_MESSAGE = "Claude Code didn't answer within 30 s";

/**
 * Keep what a `/usage` query says: the usage_report on its (synthetic) assistant message, that message's text, and the
 * result's subtype. `onResult` runs when the result arrives, so the caller can end the input and let the process exit.
 */
export async function collectUsageRead(messages: AsyncIterable<SDKMessage>, onResult?: () => void): Promise<UsageRead> {
  let report: SDKUsageReport | null = null;
  const text: string[] = [];
  let resultSubtype: string | null = null;
  for await (const m of messages) {
    if (m.type === "assistant" && m.parent_tool_use_id === null) {
      if (m.usage_report && !report) report = m.usage_report;
      for (const block of m.message.content) if (block.type === "text") text.push(block.text);
    } else if (m.type === "result") {
      resultSubtype = m.subtype;
      onResult?.();
    }
  }
  return { kind: "done", resultSubtype, report, text: text.join("\n") };
}

export class SdkUsageSource implements UsageSource {
  constructor(private readonly timeoutMs = USAGE_TIMEOUT_MS) {}

  async read(): Promise<UsageRead> {
    const input = new InputQueue();
    input.push("/usage");
    const abortController = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, this.timeoutMs);
    try {
      const q = query({
        prompt: input,
        options: {
          // The OS temp folder, so no project's settings or CLAUDE.md load; the user's settings give the login.
          cwd: tmpdir(),
          settingSources: [...SETTING_SOURCES],
          // None of the user's hooks, or their plugins' hooks, run on a read every few minutes.
          settings: { disableAllHooks: true },
          // No MCP server starts, no tool is offered, and no transcript is written.
          strictMcpConfig: true,
          tools: [],
          persistSession: false,
          abortController,
        },
      });
      const read = await collectUsageRead(q, () => input.end());
      return timedOut ? { kind: "error", message: USAGE_TIMEOUT_MESSAGE } : read;
    } catch (err) {
      if (timedOut) return { kind: "error", message: USAGE_TIMEOUT_MESSAGE };
      return { kind: "error", message: err instanceof Error ? err.message : String(err) };
    } finally {
      clearTimeout(timer);
      input.end();
    }
  }
}
