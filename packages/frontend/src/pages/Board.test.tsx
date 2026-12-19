import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LANES, type BinEntry, type BoardResponse, type CardSummary, type HiveEvent, type ProjectSummary } from "@hive/shared";

// Subscribes in an effect, as the real hook does, so the Board and the Projects filter both hear every event.
const listeners = new Set<(event: HiveEvent) => void>();
vi.mock("../api/events", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    useHiveEvents: (handler: (event: HiveEvent) => void) => {
      const ref = useRef(handler);
      ref.current = handler;
      useEffect(() => {
        const listener = (event: HiveEvent) => ref.current(event);
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      }, []);
    },
    useStreamOpen: () => {},
    subscribe: (listener: (event: HiveEvent) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onStreamOpen: () => () => {},
  };
});

import { api } from "../api/client";
import { MAX_PANEL_COLUMNS } from "../components/panelColumns";
import { AddProjectProvider } from "../components/addProjectContext";
import { NewIdeaProvider } from "../components/newIdeaContext";
import { PROJECT_FILTER_KEY, ProjectFilterProvider } from "../components/projectFilterContext";
import { PHONE_QUERY } from "../components/phone";
import { clockTime } from "../components/usageTime";
import { mockMedia } from "../test-setup";
import { Board, BY_LANE_NEEDS_WIDTH, COMPACT_KEY, LAYOUT_KEY, PHASE_BANDS } from "./Board";

const card = (id: string, lane: CardSummary["lane"], state: CardSummary["state"] = "needs-you"): CardSummary => ({
  id,
  projectId: "p1",
  title: `Card ${id}`,
  lane,
  state,
  moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
});

const board: BoardResponse = {
  projects: [{ id: "p1", name: "flux", path: "~/work/flux", trustWarning: false, notify: true, notifyPhone: true, icon: null, color: "blue" }],
  cards: [card("i1", "ideas"), card("r1", "refine"), card("b1", "build", "working")],
  chats: [],
};

/** A CSS module's text, read as the styling rules test reads it. */
const css = (name: string) =>
  Object.entries(import.meta.glob<string>("../**/*.module.css", { query: "?raw", import: "default", eager: true })).find(
    ([path]) => path.endsWith(name),
  )![1];

/** One rule's body, from its selector to its closing brace. */
const rule = (source: string, selector: string) =>
  source.slice(source.indexOf(`${selector} {`), source.indexOf("}", source.indexOf(`${selector} {`)));

function emit(event: HiveEvent) {
  act(() => {
    for (const listener of listeners) listener(event);
  });
}

async function renderBoard() {
  const view = render(
    <MemoryRouter>
      <Board />
    </MemoryRouter>,
  );
  await screen.findByText(/1 project/);
  return view;
}

