import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BinEntry, BoardResponse, CardSummary, ProjectSummary } from "@hive/shared";
import { api, HttpError } from "../api/client";
import { saveOrder } from "../api/backend";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { Board, LAYOUT_KEY } from "./Board";

vi.mock("../components/Header", () => ({ Header: () => null }));

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notifyOff: [],
  icon: null,
  color: "blue",
});
const card = (id: string, projectId: string): CardSummary => ({
  id,
  projectId,
  title: `Card ${id}`,
  lane: "build",
  state: "working",
  moveError: null,
  queuePlace: null,
  waiting: null,
  turnStatus: null,
  parkCount: 0,
  paused: false,
  pauseBeforePlanner: false,
  skippedTryIt: null,
  waitsFor: null,
});
const boardOf = (...projects: ProjectSummary[]): BoardResponse => ({
  projects,
  cards: projects.map((p) => card(`${p.id}-card`, p.id)),
  chats: [],
});

function show() {
  return render(
    <MemoryRouter>
      <Board />
    </MemoryRouter>,
  );
}

describe("Board with two backends", () => {
  it("By lane: a machine heading row above each machine's swimlanes, the page's own first", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
    fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe"), project("s2", "kiln")));
    show();
    await screen.findByText("Card s2-card");
    // A machine's heading comes before its projects' (also h2), each machine's in its own order.
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "mac",
      "flux",
      "studio",
      "lathe",
      "kiln",
    ]);
  });

  it("By lane: a machine's heading is its name, and the machines follow the saved order", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
    fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe")));
    show();
    await screen.findByText("Card s1-card");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["mac", "flux", "Studio Mac", "lathe"]);
    act(() => saveOrder([STUDIO.name!, MAC.name!]));
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Studio Mac", "lathe", "mac", "flux"]);
  });

  it("By project: each machine's panels in their own rows under its heading", async () => {
    localStorage.setItem(LAYOUT_KEY, "project");
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
    fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe"), project("s2", "kiln")));
    const { container } = show();
    await screen.findByText("Card s2-card");
    const grids = Array.from(container.querySelectorAll("[data-cols]"));
    expect(grids).toHaveLength(2);
    expect(grids.map((g) => within(g as HTMLElement).getAllByRole("heading", { level: 2 }).map((h) => h.textContent))).toEqual([
      ["flux"],
      ["lathe", "kiln"],
    ]);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "mac",
      "flux",
      "studio",
      "lathe",
      "kiln",
    ]);
  });

  it("shows a backend that hasn't answered as its heading and one line, and its cards open at its address", async () => {
    localStorage.setItem(LAYOUT_KEY, "project");
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
    fx.api(STUDIO).board.mockReturnValue(new Promise(() => {}));
    show();
    await screen.findByText("Card m1-card");
    expect(screen.getByRole("heading", { name: "studio" })).toBeInTheDocument();
    // While its first load is under way, the heading stands alone; once it reads as unreachable, the line says so.
    expect(screen.queryByText(/Can't reach studio yet/)).toBeNull();
    fx.setReach(STUDIO, "unreachable");
    expect(screen.getByText("Can't reach studio yet. Its projects show once it answers.")).toBeInTheDocument();
  });

  it("shows no machine headings with one backend", async () => {
    vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
    show();
    await screen.findByText("Card m1-card");
    await waitFor(() => expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["flux"]));
  });
});

// Everything about a card goes to the machine that owns it: the Undo line after a Delete too.
describe("Board's Undo line with two backends", () => {
  const entry: BinEntry = {
    card: { id: "s1-card", projectId: "s1", title: "Card s1-card", lane: "build", branch: "hive/s1-card" },
    binnedAt: "2026-12-14T14:58:00Z",
    goesAt: "2026-12-14T15:58:00Z",
    stopped: [],
    ideas: [],
  };

  function setup() {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
    fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe")));
    return fx;
  }

  it("restores a card that Delete card on studio's page handed over on studio, not on the page's own", async () => {
    const fx = setup();
    const ownRestore = vi.spyOn(api, "restoreFromBin");
    const studioRestore = fx.api(STUDIO).restoreFromBin.mockResolvedValue({ ok: true } as never);
    render(
      <MemoryRouter initialEntries={[{ pathname: "/board", state: { binned: entry, binnedOn: STUDIO.base } }]}>
        <Board />
      </MemoryRouter>,
    );
    await screen.findByText(/“Card s1-card” is in the bin until/);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(studioRestore).toHaveBeenCalledWith("s1-card"));
    expect(ownRestore).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText(/is in the bin until/)).toBeNull());
  });

  it("closes once studio's bin no longer lists the card, hearing studio's bin.updated", async () => {
    const fx = setup();
    const ownBin = vi.spyOn(api, "bin").mockResolvedValue([]);
    const studioBin = fx.api(STUDIO).bin.mockResolvedValue([entry]);
    render(
      <MemoryRouter initialEntries={[{ pathname: "/board", state: { binned: entry, binnedOn: STUDIO.base } }]}>
        <Board />
      </MemoryRouter>,
    );
    await screen.findByText(/“Card s1-card” is in the bin until/);
    fx.emit(MAC, { type: "bin.updated", count: 0 });
    await waitFor(() => expect(ownBin).not.toHaveBeenCalled());
    expect(screen.getByText(/“Card s1-card” is in the bin until/)).toBeInTheDocument();
    studioBin.mockResolvedValue([]);
    fx.emit(STUDIO, { type: "bin.updated", count: 0 });
    await waitFor(() => expect(screen.queryByText(/is in the bin until/)).toBeNull());
  });
});

// docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md: the page's own machine is down like any other.
describe("Board with the page's own backend down", () => {
  it("shows the other machine's rows and the own machine's group line, with no alert line", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockRejectedValue(new TypeError("Failed to fetch"));
    fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe")));
    fx.setReach(MAC, "unreachable");
    show();
    await screen.findByText("Card s1-card");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Can't reach mac yet. Its projects show once it answers.")).toBeInTheDocument();
  });

  it("settles on a load that never answers once the machine reads unreachable", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockReturnValue(new Promise(() => {}));
    fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe")));
    show();
    await screen.findByText("Card s1-card");
    fx.setReach(MAC, "unreachable");
    expect(await screen.findByText("Can't reach mac yet. Its projects show once it answers.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("still shows the alert line when it answers with an error", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockRejectedValue(new HttpError("Server broke", 500));
    fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe")));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Server broke");
  });

  it("still shows the alert line of a single backend", async () => {
    vi.spyOn(api, "board").mockRejectedValue(new TypeError("Failed to fetch"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to fetch");
  });
});
