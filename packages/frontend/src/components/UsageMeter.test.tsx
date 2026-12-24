import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetWords, type UsageInfo, type UsageWindow } from "@hive/shared";

let current: UsageInfo;
vi.mock("./usage", async () => {
  const { ownBackend } = await import("../api/backend");
  return { useEveryUsage: () => [{ backend: ownBackend(), usage: current }] };
});

import css from "./UsageMeter.module.css?raw";
import { api } from "../api/client";
import { UsageBar } from "./UsageBar";
import { UsageMeter, type UsageMeterLayout } from "./UsageMeter";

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

function showIn(layout: UsageMeterLayout, over: Partial<UsageInfo>, onOpenMenu?: () => void) {
  current = { ...base, ...over };
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <UsageMeter layout={layout} onOpenMenu={onOpenMenu} />
    </MemoryRouter>,
  );
}

/** The CSS rule for a selector, written out exactly as in the module, as a whole selector list of its own. */
function rule(selector: string): string {
  let at = css.indexOf(`\n${selector} {`);
  while (at > 0 && css[at - 1] === ",") at = css.indexOf(`\n${selector} {`, at + 1);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf("}", at));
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

describe("UsageMeter layouts", () => {
  it("renders the line layout by default, as before, under data-layout", () => {
    const { container } = show({ windows: [session, week] });
    const link = screen.getByRole("link");
    expect(link.getAttribute("data-layout")).toBe("line");
    expect(screen.getByText("Session")).toBeTruthy();
    expect(screen.getByText("16%").nextElementSibling?.textContent).toBe("· 30m 00s");
    expect(container.querySelector("[data-rows]")).toBeNull();
  });

  it("renders the rows layout under data-layout, and the CSS shows its countdowns", () => {
    showIn("rows", { windows: [session, week] });
    expect(screen.getByRole("link").getAttribute("data-layout")).toBe("rows");
    expect(screen.getByText("Week")).toBeTruthy();
    expect(css).not.toContain("data-rows");
    expect(rule('.meter[data-layout="rows"] .reset')).toMatch(/display:\s*inline/);
    expect(rule('.meter[data-layout="rows"] .window')).toContain("grid-template-columns");
  });

  it("puts the limit's block under data-layout in line and rows", () => {
    const limit = { name: "5-hour limit", resetsAt: "2026-11-29T14:50:00Z", waiting: 3 };
    const { container, unmount } = showIn("rows", { windows: [session, week], limit });
    expect(container.querySelector('[data-layout="rows"]')?.querySelector("a")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry all" })).toBeTruthy();
    unmount();
    const line = show({ windows: [session, week], limit });
    expect(line.container.querySelector('[data-layout="line"]')).toBeTruthy();
  });
});

describe("UsageMeter stacked, the phone's header", () => {
  it("is a link to /usage with S and W, the percentages with their severity, and countdowns with no ·", () => {
    const { container } = showIn("stacked", { windows: [session, scoped, week], readAt: "2026-11-29T10:28:00Z" });
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/usage");
    expect(link.getAttribute("data-layout")).toBe("stacked");
    expect(screen.getByText("S")).toBeTruthy();
    expect(screen.getByText("W")).toBeTruthy();
    expect(screen.queryByText("Session")).toBeNull();
    expect(screen.getByText("16%").nextElementSibling?.textContent).toBe("30m 00s");
    expect(screen.getByText("2%").nextElementSibling?.textContent).toBe("6d 15h");
    expect(link.textContent).not.toContain("·");
    const severities = [...container.querySelectorAll("[data-severity]")]
      .filter((el) => el.tagName !== "svg")
      .map((el) => el.getAttribute("data-severity"));
    expect(severities).toEqual(["warning", "normal"]);
  });

  it("has the same name and title as the line layout", () => {
    const over = { windows: [session, week], readAt: "2026-11-29T10:28:00Z", account: { organization: "Acme", subscriptionType: null, email: null } };
    const line = show(over);
    const lineLink = screen.getByRole("link");
    const name = lineLink.getAttribute("aria-label");
    const title = lineLink.getAttribute("title");
    line.unmount();
    showIn("stacked", over);
    expect(screen.getByRole("link").getAttribute("aria-label")).toBe(name);
    expect(screen.getByRole("link").getAttribute("title")).toBe(title);
    expect(name).toBe("Usage: session 16% used, week 2% used");
  });

  it("renders one line for one window, and an empty countdown cell for a window with no readable reset", () => {
    const { container, unmount } = showIn("stacked", { windows: [week] });
    expect(container.querySelectorAll("[data-severity]:not(svg)")).toHaveLength(1);
    expect(screen.queryByText("S")).toBeNull();
    unmount();
    showIn("stacked", { windows: [{ ...session, resetsAt: null }, { ...week, resetsAt: "garbage" }] });
    const cell = screen.getByText("16%").nextElementSibling!;
    expect(cell.textContent).toBe("");
    expect(cell.className).toBe(screen.getByText("2%").nextElementSibling!.className);
    expect(screen.getByText("2%").nextElementSibling!.textContent).toBe("");
  });

  it("shows reading, failed, no-limits and the bare Usage fallback as one note linking to /usage", () => {
    const note = (over: Partial<UsageInfo>, text: string) => {
      const { unmount } = showIn("stacked", over);
      const link = screen.getByRole("link");
      expect(link.getAttribute("href")).toBe("/usage");
      expect(link.getAttribute("data-layout")).toBe("stacked");
      expect(link.textContent).toBe(text);
      unmount();
    };
    note({ status: "reading" }, "Reading usage…");
    note({ status: "failed", error: "timed out", windows: [session] }, "Usage unavailable");
    note({ status: "no-limits" }, "No plan limits");
    note({ windows: [scoped] }, "Usage");
  });

  it("lays out on a four-column grid that stretches the bars between the phone tokens, and shows the countdowns", () => {
    const grid = rule('.meter[data-layout="stacked"]:not([data-note])');
    expect(grid).toMatch(/display:\s*grid/);
    expect(grid).toContain("minmax(var(--usage-phone-bar-min), var(--usage-phone-bar-max))");
    expect(rule('.meter[data-layout="stacked"] .window')).toMatch(/display:\s*contents/);
    expect(rule('.meter[data-layout="stacked"] .reset')).toMatch(/display:\s*block/);
    const root = rule('.meter[data-layout="stacked"],\n.limitNote');
    expect(root).toMatch(/min-width:\s*5\.25rem/);
    expect(root).toMatch(/overflow:\s*hidden/);
    expect(root).not.toMatch(/margin-right/);
    expect(root).toContain("min-height: var(--target-min)");
  });
});

describe("UsageMeter stacked while the limit holds", () => {
  const limit = (over: Partial<NonNullable<UsageInfo["limit"]>> = {}): Partial<UsageInfo> => ({
    windows: [session, week],
    limit: { name: "weekly Sonnet limit", resetsAt: "2026-12-02T22:00:00Z", waiting: 12, ...over },
  });

  it("is a button that opens ☰'s sheet, with two short lines and the Mac's full line as its name", () => {
    const onOpenMenu = vi.fn();
    showIn("stacked", limit({ resetsAt: new Date(2026, 11, 2, 23, 0).toISOString() }), onOpenMenu);
    const button = screen.getByRole("button");
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button.getAttribute("data-layout")).toBe("stacked");
    const lines = [...button.children].map((el) => el.textContent);
    expect(lines).toEqual(["Weekly Sonnet limit hit", "resets Wed 23:00"]);
    const full = `Weekly Sonnet limit hit · 12 cards wait · resets ${resetWords(new Date(2026, 11, 2, 23, 0).toISOString())}`;
    expect(button.getAttribute("aria-label")).toBe(full);
    expect(button.getAttribute("title")).toContain("carry on by themselves");
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry all" })).toBeNull();
    fireEvent.click(button);
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
  });

  it("says the clock alone for a reset today, and leaves the second line out for an unknown reset", () => {
    // Local times, so the test passes in any timezone: noon, with the 5-hour limit resetting at 15:50.
    vi.setSystemTime(new Date(2026, 10, 29, 12, 0));
    const { unmount } = showIn("stacked", limit({ name: "5-hour limit", resetsAt: new Date(2026, 10, 29, 15, 50).toISOString() }));
    expect([...screen.getByRole("button").children].map((el) => el.textContent)).toEqual(["5-hour limit hit", "resets 15:50"]);
    unmount();
    showIn("stacked", limit({ resetsAt: null }));
    expect([...screen.getByRole("button").children].map((el) => el.textContent)).toEqual(["Weekly Sonnet limit hit"]);
  });

  it("colours the note in the Mac's red-line colours and ends each line in an ellipsis", () => {
    const note = rule(".limitNote");
    expect(note).toContain("var(--color-usage-critical-bg)");
    expect(note).toContain("var(--color-usage-critical-text)");
    expect(note).toContain("var(--color-stopped-border)");
    expect(rule(".limitNoteLine")).toMatch(/text-overflow:\s*ellipsis/);
  });
});

