import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UsageInfo, UsageWindow } from "@hive/shared";

vi.mock("../components/Header", () => ({ Header: () => null }));

import { saveOrder } from "../api/backend";
import { api } from "../api/client";
import { Usage } from "../pages/Usage";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { UsageProvider } from "./usage";
import { UsageMeter, type UsageMeterLayout } from "./UsageMeter";

const win = (kind: UsageWindow["kind"], percent: number): UsageWindow => ({
  kind,
  label: kind === "session" ? "Current session" : "Current week (all models)",
  percent,
  resetsAt: "2099-01-01T00:00:00Z",
  severity: "normal",
});
const info = (session: number, week: number, over: Partial<UsageInfo> = {}): UsageInfo => ({
  status: "ok",
  windows: [win("session", session), win("weekly_all", week)],
  tips: null,
  readAt: "2026-11-29T10:00:00Z",
  error: null,
  nextReadAt: null,
  limit: null,
  account: null,
  others: [],
  ...over,
});
const limit = (name: string): NonNullable<UsageInfo["limit"]> => ({ name, resetsAt: "2099-01-01T00:00:00Z", waiting: 2 });

afterEach(() => vi.restoreAllMocks());

function setup(own: UsageInfo, studio: UsageInfo, ui: "meter" | "page" = "meter", layout: UsageMeterLayout = "line") {
  const fx = installBackends([MAC, STUDIO]);
  vi.spyOn(api, "usage").mockResolvedValue(own);
  fx.api(STUDIO).usage.mockResolvedValue(studio);
  render(
    <MemoryRouter>
      <UsageProvider>{ui === "meter" ? <UsageMeter layout={layout} onOpenMenu={vi.fn()} /> : <Usage />}</UsageProvider>
    </MemoryRouter>,
  );
  return fx;
}

