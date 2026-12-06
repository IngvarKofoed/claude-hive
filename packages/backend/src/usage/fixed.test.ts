import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIXED_USAGE_POLL_MS, FixedUsage, readFixedUsage } from "./fixed";

describe("fixed usage file (docs/specs/2026-12-06-usage-on-the-phone.md)", () => {
  let dir: string;
  let path: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "fixed-usage-"));
    path = join(dir, "fixed-usage.json");
  });
  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  it("fills missing fields with the reading defaults, keeps limit and others, and sets fixedFrom", () => {
    const limit = { name: "5-hour limit", resetsAt: null, waiting: 2 };
    const others = [{ organization: "Org", subscriptionType: null, email: null, windows: [], readAt: "2026-12-06T00:00:00Z" }];
    writeFileSync(path, JSON.stringify({ status: "ok", limit, others }));
    expect(readFixedUsage(path)).toEqual({
      status: "ok", account: null, windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit, others, fixedFrom: path,
    });
    writeFileSync(path, "{}");
    expect(readFixedUsage(path)).toEqual({
      status: "reading", account: null, windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit: null, others: [], fixedFrom: path,
    });
  });

  it("gives a failed read naming the file for unreadable JSON, a missing file and a wrong shape", () => {
    writeFileSync(path, "{nope");
    for (const info of [readFixedUsage(path), readFixedUsage(join(dir, "gone.json"))]) {
      expect(info.status).toBe("failed");
      expect(info.error).toContain("Couldn't read ");
      expect(info.windows).toEqual([]);
    }
    expect(readFixedUsage(path).error).toContain(path);
    expect(readFixedUsage(join(dir, "gone.json")).error).toContain("gone.json");
    writeFileSync(path, JSON.stringify({ windows: "no" }));
    const wrong = readFixedUsage(path);
    expect(wrong.status).toBe("failed");
    expect(wrong.error).toContain(path);
    expect(wrong.fixedFrom).toBe(path);
    writeFileSync(path, "[]");
    expect(readFixedUsage(path).status).toBe("failed");
    writeFileSync(path, JSON.stringify({ status: "bogus" }));
    expect(readFixedUsage(path).status).toBe("failed");
  });

  it("polls: onChange within 2 s of a text change, not when unchanged, and not after stop()", () => {
    vi.useFakeTimers();
    writeFileSync(path, JSON.stringify({ status: "ok" }));
    const fixed = new FixedUsage(path);
    expect(fixed.current().status).toBe("ok");
    const seen: string[] = [];
    fixed.start((info) => seen.push(info.status));
    vi.advanceTimersByTime(FIXED_USAGE_POLL_MS * 3);
    expect(seen).toEqual([]);
    writeFileSync(path, JSON.stringify({ status: "no-limits" }));
    vi.advanceTimersByTime(FIXED_USAGE_POLL_MS);
    expect(seen).toEqual(["no-limits"]);
    expect(fixed.current().status).toBe("no-limits");
    vi.advanceTimersByTime(FIXED_USAGE_POLL_MS * 2);
    expect(seen).toEqual(["no-limits"]);
    rmSync(path);
    vi.advanceTimersByTime(FIXED_USAGE_POLL_MS);
    expect(seen).toEqual(["no-limits", "failed"]);
    fixed.stop();
    writeFileSync(path, JSON.stringify({ status: "ok" }));
    vi.advanceTimersByTime(FIXED_USAGE_POLL_MS * 5);
    expect(seen).toHaveLength(2);
  });
});
