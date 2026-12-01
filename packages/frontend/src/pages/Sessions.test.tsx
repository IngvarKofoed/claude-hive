import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent, SessionSummary } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
vi.mock("../api/events", () => ({
  subscribe: (l: (event: HiveEvent) => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  onStreamOpen: () => () => {},
  useHiveEvents: () => {},
}));
vi.mock("../components/useCardLive", async () => {
  const { cardDetail, cardLive } = await import("../components/cardFixtures");
  // One live card for every render, as useCardLive keeps its state.
  const live = cardLive(cardDetail({ id: "c1" }));
  return {
    useCardLive: () => ({ live, error: null, reload: async () => {}, gone: false }),
  };
});
vi.mock("../components/Header", () => ({ Header: () => null }));

import { api } from "../api/client";
import { feedOf, summary } from "../components/sessionFixtures";
import { cardRoutes } from "./cardRoutes";

const emit = (event: HiveEvent) => act(() => listeners.forEach((l) => l(event)));

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function page(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        {cardRoutes}
      </Routes>
    </MemoryRouter>,
  );
}

const po = summary({ id: "po", role: "product-owner", lane: "refine", label: null, kind: "conversation", turns: 4, title: "Draft brief", rides: [] });
const spec = summary({ id: "spec", role: "spec-writer", lane: "spec", label: null, kind: "conversation", turns: 6, rides: [{ who: "spec keeper", count: 1 }, { who: "spec amender", count: 2 }] });
const setup = summary({ id: "setup", role: "setup", lane: "refine", label: null, transcript: "gone", title: null });
const old = summary({ id: "old", role: "committer", lane: "ship", label: null, turns: null, title: null });
const reviewer = summary({ id: "rev", running: false, turns: 1 });

let cardSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  listeners.clear();
  cardSpy = vi.spyOn(api, "card");
  vi.spyOn(api, "sessionFeed").mockImplementation(async (_c, id) =>
    feedOf([{ kind: "text", id: "t", text: `hello from ${id}` }], {}, { id, ...(id === "rev" ? { running: true } : {}) }),
  );
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Sessions", () => {
  it("opens the running session, else the newest, and replaces the address", async () => {
    vi.spyOn(api, "sessions").mockResolvedValue([po, { ...reviewer, running: true }, spec]);
    page("/cards/c1/sessions");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/cards/c1/sessions/rev"));
    cleanup();

    vi.spyOn(api, "sessions").mockResolvedValue([po, reviewer, spec]);
    page("/cards/c1/sessions");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/cards/c1/sessions/spec"));
  });

  it("words the list: name, running, title, turns and rides, gone, and a session with no turn count", async () => {
    vi.spyOn(api, "sessions").mockResolvedValue([po, setup, spec, { ...reviewer, running: true }, old]);
    page("/cards/c1/sessions/po");
    const nav = await screen.findByRole("navigation", { name: "Sessions" });
    const entries = within(nav).getAllByRole("link");
    expect(within(entries[0]!).getByText("Product owner · Refine")).toBeInTheDocument();
    expect(entries[0]).toHaveAttribute("aria-current", "page");
    expect(within(entries[0]!).getByText("Draft brief")).toBeInTheDocument();
    expect(within(entries[0]!).getByText(/ · 4 turns$/)).toBeInTheDocument();
    expect(within(entries[1]!).getByText(/ · transcript gone$/)).toBeInTheDocument();
    expect(within(entries[2]!).getByText(/ · 6 turns, 1 spec keeper turn, 2 spec amender turns$/)).toBeInTheDocument();
    expect(within(entries[3]!).getByText("Reviewer · Check · round 2")).toBeInTheDocument();
    expect(within(entries[3]!).getByText("▶ running")).toBeInTheDocument();
    expect(within(entries[3]!).getByText(/ · 1 turn$/)).toBeInTheDocument();
    expect(within(entries[4]!).getByText("Committer · Ship")).toBeInTheDocument();
    expect(entries[4]!.textContent).not.toMatch(/turn/);
    expect(entries[2]).toHaveAttribute("href", "/cards/c1/sessions/spec");
  });

  it("shows the heading with its chips, and no back link, Sessions heading or card read", async () => {
    vi.spyOn(api, "sessions").mockResolvedValue([po, reviewer]);
    page("/cards/c1/sessions/rev");
    expect(await screen.findByRole("heading", { name: "Reviewer · Check · round 2" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^←/ })).toBeNull();
    expect(screen.queryByRole("heading", { level: 1, name: "Sessions" })).toBeNull();
    expect(cardSpy).not.toHaveBeenCalled();
    expect(document.title).toBe("Reviewer · Check · round 2 · Sessions · Claude Hive");
    expect(screen.getByText("▶ turn running")).toBeInTheDocument();
    for (const chip of ["Opus", "Work session", "1 turn"]) expect(screen.getAllByText(chip).length).toBeGreaterThan(0);
    expect(screen.getByText(/^Started \d/)).toBeInTheDocument();
    expect(screen.getByText("hello from rev")).toBeInTheDocument();
  });

  it("gives the exact resume command and copies it", async () => {
    vi.spyOn(api, "sessions").mockResolvedValue([reviewer]);
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: write } });
    page("/cards/c1/sessions/s1");
    const command = "cd /work/flux/.claude/worktrees/c1 && claude --resume s1 --fork-session";
    expect(await screen.findByText(command)).toBeInTheDocument();
    const copies = screen.getAllByRole("button", { name: "Copy" });
    expect(copies).toHaveLength(2);
    fireEvent.click(copies[1]!);
    expect(write).toHaveBeenCalledWith(command);
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
    fireEvent.click(copies[0]!);
    expect(write).toHaveBeenLastCalledWith("s1");
  });

  it("greys the resume line and says why when it can't be resumed", async () => {
    vi.spyOn(api, "sessions").mockResolvedValue([reviewer]);
    vi.spyOn(api, "sessionFeed").mockResolvedValue(
      feedOf([], { resumable: false, notResumable: "The worktree is gone, and Claude Code files a session under the folder it ran in." }, { id: "s1" }),
    );
    page("/cards/c1/sessions/s1");
    const line = await screen.findByText(/claude --resume s1 --fork-session/);
    expect(line).toHaveAttribute("data-unavailable", "true");
    expect(screen.getAllByRole("button", { name: "Copy" })[1]).toBeDisabled();
    expect(screen.getAllByRole("button", { name: "Copy" })[0]).toBeEnabled();
    expect(
      screen.getByText("Can't be resumed: the worktree is gone, and Claude Code files a session under the folder it ran in."),
    ).toBeInTheDocument();
  });

  it("drops ▶ turn running once the refetch says the turn ended", async () => {
    vi.spyOn(api, "sessions").mockResolvedValue([{ ...reviewer, running: true }]);
    const feed = vi.spyOn(api, "sessionFeed").mockResolvedValue(feedOf([{ kind: "text", id: "t", text: "x" }], {}, { id: "rev", running: true }));
    page("/cards/c1/sessions/rev");
    expect(await screen.findByText("▶ turn running")).toBeInTheDocument();
    expect(screen.getByText("Thinking…")).toBeInTheDocument();
    feed.mockResolvedValue(
      feedOf([{ kind: "text", id: "t", text: "x" }, { kind: "turn-end", id: "e", n: 1, durationMs: 5000, outcome: "report: done" }], {}, { id: "rev", running: false }),
    );
    emit({ type: "turn.ended", cardId: "c1" });
    await waitFor(() => expect(screen.queryByText("▶ turn running")).not.toBeInTheDocument());
    expect(screen.queryByText("Thinking…")).not.toBeInTheDocument();
    expect(screen.getByText("Turn 1 ended after 5 s · report: done")).toBeInTheDocument();
  });

  it("says so when a card has run no sessions", async () => {
    vi.spyOn(api, "sessions").mockResolvedValue([]);
    page("/cards/c1/sessions");
    expect(await screen.findByText("This card has run no sessions yet.")).toBeInTheDocument();
  });
});
