import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SPEND_ROLES,
  addCost,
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
  notifyOff: [],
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
  effort: null,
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
    starts: { tokens: "2026-11-29", tester: "2026-12-02", smallBugs: "2026-12-03", seeder: "2026-12-04", tests: "2026-12-05" },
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
    show(view([cell("A", OLD)], { starts: { tokens: "2026-11-29", tester: "2026-12-02", smallBugs: "2026-12-03", seeder: "2026-12-10", tests: "2026-12-05" } }));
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

describe("Stats: what every role costs", () => {
  /** A cell whose roles are the given turns by role, with hive.cost their sum and the four check costs matching. */
  const spend = (projectId: string, week: string, turns: Record<string, number>, over: (c: StatsCell) => void = () => {}) =>
    cell(projectId, week, (c) => {
      for (const [k, n] of Object.entries(turns)) c.roles[k] = recorded(n);
      c.hive.cost = recorded(Object.values(turns).reduce((a, b) => a + b, 0));
      if (turns.reviewer) c.reviewer.cost = recorded(turns.reviewer);
      if (turns.tester) c.tester.cost = recorded(turns.tester);
      if (turns.seeder) c.seeder.cost = recorded(turns.seeder);
      if (turns["spec-reviewer"]) c.specReview.cost = recorded(turns["spec-reviewer"]);
      over(c);
    });
  const MONEY = "Where the money goes by role";
  const dollarsIn = (tr: HTMLElement) => within(tr).getAllByRole("cell")[4]!.textContent;
  const names = () =>
    within(table(MONEY))
      .getAllByRole("row")
      .slice(1, -2)
      .map((r) => within(r).getByRole("rowheader").textContent);

  it("puts Where the money goes first, with the hive's spend", async () => {
    show(view([spend("A", THIS, { developer: 3, reviewer: 1 })]));
    await screen.findByRole("table", { name: MONEY });
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe("Where the money goes");
    expect(headings.indexOf("Where the money goes")).toBeLessThan(headings.indexOf("Cost against catches"));
    expect(screen.getByRole("region", { name: "Where the money goes" }).textContent).toContain("The hive's spend≈ $16.00");
  });

  it("lists all 15 rows in order with true zeros, and adds an unknown role after Committer", async () => {
    show(view([spend("A", THIS, { developer: 3, manager: 1 })]));
    await screen.findByRole("table", { name: MONEY });
    const list = names();
    expect(list).toHaveLength(16);
    expect(list[0]).toBe("Product owner");
    expect(list[14]).toBe("Committer");
    expect(list[15]).toBe("manager");
    const owner = within(table(MONEY)).getByText("Product owner").closest("tr")!;
    const cells = within(owner).getAllByRole("cell").map((c) => c.textContent);
    expect(cells[0]).toBe("0");
    expect(cells[1]).toBe("0 min");
    expect(cells[4]).toBe("≈ $0.00");
    expect(cells[5]).toContain("–");
  });

  it("makes the four check roles add up to The four roles together, and marks the riders", async () => {
    show(view([spend("A", THIS, { reviewer: 1, tester: 2, seeder: 1, "spec-reviewer": 1, developer: 5, "spec-keeper": 1 })]));
    await screen.findByRole("table", { name: MONEY });
    const sum = ["Reviewer", "Tester", "Seeder", "Blind spec review"].reduce((n, name) => {
      const tr = within(table(MONEY)).getByText(name).closest("tr")!;
      return n + Number(dollarsIn(tr)!.replace(/[^0-9.]/g, ""));
    }, 0);
    expect(sum).toBe(20);
    const overview = screen.getByRole("region", { name: "Cost against catches" });
    expect(overview.textContent).toContain("The four roles together≈ $20.00");
    for (const name of ["Applying the review", "Spec keeper", "Feedback reader", "Spec amender"]) {
      expect(within(within(table(MONEY)).getByText(name).closest("tr")!).getByText("In the spec writer's session")).toBeInTheDocument();
    }
    expect(within(within(table(MONEY)).getByText("Developer").closest("tr")!).queryByText("In the spec writer's session")).toBeNull();
  });

  it("reads 100% on the Total row, and – everywhere when the hive's dollars are 0", async () => {
    const { unmount } = show(view([spend("A", THIS, { developer: 3, reviewer: 1 })]));
    await screen.findByRole("table", { name: MONEY });
    const total = within(table(MONEY)).getByText("Total").closest("tr")!;
    expect(total.textContent).toContain("100%");
    expect(dollarsIn(total)).toBe("≈ $16.00");
    expect(within(within(table(MONEY)).getByText("Developer").closest("tr")!).getByText("75%")).toBeInTheDocument();
    unmount();
    show(view([spend("A", THIS, { developer: 1 }, (c) => (c.hive.cost = recorded(1, { models: {} })))]));
    const zero = await screen.findByRole("table", { name: MONEY });
    expect(within(zero).queryByText("100%")).toBeNull();
    expect(within(zero).queryByText("75%")).toBeNull();
  });

  it("reads Not recorded in a row whose tokens weren't recorded", async () => {
    show(
      view([
        spend("A", THIS, { developer: 3, reviewer: 1 }, (c) => {
          c.roles.reviewer = recorded(1, { models: {}, tokensMissing: 1 });
        }),
      ]),
    );
    await screen.findByRole("table", { name: MONEY });
    const row = within(table(MONEY)).getByText("Reviewer").closest("tr")!;
    expect(within(row).getAllByText("Not recorded").length).toBeGreaterThanOrEqual(2);
    expect(dollarsIn(row)).toBe("Not recorded");
  });

  it("titles the matrix by week and by project, one row per shown project", async () => {
    show(view([spend("A", THIS, { developer: 1 }), spend("B", THIS, { developer: 2 })]));
    await screen.findByRole("table", { name: "Every role by week" });
    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    const matrix = table("Every role by project");
    expect(screen.getByRole("heading", { name: "Every role by project" })).toBeInTheDocument();
    expect(within(matrix).getAllByRole("row")).toHaveLength(1 + 2 + 1);
  });

  it("makes each matrix row's Total the sum of its cells, and the rows add up to the Total row", async () => {
    show(view([spend("A", THIS, { developer: 1, planner: 2 }), spend("A", LAST, { developer: 3 })]));
    const matrix = await screen.findByRole("table", { name: "Every role by week" });
    const dollars = (tr: HTMLElement) =>
      within(tr)
        .getAllByRole("cell")
        .map((c) => Number(c.textContent!.replace(/[^0-9.]/g, "") || 0));
    const rows = within(matrix).getAllByRole("row").slice(1);
    for (const tr of rows) {
      const d = dollars(tr);
      expect(d.slice(0, -1).reduce((a, b) => a + b, 0)).toBeCloseTo(d.at(-1)!);
    }
    const body = rows.slice(0, -1).map((r) => dollars(r).at(-1)!);
    expect(body.reduce((a, b) => a + b, 0)).toBeCloseTo(dollars(rows.at(-1)!).at(-1)!);
  });

  it("drops every figure of an unticked project in both panels", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["B"]));
    show(view([spend("A", THIS, { developer: 1 }), spend("B", THIS, { developer: 3 })]));
    const money = await screen.findByRole("table", { name: MONEY });
    expect(within(money).getByText("Total").closest("tr")!.textContent).toContain("≈ $4.00");
    const matrix = table("Every role by week");
    expect(within(within(matrix).getByRole("rowheader", { name: "Total" }).closest("tr")!).getAllByRole("cell").at(-1)!.textContent).toBe("≈ $4.00");
  });

  it("shades a matrix cell by its share of the row, and leaves Total and a zero row unshaded", async () => {
    show(view([spend("A", THIS, { developer: 3, planner: 7 }), spend("A", LAST, { developer: 1 }, (c) => (c.hive.cost = recorded(1, { models: {} })))]));
    const matrix = await screen.findByRole("table", { name: "Every role by week" });
    const row = within(matrix).getByText("14–20 Dec").closest("tr")!;
    const cells = within(row).getAllByRole("cell");
    const dev = cells[SPEND_ROLES.indexOf("developer")]!;
    expect(dev).toHaveAttribute("data-share", "3");
    expect(dev).toHaveAttribute("title", "30% of the row");
    expect(cells[0]).toHaveTextContent("–");
    expect(cells.at(-1)).not.toHaveAttribute("data-share");
    const zero = within(within(matrix).getByText("7–13 Dec").closest("tr")!).getAllByRole("cell");
    expect(zero[0]).toHaveAttribute("data-share", "0");
  });

  it("reads Not recorded in a matrix week with no token counts, and says where counts start", async () => {
    show(view([cell("A", OLD, (c) => {
      c.roles.developer = recorded(2, { models: {}, tokensMissing: 2 });
      c.hive.cost = recorded(2, { models: {}, tokensMissing: 2 });
    })], { starts: { tokens: "2026-12-01", tester: null, smallBugs: null, seeder: null, tests: null } }));
    const matrix = await screen.findByRole("table", { name: "Every role by week" });
    const row = within(matrix).getByText("30 Nov – 6 Dec").closest("tr")!;
    expect(within(row).getAllByText("Not recorded").length).toBeGreaterThanOrEqual(2);
    expect(row.textContent).not.toContain("$0");
    expect(within(row).getByText("Token counts from 1 Dec")).toBeInTheDocument();
  });

  it("says the new subtitle and folds in Roles and Share of the hive's spend", async () => {
    show(view([cell("A", THIS)]));
    await screen.findByRole("table", { name: MONEY });
    expect(
      screen.getByText(
        "What every role costs, and what the reviewer, tester, seeder and blind spec review catch for theirs. Dollars are estimated at API list prices, from the Tokens page's table.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Roles")).toBeInTheDocument();
    expect(screen.getAllByText("Share of the hive's spend").length).toBeGreaterThan(1);
  });
});