describe("Board", () => {
  beforeEach(() => {
    localStorage.clear();
    listeners.clear();
    vi.spyOn(api, "board").mockResolvedValue(board);
    vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
  });
  afterEach(() => vi.restoreAllMocks());

  it("opens By lane when nothing is stored, with the phase bands over the lanes", async () => {
    await renderBoard();
    expect(screen.getByRole("button", { name: "By lane" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("group", { name: "flux, Refine" })).toBeInTheDocument();
    expect(screen.getByText("with you")).toBeInTheDocument();
    expect(screen.getAllByText("hands off")).toHaveLength(2);
  });

  it("switches to By project, and opens there next time", async () => {
    const { unmount } = await renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    expect(screen.getByRole("region", { name: "flux" })).toBeInTheDocument();
    expect(screen.queryByText("with you")).toBeNull();
    expect(localStorage.getItem(LAYOUT_KEY)).toBe("project");
    unmount();

    await renderBoard();
    expect(screen.getByRole("button", { name: "By project" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("region", { name: "flux" })).toBeInTheDocument();
  });

  it("opens By lane, and still switches, when storage refuses", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    await renderBoard();
    expect(screen.getByRole("button", { name: "By lane" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    expect(screen.getByRole("region", { name: "flux" })).toBeInTheDocument();
  });

  it("keeps the summary line in step with the badges", async () => {
    await renderBoard();
    // The idea doesn't count; Refine does; Build is working.
    expect(screen.getByText("1 project · 2 cards in progress · 1 waiting for you")).toBeInTheDocument();
    emit({ type: "card.updated", card: card("b1", "build", "needs-you") });
    expect(screen.getByText("1 project · 2 cards in progress · 2 waiting for you")).toBeInTheDocument();
    expect(screen.getAllByText("● needs you")).toHaveLength(2);
  });

  it("starts an idea from its panel with the same move as the drag, and shows a refusal above the board", async () => {
    localStorage.setItem(LAYOUT_KEY, "project");
    const move = vi.spyOn(api, "moveCard").mockRejectedValue(new Error("This card is already moving."));
    await renderBoard();
    const panel = screen.getByRole("region", { name: "flux" });
    await userEvent.click(within(panel).getByRole("button", { name: "Start" }));
    expect(move).toHaveBeenCalledWith("i1", { lane: "refine" });
    expect(await screen.findByRole("alert")).toHaveTextContent("This card is already moving.");
  });

  it("puts ● on the Chat button of the project whose chat asks, in both layouts, and leaves the For you count alone", async () => {
    await renderBoard();
    const waiting = "1 project · 2 cards in progress · 1 waiting for you";
    expect(screen.queryByRole("button", { name: "Chat, a question waits" })).toBeNull();
    const chat = { id: "ch1", projectId: "p1", title: "How", state: "asking", updatedAt: "t" } as const;
    emit({ type: "projectChat.updated", chat });
    expect(screen.getByRole("button", { name: "Chat, a question waits" })).toHaveTextContent("●");
    expect(screen.getByText(waiting)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Home, \d+ waiting/ })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    expect(screen.getByRole("button", { name: "Chat, a question waits" })).toBeInTheDocument();
    expect(screen.getByText(waiting)).toBeInTheDocument();

    emit({ type: "projectChat.updated", chat: { ...chat, state: "idle" } });
    expect(screen.queryByRole("button", { name: "Chat, a question waits" })).toBeNull();
    emit({ type: "projectChat.updated", chat });
    emit({ type: "projectChat.deleted", chatId: "ch1" });
    expect(screen.queryByRole("button", { name: "Chat, a question waits" })).toBeNull();
  });

  it("starts with the chats the board came with", async () => {
    vi.spyOn(api, "board").mockResolvedValue({
      ...board,
      chats: [{ id: "ch2", projectId: "p1", title: "Q", state: "asking", updatedAt: "t" }],
    });
    await renderBoard();
    expect(screen.getByRole("button", { name: "Chat, a question waits" })).toBeInTheDocument();
  });

  describe("Compact", () => {
    it("is a button in By lane, off by default, and absent in By project", async () => {
      await renderBoard();
      expect(screen.getByRole("button", { name: "Compact" })).toHaveAttribute("aria-pressed", "false");
      await userEvent.click(screen.getByRole("button", { name: "By project" }));
      expect(screen.queryByRole("button", { name: "Compact" })).toBeNull();
    });

    it("is remembered, across a remount and a trip to By project", async () => {
      const { unmount } = await renderBoard();
      await userEvent.click(screen.getByRole("button", { name: "Compact" }));
      expect(screen.getByRole("button", { name: "Compact" })).toHaveAttribute("aria-pressed", "true");
      expect(localStorage.getItem(COMPACT_KEY)).toBe("on");
      await userEvent.click(screen.getByRole("button", { name: "By project" }));
      await userEvent.click(screen.getByRole("button", { name: "By lane" }));
      expect(screen.getByRole("button", { name: "Compact" })).toHaveAttribute("aria-pressed", "true");
      unmount();
      await renderBoard();
      expect(screen.getByRole("button", { name: "Compact" })).toHaveAttribute("aria-pressed", "true");
      await userEvent.click(screen.getByRole("button", { name: "Compact" }));
      expect(localStorage.getItem(COMPACT_KEY)).toBe("off");
    });

    it("starts off, and still toggles, when storage refuses", async () => {
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("blocked");
      });
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("blocked");
      });
      await renderBoard();
      expect(screen.getByRole("button", { name: "Compact" })).toHaveAttribute("aria-pressed", "false");
      await userEvent.click(screen.getByRole("button", { name: "Compact" }));
      expect(screen.getByRole("button", { name: "Compact" })).toHaveAttribute("aria-pressed", "true");
    });

    it("shows each lane header as the lane's name alone, with who works in it as its title", async () => {
      localStorage.setItem(COMPACT_KEY, "on");
      await renderBoard();
      expect(screen.getByTitle("you ⇄ product owner")).toBeInTheDocument();
      expect(screen.queryByText("you ⇄ product owner")).toBeNull();
      const headRow = screen.getByText("Projects").parentElement!;
      const laneCells = Array.from(headRow.children).slice(1);
      expect(
        laneCells.map((cell) => ({ text: cell.textContent, spans: cell.children.length, title: cell.getAttribute("title") })),
      ).toEqual(LANES.map((lane) => ({ text: lane.name, spans: 1, title: lane.who || null })));
    });

    it("shows the who as text when off", async () => {
      await renderBoard();
      expect(screen.getByText("you ⇄ product owner")).toBeInTheDocument();
      expect(screen.queryByTitle("you ⇄ product owner")).toBeNull();
    });

    it("still moves an idea to Refine by drag and by Start", async () => {
      localStorage.setItem(COMPACT_KEY, "on");
      const move = vi.spyOn(api, "moveCard").mockResolvedValue({} as never);
      await renderBoard();
      const tile = screen.getByRole("button", { name: "Card i1" }).closest("article")!;
      const data: Record<string, string> = {};
      const dataTransfer = {
        setData: (k: string, v: string) => (data[k] = v),
        getData: (k: string) => data[k],
        effectAllowed: "",
      };
      fireEvent.dragStart(tile, { dataTransfer });
      const refine = screen.getByRole("group", { name: "flux, Refine" });
      fireEvent.dragOver(refine, { dataTransfer });
      fireEvent.drop(refine, { dataTransfer });
      expect(move).toHaveBeenCalledWith("i1", { lane: "refine" });
      move.mockClear();
      await userEvent.click(screen.getByRole("button", { name: "Start" }));
      expect(move).toHaveBeenCalledWith("i1", { lane: "refine" });
    });
  });

  it("keeps Compact off's column template, and shares one template across the rows", () => {
    const board = css("Board.module.css");
    expect(rule(board, ".grid")).toContain("--board-columns: var(--project-col-width) repeat(10, var(--lane-width));");
    for (const selector of [".bandRow", ".headRow"]) {
      expect(rule(board, selector)).toContain("grid-template-columns: var(--board-columns);");
    }
    expect(rule(css("ProjectRow.module.css"), ".row")).toContain("grid-template-columns: var(--board-columns);");
  });

  it("shows each By lane header as the lane's name and who works in it, and nothing else", async () => {
    await renderBoard();
    const headRow = screen.getByText("Projects").parentElement!;
    const laneCells = Array.from(headRow.children).slice(1);
    expect(laneCells.map((cell) => ({ text: cell.textContent, spans: cell.children.length }))).toEqual(
      LANES.map((lane) => ({ text: lane.name + lane.who, spans: lane.who ? 2 : 1 })),
    );
  });

  it("has bands that cover every lane once, in order", () => {
    expect(PHASE_BANDS.flatMap((band) => band.lanes)).toEqual(LANES.map((lane) => lane.id));
  });

  it("holds only the heading and the layout switches in its toolbar", async () => {
    await renderBoard();
    const main = screen.getByRole("main");
    const toolbar = main.firstElementChild as HTMLElement;
    expect(within(toolbar).getByRole("heading", { name: "Board" })).toBeInTheDocument();
    expect(within(toolbar).getByRole("group", { name: "Board layout" })).toBeInTheDocument();
    expect(within(toolbar).getAllByRole("button").map((b) => b.textContent)).toEqual(["By lane", "By project", "Compact"]);
    expect(toolbar.querySelector("form, input")).toBeNull();
    expect(screen.queryByLabelText("Project path")).toBeNull();
    expect(within(main).queryByRole("button", { name: /^Add project/ })).toBeNull();
  });

  it("with no projects, says how to add one, and its link opens the Add project dialog", async () => {
    vi.spyOn(api, "board").mockResolvedValue({ projects: [], cards: [], chats: [] });
    render(
      <MemoryRouter>
        <ProjectFilterProvider>
          <NewIdeaProvider>
            <AddProjectProvider>
              <Board />
            </AddProjectProvider>
          </NewIdeaProvider>
        </ProjectFilterProvider>
      </MemoryRouter>,
    );
    const empty = await screen.findByText(/^No projects yet\./);
    expect(empty).toHaveTextContent(
      "No projects yet. Add a git repository with Add project… in the header's Projects selector to start.",
    );
    await userEvent.click(within(empty).getByRole("button", { name: "Add project…" }));
    const dialog = screen.getByRole("form", { name: "Add project" });
    expect(within(dialog).getByLabelText("Project path")).toHaveFocus();
    expect(screen.getByRole("button", { name: "Projects" })).toHaveAttribute("aria-controls", dialog.id);
  });
});

describe("Board under the Projects filter", () => {
  const project = (id: string): ProjectSummary => ({ id, name: id, path: `/r/${id}`, trustWarning: false, notify: true, notifyPhone: true, icon: null, color: "blue" });
  const inProject = (projectId: string, c: CardSummary): CardSummary => ({ ...c, projectId });
  const three: BoardResponse = {
    projects: [project("A"), project("B"), project("C")],
    cards: [
      inProject("A", card("r1", "refine")),
      inProject("A", card("b1", "build", "working")),
      inProject("B", card("t1", "tryit")),
      inProject("C", card("i1", "ideas")),
    ],
    chats: [],
  };
  const four: BoardResponse = { ...three, projects: [...three.projects, project("D")] };

  beforeEach(() => {
    localStorage.clear();
    listeners.clear();
    vi.spyOn(api, "board").mockResolvedValue(three);
  });
  afterEach(() => vi.restoreAllMocks());

  async function renderFiltered(summary: string | RegExp) {
    const view = render(
      <MemoryRouter>
        <ProjectFilterProvider>
          <NewIdeaProvider>
            <AddProjectProvider>
              <Board />
            </AddProjectProvider>
          </NewIdeaProvider>
        </ProjectFilterProvider>
      </MemoryRouter>,
    );
    await screen.findByText(summary);
    return view;
  }

  it("shows only the shown projects, By lane and By project, and counts the hidden ones' waiting cards", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["B", "C"]));
    await renderFiltered("1 of 3 projects shown · 2 cards in progress · 1 waiting for you · 1 waiting in hidden projects");
    expect(screen.getByRole("group", { name: "A, Refine" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "B, Refine" })).toBeNull();
    expect(screen.queryByRole("group", { name: "C, Refine" })).toBeNull();
    expect(screen.getByRole("button", { name: "Projects: A" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    expect(screen.getByRole("region", { name: "A" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "B" })).toBeNull();
    expect(screen.queryByRole("region", { name: "C" })).toBeNull();
  });

  it("brings every row and the plain summary back on All projects", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["B", "C"]));
    await renderFiltered(/^1 of 3 projects shown/);
    await userEvent.click(screen.getByRole("button", { name: "Projects: A" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "All projects" }));
    expect(screen.getByText("3 projects · 3 cards in progress · 2 waiting for you")).toBeInTheDocument();
    for (const name of ["A", "B", "C"]) expect(screen.getByRole("group", { name: `${name}, Refine` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Projects: All projects" })).not.toHaveAttribute("data-filtered");
  });

  it("shows a project added through the selector's Add project… while the filter is on", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["B", "C"]));
    vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
    const post = vi.spyOn(api, "addProject").mockResolvedValue(four);
    await renderFiltered(/^1 of 3 projects shown/);
    await userEvent.click(screen.getByRole("button", { name: "Projects: A" }));
    await userEvent.click(screen.getByRole("button", { name: "Add project…" }));
    await userEvent.type(screen.getByLabelText("Project path"), "/r/D");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(post).toHaveBeenCalledWith({ path: "/r/D", create: false });
    await vi.waitFor(() => expect(screen.queryByRole("form", { name: "Add project" })).toBeNull());
    // The POST's board isn't applied: D shows once project.updated says so.
    expect(screen.queryByRole("group", { name: "D, Refine" })).toBeNull();
    emit({ type: "project.updated", project: project("D") });
    expect(await screen.findByRole("group", { name: "D, Refine" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "A, Refine" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "B, Refine" })).toBeNull();
    expect(screen.getByRole("button", { name: "Projects: 2 projects" })).toBeInTheDocument();
    expect(screen.getByText(/^2 of 4 projects shown/)).toBeInTheDocument();
  });

  it("stays on All projects after the only shown project is removed, when another is added", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["B", "C"]));
    await renderFiltered(/^1 of 3 projects shown/);
    emit({ type: "project.deleted", projectId: "A" });
    expect(screen.getByText("2 projects · 1 card in progress · 1 waiting for you")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Projects: All projects" })).toBeInTheDocument();
    emit({ type: "project.updated", project: project("D") });
    expect(screen.getByText("3 projects · 1 card in progress · 1 waiting for you")).toBeInTheDocument();
    for (const name of ["B", "C", "D"]) expect(screen.getByRole("group", { name: `${name}, Refine` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Projects: All projects" })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(PROJECT_FILTER_KEY)!)).toEqual([]);
  });
});

