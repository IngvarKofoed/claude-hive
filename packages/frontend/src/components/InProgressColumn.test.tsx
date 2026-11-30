import { act, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, CardSummary, HiveEvent, ProjectSummary } from "@hive/shared";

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
    subscribe: () => () => {},
    onStreamOpen: () => () => {},
  };
});

import { api } from "../api/client";
import { InProgressColumn } from "./InProgressColumn";
import { PROJECT_FILTER_KEY, ProjectFilterProvider } from "./projectFilterContext";

const project = (id: string, name: string, color: ProjectSummary["color"]): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notify: true,
  color,
});
const card = (id: string, projectId: string, lane: CardSummary["lane"], state: CardSummary["state"] = "working"): CardSummary => ({
  id,
  projectId,
  title: `Card ${id}`,
  lane,
  state,
  moveError: null,
  queuePlace: null,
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
  ],
  chats: [],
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
const tileNames = () => within(column()).queryAllByRole("link").map((link) => link.getAttribute("aria-label"));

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

  it("shows a section per project with cards in progress, headed in its color, tiles in lane order", async () => {
    vi.spyOn(api, "board").mockResolvedValue(board);
    show();
    const fluxSection = await screen.findByRole("region", { name: "flux" });
    const hiveSection = screen.getByRole("region", { name: "hive" });
    expect(screen.queryByRole("region", { name: "empty" })).toBeNull();
    expect(fluxSection.compareDocumentPosition(hiveSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const h3 = within(fluxSection).getByRole("heading", { level: 3, name: "flux" });
    expect(h3.getAttribute("data-project-color")).toBe("blue");
    expect(h3.querySelector('[aria-hidden="true"][data-project-color="blue"]')).toBeTruthy();
    expect(tileNames()).toEqual([
      "Card f-refine, Refine, needs you",
      "Card f-ship, Ship, working",
      "Card h-spec, Spec, working",
      "Card h-tryit, Try it, needs you",
    ]);
    expect(within(hiveSection).getAllByRole("link")[0]!.getAttribute("data-project-color")).toBe("green");
  });

  it("shows only the heading before the first load", () => {
    vi.spyOn(api, "board").mockImplementation(() => new Promise(() => {}));
    show();
    expect(column().textContent).toBe("In progress");
  });

  it("says so when no card is in progress", async () => {
    vi.spyOn(api, "board").mockResolvedValue({ ...board, cards: [card("e-idea", "p3", "ideas"), card("f-done", "p1", "done")] });
    show();
    expect(await screen.findByText("No cards in progress.")).toBeTruthy();
    expect(column().querySelector("h2")?.parentElement?.textContent).toBe("In progress");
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
    expect(screen.queryByRole("region", { name: "flux" })).toBeNull();
    expect(column().querySelector("h2")?.parentElement?.textContent).toBe("In progress2");
    view.unmount();

    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p1", "p2"]));
    show(true);
    expect(await screen.findByText("No cards in progress.")).toBeTruthy();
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

    it("gives an idea that's started a tile in Refine", async () => {
      show();
      await screen.findByRole("region", { name: "flux" });
      emit({ type: "card.updated", card: card("e-idea", "p3", "refine") });
      const section = screen.getByRole("region", { name: "empty" });
      expect(within(section).getByRole("link", { name: "Card e-idea, Refine, working" })).toBeTruthy();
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
