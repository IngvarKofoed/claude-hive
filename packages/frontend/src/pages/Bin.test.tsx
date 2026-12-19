import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BinEntry, HiveEvent, ProjectSummary } from "@hive/shared";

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
      return () => listeners.delete(listener);
    },
    onStreamOpen: () => () => {},
  };
});
vi.mock("../components/Header", () => ({ Header: () => null }));

import { api } from "../api/client";
import { clockTime } from "../components/usageTime";
import { Bin, emptyQuestion, forGoodQuestion, stoppedWords } from "./Bin";

const projects: ProjectSummary[] = [
  { id: "p1", name: "flux", path: "/r/flux", trustWarning: false, notify: true, notifyPhone: true, icon: null, color: "blue" },
];

const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000 - 5_000).toISOString();

const entry = (id: string, over: Partial<Omit<BinEntry, "card">> & { card?: Partial<BinEntry["card"]> } = {}): BinEntry => ({
  card: { id, projectId: "p1", title: `Card ${id}`, lane: "build", branch: `hive/${id}`, ...over.card },
  binnedAt: minutesFromNow(-18),
  goesAt: minutesFromNow(42),
  stopped: [],
  ideas: [],
  ...(({ card: _card, ...rest }) => rest)(over),
});

const emit = (event: HiveEvent) => act(async () => listeners.forEach((l) => l(event)));

async function show(...entries: BinEntry[]) {
  vi.spyOn(api, "bin").mockResolvedValue(entries);
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects });
  render(
    <MemoryRouter>
      <Bin />
    </MemoryRouter>,
  );
  await act(async () => {});
}

beforeEach(() => listeners.clear());
afterEach(() => vi.restoreAllMocks());

describe("Bin, project mark", () => {
  it("draws the project's icon on its entry, and the dot when it has none", async () => {
    const printer = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] } as ProjectSummary["icon"];
    vi.spyOn(api, "bin").mockResolvedValue([entry("a")]);
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [{ ...projects[0]!, icon: printer }] });
    const { unmount } = render(<MemoryRouter><Bin /></MemoryRouter>);
    expect((await screen.findByText("flux")).querySelector("svg")).not.toBeNull();
    unmount();
    vi.restoreAllMocks();
    await show(entry("a"));
    const name = screen.getByText("flux");
    expect(name.querySelector("svg")).toBeNull();
    expect(name.querySelector("[data-project-color]")).not.toBeNull();
  });
});