describe("Board, project events", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(api, "board").mockResolvedValue(board);
  });
  afterEach(() => vi.restoreAllMocks());

  const colors = (container: HTMLElement) =>
    [...container.querySelectorAll("[data-project-color]")].map((el) => el.getAttribute("data-project-color"));

  it("follows a project.updated recolor without a refetch, on the heading and the tiles", async () => {
    const { container } = await renderBoard();
    expect(new Set(colors(container))).toEqual(new Set(["blue"]));
    emit({ type: "project.updated", project: { ...board.projects[0]!, color: "pink" } });
    expect(new Set(colors(container))).toEqual(new Set(["pink"]));
    expect(api.board).toHaveBeenCalledTimes(1);
  });

  it("shows a project.updated icon on the heading and every tile without a refetch, By lane and By project", async () => {
    const { container } = await renderBoard();
    expect(container.querySelector("[data-project-color] svg")).toBeNull();
    const icon = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] } as ProjectSummary["icon"];
    emit({ type: "project.updated", project: { ...board.projects[0]!, icon } });
    // The heading's, and a title in each of the board's three tiles.
    expect(screen.getByRole("heading", { name: "flux" }).querySelector("svg")).not.toBeNull();
    for (const title of ["Card i1", "Card r1", "Card b1"]) {
      expect(screen.getByRole("button", { name: title }).querySelector("svg")).not.toBeNull();
    }
    expect(api.board).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    expect(screen.getByRole("heading", { name: "flux" }).querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Card i1" }).querySelector("svg")).not.toBeNull();
    emit({ type: "project.updated", project: board.projects[0]! });
    expect(container.querySelector("[data-project-color] svg")).toBeNull();
  });

  it("follows projects.reordered By lane and By project without a refetch", async () => {
    const two: BoardResponse = {
      ...board,
      projects: [...board.projects, { ...board.projects[0]!, id: "p2", name: "hive" }],
    };
    vi.spyOn(api, "board").mockResolvedValue(two);
    await renderBoard().catch(() => null);
    const lane = () => screen.getAllByRole("group", { name: /, Refine$/ }).map((g) => g.getAttribute("aria-label"));
    expect(lane()).toEqual(["flux, Refine", "hive, Refine"]);
    emit({ type: "projects.reordered", projectIds: ["p2", "p1"] });
    expect(lane()).toEqual(["hive, Refine", "flux, Refine"]);
    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    const panels = () => screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"));
    expect(panels()).toEqual(["hive", "flux"]);
    emit({ type: "projects.reordered", projectIds: ["p1", "p2"] });
    expect(panels()).toEqual(["flux", "hive"]);
    expect(api.board).toHaveBeenCalledTimes(1);
  });

  it("drops a project and its cards on project.deleted", async () => {
    await renderBoard();
    expect(screen.getByText("Card r1")).toBeInTheDocument();
    emit({ type: "project.deleted", projectId: "p1" });
    expect(screen.queryByText("Card r1")).toBeNull();
    expect(screen.queryByRole("group", { name: "flux, Refine" })).toBeNull();
  });
});

