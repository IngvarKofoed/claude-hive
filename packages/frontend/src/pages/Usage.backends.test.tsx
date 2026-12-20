import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubscriptionUsage, UsageInfo, UsageTips, UsageWindow } from "@hive/shared";

vi.mock("../components/Header", () => ({ Header: () => null }));

import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { UsageProvider } from "../components/usage";
import { Usage } from "./Usage";

const NOW = new Date(2026, 11, 7, 10, 0);
const at = (d: number, h: number, mi = 0) => new Date(2026, 11, d, h, mi).toISOString();
const readAt = new Date(2026, 11, 7, 9, 58).toISOString();

const win = (kind: string, percent: number, resetsAt: string | null): UsageWindow => ({
  kind,
  label: kind === "session" ? "Current session" : "Current week (all models)",
  percent,
  resetsAt,
  severity: "normal",
});
const sub = (organization: string, sessionPercent: number, weekPercent: number, weekReset = at(12, 10), sessionReset = at(7, 14)): SubscriptionUsage => ({
  organization,
  subscriptionType: null,
  email: null,
  readAt,
  windows: [win("session", sessionPercent, sessionReset), win("weekly_all", weekPercent, weekReset)],
});

const tipsOf = (period: string, title: string, note = "Approximate · sessions on this machine only"): UsageTips => ({
  kind: "parsed",
  note,
  periods: [{ name: period, requests: 10, sessions: 2, tips: [{ share: 50, title, detail: null }], tops: [] }],
});

const base: UsageInfo = {
  status: "ok",
  windows: [],
  tips: null,
  readAt,
  error: null,
  nextReadAt: null,
  limit: null,
  account: null,
  others: [],
};
/** A machine comparing its own subscription with one other: a stay, a switch or none, by the percents. */
const compared = (own: SubscriptionUsage, other: SubscriptionUsage, extra: Partial<UsageInfo> = {}): UsageInfo => ({
  ...base,
  account: { organization: own.organization, subscriptionType: null, email: null },
  windows: own.windows,
  others: [other],
  ...extra,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function show(mac: UsageInfo, studio: UsageInfo) {
  const fx = installBackends([MAC, STUDIO]);
  vi.spyOn(api, "usage").mockResolvedValue(mac);
  fx.api(STUDIO).usage.mockResolvedValue(studio);
  const result = render(
    <MemoryRouter initialEntries={["/usage"]}>
      <UsageProvider>
        <Usage />
      </UsageProvider>
    </MemoryRouter>,
  );
  await act(async () => {});
  return { fx, ...result };
}

const region = (name: string) => screen.getByRole("region", { name });
const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

// Own 10/30 with Alpha 10/10: a stay on Own. Own 85% session with Other 10/10: a switch.
const stay = () => compared(sub("Own", 10, 30), sub("Alpha", 10, 10));
const switching = () => compared(sub("Own", 85, 10), sub("Other", 10, 10));

describe("Usage page with several backends: three parts", () => {
  it("runs Suggested subscription, each machine's usage, then the tips, with no tips between machines", async () => {
    await show(
      { ...stay(), tips: tipsOf("Last 24h", "Mac tip") },
      { ...switching(), tips: tipsOf("Last 7d", "Studio tip") },
    );
    const suggested = region("Suggested subscription");
    const mac = region("mac");
    const studio = region("studio");
    const tips = region("What's contributing to your usage?");
    expect(before(suggested, mac)).toBe(true);
    expect(before(mac, studio)).toBe(true);
    expect(before(studio, tips)).toBe(true);
    for (const machine of [mac, studio]) {
      expect(within(machine).queryByText(/tip$/)).toBeNull();
      expect(within(machine).queryByText(/Stay on|Switch to/)).toBeNull();
      expect(within(machine).getByRole("button", { name: "Refresh" })).toBeTruthy();
    }
    expect(within(tips).getByText("Mac tip")).toBeTruthy();
    expect(within(tips).getByText("Studio tip")).toBeTruthy();
  });
});

describe("Suggested subscription with several backends", () => {
  it("has a line per machine with a suggestion: its label, then its headline alone", async () => {
    await show(stay(), switching());
    const part = region("Suggested subscription");
    expect(part.textContent).toBe("Suggested subscriptionmacStay on OwnstudioSwitch to Other");
    expect(part.textContent).not.toMatch(/% a day|Read |session is 85%/);
  });

  it("names each machine by its name in the lines, sections and tips", async () => {
    const { fx } = await show(stay(), switching());
    fx.setName(STUDIO, "Studio Mac");
    expect(region("Suggested subscription").textContent).toContain("Studio Mac");
    expect(screen.getByRole("region", { name: "Studio Mac" })).toBeInTheDocument();
  });

  it("gives a machine comparing fewer than two subscriptions no line", async () => {
    await show(stay(), { ...base, account: { organization: "Solo", subscriptionType: null, email: null }, windows: stay().windows });
    expect(region("Suggested subscription").textContent).toBe("Suggested subscriptionmacStay on Own");
  });

  it("is absent when no machine has a suggestion", async () => {
    await show({ ...base }, { ...base });
    expect(screen.queryByRole("region", { name: "Suggested subscription" })).toBeNull();
  });

  it("keeps the free-up reason for a none line", async () => {
    await show(
      compared(sub("Own", 85, 10), sub("Early", 85, 10, at(12, 10), at(7, 12, 59))),
      stay(),
    );
    const part = region("Suggested subscription");
    expect(within(part).getByText("No subscription has room right now")).toBeTruthy();
    expect(within(part).getByText("Early frees up first, today at 12:59.")).toBeTruthy();
    expect(part.textContent).not.toMatch(/Read /);
  });

  it("changes a machine's line on the second a reset passes, with no usage.updated", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date(new Date(2026, 11, 7, 10, 1).getTime() - 3_300));
    await show(stay(), compared(sub("Own", 85, 10), sub("Soon", 85, 10, at(12, 10), at(7, 10, 1))));
    const part = () => region("Suggested subscription");
    expect(within(part()).getByText("No subscription has room right now")).toBeTruthy();
    for (let i = 0; i < 3; i++) act(() => void vi.advanceTimersByTime(1_000));
    expect(within(part()).getByText("No subscription has room right now")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1_000));
    expect(within(part()).getByText("Switch to Soon")).toBeTruthy();
    expect(within(part()).getByText("Stay on Own")).toBeTruthy();
  });
});

