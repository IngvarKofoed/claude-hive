import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UsageInfo, UsageWindow } from "@hive/shared";

let current: UsageInfo;
vi.mock("./usage", () => ({ useUsage: () => current }));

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

const base: UsageInfo = { status: "ok", windows: [], tips: null, readAt: null, error: null, nextReadAt: null };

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
