// Reading `/usage` as a one-off Agent SDK query (docs/specs/2026-11-29-usage-status.md, Reading `/usage`). It extends
// the trust probe's pattern (sessions/trustProbe.ts). `/usage` is a local command: no model is called, it costs
// nothing, and the options were checked against the SDK's own type definitions (0.3.332). The same query's
// accountInfo() names who is signed in, so the read can be filed under its subscription
// (docs/specs/2026-12-06-last-known-usage-per-subscription.md, Reading the account).
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { AccountInfo, Query, SDKMessage, SDKUsageReport } from "@anthropic-ai/claude-agent-sdk";
import type { UsageAccount } from "@hive/shared";
import { tmpdir } from "node:os";
import { InputQueue, SETTING_SOURCES } from "../sessions/sdkRunner";
import type { ReadAccount, UsageRead } from "./classify";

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

/**
 * The subscription accountInfo() names: its organization, trimmed, is the key, and an empty or absent one means there
 * is none (after `/logout`, an API key, a third-party provider). The type and email ride along, trimmed, empty as null.
 */
export function toAccount(info: AccountInfo): UsageAccount | "none" {
  const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
  const organization = text(info?.organization);
  if (!organization) return "none";
  return { organization, subscriptionType: text(info.subscriptionType), email: text(info.email) };
}

/** Ask the query who is signed in, with the rejection handled at the call: a failure is null, never an unhandled rejection. */
function askAccount(q: Query): Promise<ReadAccount> {
  try {
    return q.accountInfo().then(toAccount, () => null);
  } catch {
    return Promise.resolve(null);
  }
}

export class SdkUsageSource implements UsageSource {
  constructor(private readonly timeoutMs = USAGE_TIMEOUT_MS) {}

  async read(): Promise<UsageRead> {
    const input = new InputQueue();
    input.push("/usage");
    const abortController = new AbortController();
    let timedOut = false;
    // The read's own deadline also ends the wait for accountInfo(): one that never settles, say because the process
    // exited after input.end(), counts as null, and read() still returns, so the service's next read can run.
    let reachDeadline!: () => void;
    const deadline = new Promise<null>((resolve) => (reachDeadline = () => resolve(null)));
    const timer = setTimeout(() => {
      timedOut = true;
      reachDeadline();
      abortController.abort();
    }, this.timeoutMs);
    let account: Promise<ReadAccount> = Promise.resolve(null);
    // The read's verdict is settled before the account is awaited, so a deadline that passes meanwhile never turns a
    // finished read into the timeout error.
    const withAccount = async (read: UsageRead): Promise<UsageRead> => ({ ...read, account: await Promise.race([account, deadline]) });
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
      account = askAccount(q);
      const read = await collectUsageRead(q, () => input.end());
      return await withAccount(timedOut ? { kind: "error", message: USAGE_TIMEOUT_MESSAGE } : read);
    } catch (err) {
      // An error read still names who is signed in, when the call answered: accountInfo() reads Claude Code's own sign-in.
      if (timedOut) return await withAccount({ kind: "error", message: USAGE_TIMEOUT_MESSAGE });
      return await withAccount({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      clearTimeout(timer);
      input.end();
    }
  }
}
