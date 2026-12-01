import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, CardSummary, HiveEvent, ProjectChatSummary, ProjectSummary } from "@hive/shared";

// Subscribes in an effect, as the real hooks do, so every mounted listener hears every event and every stream open.
const { listeners, openListeners } = vi.hoisted(() => ({
  listeners: new Set<(event: HiveEvent) => void>(),
  openListeners: new Set<() => void>(),
}));
vi.mock("../api/events", async () => {
  const { useEffect, useRef } = await import("react");
  const hook =
    <T extends unknown[]>(set: Set<(...args: T) => void>) =>
    (handler: (...args: T) => void) => {
      const ref = useRef(handler);
      ref.current = handler;
      useEffect(() => {
        const listener = (...args: T) => ref.current(...args);
        set.add(listener);
        return () => {
          set.delete(listener);
        };
      }, []);
    };
  return {
    useHiveEvents: hook(listeners),
    useStreamOpen: hook(openListeners),
    subscribe: () => () => {},
    onStreamOpen: () => () => {},
  };
});

import { api } from "../api/client";
import { useCardsInProgress } from "./cardsInProgress";
import { PROJECT_FILTER_KEY, ProjectFilterProvider } from "./projectFilterContext";

const project = (id: string, name: string, color: ProjectSummary["color"] = "blue"): ProjectSummary => ({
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
  queuePlace: null, waiting: null, turnStatus: null, waitsFor: null,
});

const chat = (id: string, projectId: string, state: ProjectChatSummary["state"] = "idle"): ProjectChatSummary => ({
  id,
  projectId,
  title: `Chat ${id}`,
  state,
  updatedAt: "2026-11-30T10:00:00.000Z",
});

const flux = project("p1", "flux", "blue");
const hive = project("p2", "hive", "green");
const quiet = project("p3", "quiet", "pink");

const board: BoardResponse = {
  projects: [flux, hive, quiet],
  cards: [
    card("f-ship", "p1", "ship"),
    card("f-idea", "p1", "ideas", "needs-you"),
    card("h-build", "p2", "build", "needs-you"),
    card("f-refine", "p1", "refine", "needs-you"),
    card("f-done", "p1", "done"),
    card("h-spec", "p2", "spec"),
    card("f-build", "p1", "build"),
    card("q-idea", "p3", "ideas"),
    card("q-done", "p3", "done"),
  ],
  chats: [chat("c-hive", "p2", "asking"), chat("c-flux", "p1")],
};

type Result = { current: ReturnType<typeof useCardsInProgress> };
const ids = (result: Result) => result.current.groups.map((group) => [group.project.name, group.cards.map((c) => c.id)]);
const ideas = (result: Result) => result.current.groups.map((group) => [group.project.name, group.ideas]);
const chats = (result: Result) =>
  result.current.groups.map((group) => [group.project.name, group.chats.map((c) => `${c.id} ${c.state}`)]);

function emit(event: HiveEvent) {
  act(() => {
    for (const listener of listeners) listener(event);
  });
}

function streamOpens() {
  act(() => {
    for (const listener of openListeners) listener();
  });
}

async function loadedHook(wrapper?: ({ children }: { children: ReactNode }) => ReactNode) {
  const view = renderHook(() => useCardsInProgress(), { wrapper });
  await waitFor(() => expect(view.result.current.loaded).toBe(true));
  return view;
}

