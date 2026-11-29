import type { SDKUsageReport } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { classify, NO_PLAN_USAGE, windowLabel, type UsageRead } from "./classify";
import fixture from "./fixtures/usage.json";

const report = fixture.usage_report as SDKUsageReport;
const done = (r: SDKUsageReport | null, text = fixture.text, resultSubtype: string | null = "success"): UsageRead => ({
  kind: "done",
  resultSubtype,
  report: r,
  text,
});
const withLimits = (limits: unknown): SDKUsageReport =>
  ({ ...report, rate_limits: { ...report.rate_limits!, limits } }) as SDKUsageReport;

describe("classify (docs/specs/2026-11-29-usage-status.md, the status table)", () => {
  it("is ok with every row of a real read, in the server's order, kind and severity verbatim", () => {
    const v = classify(done(report), false);
    expect(v.status).toBe("ok");
    expect(v.error).toBeNull();
    expect(v.windows).toEqual([
      { kind: "session", label: "Current session", percent: 41, resetsAt: "2026-11-29T09:59:59.731Z", severity: "normal" },
      { kind: "weekly_all", label: "Current week (all models)", percent: 5, resetsAt: "2026-12-06T01:59:59.731Z", severity: "normal" },
      { kind: "weekly_scoped", label: "Current week (Fable)", percent: 2, resetsAt: "2026-12-06T01:59:59.731Z", severity: "normal" },
    ]);
    expect(v.tips?.kind).toBe("parsed");
    expect(v.tips?.kind === "parsed" && v.tips.periods.length).toBe(2);
    // Same after an earlier ok.
    expect(classify(done(report), true).status).toBe("ok");
  });

  it("keeps a reset time it can't read as it was sent", () => {
    const v = classify(
      done(withLimits([{ kind: "session", group: "session", percent: 1, resets_at: "soon", scope: null, severity: "normal", is_active: true }])),
      false,
    );
    expect(v.windows[0]!.resetsAt).toBe("soon");
  });

  it("passes an unknown severity and kind through, and never grades a percentage", () => {
    const v = classify(
      done(
        withLimits([
          { kind: "weekly_opus", group: "weekly", percent: 97, resets_at: null, scope: null, severity: "normal", is_active: false },
          { kind: "session", group: "session", percent: 3, resets_at: null, scope: null, severity: "brand-new", is_active: true },
        ]),
      ),
      false,
    );
    expect(v.windows).toEqual([
      { kind: "weekly_opus", label: "Weekly opus", percent: 97, resetsAt: null, severity: "normal" },
      { kind: "session", label: "Current session", percent: 3, resetsAt: null, severity: "brand-new" },
    ]);
  });

  it("is failed with the error for an error read, a timeout, or a result that isn't success", () => {
    expect(classify({ kind: "error", message: "spawn failed" }, false)).toEqual({
      status: "failed",
      windows: [],
      tips: null,
      error: "spawn failed",
    });
    expect(classify({ kind: "error", message: "Claude Code didn't answer within 30 s" }, true).error).toBe(
      "Claude Code didn't answer within 30 s",
    );
    const v = classify(done(report, fixture.text, "error_during_execution"), false);
    expect(v.status).toBe("failed");
    expect(v.error).toContain("error_during_execution");
    expect(v.windows).toEqual([]);
    expect(classify(done(null, "", null), false).status).toBe("failed");
  });

  it("is failed when limits is null while rate_limits is there, before or after an ok", () => {
    for (const hadOk of [false, true]) {
      const v = classify(done(withLimits(null)), hadOk);
      expect(v.status).toBe("failed");
      expect(v.error).toBeTruthy();
    }
  });

  it("is no-limits for no usage_report, rate_limits null or empty limits, before any ok read", () => {
    const cases = [done(null, "You are using an API key"), done({ ...report, rate_limits: null }), done(withLimits([]))];
    for (const read of cases) {
      const v = classify(read, false);
      expect(v.status).toBe("no-limits");
      expect(v.windows).toEqual([]);
      expect(v.error).toBeNull();
      expect(v.tips).not.toBeNull();
    }
    expect(classify(done(null, "no tips here"), false).tips).toEqual({ kind: "parsed", note: null, periods: [] });
  });

  it("is failed, never no-limits, for the same reads after an ok one", () => {
    const cases = [done(null, ""), done({ ...report, rate_limits: null }), done(withLimits([]))];
    for (const read of cases) {
      expect(classify(read, true)).toEqual({ status: "failed", windows: [], tips: null, error: NO_PLAN_USAGE });
    }
  });
});

describe("windowLabel", () => {
  it("names the session, the all-models week, and a scoped week by model or surface", () => {
    expect(windowLabel({ kind: "session", scope: null })).toBe("Current session");
    expect(windowLabel({ kind: "weekly_all", scope: null })).toBe("Current week (all models)");
    expect(windowLabel({ kind: "weekly_scoped", scope: { model: { display_name: "Fable" }, surface: null } })).toBe(
      "Current week (Fable)",
    );
    expect(windowLabel({ kind: "weekly_scoped", scope: { model: null, surface: { display_name: "Claude Code" } } })).toBe(
      "Current week (Claude Code)",
    );
  });

  it("falls back to the kind in words for a scoped row with nothing to name, and for an unknown kind", () => {
    expect(windowLabel({ kind: "weekly_scoped", scope: null })).toBe("Weekly scoped");
    expect(windowLabel({ kind: "weekly_scoped", scope: { model: null, surface: null } })).toBe("Weekly scoped");
    expect(windowLabel({ kind: "weekly_scoped", scope: {} })).toBe("Weekly scoped");
    expect(windowLabel({ kind: "weekly_opus", scope: null })).toBe("Weekly opus");
    expect(windowLabel({ kind: "monthly", scope: undefined })).toBe("Monthly");
  });
});
