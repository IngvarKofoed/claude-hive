import { describe, expect, it } from "vitest";
import { classifyApiError } from "./apiError";

const LIMIT = "You've hit your 5-hour limit · resets 3:50pm (Europe/Copenhagen)";
// 2026-11-30T14:50:00Z
const RESET = Date.UTC(2026, 10, 30, 14, 50) / 1000;

describe("classifyApiError", () => {
  it("reads a plan limit from rate_limit and a rejected rate-limit event, with its type and reset", () => {
    expect(classifyApiError({ error: "rate_limit", text: LIMIT, rateLimit: { rateLimitType: "five_hour", resetsAt: RESET } }))
      .toEqual({
        kind: "limit", error: "rate_limit", text: LIMIT, limit: { type: "five_hour", resetsAt: "2026-11-30T14:50:00.000Z" },
      });
    expect(classifyApiError({ error: "rate_limit", text: "", rateLimit: { rateLimitType: "seven_day_sonnet" } }).limit)
      .toEqual({ type: "seven_day_sonnet", resetsAt: null });
  });

  it("falls back on Claude Code's words when no event came, with the limit's type and reset unknown", () => {
    expect(classifyApiError({ error: "rate_limit", text: LIMIT, rateLimit: null })).toEqual({
      kind: "limit", error: "rate_limit", text: LIMIT, limit: { type: "unknown", resetsAt: null },
    });
    expect(classifyApiError({ error: "unknown", text: LIMIT, rateLimit: null }).kind).toBe("limit");
  });

  it("reads overloaded, server errors and a rate limit that isn't the plan's as passing", () => {
    expect(classifyApiError({ error: "overloaded", text: "Overloaded", rateLimit: null }).kind).toBe("passing");
    expect(classifyApiError({ error: "server_error", text: "API Error: Can't reach the API server", rateLimit: null }).kind)
      .toBe("passing");
    expect(classifyApiError({ error: "rate_limit", text: "API Error: Rate limited", rateLimit: null })).toEqual({
      kind: "passing", error: "rate_limit", text: "API Error: Rate limited",
    });
  });

  it("reads everything else as other", () => {
    for (const error of ["authentication_failed", "billing_error", "invalid_request", "unknown"] as const) {
      expect(classifyApiError({ error, text: "Not logged in · Please run /login", rateLimit: null }).kind).toBe("other");
    }
  });
});
