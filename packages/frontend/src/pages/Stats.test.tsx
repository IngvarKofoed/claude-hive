import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptyCell,
  emptyCost,
  type BoardResponse,
  type Cost,
  type ProjectSummary,
  type RoleInfo,
  type StatsCell,
  type StatsView,
} from "@hive/shared";

vi.mock("../api/events", () => ({
  useHiveEvents: () => {},
  useStreamOpen: () => {},
  subscribe: () => () => {},
  onStreamOpen: () => () => {},
}));
vi.mock("../components/Header", () => ({ Header: () => null }));

import { api } from "../api/client";
import { PROJECT_FILTER_KEY, ProjectFilterProvider } from "../components/projectFilterContext";
import { Stats } from "./Stats";

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notify: true,
  notifyPhone: true,
  icon: null,
  color: "blue",
});
const A = project("A", "alpha");
const B = project("B", "beta");

const OPUS = "claude-opus-5-5";
/** A recorded cost of `turns` turns, a million input tokens each (4 dollars on Opus). */
const recorded = (turns: number, over: Partial<Cost> = {}): Cost => ({
  ...emptyCost(),
  turns,
  ms: turns * 60000,
  models: { [OPUS]: { input: turns * 1_000_000, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 } },
  ...over,
});

function cell(projectId: string, week: string, edit: (c: StatsCell) => void = () => {}): StatsCell {
  const c = emptyCell(projectId, week);
  edit(c);
  return c;
}

const role = (name: string, description: string): RoleInfo => ({
  name,
  lane: "check",
  model: "opus",
  kind: "work",
  description,
  instructions: "",
  extras: [],
  report: null,
  tools: [],
  taskTools: false,
  browser: false,
});
const ROLES: RoleInfo[] = [
  role("reviewer", "Reads the whole branch against main."),
  role("tester", "Opens the app and checks each bullet."),
  role("seeder", "Puts test data in the app."),
  role("spec-reviewer", "Reads the spec blind."),
];

const THIS = "2026-12-14";
const LAST = "2026-12-07";
const OLD = "2026-11-30";

function view(cells: StatsCell[], over: Partial<StatsView> = {}): StatsView {
  return {
    weeks: [THIS, LAST, OLD],
    cells,
    starts: { tokens: "2026-11-29", tester: "2026-12-02", smallBugs: "2026-12-03", seeder: "2026-12-04" },
    ...over,
  };
}

function show(v: StatsView, projects: ProjectSummary[] = [A, B]) {
  vi.spyOn(api, "stats").mockResolvedValue(v);
  vi.spyOn(api, "roles").mockResolvedValue({ roles: ROLES });
  vi.spyOn(api, "board").mockResolvedValue({ projects, cards: [], chats: [] } satisfies BoardResponse);
  return render(
    <MemoryRouter>
      <ProjectFilterProvider>
        <Stats />
      </ProjectFilterProvider>
    </MemoryRouter>,
  );
}

