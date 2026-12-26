import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardDetail, HiveEvent } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
const openListeners = new Set<() => void>();
vi.mock("../api/events", () => ({
  subscribe: (l: (event: HiveEvent) => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  onStreamOpen: (l: () => void) => {
    openListeners.add(l);
    return () => openListeners.delete(l);
  },
}));

import { api } from "../api/client";
import { useCardLive } from "./useCardLive";

const detail: CardDetail = {
  id: "c1",
  projectId: "p1",
  projectName: "m",
  projectColor: "blue",
  projectIcon: null,
  title: "T",
  ideaTitle: "i",
  ideaText: "i",
  lane: "refine",
  state: "working",
  moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, parks: [], waitsFor: null,
  branch: null,
  worktreePath: null,
  brief: null,
  mockup: null,
  signedOff: false,
  spec: null,
  specPath: null,
  plan: null,
  build: null,
  check: null,
  checkRun: null,
  smallBugsSent: [],
  setup: null,
  seed: null,
  port: null,
  feedback: null,
  shipAfterCheck: false,
  checklist: null,
  apps: [],
  appStopped: false,
  issues: [],
  decisions: [],
  chat: [{ kind: "message", id: "m1", at: "t", from: "you", text: "first" }],
  pastChats: {},
  history: { plans: [], builds: [], checks: [], tryit: [] },
  pending: null,
  turnRunning: true,
  landed: null,
  landing: false,
  sendBack: null,
  amendment: null,
  fromChat: null,
  sessionCount: 0,
  waitedBy: [],
};

const emit = (event: HiveEvent) => listeners.forEach((l) => l(event));

beforeEach(() => {
  listeners.clear();
  openListeners.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("useCardLive", () => {
  it("subscribes before it fetches, buffers events, and skips chat items the fetch already has", async () => {
    let resolve!: (d: CardDetail) => void;
    const fetchCard = vi.spyOn(api, "card").mockImplementation(
      () =>
        new Promise<CardDetail>((r) => {
          resolve = r;
        }),
    );
    const { result } = renderHook(() => useCardLive("c1"));
    expect(listeners.size).toBe(1);
    expect(fetchCard).toHaveBeenCalledTimes(1);
    expect(result.current.live).toBeNull();

    act(() => {
      emit({ type: "chat.message", cardId: "c1", item: { kind: "message", id: "m1", at: "t", from: "you", text: "first" } });
      emit({
        type: "chat.message",
        cardId: "c1",
        item: { kind: "message", id: "m2", at: "t", from: "product-owner", text: "second" },
      });
      emit({ type: "turn.ended", cardId: "c1" });
    });
    expect(result.current.live).toBeNull();

    await act(async () => resolve(detail));
    const chat = result.current.live!.detail.chat;
    expect(chat.map((c) => c.id)).toEqual(["m1", "m2"]);
    expect(result.current.live!.detail.turnRunning).toBe(false);

    // After the load, events apply directly.
    act(() => emit({ type: "chat.delta", cardId: "c1", text: "typing" }));
    expect(result.current.live!.streaming).toBe("typing");
  });

  it("refetches when the stream reconnects and when the card changes lane", async () => {
    const fetchCard = vi.spyOn(api, "card").mockResolvedValue(detail);
    const { result } = renderHook(() => useCardLive("c1"));
    await waitFor(() => expect(result.current.live).not.toBeNull());
    expect(fetchCard).toHaveBeenCalledTimes(1);

    await act(async () => openListeners.forEach((l) => l()));
    expect(fetchCard).toHaveBeenCalledTimes(2);

    // Same lane: no refetch.
    act(() =>
      emit({
        type: "card.updated",
        card: { id: "c1", projectId: "p1", title: "T", lane: "refine", state: "needs-you", moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null },
      }),
    );
    expect(fetchCard).toHaveBeenCalledTimes(2);

    fetchCard.mockResolvedValue({ ...detail, lane: "spec", chat: [] });
    await act(async () =>
      emit({
        type: "card.updated",
        card: { id: "c1", projectId: "p1", title: "T", lane: "spec", state: "working", moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null },
      }),
    );
    expect(fetchCard).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(result.current.live!.detail.lane).toBe("spec"));
    expect(result.current.live!.detail.chat).toEqual([]);
  });

  it("refetches when a card in its waitedBy is updated or deleted, and not for an unrelated card", async () => {
    const waited = { ...detail, waitedBy: [{ id: "i2", title: "Phase 2", through: null }] };
    const fetchCard = vi.spyOn(api, "card").mockResolvedValue(waited);
    const { result } = renderHook(() => useCardLive("c1"));
    await waitFor(() => expect(result.current.live).not.toBeNull());
    const summary = (id: string) => ({
      id, projectId: "p1", title: "X", lane: "ideas" as const, state: "needs-you" as const, moveError: null,
      queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
    });
    act(() => emit({ type: "card.updated", card: summary("other") }));
    expect(fetchCard).toHaveBeenCalledTimes(1);
    await act(async () => emit({ type: "card.updated", card: summary("i2") }));
    expect(fetchCard).toHaveBeenCalledTimes(2);
    await act(async () => emit({ type: "card.deleted", cardId: "i2" }));
    expect(fetchCard).toHaveBeenCalledTimes(3);
    expect(result.current.gone).toBe(false);
  });

  it("refetches when an idea starts waiting for it, or for an idea in its chain, and not for a started card", async () => {
    const waited = { ...detail, waitedBy: [{ id: "i2", title: "Phase 2", through: null }] };
    const fetchCard = vi.spyOn(api, "card").mockResolvedValue(waited);
    const { result } = renderHook(() => useCardLive("c1"));
    await waitFor(() => expect(result.current.live).not.toBeNull());
    const summary = (id: string, lane: "ideas" | "refine", waitsFor: string | null) => ({
      id, projectId: "p1", title: "X", lane, state: "needs-you" as const, moveError: null, queuePlace: null,
      waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: waitsFor ? { id: waitsFor, title: "T", lane: "build" as const } : null,
    });
    // A new idea that waits for this card, then one that waits through Phase 2: both join the chain.
    await act(async () => emit({ type: "card.updated", card: summary("new1", "ideas", "c1") }));
    expect(fetchCard).toHaveBeenCalledTimes(2);
    await act(async () => emit({ type: "card.updated", card: summary("new2", "ideas", "i2") }));
    expect(fetchCard).toHaveBeenCalledTimes(3);
    // A started card that once waited for it, and an idea that waits for another card: no fetch.
    act(() => emit({ type: "card.updated", card: summary("started", "refine", "c1") }));
    act(() => emit({ type: "card.updated", card: summary("other", "ideas", "zz") }));
    expect(fetchCard).toHaveBeenCalledTimes(3);
  });

  it("doesn't refetch for its waiting ideas' deletes once the card itself is deleted with them", async () => {
    const waited = { ...detail, waitedBy: [{ id: "i2", title: "Phase 2", through: null }] };
    const fetchCard = vi.spyOn(api, "card").mockResolvedValue(waited);
    const { result } = renderHook(() => useCardLive("c1"));
    await waitFor(() => expect(result.current.live).not.toBeNull());
    act(() => emit({ type: "card.deleted", cardId: "c1" }));
    act(() => emit({ type: "card.deleted", cardId: "i2" }));
    expect(fetchCard).toHaveBeenCalledTimes(1);
    expect(result.current.gone).toBe(true);
  });

  it("reports a failed load", async () => {
    vi.spyOn(api, "card").mockRejectedValue(new Error("Card not found"));
    const { result } = renderHook(() => useCardLive("c1"));
    await waitFor(() => expect(result.current.error).toBe("Card not found"));
  });

  it("says when the card was deleted, and ignores other cards' deletes", async () => {
    vi.spyOn(api, "card").mockResolvedValue(detail);
    const { result } = renderHook(() => useCardLive("c1"));
    await waitFor(() => expect(result.current.live).not.toBeNull());
    act(() => emit({ type: "card.deleted", cardId: "c2" }));
    expect(result.current.gone).toBe(false);
    act(() => emit({ type: "card.deleted", cardId: "c1" }));
    expect(result.current.gone).toBe(true);
  });
});

describe("useCardLive: an amendment's takenOver", () => {
  const amendment = { n: 1, words: "w", points: [], summary: null, signedOff: null, reviewed: false, takenOver: false };
  const note = (): HiveEvent => ({
    type: "chat.message", cardId: "c1", item: { kind: "message", id: "h1", at: "t", from: "hive", text: "note" },
  });
  const run = async (over: Partial<CardDetail>) => {
    const fetchCard = vi.spyOn(api, "card").mockResolvedValue({ ...detail, lane: "spec", ...over });
    const { result } = renderHook(() => useCardLive("c1"));
    await waitFor(() => expect(result.current.live).not.toBeNull());
    expect(fetchCard).toHaveBeenCalledTimes(1);
    act(() => emit(note()));
    return fetchCard;
  };
  it("loads the card again on a hive note in an untaken, unsigned amendment's Spec", async () => {
    const fetchCard = await run({ amendment });
    await waitFor(() => expect(fetchCard).toHaveBeenCalledTimes(2));
  });
  it("doesn't without an amendment", async () => {
    expect(await run({ amendment: null })).toHaveBeenCalledTimes(1);
  });
  it("doesn't with it taken over", async () => {
    expect(await run({ amendment: { ...amendment, takenOver: true } })).toHaveBeenCalledTimes(1);
  });
});
