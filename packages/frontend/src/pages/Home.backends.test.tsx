import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, CardSummary, ForYouItem, ProjectSummary } from "@hive/shared";
import { saveOrder } from "../api/backend";
import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { ForYouProvider } from "../components/forYou";
import { ProjectFilterProvider } from "../components/projectFilterContext";
import { ThemeProvider } from "../components/theme";
import { ForYou } from "./ForYou";

vi.mock("../components/Header", () => ({ Header: () => null }));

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
const card = (id: string, projectId: string, lane: CardSummary["lane"]): CardSummary => ({
  id,
  projectId,
  title: `Title ${id}`,
  lane,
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
const entry = (id: string, projectId: string, projectName: string, since: string, retry = false): ForYouItem => ({
  card: { ...card(id, projectId, "build"), state: "needs-you" },
  projectName,
  projectColor: "blue",
  projectIcon: null,
  since,
  kind: "stuck",
  text: `Text ${id}`,
  pending: null,
  actions: retry ? [{ id: "retry", label: "Retry", primary: true, enabled: true, reason: null }] : [],
  app: null,
  mockup: null,
  whatYouGet: null,
  idea: null,
});

const flux = project("m1", "flux");
const hive = project("m2", "hive");
const lathe = project("s1", "lathe");
const kiln = project("s2", "kiln");
const board = (...projects: ProjectSummary[]): BoardResponse => ({
  projects,
  cards: projects.map((p) => card(`${p.id}-b`, p.id, "build")),
  chats: [],
});

function show() {
  return render(
    <ThemeProvider>
      <MemoryRouter>
        <ProjectFilterProvider>
          <ForYouProvider>
            <ForYou />
          </ForYouProvider>
        </ProjectFilterProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

const column = () => screen.getByRole("complementary", { name: "In progress" });
describe("Home with two backends: entries", () => {
  it("merges both backends' entries oldest first, each with its machine's label and address", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(board(flux));
    fx.api(STUDIO).board.mockResolvedValue(board(lathe));
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [entry("m1c", "m1", "flux", "2026-12-19T10:00:00Z")] });
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], 
      items: [entry("s1c", "s1", "lathe", "2026-12-19T09:00:00Z"), entry("s2c", "s1", "lathe", "2026-12-19T11:00:00Z")],
    });
    show();
    await screen.findByText("Text s2c");
    const titles = screen.getAllByRole("article").map((a) => a.querySelector("a")!.parentElement!.textContent);
    expect(titles).toEqual(["lathe studio · Title s1c", "flux mac · Title m1c", "lathe studio · Title s2c"]);
    expect(screen.getByRole("link", { name: "Title s1c" })).toHaveAttribute("href", "/on/studio/cards/s1c");
  });

  it("names the machine after the project by the name the hive gave itself", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    vi.spyOn(api, "board").mockResolvedValue(board(flux));
    fx.api(STUDIO).board.mockResolvedValue(board(lathe));
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [entry("s1c", "s1", "lathe", "2026-12-19T09:00:00Z")] });
    show();
    await screen.findByText("Text s1c");
    expect(screen.getByRole("article").querySelector("a")!.parentElement!.textContent).toBe("lathe Studio Mac · Title s1c");
    expect(screen.getByRole("link", { name: "Title s1c" })).toHaveAttribute("href", "/on/studio/cards/s1c");
  });

  it("reloads only the backend whose entry's lane action was pressed", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(board(flux));
    fx.api(STUDIO).board.mockResolvedValue(board(lathe));
    const own = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [entry("m1c", "m1", "flux", "2026-12-19T10:00:00Z")] });
    const studio = fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], 
      items: [entry("s1c", "s1", "lathe", "2026-12-19T09:00:00Z", true)],
    });
    fx.api(STUDIO).retry.mockResolvedValue({} as never);
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await waitFor(() => expect(studio).toHaveBeenCalledTimes(2));
    expect(fx.api(STUDIO).retry).toHaveBeenCalledWith("s1c");
    expect(own).toHaveBeenCalledTimes(1);
  });

  it("shows no machine label with one backend", async () => {
    vi.spyOn(api, "board").mockResolvedValue(board(flux));
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [entry("m1c", "m1", "flux", "2026-12-19T10:00:00Z")] });
    show();
    await screen.findByText("Text m1c");
    expect(screen.getByRole("link", { name: "Title m1c" }).parentElement).toHaveTextContent("flux · Title m1c");
  });
});

