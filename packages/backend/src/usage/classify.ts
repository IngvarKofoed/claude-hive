// What a `/usage` read means (docs/specs/2026-11-29-usage-status.md, Reading `/usage`): the status, the windows as the
// server sent them, and the tips. Windows are classified on `kind`, never on a label, and the server's severity is
// passed through: the hive never grades a percentage itself.
import type { SDKUsageReport } from "@anthropic-ai/claude-agent-sdk";
import type { UsageAccount, UsageStatus, UsageTips, UsageWindow } from "@hive/shared";
import { parseTips } from "./tips";

/**
 * Who the SDK's accountInfo() said is signed in, on the same query (docs/specs/2026-12-06-last-known-usage-per-subscription.md,
 * Reading the account): a `UsageAccount` when it answered with an organization, `"none"` when it answered without one
 * (after `/logout`, an API key, a third-party provider), and null, or missing, when it rejected or didn't answer in time.
 */
export type ReadAccount = UsageAccount | "none" | null;

/** What a read of `/usage` brought back, before it's judged. classify() ignores `account`; the service files the read under it. */
export type UsageRead =
  /** The read itself failed: an error, or no answer in time. */
  | { kind: "error"; message: string; account?: ReadAccount }
  /** The query ended: its result's subtype (null without a result), the usage_report, and the message's text. */
  | { kind: "done"; resultSubtype: string | null; report: SDKUsageReport | null; text: string; account?: ReadAccount };

export interface UsageVerdict {
  status: Exclude<UsageStatus, "reading">;
  /** The read's windows when `ok`; empty otherwise. */
  windows: UsageWindow[];
  /** The read's tips, for any status but `failed`. */
  tips: UsageTips | null;
  /** What went wrong, when `failed`. */
  error: string | null;
}

type LimitRow = NonNullable<NonNullable<SDKUsageReport["rate_limits"]>["limits"]>[number];

export const NO_PLAN_USAGE = "Claude Code returned no plan usage";

/** The server's timestamp (microseconds, "+00:00") as a plain ISO time every browser parses; kept as sent if unreadable. */
function isoTime(at: string | null): string | null {
  if (!at) return null;
  const t = Date.parse(at);
  return Number.isNaN(t) ? at : new Date(t).toISOString();
}

/** The one place a window's label is made. */
export function windowLabel(row: Pick<LimitRow, "kind" | "scope">): string {
  if (row.kind === "session") return "Current session";
  if (row.kind === "weekly_all") return "Current week (all models)";
  if (row.kind === "weekly_scoped") {
    const name = row.scope?.model?.display_name || row.scope?.surface?.display_name;
    if (name) return `Current week (${name})`;
  }
  // An unknown kind, or a scoped row with nothing to name: the kind in words.
  const words = row.kind.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Judge a read. `hadOk` is whether any read since the hive started was `ok`: after one, a read without rows failed. */
export function classify(read: UsageRead, hadOk: boolean): UsageVerdict {
  const failed = (error: string): UsageVerdict => ({ status: "failed", windows: [], tips: null, error });
  if (read.kind === "error") return failed(read.message);
  if (read.resultSubtype !== "success") {
    return failed(
      read.resultSubtype ? `Claude Code's /usage ended with ${read.resultSubtype}` : "Claude Code's /usage ended without a result",
    );
  }
  const rateLimits = read.report?.rate_limits ?? null;
  // The SDK: limits is null while Claude Code's own usage fetch fails.
  if (rateLimits && rateLimits.limits === null) return failed("Claude Code couldn't fetch the plan usage");
  const limits = rateLimits?.limits ?? [];
  if (limits.length === 0) {
    // A plan doesn't vanish mid-run: after an ok read, this is a fetch that failed.
    if (hadOk) return failed(NO_PLAN_USAGE);
    return { status: "no-limits", windows: [], tips: parseTips(read.text), error: null };
  }
  return {
    status: "ok",
    windows: limits.map((row) => ({
      kind: row.kind,
      label: windowLabel(row),
      percent: row.percent,
      resetsAt: isoTime(row.resets_at),
      severity: row.severity,
    })),
    tips: parseTips(read.text),
    error: null,
  };
}