// docs/specs/2026-11-29-by-project-columns-follow-the-number-of.md: the panels' columns follow the projects shown and
// how many 400px panels fit. jsdom measures nothing, so the panels' element alone is given a width and its two CSS
// values; every other element falls through to jsdom, since role queries read computed styles too.
describe("By project columns", () => {
  const project = (n: number): ProjectSummary => ({
    id: `p${n}`,
    name: `proj${n}`,
    path: `/r/proj${n}`,
    trustWarning: false,
    notify: true, notifyPhone: true, icon: null,
    color: "blue",
  });
  const boardOf = (count: number): BoardResponse => ({
    projects: Array.from({ length: count }, (_, i) => project(i + 1)),
    cards: Array.from({ length: count * 2 }, (_, i) => ({
      ...card(`c${i}`, i % 2 ? "ideas" : "build", "working"),
      projectId: `p${(i % count) + 1}`,
    })),
    chats: [],
  });

  let panelsWidth = 1422;
  let resize: (() => void) | null = null;
  const observe = vi.fn();
  const disconnect = vi.fn();
  const realRect = Element.prototype.getBoundingClientRect;
  const realStyle = window.getComputedStyle;
  const isPanels = (el: Element) => el.matches("[data-cols]");

  function stubMeasurements() {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return isPanels(this) ? ({ width: panelsWidth } as DOMRect) : realRect.call(this);
    });
    vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) =>
      isPanels(el)
        ? ({
            columnGap: "16px",
            getPropertyValue: (name: string) => (name === "--board-panel-min-width" ? "400px" : ""),
          } as CSSStyleDeclaration)
        : realStyle.call(window, el, pseudo),
    );
    // The header measures itself with a ResizeObserver too (docs/specs/2026-12-07-pin-the-iphone-header-to-the-top-as-cat.md):
    // `resize` is the panels' observer's callback, whichever observer was made last.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly callback: () => void) {}
        observe = (el: Element) => {
          if (isPanels(el)) resize = this.callback;
          observe(el);
        };
        unobserve() {}
        disconnect = disconnect;
      },
    );
  }

  /** How many times the panels were observed, leaving out the header's own observer. */
  const panelsObserved = () => observe.mock.calls.filter(([el]) => isPanels(el as Element)).length;

  const summaryOf = (count: number) => (count === 1 ? /^1 project ·/ : new RegExp(`^${count} projects ·`));

  async function renderProjects(count: number) {
    vi.spyOn(api, "board").mockResolvedValue(boardOf(count));
    const view = render(
      <MemoryRouter>
        <Board />
      </MemoryRouter>,
    );
    await screen.findByText(summaryOf(count));
    return view;
  }

  const colsOf = (container: HTMLElement) => container.querySelector("[data-cols]")?.getAttribute("data-cols") ?? null;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LAYOUT_KEY, "project");
    listeners.clear();
    panelsWidth = 1422;
    resize = null;
    observe.mockClear();
    disconnect.mockClear();
    vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("gives one project one column where nothing can be measured (jsdom)", async () => {
    const { container } = await renderProjects(1);
    expect(colsOf(container)).toBe("1");
    expect(screen.getByRole("region", { name: "proj1" })).toBeInTheDocument();
  });

  it("fills the width, then balances the rows, where 3 panels fit", async () => {
    stubMeasurements();
    const expected: [number, string][] = [
      [1, "1"],
      [2, "2"],
      [3, "3"],
      [4, "2"],
      [5, "3"],
      [7, "3"],
    ];
    for (const [count, cols] of expected) {
      const { container, unmount } = await renderProjects(count);
      expect({ count, cols: colsOf(container) }).toEqual({ count, cols });
      expect(container.querySelector("[data-cols]")!.children).toHaveLength(count);
      unmount();
    }
  });

  it("re-flows when a project is removed or added, without loading the board again", async () => {
    stubMeasurements();
    const { container } = await renderProjects(5);
    expect(colsOf(container)).toBe("3");
    emit({ type: "project.deleted", projectId: "p5" });
    expect(screen.getByText(summaryOf(4))).toBeInTheDocument();
    expect(colsOf(container)).toBe("2");
    emit({ type: "project.updated", project: project(5) });
    expect(screen.getByText(summaryOf(5))).toBeInTheDocument();
    expect(colsOf(container)).toBe("3");
    expect(api.board).toHaveBeenCalledTimes(1);
  });

  it("re-flows as the width changes", async () => {
    stubMeasurements();
    const { container } = await renderProjects(3);
    expect(colsOf(container)).toBe("3");
    panelsWidth = 552;
    act(() => resize!());
    expect(colsOf(container)).toBe("1");
    panelsWidth = 1422;
    act(() => resize!());
    expect(colsOf(container)).toBe("3");
  });

  it("stops observing in By lane, and starts again in By project", async () => {
    stubMeasurements();
    const { container } = await renderProjects(2);
    expect(panelsObserved()).toBe(1);
    await userEvent.click(screen.getByRole("button", { name: "By lane" }));
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[data-cols]")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "By project" }));
    expect(panelsObserved()).toBe(2);
    expect(observe).toHaveBeenLastCalledWith(container.querySelector("[data-cols]"));
    expect(colsOf(container)).toBe("2");
  });

  it("counts only the panels the Projects filter shows", async () => {
    stubMeasurements();
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p2", "p3"]));
    vi.spyOn(api, "board").mockResolvedValue(boardOf(3));
    const { container } = render(
      <MemoryRouter>
        <ProjectFilterProvider>
          <Board />
        </ProjectFilterProvider>
      </MemoryRouter>,
    );
    await screen.findByText(/^1 of 3 projects shown/);
    expect(colsOf(container)).toBe("1");
  });

  it("maps every count to its column template, up to MAX_PANEL_COLUMNS", () => {
    const board = css("Board.module.css");
    const panels = rule(board, ".panels");
    expect(panels).toContain("--panel-cols: 1;");
    expect(panels).toContain("display: grid;");
    expect(panels).toContain("grid-template-columns: repeat(var(--panel-cols), minmax(0, 1fr));");
    expect(panels).toContain("gap: var(--space-6);");
    expect(panels).toContain("align-items: start;");
    for (let n = 2; n <= MAX_PANEL_COLUMNS; n += 1) {
      expect(rule(board, `.panels[data-cols="${n}"]`)).toContain(`--panel-cols: ${n};`);
    }
    expect(board).not.toContain(`.panels[data-cols="${MAX_PANEL_COLUMNS + 1}"]`);
  });
});

