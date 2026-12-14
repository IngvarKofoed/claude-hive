import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BinEntry, HiveEvent } from "@hive/shared";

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
  };
});

import { api } from "../api/client";
import { BinnedLine, binnedWords } from "./BinnedLine";
import { clockTime } from "./usageTime";

const entry = (ideas: number): BinEntry => ({
  card: { id: "c1", projectId: "p1", title: "Seed price history", lane: "build", branch: "hive/seed-c1" },
  binnedAt: "2026-12-14T14:58:00Z",
  goesAt: "2026-12-14T15:58:00Z",
  stopped: [],
  ideas: Array.from({ length: ideas }, (_, i) => ({ id: `i${i}`, title: `Idea ${i}` })),
});

const until = clockTime("2026-12-14T15:58:00Z");
const emit = (event: HiveEvent) => act(async () => listeners.forEach((l) => l(event)));

function show(e: BinEntry, onClose = vi.fn()) {
  render(
    <MemoryRouter>
      <BinnedLine entry={e} onClose={onClose} />
    </MemoryRouter>,
  );
  return onClose;
}

beforeEach(() => listeners.clear());
afterEach(() => vi.restoreAllMocks());

describe("BinnedLine", () => {
  it("reads the card and when it goes, in local time", () => {
    expect(binnedWords(entry(0))).toBe(`“Seed price history” is in the bin until ${until}.`);
    expect(binnedWords(entry(1))).toBe(`“Seed price history” and the idea that waits for it are in the bin until ${until}.`);
    expect(binnedWords(entry(3))).toBe(`“Seed price history” and the 3 ideas that wait for it are in the bin until ${until}.`);
  });

  it("has Undo, Open the bin and ×", () => {
    show(entry(0));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the bin" })).toHaveAttribute("href", "/bin");
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("closes on ×", async () => {
    const onClose = show(entry(0));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("restores on Undo and closes", async () => {
    const restore = vi.spyOn(api, "restoreFromBin").mockResolvedValue({ restored: [] });
    const onClose = show(entry(0));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(restore).toHaveBeenCalledWith("c1");
    expect(onClose).toHaveBeenCalled();
  });

  it("shows a refused Undo's error inside the line, and stays", async () => {
    vi.spyOn(api, "restoreFromBin").mockRejectedValue(new Error("It's gone for good."));
    const onClose = show(entry(0));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("It's gone for good.");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
  });

  it("closes on bin.updated once the bin no longer lists its card, and not while it does", async () => {
    const list = vi.spyOn(api, "bin").mockResolvedValue([entry(0)]);
    const onClose = show(entry(0));
    await emit({ type: "bin.updated", count: 1 });
    expect(onClose).not.toHaveBeenCalled();
    list.mockResolvedValue([]);
    await emit({ type: "bin.updated", count: 0 });
    expect(onClose).toHaveBeenCalled();
  });
});
