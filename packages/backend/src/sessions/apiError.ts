// What kind of API failure ended a turn (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, Recognising
// the failure): read from the Agent SDK's own fields, the assistant message's `error` and a rejected `rate_limit_event`.
// Claude Code's text is read in one place only, as the last fallback for a limit.
import type { SDKAssistantMessageError, SDKRateLimitInfo } from "@anthropic-ai/claude-agent-sdk";

/**
 * An API failure on a turn's outcome. `limit`: the plan's usage limit, with its type (Claude Code's `rateLimitType`, or
 * "unknown") and when it resets (ISO, null when unknown). `passing`: overloaded, unreachable or a rate limit that isn't
 * the plan's, worth trying again. `other`: anything else, which fails as any error does.
 */
export interface ApiError {
  kind: "limit" | "passing" | "other";
  error: SDKAssistantMessageError;
  /** Claude Code's own words for it, as the failed message or the result carried them. */
  text: string;
  limit?: { type: string; resetsAt: string | null };
}

/** Claude Code's words for a plan limit: "You've hit your 5-hour limit · resets 3:50pm (Europe/Copenhagen)". */
const LIMIT_TEXT = /^\s*You['’]ve hit your/;

/**
 * The failure's kind, from the message's `error`, the last rejected `rate_limit_event` of the turn (or null), and its
 * text, read only when no event came.
 */
export function classifyApiError(input: {
  error: SDKAssistantMessageError;
  text: string;
  rateLimit: Pick<SDKRateLimitInfo, "rateLimitType" | "resetsAt"> | null;
}): ApiError {
  const { error, text, rateLimit } = input;
  if (error === "rate_limit" && rateLimit) {
    return { kind: "limit", error, text, limit: { type: rateLimit.rateLimitType ?? "unknown", resetsAt: isoFromEpoch(rateLimit.resetsAt) } };
  }
  if (LIMIT_TEXT.test(text)) return { kind: "limit", error, text, limit: { type: "unknown", resetsAt: null } };
  if (error === "overloaded" || error === "server_error" || error === "rate_limit") return { kind: "passing", error, text };
  return { kind: "other", error, text };
}

/** Epoch seconds as ISO time; null for a missing or unreadable one. */
function isoFromEpoch(seconds: number | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000).toISOString();
}