// The phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout: Board).
describe("Board on a phone", () => {
  beforeEach(() => {
    localStorage.clear();
    listeners.clear();
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "board").mockResolvedValue(board);
    vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows By project only, with By lane greyed and its reason in words", async () => {
    await renderBoard();
    expect(screen.getByRole("region", { name: "flux" })).toBeInTheDocument();
    expect(screen.queryByText("with you")).toBeNull();
    const byLane = screen.getByRole("button", { name: "By lane" });
    expect(byLane).toBeDisabled();
    expect(byLane).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "By project" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("By lane needs a wider window.")).toBeInTheDocument();
    expect(BY_LANE_NEEDS_WIDTH).toBe("By lane needs a wider window.");
  });

  it("has no Compact switch, even when By lane was stored", async () => {
    localStorage.setItem(LAYOUT_KEY, "lane");
    await renderBoard();
    expect(screen.queryByRole("button", { name: "Compact" })).toBeNull();
    expect(screen.getByRole("region", { name: "flux" })).toBeInTheDocument();
    // The stored choice is left for a wider window.
    expect(localStorage.getItem(LAYOUT_KEY)).toBe("lane");
  });

  it("lays the tiles two across and keeps Delete in sight", () => {
    const panel = css("/ProjectPanel.module.css");
    const phone = panel.slice(panel.indexOf("@media (max-width: 40rem)"));
    expect(rule(phone, ".cards")).toContain("repeat(2, minmax(0, 1fr))");
    const tile = css("/CardTile.module.css");
    expect(rule(tile.slice(tile.indexOf("@media (max-width: 40rem)")), ".delete")).toContain("opacity: 1");
  });

  it("is By lane again on a wide window, with nothing stored changed", async () => {
    mockMedia({ [PHONE_QUERY]: false });
    await renderBoard();
    expect(screen.getByRole("button", { name: "By lane" })).toBeEnabled();
    expect(screen.queryByText("By lane needs a wider window.")).toBeNull();
  });
});