describe("UsageMeter with several backends", () => {
  it("shows the first hive in the order even when another is fuller, with its label before it", async () => {
    setup(info(20, 10), info(30, 70));
    const link = await screen.findByRole("link", { name: "Usage on mac: session 20% used, week 10% used" });
    expect(within(link).getByText("mac")).toBeInTheDocument();
    expect(screen.queryByText("studio")).toBeNull();
  });

  it("switches to the hive dragged to the top, with no remount", async () => {
    setup(info(20, 10), info(30, 70));
    expect(await screen.findByRole("link", { name: /^Usage on mac:/ })).toBeInTheDocument();
    act(() => saveOrder([STUDIO.name!, MAC.name!]));
    const link = await screen.findByRole("link", { name: "Usage on studio: session 30% used, week 70% used" });
    expect(within(link).getByText("studio")).toBeInTheDocument();
  });

  it("puts the hive's name before the meter, not its label", async () => {
    const fx = setup(info(20, 10), info(30, 70));
    act(() => saveOrder([STUDIO.name!, MAC.name!]));
    fx.setName(STUDIO, "Studio Mac");
    const link = await screen.findByRole("link", { name: "Usage on Studio Mac: session 30% used, week 70% used" });
    expect(within(link).getByText("Studio Mac")).toBeInTheDocument();
  });

  it("skips the top hive while it can't be reached, and goes back once it answers", async () => {
    const fx = setup(info(20, 10), info(30, 70));
    expect(await screen.findByRole("link", { name: /^Usage on mac:/ })).toBeInTheDocument();
    fx.setReach(MAC, "unreachable");
    expect(await screen.findByRole("link", { name: /^Usage on studio:/ })).toBeInTheDocument();
    fx.setReach(MAC, "ok");
    expect(await screen.findByRole("link", { name: /^Usage on mac:/ })).toBeInTheDocument();
  });

  it("keeps the top hive while it is still being checked", async () => {
    const fx = setup(info(20, 10), info(30, 70));
    expect(await screen.findByRole("link", { name: /^Usage on mac:/ })).toBeInTheDocument();
    fx.setReach(MAC, "checking");
    expect(screen.getByRole("link", { name: /^Usage on mac:/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Usage on studio:/ })).toBeNull();
  });

  it("shows the first hive, with its last read, when none can be reached", async () => {
    const fx = setup(info(20, 10), info(30, 70));
    expect(await screen.findByRole("link", { name: "Usage on mac: session 20% used, week 10% used" })).toBeInTheDocument();
    fx.setReach(MAC, "unreachable");
    fx.setReach(STUDIO, "unreachable");
    expect(await screen.findByRole("link", { name: "Usage on mac: session 20% used, week 10% used" })).toBeInTheDocument();
  });

  it("skips a held limit on a hive that can't be reached", async () => {
    const fx = setup(info(20, 10), info(30, 70, { limit: limit("5-hour limit") }));
    expect(await screen.findByRole("link", { name: /^studio: 5-hour limit hit/ })).toBeInTheDocument();
    fx.setReach(STUDIO, "unreachable");
    expect(await screen.findByRole("link", { name: "Usage on mac: session 20% used, week 10% used" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry all" })).toBeNull();
  });

  it("shows the first holding backend's red line, naming its machine, and Retry all calls that backend", async () => {
    const fx = setup(info(20, 10), info(30, 70, { limit: limit("5-hour limit") }));
    const retry = fx.api(STUDIO).retryAll.mockResolvedValue(undefined as never);
    const ownRetry = vi.spyOn(api, "retryAll");
    const link = await screen.findByRole("link", { name: /^studio: 5-hour limit hit/ });
    expect(link).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry all" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(ownRetry).not.toHaveBeenCalled();
  });

  it("names the first of several holding backends, in list order", async () => {
    setup(info(20, 10, { limit: limit("weekly limit") }), info(30, 70, { limit: limit("5-hour limit") }));
    expect(await screen.findByRole("link", { name: /^mac: Weekly limit hit/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Retry all" })).toHaveLength(1);
  });
});

// The phone's header (docs/specs/2026-12-21-no-hive-name-over-the-usage-meter-in-the.md): no visible machine name, so
// the meter stays two lines; the spoken label still names it.
describe("UsageMeter stacked with several backends", () => {
  it("draws only the session and week rows, and names the machine only in its spoken label", async () => {
    setup(info(20, 10), info(30, 70), "meter", "stacked");
    act(() => saveOrder([STUDIO.name!, MAC.name!]));
    const link = await screen.findByRole("link", { name: "Usage on studio: session 30% used, week 70% used" });
    expect(within(link).queryByText("studio")).toBeNull();
    expect(link.textContent).not.toContain("studio");
    expect(link.title.split("\n")[0]).toBe("studio");
  });

  it("leaves the machine out of a short note's text", async () => {
    setup(info(20, 10), info(30, 70, { status: "reading", windows: [] }), "meter", "stacked");
    const link = await screen.findByRole("link", { name: "mac: Reading usage…" });
    expect(link.textContent).toBe("Reading usage…");
  });

  it("reads Weekly limit hit over resets, with the machine only in the spoken label", async () => {
    setup(info(20, 10), info(30, 70, { limit: limit("weekly limit") }), "meter", "stacked");
    const note = await screen.findByRole("button", { name: /^studio: Weekly limit hit/ });
    const lines = Array.from(note.children).map((line) => line.textContent);
    expect(lines[0]).toBe("Weekly limit hit");
    expect(lines[1]).toMatch(/^resets /);
    expect(note.textContent).not.toContain("studio");
  });
});

describe("Usage page with several backends", () => {
  it("has a section per backend under its label, each with its own Refresh", async () => {
    const fx = setup(info(20, 10), info(30, 70), "page");
    const refresh = fx.api(STUDIO).refreshUsage.mockResolvedValue(undefined as never);
    const ownRefresh = vi.spyOn(api, "refreshUsage");
    const mac = await screen.findByRole("region", { name: "mac" });
    const studio = screen.getByRole("region", { name: "studio" });
    await waitFor(() => expect(within(studio).getByText("30% used")).toBeInTheDocument());
    expect(within(mac).getByText("20% used")).toBeInTheDocument();
    await userEvent.click(within(studio).getByRole("button", { name: "Refresh" }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(ownRefresh).not.toHaveBeenCalled();
  });
});