describe("What's contributing to your usage? with several backends", () => {
  it("shows each machine's name and note, with its periods as h4 headings", async () => {
    await show(
      { ...base, tips: tipsOf("Last 24h", "Mac tip", "Mac note") },
      { ...base, tips: tipsOf("Last 7d", "Studio tip", "Studio note") },
    );
    const tips = region("What's contributing to your usage?");
    expect(within(tips).getByRole("heading", { level: 2 })).toBeTruthy();
    expect(within(tips).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["mac", "studio"]);
    expect(within(tips).getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual(["Last 24h", "Last 7d"]);
    expect(within(tips).getByText("Mac note")).toBeTruthy();
    expect(within(tips).getByText("Studio note")).toBeTruthy();
    // A machine's name still names one region only: its usage section.
    expect(screen.getAllByRole("region", { name: "mac" })).toHaveLength(1);
  });

  it("shows the spinner and skeletons for a machine still reading, and greys a failed machine's tips", async () => {
    await show(
      { ...base, status: "reading", tips: null },
      { ...base, status: "failed", error: "usage read failed", tips: tipsOf("Last 24h", "Studio tip") },
    );
    const tips = region("What's contributing to your usage?");
    expect(within(tips).getAllByTestId("tips-skeleton")).toHaveLength(1);
    expect(within(tips).getByText(/Gathering tips/)).toBeTruthy();
    const stale = tips.querySelectorAll("[data-stale]");
    expect(stale).toHaveLength(1);
    expect(stale[0]!.textContent).toContain("Studio tip");
  });
});

describe("An unreachable machine with several backends", () => {
  it("is inert in Suggested, its section and the tips, and the other machine isn't", async () => {
    const { fx } = await show(
      { ...stay(), tips: tipsOf("Last 24h", "Mac tip") },
      { ...switching(), tips: tipsOf("Last 7d", "Studio tip") },
    );
    fx.setReach(STUDIO, "unreachable");
    const scope = (el: Element) => el.closest("[data-unreachable]");
    const suggested = region("Suggested subscription");
    const tips = region("What's contributing to your usage?");
    for (const el of [within(suggested).getByText("Switch to Other"), region("studio"), within(tips).getByText("Studio tip")]) {
      const holder = scope(el);
      expect(holder).not.toBeNull();
      expect(holder!.hasAttribute("inert")).toBe(true);
    }
    for (const el of [within(suggested).getByText("Stay on Own"), region("mac"), within(tips).getByText("Mac tip")]) {
      expect(scope(el)).toBeNull();
    }
  });
});