describe("Home's In progress column with two backends", () => {
  it("groups the projects under their machine, the page's own first, each in its own order", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(board(flux, hive));
    fx.api(STUDIO).board.mockResolvedValue(board(kiln, lathe));
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [] });
    show();
    await screen.findByRole("region", { name: "kiln" });
    // A machine's heading is an h3 outside every section; a project's name is the h3 inside its section.
    const outline = Array.from(column().querySelectorAll("section, h3"))
      .filter((el) => el.tagName === "SECTION" || !el.closest("section"))
      .map((el) => el.getAttribute("aria-label") ?? el.textContent);
    expect(outline).toEqual([
      "mac",
      "flux",
      "hive",
      "studio",
      "kiln",
      "lathe",
    ]);
  });

  it("heads a machine by its name and follows the saved order of the hives", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    vi.spyOn(api, "board").mockResolvedValue(board(flux));
    fx.api(STUDIO).board.mockResolvedValue(board(lathe));
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [] });
    show();
    await screen.findByRole("region", { name: "lathe" });
    const heads = () => Array.from(column().querySelectorAll("h3")).filter((el) => !el.closest("section")).map((el) => el.textContent);
    expect(heads()).toEqual(["mac", "Studio Mac"]);
    act(() => saveOrder([STUDIO.name!, MAC.name!]));
    expect(heads()).toEqual(["Studio Mac", "mac"]);
  });

  it("reads a backend that hasn't answered and can't be reached as offline on its heading", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(board(flux));
    fx.api(STUDIO).board.mockRejectedValue(new TypeError("Failed to fetch"));
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    fx.api(STUDIO).forYou.mockRejectedValue(new TypeError("Failed to fetch"));
    show();
    await screen.findByRole("region", { name: "flux" });
    fx.setReach(STUDIO, "unreachable");
    expect(await within(column()).findByRole("heading", { name: "studio offline" })).toBeInTheDocument();
    expect(within(column()).queryByText(/Its projects show once it answers/)).toBeNull();
  });

  it("moves a project only within its machine, and saves that machine's order alone", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(board(flux, hive));
    fx.api(STUDIO).board.mockResolvedValue(board(lathe, kiln));
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [] });
    const ownSave = vi.spyOn(api, "reorderProjects").mockResolvedValue({ projects: [flux, hive] });
    const studioSave = fx.api(STUDIO).reorderProjects.mockResolvedValue({ projects: [kiln, lathe] });
    show();
    await screen.findByRole("region", { name: "kiln" });
    const grip = (name: string) => screen.getByRole("button", { name: `Move ${name}` });
    // The last project of the page's own machine can't move down into studio's.
    act(() => grip("hive").focus());
    fireEvent.keyDown(grip("hive"), { key: " " });
    fireEvent.keyDown(grip("hive"), { key: "ArrowDown" });
    fireEvent.keyDown(grip("hive"), { key: " " });
    expect(ownSave).not.toHaveBeenCalled();
    expect(studioSave).not.toHaveBeenCalled();
    // Studio's first moves below its second, and only studio's save is sent, with studio's projects.
    act(() => grip("lathe").focus());
    fireEvent.keyDown(grip("lathe"), { key: " " });
    expect(document.querySelector('[aria-live="polite"]')!.textContent).toBe("Picked up lathe, position 1 of 2.");
    fireEvent.keyDown(grip("lathe"), { key: "ArrowDown" });
    fireEvent.keyDown(grip("lathe"), { key: " " });
    expect(studioSave).toHaveBeenCalledTimes(1);
    expect(studioSave).toHaveBeenCalledWith(["s2", "s1"]);
    expect(ownSave).not.toHaveBeenCalled();
    await screen.findByRole("region", { name: "kiln" });
    expect(
      Array.from(column().querySelectorAll("section")).map((s) => s.getAttribute("aria-label")),
    ).toEqual(["flux", "hive", "kiln", "lathe"]);
  });

  it("draws no machine headings with one backend", async () => {
    vi.spyOn(api, "board").mockResolvedValue(board(flux, hive));
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    show();
    await screen.findByRole("region", { name: "flux" });
    expect(within(column()).queryByRole("heading", { name: "mac" })).toBeNull();
    expect(within(column()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["flux", "hive"]);
  });
});
