import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markUpdating, resetHiveUpdatesForTest } from "./hiveUpdates";
import type {
  BoardResponse,
  CardSummary,
  HiveEvent,
  ProjectChatSummary,
  ProjectSummary,
  ProjectsResponse,
} from "@hive/shared";

// Subscribes in an effect, as the real hook does, so every mounted listener hears every event.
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

import { api, HttpError } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { InProgressColumn } from "./InProgressColumn";
import { PROJECT_FILTER_KEY, ProjectFilterProvider } from "./projectFilterContext";

const project = (id: string, name: string, color: ProjectSummary["color"]): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notifyOff: [], icon: null,
  color,
});
const card = (id: string, projectId: string, lane: CardSummary["lane"], state: CardSummary["state"] = "working"): CardSummary => ({
  id,
  projectId,
  title: `Card ${id}`,
  lane,
  state,
  moveError: null,
  queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
});

const chat = (id: string, projectId: string, state: ProjectChatSummary["state"] = "idle"): ProjectChatSummary => ({
  scratchFiles: 0,
  id,
  projectId,
  title: `Chat ${id}`,
  state,
  updatedAt: "2026-11-30T10:00:00.000Z",
});

const flux = project("p1", "flux", "blue");
const hive = project("p2", "hive", "green");
const empty = project("p3", "empty", "pink");

const board: BoardResponse = {
  projects: [flux, hive, empty],
  cards: [
    card("f-ship", "p1", "ship"),
    card("f-idea", "p1", "ideas", "needs-you"),
    card("h-tryit", "p2", "tryit", "needs-you"),
    card("f-refine", "p1", "refine", "needs-you"),
    card("f-done", "p1", "done"),
    card("h-spec", "p2", "spec"),
    card("e-idea", "p3", "ideas"),
    card("e-idea2", "p3", "ideas"),
  ],
  chats: [chat("c-flux", "p1")],
};

/** A CSS module's text, read as the styling rules test reads it. */
const css = (name: string) =>
  Object.entries(import.meta.glob<string>("../**/*.module.css", { query: "?raw", import: "default", eager: true })).find(
    ([path]) => path.endsWith(name),
  )![1];

/** One rule's body, from its selector to its closing brace, searched from `from`. */
const rule = (source: string, selector: string, from = 0) => {
  const start = source.indexOf(`${selector} {`, from);
  return start === -1 ? "" : source.slice(start, source.indexOf("}", start));
};

/** The text inside a media query, up to the next top-level rule. */
const media = (source: string, query: string) => source.slice(source.indexOf(`@media ${query}`));

function emit(event: HiveEvent) {
  act(() => {
    for (const listener of listeners) listener(event);
  });
}

function show(withFilter = false) {
  const column = (
    <MemoryRouter>
      <InProgressColumn />
    </MemoryRouter>
  );
  return render(withFilter ? <ProjectFilterProvider>{column}</ProjectFilterProvider> : column);
}

const column = () => screen.getByRole("complementary", { name: "In progress" });
/** The mini tiles' names, leaving out the headings' Chat and Ideas links. */
const tileNames = () =>
  Array.from(column().querySelectorAll("section > ul > li > a")).map((link) => link.getAttribute("aria-label"));
const sectionNames = () => within(column()).queryAllByRole("region").map((section) => section.getAttribute("aria-label"));