describe("useCardsInProgress", () => {
  beforeEach(() => {
    localStorage.clear();
    listeners.clear();
    openListeners.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps every project in board order, with its cards in progress in lane order, its ideas and its chats", async () => {
    vi.spyOn(api, "board").mockResolvedValue(board);
    const { result } = await loadedHook();
    // No Ideas or Done cards among the tiles; quiet has none in progress and keeps its group; flux keeps the board's
    // order within Build.
    expect(ids(result)).toEqual([
      ["flux", ["f-refine", "f-build", "f-ship"]],
      ["hive", ["h-spec", "h-build"]],
      ["quiet", []],
    ]);
    expect(ideas(result)).toEqual([["flux", 1], ["hive", 0], ["quiet", 1]]);
    expect(chats(result)).toEqual([["flux", ["c-flux idle"]], ["hive", ["c-hive asking"]], ["quiet", []]]);
    // The count is the tiles', never the ideas'.
    expect(result.current.count).toBe(5);
    expect(result.current.error).toBe(false);
  });

  it("isn't loaded until the first load settles", async () => {
    let finish!: (value: BoardResponse) => void;
    vi.spyOn(api, "board").mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const { result } = renderHook(() => useCardsInProgress());
    expect(result.current.loaded).toBe(false);
    expect(result.current.count).toBe(0);
    await act(async () => finish(board));
    expect(result.current.loaded).toBe(true);
    expect(result.current.count).toBe(5);
  });

  describe("events", () => {
    beforeEach(() => {
      vi.spyOn(api, "board").mockResolvedValue(board);
    });

    it("moves a card that changes lane, keeping its place within the lane", async () => {
      const { result } = await loadedHook();
      emit({ type: "card.updated", card: card("f-refine", "p1", "check") });
      expect(ids(result)[0]).toEqual(["flux", ["f-build", "f-refine", "f-ship"]]);
      emit({ type: "card.updated", card: card("f-build", "p1", "build", "needs-you") });
      expect(ids(result)[0]).toEqual(["flux", ["f-build", "f-refine", "f-ship"]]);
      expect(result.current.groups[0]!.cards[0]!.state).toBe("needs-you");
    });

    it("adds an idea that's started, and drops a card that lands", async () => {
      const { result } = await loadedHook();
      emit({ type: "card.updated", card: card("q-idea", "p3", "refine") });
      expect(ids(result)[2]).toEqual(["quiet", ["q-idea"]]);
      expect(ideas(result)[2]).toEqual(["quiet", 0]);
      expect(result.current.count).toBe(6);
      emit({ type: "card.updated", card: card("f-ship", "p1", "done") });
      expect(ids(result)[0]).toEqual(["flux", ["f-refine", "f-build"]]);
      expect(result.current.count).toBe(5);
    });

    it("carries a queue place", async () => {
      const { result } = await loadedHook();
      emit({ type: "card.updated", card: { ...card("f-ship", "p1", "ship"), queuePlace: 1 } });
      expect(result.current.groups[0]!.cards.find((c) => c.id === "f-ship")!.queuePlace).toBe(1);
    });

    it("drops a deleted card, and keeps a project left with none, with no cards", async () => {
      const { result } = await loadedHook();
      emit({ type: "card.deleted", cardId: "h-spec" });
      emit({ type: "card.deleted", cardId: "h-build" });
      expect(ids(result)).toEqual([["flux", ["f-refine", "f-build", "f-ship"]], ["hive", []], ["quiet", []]]);
      expect(result.current.count).toBe(3);
    });

    it("counts a new idea, and drops a deleted one from the count", async () => {
      const { result } = await loadedHook();
      emit({ type: "card.updated", card: card("h-idea", "p2", "ideas", "needs-you") });
      expect(ideas(result)).toEqual([["flux", 1], ["hive", 1], ["quiet", 1]]);
      emit({ type: "card.deleted", cardId: "f-idea" });
      expect(ideas(result)).toEqual([["flux", 0], ["hive", 1], ["quiet", 1]]);
      expect(result.current.count).toBe(5);
    });

    it("follows a chat that starts and stops asking, a new chat, and a deleted one", async () => {
      const { result } = await loadedHook();
      emit({ type: "projectChat.updated", chat: chat("c-flux", "p1", "asking") });
      expect(chats(result)[0]).toEqual(["flux", ["c-flux asking"]]);
      emit({ type: "projectChat.updated", chat: chat("c-flux", "p1", "idle") });
      expect(chats(result)[0]).toEqual(["flux", ["c-flux idle"]]);
      emit({ type: "projectChat.updated", chat: chat("c-new", "p3", "working") });
      expect(chats(result)[2]).toEqual(["quiet", ["c-new working"]]);
      emit({ type: "projectChat.deleted", chatId: "c-hive" });
      expect(chats(result)[1]).toEqual(["hive", []]);
    });

    it("recolors and renames a project, and adds a new one", async () => {
      const { result } = await loadedHook();
      emit({ type: "project.updated", project: { ...hive, name: "hive2", color: "purple" } });
      expect(result.current.groups[1]!.project).toMatchObject({ name: "hive2", color: "purple" });
      emit({ type: "project.updated", project: project("p4", "fresh") });
      expect(ids(result)[3]).toEqual(["fresh", []]);
      emit({ type: "card.updated", card: card("n1", "p4", "refine") });
      expect(ids(result)[3]).toEqual(["fresh", ["n1"]]);
    });

    it("drops a removed project with its cards and chats", async () => {
      const { result } = await loadedHook();
      emit({ type: "project.deleted", projectId: "p1" });
      expect(ids(result)).toEqual([["hive", ["h-spec", "h-build"]], ["quiet", []]]);
      expect(result.current.count).toBe(2);
      // Were it ever to come back, nothing of the old project's would be left.
      emit({ type: "project.updated", project: flux });
      expect(ids(result)[2]).toEqual(["flux", []]);
      expect(ideas(result)[2]).toEqual(["flux", 0]);
      expect(chats(result)[2]).toEqual(["flux", []]);
    });
  });

  describe("loading", () => {
    it("loads again when the stream reopens", async () => {
      const spy = vi.spyOn(api, "board").mockResolvedValue(board);
      const { result } = await loadedHook();
      spy.mockResolvedValue({ ...board, cards: [card("x", "p3", "plan")] });
      streamOpens();
      await waitFor(() => expect(ids(result)).toEqual([["flux", []], ["hive", []], ["quiet", ["x"]]]));
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it("ignores a load that a newer one overtook", async () => {
      let finishOld!: (value: BoardResponse) => void;
      const spy = vi
        .spyOn(api, "board")
        .mockImplementationOnce(() => new Promise((resolve) => (finishOld = resolve)))
        .mockResolvedValueOnce({ ...board, cards: [card("new", "p2", "build")] });
      const { result } = renderHook(() => useCardsInProgress());
      streamOpens();
      const newer = [["flux", []], ["hive", ["new"]], ["quiet", []]];
      await waitFor(() => expect(ids(result)).toEqual(newer));
      await act(async () => finishOld(board));
      expect(ids(result)).toEqual(newer);
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it("ignores a failure that a newer load overtook", async () => {
      let failOld!: (error: Error) => void;
      vi.spyOn(api, "board")
        .mockImplementationOnce(() => new Promise((_, reject) => (failOld = reject)))
        .mockResolvedValueOnce(board);
      const { result } = renderHook(() => useCardsInProgress());
      streamOpens();
      await waitFor(() => expect(result.current.count).toBe(5));
      await act(async () => failOld(new Error("down")));
      expect(result.current.error).toBe(false);
    });

    it("says a load failed, and clears it on the next load that succeeds", async () => {
      const spy = vi.spyOn(api, "board").mockRejectedValue(new Error("Could not reach the hive."));
      const { result } = await loadedHook();
      expect(result.current.error).toBe(true);
      expect(result.current.loaded).toBe(true);
      spy.mockResolvedValue(board);
      streamOpens();
      await waitFor(() => expect(result.current.error).toBe(false));
      expect(result.current.count).toBe(5);
    });

    it("stays loaded when a later load fails", async () => {
      const spy = vi.spyOn(api, "board").mockResolvedValue(board);
      const { result } = await loadedHook();
      spy.mockRejectedValue(new Error("down"));
      streamOpens();
      await waitFor(() => expect(result.current.error).toBe(true));
      expect(result.current.loaded).toBe(true);
    });
  });

  it("keeps only the projects the Projects filter shows", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p1"]));
    vi.spyOn(api, "board").mockResolvedValue(board);
    const { result } = await loadedHook(({ children }) => <ProjectFilterProvider>{children}</ProjectFilterProvider>);
    expect(ids(result)).toEqual([["hive", ["h-spec", "h-build"]], ["quiet", []]]);
    expect(result.current.count).toBe(2);
  });
});