describe("Stats: time in tests", () => {
  const MONEY = "Where the money goes by role";
  const dev = (c: StatsCell, testMs: number, testMissing = 0) => {
    c.roles.developer = recorded(2, { ms: 10 * 60000, testMs, testMissing });
    c.hive.cost = addCost(c.hive.cost, c.roles.developer);
  };
  const cells = () => [
    cell("A", THIS, (c) => {
      dev(c, 4 * 60000);
      c.roles.reviewer = recorded(1, { ms: 10 * 60000, testMs: 0, testMissing: 1 });
      c.hive.cost = addCost(c.hive.cost, c.roles.reviewer);
      c.shipTests = { runs: 3, ms: 6 * 60000 };
    }),
    cell("B", LAST, (c) => {
      dev(c, 2 * 60000);
    }),
  ];

  it("shows each role's test time with its share, and Not recorded for old turns", async () => {
    show(view(cells()));
    await screen.findByRole("table", { name: MONEY });
    expect(within(table(MONEY)).getByText("Of which tests")).toBeInTheDocument();
    const devRow = within(table(MONEY)).getByText("Developer").closest("tr")!;
    expect(devRow).toHaveTextContent("6 min");
    expect(devRow).toHaveTextContent("30% of its time");
    const rev = within(table(MONEY)).getByText("Reviewer").closest("tr")!;
    expect(within(rev).getAllByText("Not recorded").length).toBeGreaterThan(0);
  });

  it("puts Ship's tests under the Total, with runs and time but no tokens, dollars or share", async () => {
    show(view(cells()));
    await screen.findByRole("table", { name: MONEY });
    const ship = within(table(MONEY)).getByText("Ship's tests").closest("tr")!;
    expect(ship).toHaveTextContent("3 runs");
    expect(ship.textContent).not.toContain("$");
    expect(within(ship).getAllByText("6 min")).toHaveLength(2);
    expect(within(ship).getAllByText("–").length).toBe(3);
    const total = within(table(MONEY)).getByText("Total").closest("tr")!;
    // Roles' time is 20 + 10 = 30 min; Ship's 6 min isn't in it.
    expect(total).toHaveTextContent("30 min");
    expect(total).not.toHaveTextContent("36 min");
    expect(screen.getByText(/Ship's tests are the hive's runs of the tests/)).toBeInTheDocument();
  });

  it("lists in the panel only the roles with test time, then Ship's tests and Total, by week", async () => {
    show(view(cells()));
    const panel = await screen.findByRole("table", { name: "Time in tests by week" });
    const heads = within(panel).getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads).toEqual(["Week", "Developer", "Ship's tests", "Total"]);
    const row = within(panel).getByText("14–20 Dec").closest("tr")!;
    expect(row).toHaveTextContent("4 min");
    expect(row).toHaveTextContent("6 min");
    expect(row).toHaveTextContent("10 min");
    expect(within(panel).getByText("7–13 Dec").closest("tr")).toHaveTextContent("2 min");
  });

  it("notes where test time starts, and regroups by project", async () => {
    show(view(cells(), { starts: { tokens: "2026-11-29", tester: null, smallBugs: null, seeder: null, tests: "2026-12-10" } }));
    const panel = await screen.findByRole("table", { name: "Time in tests by week" });
    expect(within(panel).getByText("Test time recorded from 10 Dec")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    const byProject = screen.getByRole("table", { name: "Time in tests by project" });
    expect(within(byProject).getByText("alpha").closest("tr")).toHaveTextContent("4 min");
    expect(within(byProject).getByText("beta").closest("tr")).toHaveTextContent("2 min");
  });
});