const table = (name: string) => screen.getByRole("table", { name });
const rowOf = (name: string, label: string) => within(table(name)).getByText(label).closest("tr")!;

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("Stats: what wasn't recorded", () => {
  it("shows Not recorded, never 0, in a week whose turns all lack a token count", async () => {
    show(
      view([
        cell("A", OLD, (c) => {
          c.reviewer.cost = recorded(2, { models: {}, tokensMissing: 2 });
          c.reviewer.rounds = 2;
        }),
      ]),
    );
    await screen.findByRole("table", { name: "Reviewer by row" });
    const row = rowOf("Reviewer by row", "30 Nov – 6 Dec");
    expect(within(row).getAllByText("Not recorded").length).toBeGreaterThanOrEqual(2);
    expect(row.textContent).not.toContain("$0");
    // Nor on the panel's head and its Rounds tile, which carry the role's whole cost (the empty weeks' $0.00 below
    // them is a true 0).
    const panel = screen.getByRole("region", { name: "Reviewer" });
    const aboveTable = panel.textContent!.split("Week")[0]!;
    expect(aboveTable).toContain("Rounds2Not recorded");
    expect(aboveTable).not.toMatch(/\$0\.00/);
  });

  it("says Not recorded: before the tester across the Tester row of a week with only such rounds", async () => {
    show(
      view([
        cell("A", OLD, (c) => {
          c.reviewer.rounds = 2;
          c.tester.before = 2;
        }),
      ]),
    );
    await screen.findByRole("table", { name: "Tester by row" });
    expect(within(rowOf("Tester by row", "30 Nov – 6 Dec")).getByText("Not recorded: before the tester")).toBeInTheDocument();
  });

  it("says n before the tester under Rounds when only some rounds are from before it", async () => {
    show(
      view([
        cell("A", LAST, (c) => {
          c.reviewer.rounds = 3;
          c.tester.before = 1;
          c.tester.outcomes.checked = 2;
        }),
      ]),
    );
    await screen.findByRole("table", { name: "Tester by row" });
    expect(within(rowOf("Tester by row", "7–13 Dec")).getByText("1 before the tester")).toBeInTheDocument();
  });

  it("says some not recorded under a partial figure", async () => {
    show(
      view([
        cell("A", LAST, (c) => {
          c.reviewer.cost = recorded(2, { tokensMissing: 1 });
          c.reviewer.rounds = 2;
        }),
      ]),
    );
    await screen.findByRole("table", { name: "Reviewer by row" });
    expect(within(rowOf("Reviewer by row", "7–13 Dec")).getAllByText("some not recorded").length).toBeGreaterThan(0);
  });

  it("says Not recorded: before the seeder on a week before the first seeder session", async () => {
    show(view([cell("A", OLD)], { starts: { tokens: "2026-11-29", tester: "2026-12-02", smallBugs: "2026-12-03", seeder: "2026-12-10" } }));
    await screen.findByRole("table", { name: "Seeder by row" });
    expect(within(rowOf("Seeder by row", "30 Nov – 6 Dec")).getByText("Not recorded: before the seeder")).toBeInTheDocument();
    expect(within(rowOf("Seeder by row", "14–20 Dec")).queryByText("Not recorded: before the seeder")).toBeNull();
  });

  it("names the start under the week it falls in", async () => {
    show(view([cell("A", OLD)]));
    await screen.findByRole("table", { name: "Tester by row" });
    expect(within(rowOf("Tester by row", "30 Nov – 6 Dec")).getByText("Tester from 2 Dec")).toBeInTheDocument();
    expect(within(rowOf("Tester by row", "14–20 Dec")).getByText("This week, so far")).toBeInTheDocument();
  });
});

