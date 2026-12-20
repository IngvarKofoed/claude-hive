import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent, UsageInfo } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
vi.mock("../api/events", () => ({
  useHiveEvents: (handler: (event: HiveEvent) => void) => {
    listeners.add(handler);
  },
  useStreamOpen: () => {},
  subscribe: (listener: (event: HiveEvent) => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  onStreamOpen: () => () => {},
}));

import { api } from "../api/client";
import { UsageProvider } from "../components/usage";
import { Usage } from "./Usage";

const windows: UsageInfo["windows"] = [
  { kind: "session", label: "Current session", percent: 41, resetsAt: "2026-11-29T09:59:59.731Z", severity: "normal" },
  { kind: "weekly_all", label: "Current week (all models)", percent: 5, resetsAt: "2026-12-06T01:59:59.731Z", severity: "normal" },
  { kind: "weekly_scoped", label: "Current week (Fable)", percent: 2, resetsAt: "2026-12-06T01:59:59.731Z", severity: "normal" },
];

const tips: UsageInfo["tips"] = {
  kind: "parsed",
  note: "Approximate · sessions on this machine only · shares overlap",
  periods: [
    {
      name: "Last 24h",
      requests: 5496,
      sessions: 148,
      tips: [
        { share: 59, title: "Start fresh when you switch tasks", detail: "run /clear" },
        { share: 23, title: "Check which model subagents use", detail: null },
      ],
      tops: [
        { name: "skills", items: [{ name: "/code-review", share: 3 }] },
        { name: "MCP servers", items: [{ name: "playwright", share: 8 }] },
      ],
    },
    {
      name: "Last 7d",
      requests: 22300,
      sessions: 316,
      tips: [{ share: 75, title: "Run fewer sessions at once", detail: "up to 20 at once" }],
      tops: [],
    },
  ],
};

const base: UsageInfo = {
  status: "ok",
  windows,
  tips,
  readAt: "2026-11-29T09:00:00Z",
  error: null,
  nextReadAt: null,
  limit: null,
  account: null,
  others: [],
};

beforeEach(() => {
  listeners.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T09:41:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function show(info: UsageInfo) {
  vi.spyOn(api, "usage").mockResolvedValue(info);
  const result = render(
    <MemoryRouter initialEntries={["/usage"]}>
      <UsageProvider>
        <Usage />
      </UsageProvider>
    </MemoryRouter>,
  );
  await act(async () => {});
  return result;
}

describe("Usage page", () => {
  it("says the usage is fixed, and not read from Claude Code, while fixedFrom is set", async () => {
    await show({ ...base, fixedFrom: "/tmp/h/fixed-usage.json" });
    expect(screen.getByText("Fixed usage from /tmp/h/fixed-usage.json, not read from Claude Code.")).toBeTruthy();
    expect(screen.queryByText(/Read from Claude Code’s \/usage/)).toBeNull();
  });

  it("keeps the real subtitle when fixedFrom is null or absent", async () => {
    await show({ ...base, fixedFrom: null });
    expect(screen.getByText(/Read from Claude Code’s \/usage, updated 41 min ago/)).toBeTruthy();
    expect(screen.queryByText(/Fixed usage from/)).toBeNull();
  });

  it("lists every window in server order with its percent, bar and reset text", async () => {
    await show(base);
    expect(screen.getByText(/Read from Claude Code’s \/usage, updated 41 min ago/)).toBeTruthy();
    const limits = screen.getByRole("region", { name: "Plan limits" });
    const names = [...limits.querySelectorAll("span")]
      .map((s) => s.textContent)
      .filter((t) => t?.startsWith("Current"));
    expect(names).toEqual(["Current session", "Current week (all models)", "Current week (Fable)"]);
    expect(within(limits).getByText("41% used")).toBeTruthy();
    expect(within(limits).getByText("2% used")).toBeTruthy();
    const bar = within(limits).getByRole("meter", { name: "Current week (Fable)" });
    expect(bar.getAttribute("aria-valuenow")).toBe("2");
    expect(bar.querySelectorAll("rect")[1]!.getAttribute("width")).toBe("2");
    expect(limits.textContent).toContain("Resets ");
    expect(limits.querySelector("[data-stale]")).toBeNull();
  });

  it("shows both periods at once, with tips and top-list chips", async () => {
    await show(base);
    expect(screen.getByText("Approximate · sessions on this machine only · shares overlap")).toBeTruthy();
    const day = screen.getByRole("region", { name: "Last 24h" });
    expect(within(day).getByText("5,496 requests · 148 sessions")).toBeTruthy();
    expect(within(day).getByText("59%")).toBeTruthy();
    expect(within(day).getByText("Start fresh when you switch tasks")).toBeTruthy();
    expect(within(day).getByText("run /clear")).toBeTruthy();
    expect(within(day).getByText("Top skills")).toBeTruthy();
    expect(within(day).getByText("Top MCP servers")).toBeTruthy();
    expect(within(day).getByText("playwright 8%")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Last 7d" })).toBeTruthy();
    expect(screen.queryByTestId("tips-skeleton")).toBeNull();
  });

  it("shows a raw result in a monospace block, and says when Claude Code listed nothing", async () => {
    const { unmount } = await show({ ...base, tips: { kind: "raw", text: "Top skills: ???\n  odd line" } });
    const pre = document.querySelector("pre")!;
    expect(pre.textContent).toBe("Top skills: ???\n  odd line");
    unmount();
    await show({ ...base, tips: { kind: "parsed", note: null, periods: [] } });
    expect(screen.getByText("Claude Code listed nothing.")).toBeTruthy();
  });

  it("shows the spinner and skeletons while reading", async () => {
    await show({ ...base, status: "reading", windows: [], tips: null, readAt: null });
    expect(screen.getByText("Reading usage from Claude Code…")).toBeTruthy();
    expect(screen.getByText(/Gathering tips/)).toBeTruthy();
    expect(screen.getByTestId("tips-skeleton")).toBeTruthy();
  });

  it("says so when there are no plan limits", async () => {
    await show({ ...base, status: "no-limits", windows: [] });
    expect(screen.getByText("No plan limits could be shown.")).toBeTruthy();
  });

  it("on failed shows the alert, and the last windows and tips greyed", async () => {
    const { container } = await show({
      ...base,
      status: "failed",
      error: "claude -p /usage didn't answer within 30 s.",
      nextReadAt: "2026-11-29T09:46:00Z",
    });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("claude -p /usage didn't answer within 30 s.");
    expect(alert.parentElement?.textContent).toBe("claude -p /usage didn't answer within 30 s. Tries again in 5m 00s.");
    expect(screen.getByText(/Last read at \d\d:\d\d, 41 min ago\. These may be out of date\./)).toBeTruthy();
    expect(container.querySelectorAll("[data-stale]").length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText("Start fresh when you switch tasks")).toBeTruthy();
  });

  it("keeps the retry text out of every live region", async () => {
    const { container } = await show({
      ...base, status: "failed", error: "timed out", nextReadAt: "2026-11-29T09:46:00Z",
    });
    const retry = screen.getByText("Tries again in 5m 00s.");
    expect(retry.closest("[role=alert], [aria-live]")).toBeNull();
    expect(container.querySelectorAll("[aria-live]").length).toBe(0);
  });

  it("shows the error sentence alone for a failed read with no next read", async () => {
    await show({ ...base, status: "failed", error: "timed out", nextReadAt: null });
    expect(screen.getByRole("alert").parentElement?.textContent).toBe("timed out.");
  });

  it("on failed with no windows shows just the alert, with no spinner and never No plan limits", async () => {
    await show({
      ...base, status: "failed", windows: [], tips: null, readAt: null,
      error: "Claude Code didn't answer within 30 s", nextReadAt: "2026-11-29T09:41:30Z",
    });
    expect(screen.getByRole("alert").textContent).toBe("Claude Code didn't answer within 30 s.");
    expect(screen.getByRole("alert").parentElement?.textContent).toBe(
      "Claude Code didn't answer within 30 s. Tries again in 30s.",
    );
    expect(screen.queryByText(/out of date/)).toBeNull();
    expect(screen.queryByText(/No plan limits/)).toBeNull();
    expect(screen.queryByText(/Gathering tips/)).toBeNull();
    expect(screen.queryByTestId("tips-skeleton")).toBeNull();
    expect(screen.getByText("No usage has been read since the hive started.")).toBeTruthy();
    expect(screen.getByText("No tips have been read since the hive started.")).toBeTruthy();
  });

  it("re-renders on a usage.updated event", async () => {
    await show(base);
    act(() => {
      listeners.forEach((l) =>
        l({ type: "usage.updated", usage: { ...base, windows: [{ ...windows[0]!, percent: 77 }] } }),
      );
    });
    expect(screen.getByText("77% used")).toBeTruthy();
    expect(screen.queryByText("41% used")).toBeNull();
  });
});

describe("Usage page and header countdowns", () => {
  // Local Date values, so the tests pass in any timezone. Sunday 29 Nov 2026, off the whole second.
  const local = (d: number, h: number, mi: number, s = 0, ms = 0) => new Date(2026, 10, d, h, mi, s, ms);
  const start = local(29, 13, 30, 0, 300);
  // The weekly reset, Tuesday 1 Dec at 13:00: 47½ hours after start.
  const tuesday = new Date(2026, 11, 1, 13, 0);

  function ticking() {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(start);
  }
  const at = (date: Date) => date.toISOString();
  const withResets = (session: Date, week: Date): UsageInfo => ({
    ...base,
    windows: [
      { ...windows[0]!, resetsAt: at(session) },
      { ...windows[1]!, resetsAt: at(week) },
      { ...windows[2]!, resetsAt: at(week) },
    ],
  });
  /** The header meter's countdowns, session then week, without their "· ". */
  const header = () =>
    [...screen.getByRole("link", { name: /^Usage:/ }).querySelectorAll("span")]
      .map((s) => s.textContent ?? "")
      .filter((t) => t.startsWith("· "))
      .map((t) => t.slice(2));
  /** The page's reset lines, in window order. */
  const lines = () =>
    within(screen.getByRole("region", { name: "Plan limits" }))
      .getAllByText(/^Reset/)
      .map((p) => p.textContent ?? "");
  const after = (line: string) => line.split(" · in ")[1];
  const MIN_MS = 60_000;
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it("shows the week 47½ hours out as 1d 23h in both, and the page ends with the header's countdown", async () => {
    ticking();
    await show(withResets(local(29, 15, 0), tuesday));
    expect(lines()[1]).toBe("Resets Tue 1 Dec at 13:00 · in 1d 23h");
    expect(header()).toEqual(["1h 29m", "1d 23h"]);
    expect(lines().map(after)).toEqual(["1h 29m", "1d 23h", "1d 23h"]);
  });

  it("ticks every second together under an hour, never skipping or repeating one", async () => {
    ticking();
    await show(withResets(local(29, 13, 42, 5, 731), tuesday));
    const seen: string[] = [];
    for (let i = 0; i <= 70; i++) {
      if (i > 0) advance(1_000);
      const [inHeader] = header();
      const onPage = after(lines()[0]!);
      expect(onPage, `second ${i}`).toBe(inHeader);
      seen.push(inHeader!);
    }
    expect(seen[0]).toBe("12m 05s");
    expect(seen[70]).toBe("10m 55s");
    const seconds = seen.map((t) => {
      const [, m, s] = /^(\d+)m (\d\d)s$/.exec(t)!;
      return Number(m) * 60 + Number(s);
    });
    seconds.slice(1).forEach((n, i) => expect(n, `${seen[i]} then ${seen[i + 1]}`).toBe(seconds[i]! - 1));
  });

  it("keeps the header with the page when only the Fable week is under an hour", async () => {
    ticking();
    // The session's minute changes 5 s in; only the Fable week, which the header doesn't show, is under an hour.
    await show({
      ...base,
      windows: [
        { ...windows[0]!, resetsAt: at(local(29, 16, 30, 5)) },
        { ...windows[1]!, resetsAt: at(tuesday) },
        { ...windows[2]!, resetsAt: at(local(29, 14, 0)) },
      ],
    });
    const seen: string[] = [];
    for (let i = 0; i <= 40; i++) {
      if (i > 0) advance(1_000);
      const [session, week] = header();
      const [onPageSession, onPageWeek, onPageFable] = lines().map(after);
      expect(onPageSession, `second ${i}`).toBe(session);
      expect(onPageWeek, `second ${i}`).toBe(week);
      expect(onPageFable).toMatch(/^\d+m \d\ds$/);
      seen.push(session!);
    }
    expect(seen.slice(0, 5).every((t) => t === "3h 00m")).toBe(true);
    expect(seen.slice(5).every((t) => t === "2h 59m")).toBe(true);
  });

  it("stays in step with the header after a read fails while live and a later read succeeds", async () => {
    ticking();
    const live = withResets(local(29, 13, 30, 10), tuesday); // the session resets 9.7 s in
    await show(live);
    const send = (usage: UsageInfo) =>
      act(() => {
        listeners.forEach((l) => l({ type: "usage.updated", usage }));
      });
    for (let i = 0; i < 3; i++) advance(1_000);
    // A read fails at an odd moment and keeps the last windows: both clocks keep ticking by the second. Once the
    // session passes, the retry time (13:35) keeps both on second ticks until it passes too.
    send({ ...live, status: "failed", error: "timed out", nextReadAt: at(local(29, 13, 35)) });
    for (let i = 0; i < 12; i++) advance(1_000); // the session passes at 13:30:10, both drop to 30 s ticks
    // A good read with nothing under an hour: the session's minute changes at 13:30:36.
    send(withResets(local(29, 18, 31, 36), tuesday));
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) {
      advance(1_000);
      const [inHeader] = header();
      expect(after(lines()[0]!), `second ${i}`).toBe(inHeader);
      seen.push(inHeader!);
    }
    expect(new Set(seen)).toEqual(new Set(["5h 01m", "5h 00m"]));
  });

  it("counts a reset 20 seconds out down to 1s in both, then now and Resetting now", async () => {
    ticking();
    await show(withResets(local(29, 13, 30, 20, 731), tuesday));
    for (let left = 20; left >= 1; left--) {
      expect(header()[0]).toBe(`${left}s`);
      expect(lines()[0]).toBe(`Resets today at 13:30 · in ${left}s`);
      advance(1_000);
    }
    expect(header()[0]).toBe("now");
    expect(lines()[0]).toBe("Resetting now");
  });

  describe("while a read has failed", () => {
    const send = (usage: UsageInfo) =>
      act(() => {
        listeners.forEach((l) => l({ type: "usage.updated", usage }));
      });
    const pageRetry = () => screen.getByRole("alert").parentElement!.textContent!.replace(/^.*?\. /, "");
    const meterTitle = () => screen.getByRole("link", { name: "Usage unavailable" }).getAttribute("title")!;
    const far = withResets(local(29, 20, 0), tuesday);
    const failed = (usage: UsageInfo, nextReadAt: Date): UsageInfo => ({
      ...usage,
      status: "failed",
      error: "timed out",
      nextReadAt: at(nextReadAt),
    });

    it("counts down every second from a fresh now, with the meter's tooltip saying the same", async () => {
      ticking();
      await show(far);
      advance(30_000);
      advance(10_000); // 10 s after the last 30 s tick: the clock's now is up to 30 s old
      const nextRead = new Date(Date.now() + 30_000);
      send(failed(far, nextRead));
      expect(pageRetry()).toBe("Tries again in 29s.");
      expect(meterTitle()).toBe("Usage unavailable: timed out. Tries again in 29s.");
      for (let left = 28; left >= 1; left--) {
        advance(1_000);
        expect(pageRetry(), `${left}`).toBe(`Tries again in ${left}s.`);
        expect(meterTitle().endsWith(pageRetry()), `${left}`).toBe(true);
      }
    });

    it("changes the reset line's seconds and the retry's seconds in the same advance", async () => {
      ticking();
      const session = withResets(local(29, 13, 42, 0, 731), tuesday);
      await show(session);
      send(failed(session, new Date(Date.now() + 5 * MIN_MS)));
      const secondsOf = (text: string) => {
        const [, m, sec] = /(?:(\d+)m )?(\d+)s/.exec(text)!;
        return Number(m ?? 0) * 60 + Number(sec);
      };
      let lastReset = secondsOf(after(lines()[0]!)!);
      let lastRetry = secondsOf(pageRetry());
      for (let i = 0; i < 20; i++) {
        advance(1_000);
        const reset = secondsOf(after(lines()[0]!)!);
        const retry = secondsOf(pageRetry());
        expect(lastReset - reset, `reset ${i}`).toBe(1);
        expect(lastRetry - retry, `retry ${i}`).toBe(1);
        lastReset = reset;
        lastRetry = retry;
      }
    });

    it("says Trying again… at zero and stays so, starts a new countdown at once, and a good read removes the line", async () => {
      ticking();
      await show(far);
      send(failed(far, new Date(Date.now() + 3_000)));
      for (let i = 0; i < 3; i++) advance(1_000);
      expect(pageRetry()).toBe("Trying again…");
      expect(meterTitle()).toBe("Usage unavailable: timed out. Trying again…");
      advance(40_000);
      expect(pageRetry()).toBe("Trying again…");
      // Another failed read: the new countdown is worked out from now, not from the clock's old tick.
      advance(10_000);
      send(failed(far, new Date(Date.now() + 5 * MIN_MS)));
      expect(pageRetry()).toBe("Tries again in 4m 59s.");
      advance(1_000);
      expect(pageRetry()).toBe("Tries again in 4m 58s.");
      send(far);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByText(/Tries again|Trying again/)).toBeNull();
      expect(document.querySelectorAll("[data-stale]").length).toBe(0);
    });
  });
});

describe("Usage page subscriptions", () => {
  const local = (d: number, h: number, mi: number) => new Date(2026, 10, d, h, mi);
  const win = (label: string, percent: number, resetsAt: Date): UsageInfo["windows"][number] => ({
    kind: "session",
    label,
    percent,
    resetsAt: resetsAt.toISOString(),
    severity: "warning",
  });
  const account = { organization: "FOSS (Corvus)", subscriptionType: "Claude Team", email: "you@example.com" };
  const other = {
    organization: "Acme",
    subscriptionType: "max",
    email: "me@acme.test",
    readAt: local(29, 13, 5).toISOString(),
    windows: [win("Acme session", 64, local(29, 18, 0))],
  };
  const withAccount: UsageInfo = { ...base, account, others: [other], windows: [win("Current session", 41, local(29, 18, 0))], readAt: local(29, 13, 6).toISOString() };

  beforeEach(() => {
    vi.setSystemTime(local(29, 13, 7));
  });

  it("shows the signed-in subscription under Plan limits, with its type capitalised", async () => {
    await show(withAccount);
    const limits = screen.getByRole("region", { name: "Plan limits" });
    expect(within(limits).getByText("FOSS (Corvus)")).toBeTruthy();
    expect(within(limits).getByText("Signed in")).toBeTruthy();
    expect(within(limits).getByText("Claude Team · you@example.com")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Acme" })).getByText("Max · me@acme.test")).toBeTruthy();
  });

  it("shows no Signed in line without an account", async () => {
    await show(base);
    expect(screen.queryByText("Signed in")).toBeNull();
  });

  it("lists each other subscription with its read time, greyed windows and Forget; the panel is absent without any", async () => {
    const { container, unmount } = await show(withAccount);
    const section = screen.getByRole("region", { name: "Acme" });
    expect(within(section).getByText("Read today at 13:05 · 2 min ago")).toBeTruthy();
    expect(within(section).getByText("Acme session")).toBeTruthy();
    expect(within(section).getByText("64% used")).toBeTruthy();
    expect(section.querySelector("[data-stale]")).toBeTruthy();
    expect(within(section).getByRole("button", { name: "Forget" })).toBeTruthy();
    expect(screen.getByText("Last known usage, read while you were signed in to each.")).toBeTruthy();
    // Forget is never offered on the signed-in subscription.
    expect(screen.getAllByRole("button", { name: "Forget" }).length).toBe(1);
    unmount();
    await show({ ...withAccount, others: [] });
    expect(screen.queryByRole("region", { name: "Other subscriptions" })).toBeNull();
    expect(container).toBeTruthy();
  });

  it("while reading shows the spinner with no Signed in line, and already lists the stored subscriptions", async () => {
    await show({ ...base, status: "reading", windows: [], tips: null, readAt: null, account: null, others: [other] });
    expect(screen.getByText("Reading usage from Claude Code…")).toBeTruthy();
    expect(screen.queryByText("Signed in")).toBeNull();
    expect(within(screen.getByRole("region", { name: "Acme" })).getByText("Read today at 13:05 · 2 min ago")).toBeTruthy();
  });

  it("shows a greyed row whose reset passed since its read as reset, and leaves a live row at Resetting now", async () => {
    vi.setSystemTime(local(29, 16, 0));
    const passedOther = { ...other, windows: [win("Acme session", 64, local(29, 15, 50))] };
    const live = { ...withAccount, windows: [win("Current session", 41, local(29, 15, 59))], others: [passedOther] };
    // A live ok row: "Resetting now" needs the reset under a second away.
    vi.setSystemTime(new Date(local(29, 15, 59).getTime() + 500));
    await show(live);
    const section = screen.getByRole("region", { name: "Acme" });
    expect(within(section).queryByText("64% used")).toBeNull();
    expect(within(section).getByText("Reset at 15:50, after this read")).toBeTruthy();
    expect(within(section).getByRole("meter").getAttribute("aria-valuenow")).toBe("0");
    expect(within(section).getByRole("meter").querySelector("svg, rect")).toBeTruthy();
    const limits = screen.getByRole("region", { name: "Plan limits" });
    expect(within(limits).getByText("Resetting now")).toBeTruthy();
    expect(within(limits).getByText("41% used")).toBeTruthy();
  });

  it("flips a greyed row on the second its reset passes", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(local(29, 15, 49));
    vi.setSystemTime(new Date(local(29, 15, 50).getTime() - 3_300));
    const soon = { ...other, windows: [win("Acme session", 64, local(29, 15, 50))] };
    await show({ ...withAccount, others: [soon] });
    const section = screen.getByRole("region", { name: "Acme" });
    expect(within(section).getByText("64% used")).toBeTruthy();
    for (let i = 0; i < 3; i++) act(() => void vi.advanceTimersByTime(1_000));
    // 15:49:59.7: the reset is a third of a second away.
    expect(within(section).getByText("64% used")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1_000));
    expect(within(section).queryByText("64% used")).toBeNull();
    expect(within(section).getByText("Reset at 15:50, after this read")).toBeTruthy();
  });

  it("says no usage was read for this subscription yet on a failed read with an account and no windows", async () => {
    await show({ ...base, status: "failed", error: "offline", windows: [], readAt: null, account, others: [] });
    expect(screen.getByText("No usage has been read for this subscription yet.")).toBeTruthy();
    expect(screen.queryByText("No usage has been read since the hive started.")).toBeNull();
    expect(screen.getByText("FOSS (Corvus)")).toBeTruthy();
  });

  it("applies the reset rule to a failed read's greyed windows", async () => {
    vi.setSystemTime(local(29, 16, 0));
    await show({
      ...withAccount,
      status: "failed",
      error: "offline",
      readAt: local(29, 13, 6).toISOString(),
      windows: [win("Current session", 41, local(29, 15, 50))],
      others: [],
    });
    const limits = screen.getByRole("region", { name: "Plan limits" });
    expect(within(limits).queryByText("41% used")).toBeNull();
    expect(within(limits).getByText("Reset at 15:50, after this read")).toBeTruthy();
  });

  it("calls forgetSubscription once on a double click, and drops the section on a usage.updated without it", async () => {
    let finish: (info: UsageInfo) => void = () => {};
    const forget = vi.spyOn(api, "forgetSubscription").mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await show(withAccount);
    const button = screen.getByRole("button", { name: "Forget" });
    act(() => {
      button.click();
      button.click();
    });
    expect(forget).toHaveBeenCalledTimes(1);
    expect(forget).toHaveBeenCalledWith("Acme");
    act(() => {
      listeners.forEach((l) => l({ type: "usage.updated", usage: { ...withAccount, others: [] } }));
    });
    expect(screen.queryByRole("region", { name: "Acme" })).toBeNull();
    await act(async () => finish({ ...withAccount, others: [] }));
  });
});

describe("Usage page Refresh (docs/specs/2026-12-06-refresh-usage-now.md)", () => {
  const send = (usage: UsageInfo) =>
    act(() => {
      listeners.forEach((l) => l({ type: "usage.updated", usage }));
    });
  const REFRESH_TITLE = "Read Claude Code’s /usage now. The hive also reads it every 5 minutes.";
  const READING_TITLE = "Reading Claude Code’s /usage…";
  const refreshButton = () => screen.getByRole("button", { name: /^(Refresh|Reading…)$/ });
  const failedInfo: UsageInfo = { ...base, status: "failed", error: "timed out", nextReadAt: "2026-11-29T09:46:00Z" };

  it("shows a Refresh button right after the subtitle, with the every 5 minutes tooltip", async () => {
    await show(base);
    const button = screen.getByRole("button", { name: "Refresh" });
    expect(button.getAttribute("title")).toBe(REFRESH_TITLE);
    expect((button as HTMLButtonElement).disabled).toBe(false);
    const subtitle = screen.getByText(/Read from Claude Code’s \/usage/);
    expect(subtitle.nextElementSibling).toBe(button);
  });

  it("sends one request on a double press, greys the button as Reading… until it settles, and gives it back after a rejection too", async () => {
    let finish: (info: UsageInfo) => void = () => {};
    const refresh = vi.spyOn(api, "refreshUsage").mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await show(base);
    const button = screen.getByRole("button", { name: "Refresh" });
    act(() => {
      button.click();
      button.click();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    const reading = refreshButton() as HTMLButtonElement;
    expect(reading.textContent).toBe("Reading…");
    expect(reading.disabled).toBe(true);
    expect(reading.getAttribute("title")).toBe(READING_TITLE);
    await act(async () => finish(base));
    const again = refreshButton() as HTMLButtonElement;
    expect(again.textContent).toBe("Refresh");
    expect(again.disabled).toBe(false);
    expect(again.getAttribute("title")).toBe(REFRESH_TITLE);

    refresh.mockRejectedValue(new Error("network"));
    await act(async () => again.click());
    expect((refreshButton() as HTMLButtonElement).textContent).toBe("Refresh");
    expect((refreshButton() as HTMLButtonElement).disabled).toBe(false);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("never applies the request's answer itself: only usage.updated changes the page and the header meter", async () => {
    let finish: (info: UsageInfo) => void = () => {};
    vi.spyOn(api, "refreshUsage").mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await show(base);
    expect(screen.getByText(/updated 41 min ago/)).toBeTruthy();
    act(() => screen.getByRole("button", { name: "Refresh" }).click());
    const other: UsageInfo = { ...base, windows: windows.map((w) => ({ ...w, percent: 77 })), readAt: "2026-11-29T09:41:00Z" };
    await act(async () => finish(other));
    expect(screen.getByText(/updated 41 min ago/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Usage: session 41% used, week 5% used" })).toBeTruthy();
    send(other);
    expect(screen.getByText(/updated just now/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Usage: session 77% used, week 77% used" })).toBeTruthy();
  });

  it("is greyed as Reading… while the startup read runs, without any press", async () => {
    await show({ ...base, status: "reading", windows: [], tips: null, readAt: null });
    const button = refreshButton() as HTMLButtonElement;
    expect(button.textContent).toBe("Reading…");
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("title")).toBe(READING_TITLE);
  });

  it("stays on a failed read, says Trying again… outside the alert while a press is pending, and an ok read clears the line", async () => {
    let finish: (info: UsageInfo) => void = () => {};
    vi.spyOn(api, "refreshUsage").mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await show(failedInfo);
    const button = screen.getByRole("button", { name: "Refresh" });
    expect(screen.getByText(/Read from Claude Code’s \/usage/).nextElementSibling).toBe(button);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("timed out.");
    expect(alert.parentElement!.textContent).toMatch(/timed out\. Tries again in /);
    act(() => button.click());
    expect(alert.parentElement!.textContent).toBe("timed out. Trying again…");
    expect(alert.textContent).toBe("timed out.");
    expect(within(alert).queryByText("Trying again…")).toBeNull();
    send({ ...base, readAt: "2026-11-29T09:41:00Z" });
    await act(async () => finish(base));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Trying again/)).toBeNull();
    expect(document.querySelector("[data-stale]")).toBeNull();
    expect((refreshButton() as HTMLButtonElement).textContent).toBe("Refresh");
  });

  it("has no Refresh button with fixedFrom set, and the fixed subtitle is unchanged", async () => {
    await show({ ...base, fixedFrom: "/tmp/h/fixed-usage.json" });
    expect(screen.queryByRole("button", { name: /Refresh|Reading…/ })).toBeNull();
    expect(screen.getByText("Fixed usage from /tmp/h/fixed-usage.json, not read from Claude Code.")).toBeTruthy();
  });
});

describe("Suggested subscription", () => {
  const NOW = new Date(2026, 11, 7, 10, 0);
  const at = (d: number, h: number, mi = 0) => new Date(2026, 11, d, h, mi).toISOString();
  const win = (kind: string, percent: number, resetsAt: string | null): UsageInfo["windows"][number] => ({
    kind,
    label: kind === "session" ? "Current session" : "Current week (all models)",
    percent,
    resetsAt,
    severity: "normal",
  });
  const readAt = new Date(2026, 11, 7, 9, 58).toISOString();
  const sub = (organization: string, sessionPercent: number, weekPercent: number, weekReset = at(12, 10), sessionReset = at(7, 14)) => ({
    organization,
    subscriptionType: null,
    email: null,
    readAt,
    windows: [win("session", sessionPercent, sessionReset), win("weekly_all", weekPercent, weekReset)],
  });
  const usageOf = (own: ReturnType<typeof sub>, others: ReturnType<typeof sub>[], extra: Partial<UsageInfo> = {}): UsageInfo => ({
    ...base,
    account: { organization: own.organization, subscriptionType: null, email: null },
    windows: own.windows,
    readAt: own.readAt,
    others,
    ...extra,
  });
  const panel = () => screen.getByRole("region", { name: "Suggested subscription" });

  beforeEach(() => {
    vi.setSystemTime(NOW);
  });

  it("is the first panel, and names one subscription by its headline alone", async () => {
    await show(usageOf(sub("Own", 10, 30, at(12, 2, 59)), [sub("Alpha", 10, 10), sub("Beta", 10, 60)]));
    const first = document.querySelector("main")!.querySelector('[role="region"], section[aria-label]');
    expect(first).toBe(panel());
    // Own: 70 / 4.7 days = 15; Alpha: 90 / 5 = 18 (a stay: only 3 ahead).
    expect(within(panel()).getByText("Stay on Own")).toBeTruthy();
    expect(panel().textContent).toBe("Suggested subscriptionStay on Own");
    expect(panel().textContent).not.toMatch(/% a day|Read /);
  });

  it("runs Suggested subscription, Plan limits, Other subscriptions, tips, with no machine heading", async () => {
    await show(usageOf(sub("Own", 10, 30, at(12, 2, 59)), [sub("Alpha", 10, 10)]));
    const main = document.querySelector("main")!;
    const names = [...main.querySelectorAll('section[aria-label]')]
      .filter((el) => el.parentElement === main)
      .map((el) => el.getAttribute("aria-label"));
    expect(names).toEqual(["Suggested subscription", "Plan limits", "Other subscriptions", "What's contributing to your usage?"]);
    expect(main.querySelectorAll("h2")).toHaveLength(4);
    expect(screen.getByRole("heading", { level: 1, name: "Usage" })).toBeTruthy();
  });

  it("stays at 15 against 18, and switches when the other goes to 21, on usage.updated", async () => {
    // Four days to every week's reset: Own 60 / 4 = 15, Other 72 / 4 = 18, then 84 / 4 = 21.
    const own = sub("Own", 10, 40, at(11, 10));
    await show(usageOf(own, [sub("Other", 10, 28, at(11, 10))]));
    expect(within(panel()).getByText("Stay on Own")).toBeTruthy();
    expect(within(panel()).queryByText(/Next best/)).toBeNull();
    act(() => {
      for (const l of listeners) l({ type: "usage.updated", usage: usageOf(own, [sub("Other", 10, 16, at(11, 10))]) } as HiveEvent);
    });
    expect(within(panel()).getByText("Switch to Other")).toBeTruthy();
    expect(within(panel()).queryByText(/signed in/)).toBeNull();
  });

  it("switches when the signed-in session is 85% used, or the hive holds a limit", async () => {
    const { unmount } = await show(usageOf(sub("Own", 85, 10), [sub("Other", 10, 10)]));
    expect(within(panel()).getByText("Switch to Other")).toBeTruthy();
    expect(within(panel()).queryByText(/session is 85% used/)).toBeNull();
    unmount();
    await show(usageOf(sub("Own", 5, 10), [sub("Other", 10, 10)], { limit: { name: "weekly Opus limit", resetsAt: null, waiting: 1 } }));
    expect(within(panel()).getByText("Switch to Other")).toBeTruthy();
    expect(within(panel()).queryByText(/hit its weekly Opus limit/)).toBeNull();
    expect(screen.queryByText(/Stay on/)).toBeNull();
  });

  it("says none has room when every session is 85% used, naming the first to free up", async () => {
    await show(usageOf(sub("Own", 85, 10, at(12, 10), at(7, 14)), [sub("Early", 85, 10, at(12, 10), at(7, 12, 59)), sub("Late", 85, 10, at(12, 10), at(8, 9))]));
    expect(within(panel()).getByText("No subscription has room right now")).toBeTruthy();
    expect(within(panel()).getByText("Early frees up first, today at 12:59.")).toBeTruthy();
    expect(panel().textContent).not.toMatch(/Read /);
  });

  it("changes on the second a reset passes, with no usage.updated", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date(new Date(2026, 11, 7, 10, 1).getTime() - 3_300));
    const soon = sub("Soon", 85, 10, at(12, 10), at(7, 10, 1));
    await show(usageOf(sub("Own", 85, 10), [soon, sub("Far", 85, 10)]));
    expect(within(panel()).getByText("No subscription has room right now")).toBeTruthy();
    for (let i = 0; i < 3; i++) act(() => void vi.advanceTimersByTime(1_000));
    expect(within(panel()).getByText("No subscription has room right now")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1_000));
    expect(within(panel()).getByText("Switch to Soon")).toBeTruthy();
    expect(panel().textContent).toBe("Suggested subscriptionSwitch to Soon");
  });

  it("is absent while reading, and with fewer than two compared subscriptions", async () => {
    const { unmount } = await show({ ...usageOf(sub("Own", 10, 10), [sub("Other", 10, 10)]), status: "reading" });
    expect(screen.queryByRole("region", { name: "Suggested subscription" })).toBeNull();
    unmount();
    await show(usageOf(sub("Own", 10, 10), []));
    expect(screen.queryByRole("region", { name: "Suggested subscription" })).toBeNull();
  });
});