describe("Bin", () => {
  it("has its header and subtitle, and says when it is empty, with Empty the bin greyed", async () => {
    await show();
    expect(screen.getByRole("heading", { name: "Bin" })).toBeInTheDocument();
    expect(
      screen.getByText("A card you delete stays here for an hour. Then the hive deletes it for good: its worktree, branches and history."),
    ).toBeInTheDocument();
    expect(screen.getByText("The bin is empty. A card you delete stays here for an hour.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Empty the bin" })).toBeDisabled();
  });

  it("lists the entries as the hive sent them, newest first, with project, lane strip and minutes left", async () => {
    await show(entry("b"), entry("a", { card: { lane: "ideas", branch: null } }));
    const items = screen.getAllByRole("listitem").filter((li) => li.querySelector("h2"));
    expect(items.map((li) => li.querySelector("h2")!.textContent)).toEqual(["Card b", "Card a"]);
    const first = items[0]!;
    expect(within(first).getByText("flux")).toBeInTheDocument();
    expect(within(first).getByText("Build")).toBeInTheDocument();
    expect(first.querySelector("ol")).toBeInTheDocument();
    const badge = within(first).getByText("42 min left");
    expect(badge).toHaveAttribute("title", clockTime(entry("b").goesAt));
    expect(within(items[1]!).getByText("Idea")).toBeInTheDocument();
  });

  it("says when it was deleted and when it goes for good", async () => {
    const e = entry("b");
    await show(e);
    expect(screen.getByText(`Deleted at ${clockTime(e.binnedAt)} · goes for good at ${clockTime(e.goesAt)}`)).toBeInTheDocument();
  });

  it("says whose turn Delete stopped, only when it stopped one", async () => {
    await show(entry("a", { stopped: ["developer"] }), entry("b"));
    expect(screen.getByText("Delete stopped the developer's turn. Restored, it waits for you to Retry.")).toBeInTheDocument();
    expect(screen.getAllByText(/Delete stopped/)).toHaveLength(1);
    expect(stoppedWords(["developer", "setup"])).toBe(
      "Delete stopped the developer's and the setup's turns. Restored, it waits for you to Retry.",
    );
  });

  it("says a talk lane's restored card waits for your reply, not Retry, and says nothing more for a spec writer", async () => {
    await show(
      entry("a", { card: { lane: "refine" }, stopped: ["product owner"] }),
      entry("b", { card: { lane: "spec" }, stopped: ["spec writer"] }),
      entry("c", { card: { lane: "spec" }, stopped: ["spec keeper"] }),
    );
    expect(screen.getByText("Delete stopped the product owner's turn. Restored, it waits for your reply.")).toBeInTheDocument();
    expect(screen.getByText("Delete stopped the spec writer's turn.")).toBeInTheDocument();
    expect(screen.getByText("Delete stopped the spec keeper's turn. Restored, it waits for you to Retry.")).toBeInTheDocument();
  });

  it("lists the ideas that went with a card", async () => {
    await show(entry("a", { ideas: [{ id: "i1", title: "Phase 2" }] }), entry("b", { ideas: [{ id: "i2", title: "P3" }, { id: "i3", title: "P4" }] }));
    expect(screen.getByText("With it, the idea that waits for it:")).toBeInTheDocument();
    expect(screen.getByText("Phase 2")).toBeInTheDocument();
    expect(screen.getByText("With it, the 2 ideas that wait for it:")).toBeInTheDocument();
    expect(screen.getByText("P4")).toBeInTheDocument();
  });

  it("restores, and says the card is back, stopped when a turn was stopped, with a link to it", async () => {
    const restore = vi.spyOn(api, "restoreFromBin").mockImplementation(async () => {
      vi.mocked(api.bin).mockResolvedValue([]);
      return {
      restored: [{ id: "a", projectId: "p1", title: "Card a", lane: "build", state: "needs-you", moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null }],
      };
    });
    await show(entry("a", { stopped: ["developer"] }));
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(restore).toHaveBeenCalledWith("a");
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("“Card a” is back in Build, stopped, with Retry. Open it");
    expect(within(status).getByRole("link", { name: "Open it" })).toHaveAttribute("href", "/cards/a");
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
  });

  it("says plainly that a card is back when no turn was stopped", async () => {
    vi.spyOn(api, "restoreFromBin").mockImplementation(async () => {
      vi.mocked(api.bin).mockResolvedValue([]);
      return { restored: [] };
    });
    await show(entry("a"));
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(await screen.findByRole("status")).toHaveTextContent("“Card a” is back in Build. Open it");
  });

  it("shows a refused Restore", async () => {
    vi.spyOn(api, "restoreFromBin").mockRejectedValue(new Error("Restore “B” first: this idea waits for it."));
    await show(entry("a"));
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Restore “B” first: this idea waits for it.");
    expect(screen.getByText("Card a")).toBeInTheDocument();
  });

  it("asks before Delete for good, naming the branch and the loss, and Cancel does nothing", async () => {
    const del = vi.spyOn(api, "deleteFromBin").mockImplementation(async () => {
      vi.mocked(api.bin).mockResolvedValue([]);
      return { left: [] };
    });
    await show(entry("a"));
    await userEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    const confirm = screen.getByRole("group", { name: "Delete for good" });
    expect(confirm).toHaveTextContent("the branch hive/a");
    expect(confirm).toHaveTextContent("Work that isn't on main is lost.");
    await userEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(del).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Delete for good" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    await userEvent.click(within(screen.getByRole("group", { name: "Delete for good" })).getByRole("button", { name: "Delete for good" }));
    expect(del).toHaveBeenCalledWith("a");
    expect(screen.queryByText("Card a")).toBeNull();
  });

  it("shows what Delete for good left behind", async () => {
    vi.spyOn(api, "deleteFromBin").mockImplementation(async () => {
      vi.mocked(api.bin).mockResolvedValue([]);
      return { left: ["The branch hive/a: it's checked out elsewhere."] };
    });
    await show(entry("a"));
    await userEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    await userEvent.click(within(screen.getByRole("group", { name: "Delete for good" })).getByRole("button", { name: "Delete for good" }));
    expect(await screen.findByText("Deleted. Left behind, to clean up by hand:")).toBeInTheDocument();
    expect(screen.getByText("The branch hive/a: it's checked out elsewhere.")).toBeInTheDocument();
  });

  it("asks before Empty the bin, counting cards and ideas, then empties it", async () => {
    const empty = vi.spyOn(api, "emptyBin").mockImplementation(async () => {
      vi.mocked(api.bin).mockResolvedValue([]);
      return { left: [] };
    });
    await show(
      entry("a", { ideas: [{ id: "i1", title: "P2" }, { id: "i2", title: "P3" }] }),
      entry("b"),
      entry("c", { card: { lane: "ideas", branch: null } }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Empty the bin" }));
    const confirm = screen.getByRole("group", { name: "Empty the bin" });
    expect(confirm).toHaveTextContent("2 cards and 3 ideas are deleted for good");
    expect(confirm).toHaveTextContent("Work that isn't on main is lost.");
    await userEvent.click(within(confirm).getByRole("button", { name: "Empty the bin" }));
    expect(empty).toHaveBeenCalled();
    expect(await screen.findByText("The bin is empty. A card you delete stays here for an hour.")).toBeInTheDocument();
  });

  it("words the questions for one entry", () => {
    expect(forGoodQuestion(entry("a", { card: { lane: "ideas", branch: null } }))).toBe("Delete “Card a” for good? Its history is deleted.");
    expect(emptyQuestion([entry("a")])).toMatch(/^Empty the bin\? 1 card is deleted for good/);
  });

  it("refetches on bin.updated", async () => {
    await show(entry("a"));
    const list = vi.mocked(api.bin);
    list.mockResolvedValue([]);
    await emit({ type: "bin.updated", count: 0 });
    expect(await screen.findByText("The bin is empty. A card you delete stays here for an hour.")).toBeInTheDocument();
  });

  it("counts the minutes down once a minute", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      await show(entry("a"));
      expect(screen.getByText("42 min left")).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      expect(screen.getByText("41 min left")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
