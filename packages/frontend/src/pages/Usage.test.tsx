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
  subscribe: () => () => {},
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
    expect(alert.textContent).toContain("didn't answer within 30 s.");
    expect(alert.textContent).toContain("Tries again in 5 min");
    expect(screen.getByText(/Last read at \d\d:\d\d, 41 min ago\. These may be out of date\./)).toBeTruthy();
    expect(container.querySelectorAll("[data-stale]").length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText("Start fresh when you switch tasks")).toBeTruthy();
  });

  it("on failed with no windows shows just the alert, with no spinner and never No plan limits", async () => {
    await show({
      ...base, status: "failed", windows: [], tips: null, readAt: null,
      error: "Claude Code didn't answer within 30 s", nextReadAt: "2026-11-29T09:41:30Z",
    });
    expect(screen.getByRole("alert").textContent).toBe("Claude Code didn't answer within 30 s. Tries again in 30 s.");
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
