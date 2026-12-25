import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCell, type ProjectSummary, type StatsCell, type StatsView } from "@hive/shared";

vi.mock("../components/Header", () => ({ Header: () => null }));

import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { ProjectFilterProvider } from "../components/projectFilterContext";
import { Stats } from "./Stats";

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notifyOff: [],
  icon: null,
  color: "blue",
});
const FLUX = project("p1", "flux");
const SINDRI = project("s1", "sindri");

const cell = (projectId: string, week: string, rounds: number): StatsCell => {
  const c = emptyCell(projectId, week);
  c.reviewer.rounds = rounds;
  c.hive.cost = { ...c.hive.cost, turns: 1, ms: 600000, testMs: rounds * 60000 };
  c.roles.developer = c.hive.cost;
  c.shipTests = { runs: rounds, ms: rounds * 1000 * 60 };
  return c;
};
const view = (weeks: string[], cells: StatsCell[], tokens: string | null): StatsView => ({
  weeks,
  cells,
  starts: { tokens, tester: null, smallBugs: null, seeder: null, tests: null },
});

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

function setup(studio: StatsView | Error) {
  const fx = installBackends([MAC, STUDIO]);
  vi.spyOn(api, "stats").mockResolvedValue(view(["2026-12-14", "2026-12-07"], [cell("p1", "2026-12-14", 2)], "2026-12-02"));
  vi.spyOn(api, "roles").mockResolvedValue({ roles: [] });
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [FLUX] });
  vi.spyOn(api, "board").mockResolvedValue({ projects: [FLUX], cards: [], chats: [] });
  const s = fx.api(STUDIO);
  if (studio instanceof Error) s.stats.mockRejectedValue(studio);
  else s.stats.mockResolvedValue(studio);
  s.roles.mockResolvedValue({ roles: [] });
  s.listProjects.mockResolvedValue({ projects: [SINDRI] });
  s.board.mockResolvedValue({ projects: [SINDRI], cards: [], chats: [] });
  render(
    <MemoryRouter>
      <ProjectFilterProvider>
        <Stats />
      </ProjectFilterProvider>
    </MemoryRouter>,
  );
  return fx;
}

describe("Stats with several backends", () => {
  it("merges the weeks and names each project's machine on its row", async () => {
    setup(view(["2026-12-14", "2026-11-30"], [cell("s1", "2026-11-30", 3)], "2026-11-25"));
    await screen.findByRole("table", { name: "Reviewer by row" });
    // Studio's older week shows, with the gap between filled.
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Reviewer by row" })).getByText("30 Nov – 6 Dec")).toBeInTheDocument());
    expect(within(screen.getByRole("table", { name: "Reviewer by row" })).getByText("7–13 Dec")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "By project" })[0]!);
    const rows = screen.getByRole("table", { name: "Reviewer by row" });
    const flux = within(rows).getByText("flux").closest("th")!;
    const sindri = within(rows).getByText("sindri").closest("th")!;
    expect(flux).toHaveTextContent("mac");
    expect(sindri).toHaveTextContent("studio");
  });

  it("names a project's machine and a left-out hive by their names", async () => {
    const fx = setup(view(["2026-12-14", "2026-12-07"], [cell("s1", "2026-12-14", 3)], "2026-12-02"));
    fx.setName(STUDIO, "Studio Mac");
    await screen.findByRole("table", { name: "Reviewer by row" });
    await userEvent.click(screen.getAllByRole("button", { name: "By project" })[0]!);
    const rows = screen.getByRole("table", { name: "Reviewer by row" });
    expect(within(rows).getByText("sindri").closest("th")).toHaveTextContent("Studio Mac");
  });

  it("names a backend left out for having no data", async () => {
    setup(new TypeError("Failed to fetch"));
    await screen.findByRole("table", { name: "Reviewer by row" });
    expect(await screen.findByText("Left out: studio, no data.")).toBeInTheDocument();
  });

  it("adds both backends' test time and Ship's tests", async () => {
    setup(view(["2026-12-14", "2026-12-07"], [cell("s1", "2026-12-14", 3)], "2026-12-02"));
    const panel = await screen.findByRole("table", { name: "Time in tests by week" });
    await waitFor(() => expect(within(panel).getByText("14–20 Dec").closest("tr")).toHaveTextContent("5 min"));
    const money = screen.getByRole("table", { name: "Where the money goes by role" });
    expect(within(money).getByText("Ship's tests").closest("tr")).toHaveTextContent("5 runs");
  });
});