describe("Stats: the Projects filter and the rows", () => {
  const cells = [
    cell("A", THIS, (c) => {
      c.reviewer.bugs = 3;
      c.reviewer.rounds = 1;
    }),
    cell("B", THIS, (c) => {
      c.reviewer.bugs = 10;
      c.reviewer.rounds = 1;
    }),
  ];

  it("sums every project with no filter", async () => {
    show(view(cells));
    await screen.findByRole("table", { name: "Reviewer by row" });
    expect(screen.queryByText(/projects shown, from the Projects filter/)).toBeNull();
    const total = rowOf("Reviewer by row", "Total");
    expect(within(total).getAllByRole("cell")[5]!.textContent).toBe("13");
  });

  it("drops to the shown project, says so with Show all, and lists one row per shown project", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["B"]));
    show(view(cells));
    expect(await screen.findByText(/1 of 2 projects shown, from the Projects filter\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show all" })).toBeInTheDocument();
    expect(within(rowOf("Reviewer by row", "Total")).getAllByRole("cell")[5]!.textContent).toBe("3");

    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    const reviewer = table("Reviewer by row");
    const body = within(reviewer).getAllByRole("row").slice(1);
    expect(body).toHaveLength(2);
    expect(within(body[0]!).getByText("alpha")).toBeInTheDocument();
    expect(within(reviewer).queryByText("beta")).toBeNull();
    expect(within(body[0]!).getAllByRole("cell")[5]!.textContent).toBe(within(body[1]!).getAllByRole("cell")[5]!.textContent);

    await userEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(screen.queryByText(/projects shown, from the Projects filter/)).toBeNull());
    expect(within(table("Reviewer by row")).getByText("beta")).toBeInTheDocument();
  });

  it("opens By week and keeps the choice pressed", async () => {
    show(view(cells));
    await screen.findByRole("table", { name: "Reviewer by row" });
    expect(screen.getByRole("button", { name: "By week" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    expect(screen.getByRole("button", { name: "By project" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Stats: the panels", () => {
  it("shows each role's description from the roles list", async () => {
    show(view([cell("A", THIS)]));
    await screen.findByText("Reads the whole branch against main.");
    expect(screen.getByText("Opens the app and checks each bullet.")).toBeInTheDocument();
    expect(screen.getByText("Puts test data in the app.")).toBeInTheDocument();
    expect(screen.getByText("Reads the spec blind.")).toBeInTheDocument();
  });

  it("lists every reason the tester didn't run, with its count", async () => {
    show(
      view([
        cell("A", THIS, (c) => {
          c.tester.outcomes = { checked: 4, "no-page": 1, "setup-failed": 2, "app-failed": 3, "didnt-finish": 4, "nothing-to-check": 5 };
          c.reviewer.rounds = 19;
        }),
      ]),
    );
    const tile = await screen.findByLabelText("Didn't run");
    for (const line of [
      "No page to open: 1",
      "Setup failed: 2",
      "App didn't come up: 3",
      "Moved on before it reported: 4",
      "Nothing to check: 5",
    ]) {
      expect(within(tile).getByText(line)).toBeInTheDocument();
    }
  });

  it("says the seeder costs only", async () => {
    show(view([cell("A", THIS)]));
    expect(await screen.findByText("Cost only: it catches nothing itself.")).toBeInTheDocument();
  });
});

describe("Stats: Found in Try it and cost per catch", () => {
  it("says n of m Send backs read only when some weren't", async () => {
    show(
      view([
        cell("A", THIS, (c) => {
          c.missed = { sendBacks: 3, read: 2, bugs: 4 };
        }),
      ]),
    );
    const check = await screen.findByRole("table", { name: "What Check caught and missed" });
    expect(within(check).getAllByText("2 of 3 Send backs read").length).toBeGreaterThan(0);
  });

  it("leaves it out when every Send back was read", async () => {
    show(
      view([
        cell("A", THIS, (c) => {
          c.missed = { sendBacks: 3, read: 3, bugs: 4 };
        }),
      ]),
    );
    await screen.findByRole("table", { name: "What Check caught and missed" });
    expect(screen.queryByText(/Send backs read/)).toBeNull();
  });

  it("shows the coverage line only when a cell was left out", async () => {
    const withCatch = (project: string, tokensMissing: number) =>
      cell(project, THIS, (c) => {
        c.reviewer.cost = recorded(1, { tokensMissing });
        c.reviewer.rounds = 1;
        c.reviewer.bugs = 2;
      });
    const { unmount } = show(view([withCatch("A", 0), withCatch("B", 1)]));
    const overview = await screen.findByRole("table", { name: "Cost against catches by role" });
    expect(within(overview).getAllByText("from 1 of 2 project-weeks").length).toBeGreaterThan(0);
    unmount();
    show(view([withCatch("A", 0), withCatch("B", 0)]));
    const again = await screen.findByRole("table", { name: "Cost against catches by role" });
    expect(within(again).queryByText(/from \d+ of \d+/)).toBeNull();
    expect(within(again).getAllByText("≈ $2.00").length).toBeGreaterThan(0);
  });
});