describe("InProgressColumn", () => {
  beforeEach(() => {
    localStorage.clear();
    listeners.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it("is an aside labelled In progress, with the count beside its heading", async () => {
    vi.spyOn(api, "board").mockResolvedValue(board);
    show();
    const heading = await screen.findByRole("heading", { level: 2, name: "In progress" });
    await waitFor(() => expect(heading.parentElement?.textContent).toBe("In progress4"));
    expect(column()).toBeTruthy();
  });

  it("shows a section and heading for every project in board order, tiles in lane order", async () => {
    vi.spyOn(api, "board").mockResolvedValue(board);
    show();
    const fluxSection = await screen.findByRole("region", { name: "flux" });
    const hiveSection = screen.getByRole("region", { name: "hive" });
    expect(sectionNames()).toEqual(["flux", "hive", "empty"]);
    const h3 = within(fluxSection).getByRole("heading", { level: 3, name: "flux" });
    expect(h3.querySelector('[aria-hidden="true"][data-project-color="blue"]')).toBeTruthy();
    expect(within(fluxSection).getByRole("link", { name: "Chat" }).getAttribute("href")).toBe("/projects/p1/chat/c-flux");
    expect(within(fluxSection).getByRole("link", { name: "Ideas, 1" }).getAttribute("href")).toBe("/projects/p1/ideas");
    expect(within(hiveSection).getByRole("link", { name: "Ideas" }).textContent).toBe("Ideas");
    expect(tileNames()).toEqual([
      "Card f-refine, Refine, needs you",
      "Card f-ship, Ship, working",
      "Card h-spec, Spec, working",
      "Card h-tryit, Try it, needs you",
    ]);
    expect(hiveSection.querySelector("ul a")!.getAttribute("data-project-color")).toBe("green");
  });

  it("says Nothing in progress. under a project with none, with its heading and Ideas count", async () => {
    vi.spyOn(api, "board").mockResolvedValue(board);
    show();
    const emptySection = await screen.findByRole("region", { name: "empty" });
    expect(within(emptySection).getByRole("heading", { level: 3, name: "empty" })).toBeTruthy();
    expect(within(emptySection).getByText("Nothing in progress.")).toBeTruthy();
    expect(within(emptySection).getByRole("link", { name: "Ideas, 2" })).toBeTruthy();
    expect(within(emptySection).queryByRole("list")).toBeNull();
    expect(within(screen.getByRole("region", { name: "flux" })).queryByText("Nothing in progress.")).toBeNull();
    expect(screen.queryByText("No cards in progress.")).toBeNull();
  });

  it("shows only the heading before the first load", () => {
    vi.spyOn(api, "board").mockImplementation(() => new Promise(() => {}));
    show();
    expect(column().textContent).toBe("In progress");
  });

  it("keeps every heading when no card is in progress, and leaves the count out", async () => {
    vi.spyOn(api, "board").mockResolvedValue({ ...board, cards: [card("e-idea", "p3", "ideas"), card("f-done", "p1", "done")] });
    show();
    await screen.findByRole("region", { name: "flux" });
    expect(sectionNames()).toEqual(["flux", "hive", "empty"]);
    expect(screen.getAllByText("Nothing in progress.")).toHaveLength(3);
    expect(screen.queryByText("No cards in progress.")).toBeNull();
    expect(column().querySelector("h2")?.parentElement?.textContent).toBe("In progress");
  });

  it("says No cards in progress. only for a hive with no projects", async () => {
    vi.spyOn(api, "board").mockResolvedValue({ projects: [], cards: [], chats: [] });
    show();
    expect(await screen.findByText("No cards in progress.")).toBeTruthy();
    expect(within(column()).queryAllByRole("region")).toEqual([]);
  });

  it("says so when a load fails, and leaves the count out", async () => {
    vi.spyOn(api, "board").mockRejectedValue(new Error("down"));
    show();
    expect(await screen.findByText("Couldn't load the cards in progress.")).toBeTruthy();
    expect(screen.queryByText("No cards in progress.")).toBeNull();
    expect(column().querySelector("h2")?.parentElement?.textContent).toBe("In progress");
  });

  it("follows the Projects filter, down to a project with none in progress", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p1", "p3"]));
    vi.spyOn(api, "board").mockResolvedValue(board);
    const view = show(true);
    await screen.findByRole("region", { name: "hive" });
    expect(sectionNames()).toEqual(["hive"]);
    expect(column().querySelector("h2")?.parentElement?.textContent).toBe("In progress2");
    view.unmount();

    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p1", "p2"]));
    show(true);
    const emptySection = await screen.findByRole("region", { name: "empty" });
    expect(sectionNames()).toEqual(["empty"]);
    expect(within(emptySection).getByText("Nothing in progress.")).toBeTruthy();
    expect(screen.queryByText("No cards in progress.")).toBeNull();
  });

  describe("live", () => {
    beforeEach(() => {
      vi.spyOn(api, "board").mockResolvedValue(board);
    });

    it("moves a tile's lane and strip when its card changes lane", async () => {
      show();
      const fluxSection = await screen.findByRole("region", { name: "flux" });
      emit({ type: "card.updated", card: card("f-refine", "p1", "plan", "working") });
      const tile = within(fluxSection).getByRole("link", { name: "Card f-refine, Plan, working" });
      expect(within(tile).getByText("Plan")).toBeTruthy();
      const segments = tile.querySelectorAll("ol li");
      expect(Array.from(segments).findIndex((li) => li.getAttribute("data-status") === "current")).toBe(4);
    });

    it("flips a badge to ● needs you without moving the tile within its lane", async () => {
      show();
      await screen.findByRole("region", { name: "hive" });
      emit({ type: "card.updated", card: card("h-spec2", "p2", "spec") });
      emit({ type: "card.updated", card: card("h-spec", "p2", "spec", "needs-you") });
      expect(tileNames().slice(2)).toEqual([
        "Card h-spec, Spec, needs you",
        "Card h-spec2, Spec, working",
        "Card h-tryit, Try it, needs you",
      ]);
      expect(within(screen.getByRole("link", { name: "Card h-spec, Spec, needs you" })).getByText("● needs you")).toBeTruthy();
    });

    it("drops a tile when its card lands, and the count follows", async () => {
      show();
      await screen.findByRole("region", { name: "flux" });
      emit({ type: "card.updated", card: card("f-ship", "p1", "done") });
      expect(tileNames()).not.toContain("Card f-ship, Ship, working");
      expect(column().querySelector("h2")?.parentElement?.textContent).toBe("In progress3");
    });

    it("shows a queued card's place", async () => {
      show();
      await screen.findByRole("region", { name: "flux" });
      emit({ type: "card.updated", card: { ...card("f-ship", "p1", "ship"), queuePlace: 1 } });
      const tile = screen.getByRole("link", { name: "Card f-ship, Ship, working, queued 1st" });
      expect(within(tile).getByText("Queued · 1st")).toBeTruthy();
    });

    it("gives an idea that's started a tile in Refine, and takes it off the Ideas count", async () => {
      show();
      await screen.findByRole("region", { name: "flux" });
      emit({ type: "card.updated", card: card("e-idea", "p3", "refine") });
      const section = screen.getByRole("region", { name: "empty" });
      expect(within(section).getByRole("link", { name: "Card e-idea, Refine, working" })).toBeTruthy();
      expect(within(section).queryByText("Nothing in progress.")).toBeNull();
      expect(within(section).getByRole("link", { name: "Ideas, 1" })).toBeTruthy();
    });

    it("counts a new idea on its project's heading", async () => {
      show();
      const hiveSection = await screen.findByRole("region", { name: "hive" });
      emit({ type: "card.updated", card: card("h-idea", "p2", "ideas", "needs-you") });
      expect(within(hiveSection).getByRole("link", { name: "Ideas, 1" })).toBeTruthy();
      emit({ type: "card.deleted", cardId: "h-idea" });
      expect(within(hiveSection).getByRole("link", { name: "Ideas" })).toBeTruthy();
    });

    it("puts ● on Chat while a chat asks, pointing at it, and takes it off again", async () => {
      show();
      const fluxSection = await screen.findByRole("region", { name: "flux" });
      emit({ type: "projectChat.updated", chat: chat("c-flux", "p1", "asking") });
      const asking = within(fluxSection).getByRole("link", { name: "Chat, a question waits" });
      expect(asking.getAttribute("href")).toBe("/projects/p1/chat/c-flux");
      expect(asking.textContent).toBe("Chat ●");
      // Only that project's heading asks.
      expect(within(screen.getByRole("region", { name: "hive" })).getByRole("link", { name: "Chat" })).toBeTruthy();
      emit({ type: "projectChat.updated", chat: chat("c-flux", "p1", "idle") });
      const idle = within(fluxSection).getByRole("link", { name: "Chat" });
      expect(idle.getAttribute("href")).toBe("/projects/p1/chat/c-flux");
      expect(idle.textContent).toBe("Chat");
    });

    it("drops a deleted chat's ●, and a removed project's heading", async () => {
      show();
      const hiveSection = await screen.findByRole("region", { name: "hive" });
      emit({ type: "projectChat.updated", chat: chat("c-hive", "p2", "asking") });
      expect(within(hiveSection).getByRole("link", { name: "Chat, a question waits" })).toBeTruthy();
      emit({ type: "projectChat.deleted", chatId: "c-hive" });
      expect(within(hiveSection).getByRole("link", { name: "Chat" }).getAttribute("href")).toBe("/projects/p2/chat");
      emit({ type: "project.deleted", projectId: "p2" });
      expect(sectionNames()).toEqual(["flux", "empty"]);
    });
  });

  describe("moving a project", () => {
    // docs/specs/2026-12-02-project-sorting-order.md, Home: moving a project. jsdom lays nothing out, so every element
    // in a section stands where its section's place in the column puts it: 40px a project, from the column's top.
    const ROW = 40;
    let saves: { ids: string[]; resolve: (r: ProjectsResponse) => void; reject: (e: Error) => void }[];
    let saveSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      saves = [];
      vi.spyOn(api, "board").mockResolvedValue(board);
      saveSpy = vi.spyOn(api, "reorderProjects").mockImplementation(
        (ids: string[]) => new Promise<ProjectsResponse>((resolve, reject) => saves.push({ ids, resolve, reject })),
      );
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        const section = this.closest("section");
        const aside = this.closest("aside");
        const index = section && aside ? Array.from(aside.querySelectorAll(":scope > section")).indexOf(section) : -1;
        const top = this.tagName === "ASIDE" ? 0 : index * ROW;
        const height = this.tagName === "ASIDE" ? 10 * ROW : index === -1 ? 0 : ROW;
        return { top, bottom: top + height, left: 0, right: 200, width: 200, height, x: 0, y: top, toJSON: () => ({}) };
      });
    });

    const grip = (name: string) => screen.getByRole("button", { name: `Move ${name}` });
    const live = () => column().querySelector('[aria-live="polite"]')!.textContent;
    const at = (clientY: number) => ({ pointerId: 1, clientX: 10, clientY });
    /** Presses `name`'s grip in the middle of its heading and drags it until the copy's middle is at `y`. */
    function drag(name: string, y: number) {
      const handle = grip(name);
      const start = sectionNames().indexOf(name) * ROW + ROW / 2;
      fireEvent.pointerDown(handle, { ...at(start), button: 0 });
      fireEvent.pointerMove(handle, at(start - 5));
      fireEvent.pointerMove(handle, at(y));
      return handle;
    }

    it("drags a project above another, shows it there, and saves the shown order once", async () => {
      show();
      await screen.findByRole("region", { name: "empty" });
      const handle = drag("empty", 10);
      expect(sectionNames()).toEqual(["empty", "flux", "hive"]);
      expect(column().hasAttribute("data-folded")).toBe(true);
      expect(column().hasAttribute("data-takes-escape")).toBe(true);
      expect(screen.getByRole("region", { name: "empty" }).hasAttribute("data-slot")).toBe(true);
      expect(column().querySelector('[inert][aria-hidden="true"]')?.textContent).toContain("empty");
      fireEvent.pointerUp(handle, at(10));
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy).toHaveBeenCalledWith(["p3", "p1", "p2"]);
      expect(sectionNames()).toEqual(["empty", "flux", "hive"]);
      expect(column().hasAttribute("data-folded")).toBe(false);
      expect(column().hasAttribute("data-takes-escape")).toBe(false);
      expect(column().querySelector("[inert]")).toBeNull();
      expect(live()).toBe("Dropped empty at position 1 of 3.");
    });

    it("does nothing for a press that moves less than 4px", async () => {
      show();
      await screen.findByRole("region", { name: "empty" });
      const handle = grip("empty");
      fireEvent.pointerDown(handle, { ...at(100), button: 0 });
      fireEvent.pointerMove(handle, at(97));
      expect(column().hasAttribute("data-folded")).toBe(false);
      fireEvent.pointerUp(handle, at(97));
      expect(saveSpy).not.toHaveBeenCalled();
      expect(sectionNames()).toEqual(["flux", "hive", "empty"]);
    });

    it("puts the project back on Esc mid-drag, and saves nothing", async () => {
      show();
      await screen.findByRole("region", { name: "empty" });
      const handle = drag("empty", 10);
      expect(sectionNames()).toEqual(["empty", "flux", "hive"]);
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(sectionNames()).toEqual(["flux", "hive", "empty"]);
      expect(column().hasAttribute("data-folded")).toBe(false);
      expect(live()).toBe("empty is back at position 3 of 3.");
      fireEvent.pointerUp(handle, at(10));
      expect(saveSpy).not.toHaveBeenCalled();
    });

    it("puts the project back when the pointer is cancelled", async () => {
      show();
      await screen.findByRole("region", { name: "empty" });
      const handle = drag("empty", 10);
      fireEvent.pointerCancel(handle, at(10));
      expect(sectionNames()).toEqual(["flux", "hive", "empty"]);
      expect(saveSpy).not.toHaveBeenCalled();
    });

    it("moves a project with Space, the arrows and Space, keeping focus on its grip", async () => {
      show();
      await screen.findByRole("region", { name: "flux" });
      const handle = grip("flux");
      act(() => handle.focus());
      fireEvent.keyDown(handle, { key: " " });
      expect(column().hasAttribute("data-folded")).toBe(true);
      expect(column().hasAttribute("data-takes-escape")).toBe(true);
      expect(screen.getByRole("region", { name: "flux" }).hasAttribute("data-lifted")).toBe(true);
      expect(handle.hasAttribute("data-lifted")).toBe(true);
      expect(live()).toBe("Picked up flux, position 1 of 3.");
      fireEvent.keyDown(handle, { key: "ArrowDown" });
      expect(sectionNames()).toEqual(["hive", "flux", "empty"]);
      expect(live()).toBe("flux, position 2 of 3.");
      expect(document.activeElement).toBe(grip("flux"));
      fireEvent.keyDown(grip("flux"), { key: " " });
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy).toHaveBeenCalledWith(["p2", "p1", "p3"]);
      expect(live()).toBe("Dropped flux at position 2 of 3.");
      expect(column().hasAttribute("data-folded")).toBe(false);
      expect(document.activeElement).toBe(grip("flux"));
    });

    it("moves up too, and no further than the top", async () => {
      show();
      await screen.findByRole("region", { name: "empty" });
      act(() => grip("empty").focus());
      fireEvent.keyDown(grip("empty"), { key: "Enter" });
      fireEvent.keyDown(grip("empty"), { key: "ArrowUp" });
      fireEvent.keyDown(grip("empty"), { key: "ArrowUp" });
      fireEvent.keyDown(grip("empty"), { key: "ArrowUp" });
      expect(sectionNames()).toEqual(["empty", "flux", "hive"]);
      expect(document.activeElement).toBe(grip("empty"));
      fireEvent.keyDown(grip("empty"), { key: "Enter" });
      expect(saveSpy).toHaveBeenCalledWith(["p3", "p1", "p2"]);
    });

    it("puts it back on Esc, saving nothing", async () => {
      show();
      await screen.findByRole("region", { name: "flux" });
      act(() => grip("flux").focus());
      fireEvent.keyDown(grip("flux"), { key: " " });
      fireEvent.keyDown(grip("flux"), { key: "ArrowDown" });
      fireEvent.keyDown(grip("flux"), { key: "Escape" });
      expect(sectionNames()).toEqual(["flux", "hive", "empty"]);
      expect(live()).toBe("flux is back at position 1 of 3.");
      expect(column().hasAttribute("data-takes-escape")).toBe(false);
      expect(saveSpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(grip("flux"));
    });

    it("drops and saves when focus leaves mid-move", async () => {
      show();
      await screen.findByRole("region", { name: "flux" });
      act(() => grip("flux").focus());
      fireEvent.keyDown(grip("flux"), { key: " " });
      fireEvent.keyDown(grip("flux"), { key: "ArrowDown" });
      const link = within(screen.getByRole("region", { name: "empty" })).getByRole("link", { name: "Ideas, 2" });
      await act(async () => link.focus());
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy).toHaveBeenCalledWith(["p2", "p1", "p3"]);
      expect(column().hasAttribute("data-folded")).toBe(false);
      expect(document.activeElement).toBe(link);
    });

    it("points every grip at the keys line", async () => {
      show();
      await screen.findByRole("region", { name: "flux" });
      const ids = ["flux", "hive", "empty"].map((name) => grip(name).getAttribute("aria-describedby"));
      expect(new Set(ids).size).toBe(1);
      expect(document.getElementById(ids[0]!)?.textContent).toBe(
        "Press Space to pick the project up, the up and down arrows to move it, Space to drop it, and Escape to put it back.",
      );
    });

    it("shows no grip with one project", async () => {
      vi.spyOn(api, "board").mockResolvedValue({ ...board, projects: [flux] });
      show();
      await screen.findByRole("region", { name: "flux" });
      expect(screen.queryByRole("button", { name: /^Move/ })).toBeNull();
    });

    it("puts the projects back and says so when the save fails, and the next save that works clears it", async () => {
      show();
      await screen.findByRole("region", { name: "empty" });
      fireEvent.pointerUp(drag("empty", 10), at(10));
      expect(sectionNames()).toEqual(["empty", "flux", "hive"]);
      await act(async () => saves[0]!.reject(new HttpError("Could not reach the hive.", 502)));
      expect(sectionNames()).toEqual(["flux", "hive", "empty"]);
      expect(screen.getByRole("alert").textContent).toBe(
        "Couldn't save the order: Could not reach the hive. The projects are back where they were.",
      );
      fireEvent.pointerUp(drag("hive", 10), at(10));
      await act(async () => saves[1]!.resolve({ projects: [hive, flux, empty] }));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(sectionNames()).toEqual(["hive", "flux", "empty"]);
    });

    it("ends the move when the moved project is deleted mid-drag", async () => {
      show();
      await screen.findByRole("region", { name: "empty" });
      const handle = drag("empty", 10);
      emit({ type: "project.deleted", projectId: "p3" });
      expect(sectionNames()).toEqual(["flux", "hive"]);
      expect(column().hasAttribute("data-folded")).toBe(false);
      expect(column().querySelector("[inert]")).toBeNull();
      fireEvent.pointerUp(handle, at(10));
      expect(saveSpy).not.toHaveBeenCalled();
    });

    it("keeps its own order through a project added mid-move, which goes last", async () => {
      show();
      await screen.findByRole("region", { name: "empty" });
      const handle = drag("empty", 10);
      emit({ type: "project.updated", project: project("p4", "fresh", "teal") });
      expect(sectionNames()).toEqual(["empty", "flux", "hive", "fresh"]);
      emit({ type: "projects.reordered", projectIds: ["p2", "p1", "p3", "p4"] });
      expect(sectionNames()).toEqual(["empty", "flux", "hive", "fresh"]);
      fireEvent.pointerUp(handle, at(10));
      expect(saveSpy).toHaveBeenCalledWith(["p3", "p1", "p2", "p4"]);
    });

    it("marks the column still under Reduce motion", async () => {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: vi.fn(() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })),
      });
      try {
        show();
        await screen.findByRole("region", { name: "flux" });
        expect(column().hasAttribute("data-still")).toBe(true);
      } finally {
        delete (window as { matchMedia?: unknown }).matchMedia;
      }
    });

    it("isn't still without Reduce motion", async () => {
      show();
      await screen.findByRole("region", { name: "flux" });
      expect(column().hasAttribute("data-still")).toBe(false);
    });
  });

  describe("CSS", () => {
    it("sticks, scrolls on its own, and hides below 60rem", () => {
      const source = css("/InProgressColumn.module.css");
      const column = rule(source, ".column");
      expect(column).toContain("position: sticky");
      expect(column).toContain("max-height:");
      expect(column).toContain("overflow-y: auto");
      expect(rule(media(source, "(max-width: 60rem)"), ".column")).toContain("display: none");
    });

    it("draws a hairline above every project but the first, and keeps the projects' old small headings gone", () => {
      const source = css("/InProgressColumn.module.css");
      const between = rule(source, ".project + .project");
      expect(between).toContain("padding-top: var(--space-6)");
      expect(between).toContain("border-top: var(--border-width) solid var(--color-border-strong)");
      expect(source).not.toContain(".projectName");
      const none = rule(source, ".none");
      expect(none).toContain("color: var(--color-text-muted)");
      expect(none).toContain("font-size: var(--text-sm)");
    });

    it("gives the heading no min-height, since Home has no title beside it", () => {
      expect(rule(css("/InProgressColumn.module.css"), ".heading")).not.toContain("min-height");
    });

    it("makes Home a grid of the column and the list, and the list alone below the same 60rem", () => {
      const source = css("/ForYou.module.css");
      expect(rule(source, ".main")).toContain(
        "grid-template-columns: var(--progress-col-width) minmax(0, var(--for-you-width))",
      );
      expect(rule(media(source, "(max-width: 60rem)"), ".main")).toContain(
        "grid-template-columns: minmax(0, var(--for-you-width))",
      );
    });
  });
});

// docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md
describe("InProgressColumn with the page's own backend down", () => {
  it("shows the other machine's projects, and the own machine's line, while its board never answers", async () => {
    localStorage.clear();
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockReturnValue(new Promise(() => {}));
    fx.api(STUDIO).board.mockResolvedValue({ projects: [project("s1", "lathe", "green")], cards: [], chats: [] });
    fx.setReach(MAC, "unreachable");
    render(
      <MemoryRouter>
        <ProjectFilterProvider>
          <InProgressColumn />
        </ProjectFilterProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("region", { name: "lathe" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "studio" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "mac offline" })).toBeInTheDocument();
    expect(screen.queryByText(/Its projects show once it answers/)).toBeNull();
    expect(screen.queryByText(/No projects yet/)).toBeNull();
  });

  it("shows every machine's line, not the load error, while every machine is down", async () => {
    localStorage.clear();
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockRejectedValue(new TypeError("Failed to fetch"));
    fx.api(STUDIO).board.mockRejectedValue(new TypeError("Failed to fetch"));
    fx.setReach(MAC, "unreachable");
    fx.setReach(STUDIO, "unreachable");
    render(
      <MemoryRouter>
        <ProjectFilterProvider>
          <InProgressColumn />
        </ProjectFilterProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "mac offline" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "studio offline" })).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load the cards in progress.")).toBeNull();
    expect(screen.queryByText(/Its projects show once it answers/)).toBeNull();
  });

  function renderColumn() {
    return render(
      <MemoryRouter>
        <ProjectFilterProvider>
          <InProgressColumn />
        </ProjectFilterProvider>
      </MemoryRouter>,
    );
  }

  it("keeps an offline machine's earlier cards under its heading, and says none when it answered with none", async () => {
    localStorage.clear();
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue({ projects: [project("m1", "flux", "blue")], cards: [], chats: [] });
    fx.api(STUDIO).board.mockResolvedValue({ projects: [], cards: [], chats: [] });
    renderColumn();
    expect(await screen.findByRole("region", { name: "flux" })).toBeInTheDocument();
    expect(await screen.findByText("No cards in progress.")).toBeInTheDocument();
    fx.setReach(STUDIO, "unreachable");
    expect(screen.getByRole("heading", { name: "studio offline" })).toBeInTheDocument();
    expect(screen.getByText("No cards in progress.")).toBeInTheDocument();
    fx.setReach(MAC, "unreachable");
    expect(screen.getByRole("heading", { name: "mac offline" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "flux" })).toBeInTheDocument();
    fx.setReach(MAC, "ok", null);
    fx.setReach(STUDIO, "ok", null);
    expect(screen.queryByText(/offline/)).toBeNull();
  });

  it("says a machine's cards couldn't load while it's reachable and never answered, and no 'offline'", async () => {
    localStorage.clear();
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue({ projects: [project("m1", "flux", "blue")], cards: [], chats: [] });
    fx.api(STUDIO).board.mockRejectedValue(new Error("500"));
    renderColumn();
    expect(await screen.findByText("Couldn't load studio's cards.")).toBeInTheDocument();
    expect(screen.queryByText(/offline/)).toBeNull();
  });

  it("shows no 'offline' for a machine that's unreachable while updating", async () => {
    localStorage.clear();
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue({ projects: [project("m1", "flux", "blue")], cards: [], chats: [] });
    fx.api(STUDIO).board.mockRejectedValue(new TypeError("Failed to fetch"));
    fx.setReach(STUDIO, "unreachable");
    act(() => markUpdating(STUDIO, "t0"));
    renderColumn();
    await screen.findByRole("region", { name: "flux" });
    expect(screen.getByRole("heading", { name: "studio" })).toBeInTheDocument();
    expect(screen.queryByText(/offline/)).toBeNull();
    resetHiveUpdatesForTest();
  });

  it("still says the load failed when every machine answers with an error", async () => {
    localStorage.clear();
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockRejectedValue(new Error("500"));
    fx.api(STUDIO).board.mockRejectedValue(new Error("500"));
    render(
      <MemoryRouter>
        <ProjectFilterProvider>
          <InProgressColumn />
        </ProjectFilterProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Couldn't load the cards in progress.")).toBeInTheDocument();
  });
});
