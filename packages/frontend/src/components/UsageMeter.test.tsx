import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetWords, type UsageInfo, type UsageWindow } from "@hive/shared";

let current: UsageInfo;
vi.mock("./usage", () => ({ useUsage: () => current }));

import css from "./UsageMeter.module.css?raw";
import { api } from "../api/client";
import { UsageBar } from "./UsageBar";
import { UsageMeter } from "./UsageMeter";

const session: UsageWindow = {
  kind: "session",
  label: "Current session",
  percent: 16,
  resetsAt: "2026-11-29T11:00:00Z",
  severity: "warning",
};
const week: UsageWindow = {
  kind: "weekly_all",
  label: "Current week (all models)",
  percent: 2,
  resetsAt: "2026-12-06T02:00:00Z",
  severity: "normal",
};
const scoped: UsageWindow = { ...week, kind: "weekly_scoped", label: "Current week (Fable)", percent: 1 };

const base: UsageInfo = { status: "ok", windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit: null, account: null, others: [] };

function show(over: Partial<UsageInfo>) {
  current = { ...base, ...over };
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <UsageMeter />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T10:30:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("UsageMeter", () => {
  it("shows session and week with severity per window, as a link to /usage", () => {
    const { container } = show({ windows: [session, scoped, week], readAt: "2026-11-29T10:28:00Z" });
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/usage");
    expect(link.getAttribute("aria-label")).toBe("Usage: session 16% used, week 2% used");
    expect(screen.getByText("Session")).toBeTruthy();
    expect(screen.getByText("Week")).toBeTruthy();
    expect(screen.getByText("16%")).toBeTruthy();
    expect(screen.getByText("2%")).toBeTruthy();
    expect(screen.queryByText("1%")).toBeNull();
    const severities = [...container.querySelectorAll("[data-severity]")]
      .filter((el) => el.tagName !== "svg")
      .map((el) => el.getAttribute("data-severity"));
    expect(severities).toEqual(["warning", "normal"]);
    const title = link.getAttribute("title")!;
    expect(title).toContain("Session 16% used, resets");
    expect(title).toContain("Week 2% used, resets");
    expect(title).toContain("Updated 2 min ago");
  });

  it("shows only the windows sent, and 'Usage' when neither is there", () => {
    const { unmount } = show({ windows: [week] });
    expect(screen.queryByText("Session")).toBeNull();
    expect(screen.getByRole("link").getAttribute("aria-label")).toBe("Usage: week 2% used");
    unmount();
    show({ windows: [scoped] });
    expect(screen.getByRole("link").textContent).toBe("Usage");
    expect(screen.getByRole("link").getAttribute("href")).toBe("/usage");
  });

  it("says what is going on for the other statuses, and failed never says No plan limits", () => {
    const { unmount } = show({ status: "reading" });
    expect(screen.getByText("Reading usage…")).toBeTruthy();
    unmount();
    const second = show({ status: "no-limits" });
    expect(screen.getByText("No plan limits")).toBeTruthy();
    second.unmount();
    show({ status: "failed", error: "timed out", nextReadAt: "2026-11-29T10:35:30Z", windows: [session] });
    expect(screen.getByText("Usage unavailable")).toBeTruthy();
    expect(screen.queryByText(/No plan limits/)).toBeNull();
    expect(screen.getByRole("link").getAttribute("title")).toContain("timed out");
  });
});

describe("UsageMeter countdowns", () => {
  const link = () => screen.getByRole("link");

  /** Fake the clock and its timeouts from `at`, off the whole second as a real first render almost always is. */
  function ticking(at: string) {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date(at));
  }
  const tree = () => (
    <MemoryRouter initialEntries={["/"]}>
      <UsageMeter />
    </MemoryRouter>
  );
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  const sessionCountdown = () => screen.getByText("16%").nextElementSibling?.textContent;

  it("shows the time left after each percentage, in its own span, in two units", () => {
    show({ windows: [session, week] });
    const pct = screen.getByText("16%");
    expect(pct.nextElementSibling?.textContent).toBe("· 30m 00s");
    expect(screen.getByText("2%").nextElementSibling?.textContent).toBe("· 6d 15h");
  });

  it("counts down on its own and follows a new read", () => {
    ticking("2026-11-29T10:29:59.300Z");
    current = { ...base, windows: [session, week] };
    const { rerender } = render(tree());
    expect(link().textContent).toContain("· 30m 00s");
    // One second per act: each tick's render schedules the next timeout once act returns.
    for (let i = 0; i < 60; i++) advance(1_000);
    expect(link().textContent).toContain("· 29m 00s");
    current = { ...base, windows: [{ ...session, resetsAt: "2026-11-29T12:00:00Z" }, week] };
    rerender(tree());
    expect(link().textContent).toContain("· 1h 29m");
  });

  it("ticks by the second under an hour, without a reload, and follows a new read", () => {
    ticking("2026-11-29T10:30:00.300Z");
    current = { ...base, windows: [{ ...session, resetsAt: "2026-11-29T10:42:05.731Z" }, week] };
    const { rerender } = render(tree());
    expect(sessionCountdown()).toBe("· 12m 05s");
    advance(704);
    expect(sessionCountdown()).toBe("· 12m 05s");
    advance(1);
    expect(sessionCountdown()).toBe("· 12m 04s");
    advance(1_000);
    expect(sessionCountdown()).toBe("· 12m 03s");
    expect(screen.getByText("2%").nextElementSibling?.textContent).toBe("· 6d 15h");
    // A new read: the session now resets 4 hours and 30 seconds out.
    current = { ...base, windows: [{ ...session, resetsAt: "2026-11-29T14:30:32.005Z" }, week] };
    rerender(tree());
    expect(sessionCountdown()).toBe("· 4h 00m");
  });

  it("ticks by the second when only a window it doesn't show is under an hour", () => {
    // The session's minute changes 5 s in: 3h 00m until 10:30:05, then 2h 59m.
    const far = { ...session, resetsAt: "2026-11-29T13:30:05Z" };
    const run = (windows: UsageWindow[]) => {
      ticking("2026-11-29T10:30:00.300Z");
      current = { ...base, windows };
      const view = render(tree());
      expect(sessionCountdown()).toBe("· 3h 00m");
      for (let i = 0; i < 5; i++) advance(1_000);
      const shown = sessionCountdown();
      view.unmount();
      return shown;
    };
    // A Fable week 30 minutes out, not shown in the meter, still makes its clock tick by the second.
    expect(run([far, week, { ...scoped, resetsAt: "2026-11-29T11:00:00Z" }])).toBe("· 2h 59m");
    // Without it the meter waits for its 30 s tick.
    expect(run([far, week, scoped])).toBe("· 3h 00m");
    expect(screen.queryByText("1%")).toBeNull();
  });

  it("keeps its clock ticking by the second in failed, from the last windows, as the Usage page's does", () => {
    ticking("2026-11-29T10:30:00.300Z");
    current = {
      ...base,
      status: "failed",
      error: "timed out",
      nextReadAt: "2026-11-29T10:30:45Z",
      windows: [{ ...session, resetsAt: "2026-11-29T10:42:05Z" }, week],
    };
    render(tree());
    // No reset countdown shows, but the tooltip's retry text moves with the same clock.
    expect(link().textContent).not.toContain("·");
    expect(link().getAttribute("title")).toBe("Usage unavailable: timed out. Tries again in 44s.");
    expect(link().getAttribute("aria-label")).toBe("Usage unavailable");
    advance(1_000);
    expect(link().getAttribute("title")).toBe("Usage unavailable: timed out. Tries again in 43s.");
    expect(link().textContent).not.toContain("·");
    expect(link().getAttribute("aria-label")).toBe("Usage unavailable");
  });

  it("ends the failed tooltip at the error with no next read, and says Trying again… once it has passed", () => {
    ticking("2026-11-29T10:30:00.300Z");
    const failed = { ...base, status: "failed" as const, error: "timed out", windows: [session, week] };
    const { unmount } = show({ ...failed, nextReadAt: null });
    expect(link().getAttribute("title")).toBe("Usage unavailable: timed out.");
    unmount();
    show({ ...failed, nextReadAt: "2026-11-29T10:29:00Z" });
    expect(link().getAttribute("title")).toBe("Usage unavailable: timed out. Trying again…");
    expect(link().getAttribute("title")).not.toContain("The hive");
    expect(link().getAttribute("aria-label")).toBe("Usage unavailable");
  });

  it("counts a reset 20 seconds out down to 1s, one second at a time, then says now", () => {
    ticking("2026-11-29T10:30:00.300Z");
    current = { ...base, windows: [{ ...session, resetsAt: "2026-11-29T10:30:20.731Z" }, week] };
    render(tree());
    const seen = [sessionCountdown()];
    for (let i = 0; i < 20; i++) {
      advance(1_000);
      seen.push(sessionCountdown());
    }
    expect(seen).toEqual([...Array.from({ length: 20 }, (_, i) => `· ${20 - i}s`), "· now"]);
  });

  it("makes nothing up for a missing or unreadable reset, and says now for a passed one", () => {
    const { unmount } = show({ windows: [{ ...session, resetsAt: null }, { ...week, resetsAt: "garbage" }] });
    expect(screen.getByText("16%")).toBeTruthy();
    expect(screen.getByText("2%")).toBeTruthy();
    expect(link().textContent).not.toContain("·");
    unmount();
    show({ windows: [{ ...session, resetsAt: "2026-11-29T10:00:00Z" }, week] });
    expect(screen.getByText("16%").nextElementSibling?.textContent).toBe("· now");
  });

  it("shows no countdown for failed, reading or no-limits", () => {
    const failed = show({ status: "failed", error: "timed out", windows: [session, week] });
    expect(link().textContent).not.toContain("·");
    failed.unmount();
    const reading = show({ status: "reading" });
    expect(link().textContent).not.toContain("·");
    reading.unmount();
    show({ status: "no-limits" });
    expect(link().textContent).not.toContain("·");
  });

  it("hides the countdowns below 88rem", () => {
    expect(css).toMatch(/@media \(max-width: 88rem\)\s*\{\s*\.reset\s*\{[^}]*display:\s*none/);
  });
});

describe("UsageMeter while the limit holds", () => {
  const hit = (over: Partial<NonNullable<UsageInfo["limit"]>> = {}): Partial<UsageInfo> => ({
    windows: [session, week],
    limit: { name: "5-hour limit", resetsAt: "2026-11-29T14:50:00Z", waiting: 3, ...over },
  });
  const resets = () => resetWords("2026-11-29T14:50:00Z");

  afterEach(() => vi.restoreAllMocks());

  it("becomes one line to the Usage page, with the bars gone", () => {
    show(hit());
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/usage");
    expect(link.textContent).toBe(`5-hour limit hit · 3 cards wait · resets ${resets()}`);
    expect(screen.queryByText("Session")).toBeNull();
    expect(link.getAttribute("title")).toContain("carry on by themselves");
    expect(link.getAttribute("title")).toContain("every minute");
    expect(screen.getByRole("button", { name: "Retry all" }).getAttribute("title")).toContain("Start every waiting card's turn now");
  });

  it("capitalises the name, says 1 card waits, and leaves out a zero count and an unknown reset", () => {
    const { unmount } = show(hit({ name: "weekly limit", waiting: 1 }));
    expect(screen.getByRole("link").textContent).toMatch(/^Weekly limit hit · 1 card waits · resets /);
    unmount();
    show(hit({ waiting: 0, resetsAt: null }));
    expect(screen.getByRole("link").textContent).toBe("5-hour limit hit");
  });

  it("brings the bars back when the limit is gone", () => {
    const { unmount } = show(hit());
    unmount();
    show({ windows: [session, week], limit: null });
    expect(screen.getByText("Session")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry all" })).toBeNull();
  });

  it("calls retry-all once for a double click, and greys the button while it runs", async () => {
    let finish: () => void = () => {};
    const retryAll = vi.spyOn(api, "retryAll").mockImplementation(
      () => new Promise<UsageInfo>((resolve) => { finish = () => resolve({ ...base }); }),
    );
    show(hit());
    const button = screen.getByRole("button", { name: "Retry all" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(retryAll).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(button).toBeDisabled());
    await act(async () => finish());
    await waitFor(() => expect(button).toBeEnabled());
  });
});

describe("UsageBar", () => {
  const width = (percent: number) => {
    const { container, unmount } = render(<UsageBar percent={percent} severity="normal" />);
    const rects = container.querySelectorAll("rect");
    const w = rects[1]!.getAttribute("width");
    unmount();
    return w;
  };
  it("draws the fill at the percent, clamped to 0–100", () => {
    expect(width(16)).toBe("16");
    expect(width(-5)).toBe("0");
    expect(width(140)).toBe("100");
  });
});

describe("UsageMeter with an account", () => {
  const account = { organization: "FOSS (Corvus)", subscriptionType: "Claude Team", email: null };

  it("starts the tooltip with Signed in to the organization, above the reset lines", () => {
    show({ windows: [session, week], readAt: "2026-11-29T10:28:00Z", account });
    const lines = screen.getByRole("link").getAttribute("title")!.split("\n");
    expect(lines[0]).toBe("Signed in to FOSS (Corvus)");
    expect(lines[1]).toContain("Session 16% used, resets");
    expect(lines.at(-1)).toBe("Updated 2 min ago");
  });

  it("puts it above the fallback note too, and leaves the title alone without an account", () => {
    const { unmount } = show({ windows: [scoped], account });
    expect(screen.getByRole("link").getAttribute("title")).toBe("Signed in to FOSS (Corvus)\nPlan usage");
    unmount();
    show({ windows: [scoped] });
    expect(screen.getByRole("link").getAttribute("title")).toBe("Plan usage");
  });

  it("leaves the reading, failed and no-limits notes and the limit line as they are", () => {
    const titles = (over: Partial<UsageInfo>) => {
      const { unmount } = show({ account, ...over });
      const link = screen.getByRole("link");
      const out = link.getAttribute("title");
      unmount();
      return out;
    };
    expect(titles({ status: "reading" })).toBe("Reading usage from Claude Code");
    expect(titles({ status: "no-limits" })).toBe("Claude Code reported no plan limits, so there is nothing to show.");
    expect(titles({ status: "failed", error: "timed out" })).toBe("Usage unavailable: timed out.");
    show({
      account,
      limit: { name: "5-hour limit", resetsAt: null, waiting: 1 } as UsageInfo["limit"],
    });
    expect(screen.getByRole("link").getAttribute("title")).not.toContain("Signed in");
  });

  it("ticks by the second when only another subscription's reset is under an hour, as the page's clock does", () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const far = { ...session, resetsAt: "2026-11-29T13:30:05Z" };
    const soon = { ...session, resetsAt: "2026-11-29T11:00:00Z" };
    const other = { organization: "Acme", subscriptionType: null, email: null, readAt: "2026-11-29T10:00:00Z", windows: [soon] };
    const run = (others: UsageInfo["others"]) => {
      vi.setSystemTime(new Date("2026-11-29T10:30:00.300Z"));
      const view = show({ windows: [far, week], others });
      for (let i = 0; i < 5; i++) act(() => void vi.advanceTimersByTime(1_000));
      const text = screen.getByText("Session").parentElement!.textContent;
      view.unmount();
      return text;
    };
    expect(run([other])).toContain("2h 59m");
    expect(run([])).toContain("3h 00m");
  });
});