// docs/specs/2026-12-14-bin-for-deleted-cards.md: Delete puts the card in the bin, and the board offers Undo.
describe("Board's Undo line", () => {
  const entry = (ideas: number): BinEntry => ({
    card: { id: "b1", projectId: "p1", title: "Card b1", lane: "build", branch: "hive/b1" },
    binnedAt: "2026-12-14T14:58:00Z",
    goesAt: "2026-12-14T15:58:00Z",
    stopped: ["developer"],
    ideas: Array.from({ length: ideas }, (_, i) => ({ id: `i${i}`, title: `Idea ${i}` })),
  });
  const until = clockTime("2026-12-14T15:58:00Z");

  beforeEach(() => {
    localStorage.clear();
    listeners.clear();
    vi.spyOn(api, "board").mockResolvedValue(board);
    vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
  });
  afterEach(() => vi.restoreAllMocks());

  async function deleteWorkingCard() {
    await renderBoard();
    const tile = screen.getByText("Card b1").closest("article")!;
    await userEvent.click(within(tile).getByRole("button", { name: "Delete" }));
    expect(within(tile).getByText(/^Delete this card\? Its turn stops, and it goes to the bin for an hour/)).toBeInTheDocument();
    await userEvent.click(within(tile).getByRole("button", { name: "Delete" }));
  }

  it("shows the line with Undo, Open the bin and × once the card is in the bin, and the tile is gone", async () => {
    const del = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: entry(0) });
    await deleteWorkingCard();
    expect(del).toHaveBeenCalledWith("b1", []);
    const line = await screen.findByRole("status");
    expect(line).toHaveTextContent(`“Card b1” is in the bin until ${until}.`);
    expect(within(line).getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(within(line).getByRole("link", { name: "Open the bin" })).toHaveAttribute("href", "/bin");
    expect(screen.queryByText("Card b1", { selector: "button" })).toBeNull();
    await userEvent.click(within(line).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("names the ideas that went with it, and a newer delete replaces the line", async () => {
    vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: entry(2) });
    await deleteWorkingCard();
    expect(await screen.findByRole("status")).toHaveTextContent(`“Card b1” and the 2 ideas that wait for it are in the bin until ${until}.`);
    const tile = screen.getByText("Card r1").closest("article")!;
    vi.mocked(api.deleteCard).mockResolvedValue({ entry: { ...entry(0), card: { ...entry(0).card, id: "r1", title: "Card r1" } } });
    await userEvent.click(within(tile).getByRole("button", { name: "Delete" }));
    await userEvent.click(within(tile).getByRole("button", { name: "Delete" }));
    await vi.waitFor(() => expect(screen.getAllByRole("status")).toHaveLength(1));
    expect(screen.getByRole("status")).toHaveTextContent("“Card r1” is in the bin");
  });

  it("restores on Undo and closes the line", async () => {
    vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: entry(0) });
    const restore = vi.spyOn(api, "restoreFromBin").mockResolvedValue({ restored: [] });
    await deleteWorkingCard();
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(restore).toHaveBeenCalledWith("b1");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows a refused Undo's error inside the line", async () => {
    vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: entry(0) });
    vi.spyOn(api, "restoreFromBin").mockRejectedValue(new Error("It's gone for good."));
    await deleteWorkingCard();
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(within(screen.getByRole("status")).getByRole("alert")).toHaveTextContent("It's gone for good.");
  });

  it("closes on bin.updated once the bin no longer lists the card", async () => {
    vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: entry(0) });
    const list = vi.spyOn(api, "bin").mockResolvedValue([entry(0)]);
    await deleteWorkingCard();
    await screen.findByRole("status");
    emit({ type: "bin.updated", count: 1 });
    await act(async () => {});
    expect(screen.getByRole("status")).toBeInTheDocument();
    list.mockResolvedValue([]);
    emit({ type: "bin.updated", count: 0 });
    await vi.waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("shows the entry the card page handed over in the location state, and clears the state", async () => {
    vi.spyOn(api, "board").mockResolvedValue(board);
    let state: unknown = "unset";
    function Where() {
      state = useLocation().state;
      return null;
    }
    render(
      <MemoryRouter initialEntries={[{ pathname: "/board", state: { binned: entry(1) } }]}>
        <Board />
        <Where />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("status")).toHaveTextContent(`“Card b1” and the idea that waits for it are in the bin until ${until}.`);
    await vi.waitFor(() => expect(state).toBeNull());
    expect(screen.getByRole("status")).toBeInTheDocument();
  });
});