describe("UsageMeter rows with an account", () => {
  const account = { organization: "FOSS (Corvus)", subscriptionType: "Claude Team", email: null };
  const signedIn = () => screen.queryByText("Signed in to FOSS (Corvus)");

  it("shows Signed in to under the windows, outside the link, and keeps the link's name", () => {
    showIn("rows", { windows: [session, week], account });
    const line = signedIn()!;
    expect(line).toBeTruthy();
    const link = screen.getByRole("link");
    expect(link.contains(line)).toBe(false);
    expect(link.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.getAttribute("aria-label")).toBe("Usage: session 16% used, week 2% used");
  });

  it("shows it under a note, and under the limit's line and Retry all", () => {
    const { unmount } = showIn("rows", { status: "reading", account });
    expect(screen.getByRole("link").contains(signedIn())).toBe(false);
    expect(signedIn()).toBeTruthy();
    unmount();
    showIn("rows", { account, windows: [session, week], limit: { name: "5-hour limit", resetsAt: null, waiting: 1 } });
    const retry = screen.getByRole("button", { name: "Retry all" });
    expect(retry.compareDocumentPosition(signedIn()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("link").contains(signedIn())).toBe(false);
  });

  it("is absent with no account, and in the line and stacked layouts", () => {
    const { unmount } = showIn("rows", { windows: [session, week] });
    expect(screen.queryByText(/Signed in to/)).toBeNull();
    unmount();
    const line = showIn("line", { windows: [session, week], account });
    expect(signedIn()).toBeNull();
    line.unmount();
    showIn("stacked", { windows: [session, week], account });
    expect(signedIn()).toBeNull();
  });
});
