import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardSummary, BinEntry, ProjectIcon } from "@hive/shared";
import { api } from "../api/client";
import { CardTile } from "./CardTile";

const binEntry: BinEntry = {
  card: { id: "c1", projectId: "p1", title: "Seed price history", lane: "build", branch: "hive/seed-c1" },
  binnedAt: "2026-12-14T14:58:00Z",
  goesAt: "2026-12-14T15:58:00Z",
  stopped: [],
  ideas: [],
};

const base: CardSummary = {
  id: "c1",
  projectId: "p1",
  title: "Seed price history",
  lane: "ideas",
  state: "needs-you",
  moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
};

describe("CardTile", () => {
  it("shows ● needs you, and no error", () => {
    render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "refine" }} />);
    expect(screen.getByText("● needs you")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows no badge for an idea: it waits for Start, not for an answer", () => {
    render(<CardTile projectColor="blue" projectIcon={null} card={base} />);
    expect(screen.queryByText("● needs you")).toBeNull();
  });

  it("shows no badge for a landed card", () => {
    render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "done" }} />);
    expect(screen.queryByText("● needs you")).toBeNull();
  });

    it("shows ▶ working", () => {
    render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "refine", state: "working" }} />);
    expect(screen.getByText("▶ working")).toBeInTheDocument();
  });

  it("shows the queue place beside ▶ working, and nothing when not queued", () => {
    const queued = { ...base, lane: "ship" as const, state: "working" as const, queuePlace: 2 };
    const { rerender } = render(<CardTile projectColor="blue" projectIcon={null} card={queued} />);
    expect(screen.getByText("▶ working")).toBeInTheDocument();
    expect(screen.getByText("Queued · 2nd")).toBeInTheDocument();
    rerender(<CardTile projectColor="blue" projectIcon={null} card={{ ...queued, queuePlace: null, waiting: null }} />);
    expect(screen.queryByText(/Queued/)).toBeNull();
  });

  it("says it waits for the limit, with the reset when known, and still opens the card", () => {
    const onOpen = vi.fn();
    const waiting = { kind: "limit", name: "5-hour limit", resetsAt: new Date(Date.now() + 60_000).toISOString() } as const;
    const { rerender } = render(<CardTile projectColor="blue" projectIcon={null} onOpen={onOpen} card={{ ...base, lane: "build", state: "working", waiting }} />);
    expect(screen.getByText(/^Waiting for the limit · resets \d\d:\d\d$|^Waiting for the limit · resets .+ \d\d:\d\d$/)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/^Waiting for the limit/));
    expect(onOpen).toHaveBeenCalledTimes(1);
    rerender(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "build", state: "working", waiting: { ...waiting, resetsAt: null } }} />);
    expect(screen.getByText("Waiting for the limit")).toBeInTheDocument();
    rerender(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "build", state: "working" }} />);
    expect(screen.queryByText(/Waiting for the limit/)).toBeNull();
  });

  it("puts the queue place in a Compact badge's title and name", () => {
    render(<CardTile projectColor="blue" projectIcon={null} compact card={{ ...base, lane: "ship", state: "working", queuePlace: 2 }} />);
    const badge = screen.getByRole("img", { name: "working · Queued · 2nd" });
    expect(badge).toHaveAttribute("title", "working · Queued · 2nd");
    expect(screen.queryByText("Queued · 2nd")).toBeNull();
  });

  it("shows the move error", () => {
    render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, moveError: "fatal: 'hive/x' already exists" }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("fatal: 'hive/x' already exists");
  });

  it("is draggable only in Ideas, and opens in every lane, Ideas too", () => {
    const onDragStart = vi.fn();
    const onOpen = vi.fn();
    const { container, rerender } = render(<CardTile projectColor="blue" projectIcon={null} card={base} onDragStart={onDragStart} onOpen={onOpen} />);
    expect(container.querySelector("article")).toHaveAttribute("draggable", "true");
    fireEvent.click(screen.getByRole("button", { name: "Seed price history" }));
    expect(onOpen).toHaveBeenCalledWith(base);
    rerender(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "refine" }} onDragStart={onDragStart} />);
    expect(container.querySelector("article")).toHaveAttribute("draggable", "false");
    expect(screen.getByRole("button", { name: "Seed price history" })).toBeInTheDocument();
  });

  it("opens in Spec and Plan", () => {
    const { rerender } = render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "spec" }} />);
    expect(screen.getByRole("button", { name: "Seed price history" })).toBeInTheDocument();
    rerender(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "plan", state: "working" }} />);
    expect(screen.getByText("▶ working")).toBeInTheDocument();
  });

  it("shows a Mockup card's state badge", () => {
    render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "mockup", state: "working" }} />);
    expect(screen.getByText("▶ working")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Seed price history" })).toBeInTheDocument();
  });

  it("isn't draggable where nothing can be dropped (By project gives no onDragStart)", () => {
    const { container } = render(<CardTile projectColor="blue" projectIcon={null} card={base} />);
    expect(container.querySelector("article")).toHaveAttribute("draggable", "false");
  });

  describe("Start", () => {
    it("shows on an idea only, and only when the board gives onStart", () => {
      const onStart = vi.fn().mockResolvedValue(undefined);
      const { rerender } = render(<CardTile projectColor="blue" projectIcon={null} card={base} />);
      expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
      rerender(<CardTile projectColor="blue" projectIcon={null} card={base} onStart={onStart} />);
      expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
      rerender(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "refine" }} onStart={onStart} />);
      expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
    });

    it("starts the idea, and is disabled while the move runs", async () => {
      let finish = () => {};
      const onStart = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
      render(<CardTile projectColor="blue" projectIcon={null} card={base} onStart={onStart} />);
      await userEvent.click(screen.getByRole("button", { name: "Start" }));
      expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }));
      expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
      await act(async () => finish());
      expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
    });

    it("sits before the badge row's Delete", () => {
      render(<CardTile projectColor="blue" projectIcon={null} card={base} onStart={vi.fn()} />);
      const buttons = screen.getAllByRole("button").map((b) => b.textContent);
      expect(buttons.indexOf("Start")).toBeLessThan(buttons.indexOf("Delete"));
    });
  });

  it("shows the lane's name, with a strip screen readers skip, only when asked", () => {
    const { container, rerender } = render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "build", state: "working" }} />);
    expect(screen.queryByText("Build")).toBeNull();
    rerender(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "build", state: "working" }} showLane />);
    expect(screen.getByText("Build")).toBeInTheDocument();
    const strip = container.querySelector("ol");
    expect(strip).toHaveAttribute("aria-hidden", "true");
    const statuses = [...strip!.querySelectorAll("li")].map((li) => li.getAttribute("data-status"));
    expect(statuses).toEqual(["past", "past", "past", "past", "past", "current", "future", "future", "future", "future"]);
  });

  describe("Delete", () => {
    afterEach(() => vi.restoreAllMocks());

    it("asks first, naming what goes, then deletes", async () => {
      const deleted = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: binEntry });
      const onDeleted = vi.fn();
      render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "build" }} onDeleted={onDeleted} />);
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(screen.getByText("Delete this card? It goes to the bin for an hour, where you can restore it. Then it's deleted for good.")).toBeInTheDocument();
      expect(deleted).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(deleted).toHaveBeenCalledWith("c1", []);
      expect(onDeleted).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), binEntry);
    });

    it("names the branches of a card that was parked, and the old branch of an idea", async () => {
      const { rerender } = render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "build", parkCount: 1 }} />);
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(screen.getByText("Delete this card and its branches? It goes to the bin for an hour, where you can restore it. Then it's deleted for good, and work that isn't on main is lost.")).toBeInTheDocument();
      rerender(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, parkCount: 2 }} />);
      expect(screen.getByText("Delete this idea and its old branch? It goes to the bin for an hour, where you can restore it. Work that isn't on main is lost.")).toBeInTheDocument();
    });

    it("says less for an idea and a landed card", async () => {
      const { rerender } = render(<CardTile projectColor="blue" projectIcon={null} card={base} />);
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(screen.getByText("Delete this idea? It goes to the bin for an hour, where you can restore it.")).toBeInTheDocument();
      rerender(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "done" }} />);
      expect(screen.getByText("Delete this card's history? It goes to the bin for an hour, where you can restore it. Its commit on main stays.")).toBeInTheDocument();
    });

    it("closes on Cancel or Escape with nothing done, and shows a refusal", async () => {
      const deleted = vi.spyOn(api, "deleteCard").mockRejectedValue(new Error("Wait for the landing to finish."));
      render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "ship" }} />);
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByText(/Then it's deleted for good/)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByText(/Then it's deleted for good/)).not.toBeInTheDocument();
      expect(deleted).not.toHaveBeenCalled();

      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Wait for the landing to finish.");
    });

    it("isn't draggable while asking", async () => {
      const { container } = render(<CardTile projectColor="blue" projectIcon={null} card={base} onDragStart={vi.fn()} />);
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(container.querySelector("article")).toHaveAttribute("draggable", "false");
    });
  });
});

describe("CardTile, compact", () => {
  it("shows a needs-you badge as its symbol alone, named and titled 'needs you'", () => {
    render(<CardTile projectColor="blue" projectIcon={null} compact card={{ ...base, lane: "refine" }} />);
    const badge = screen.getByRole("img", { name: "needs you" });
    expect(badge).toHaveTextContent("●");
    expect(badge).toHaveAttribute("title", "needs you");
    expect(screen.queryByText("● needs you")).toBeNull();
  });

  it("shows ▶ for working, and a Mockup card's state like any other lane's", () => {
    const { rerender } = render(<CardTile projectColor="blue" projectIcon={null} compact card={{ ...base, lane: "refine", state: "working" }} />);
    expect(screen.getByRole("img", { name: "working" })).toHaveTextContent("▶");
    rerender(<CardTile projectColor="blue" projectIcon={null} compact card={{ ...base, lane: "mockup" }} />);
    expect(screen.getByRole("img", { name: "needs you" })).toHaveTextContent("●");
  });

  it("carries the full title as its title and keeps it as the button's name", () => {
    const { container } = render(<CardTile projectColor="blue" projectIcon={null} compact card={base} />);
    const button = screen.getByRole("button", { name: "Seed price history" });
    expect(button).toHaveAttribute("title", "Seed price history");
    expect(container.querySelector("article")).toHaveAttribute("data-compact");
  });

  it("still starts and deletes an idea, and shows its move error", async () => {
    const onStart = vi.fn().mockResolvedValue(undefined);
    const onDeleted = vi.fn();
    const deleted = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: binEntry });
    render(<CardTile projectColor="blue" projectIcon={null} compact card={{ ...base, moveError: "no worktree" }} onStart={onStart} onDeleted={onDeleted} />);
    expect(screen.getByRole("alert")).toHaveTextContent("no worktree");
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete this idea? It goes to the bin for an hour, where you can restore it.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(deleted).toHaveBeenCalledWith("c1", []);
    expect(onDeleted).toHaveBeenCalled();
    deleted.mockRestore();
  });

  it("without compact has no data-compact and no title attribute", () => {
    const { container } = render(<CardTile projectColor="blue" projectIcon={null} card={base} />);
    expect(container.querySelector("article")).not.toHaveAttribute("data-compact");
    expect(screen.getByRole("button", { name: "Seed price history" })).not.toHaveAttribute("title");
  });
});

describe("CardTile, project color", () => {
  it("carries its project's color on its root, in either size", () => {
    const { container, rerender } = render(<CardTile projectColor="orange" projectIcon={null} card={base} />);
    expect(container.querySelector("article")).toHaveAttribute("data-project-color", "orange");
    rerender(<CardTile projectColor="teal" projectIcon={null} compact card={base} />);
    expect(container.querySelector("article")).toHaveAttribute("data-project-color", "teal");
  });
});

describe("CardTile, opening from anywhere on the tile", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.getSelection()?.removeAllRanges();
  });

  it("opens from the article, the badge, the queue label, the lane line, the error line and a Compact badge", () => {
    const onOpen = vi.fn();
    const working = { ...base, lane: "ship" as const, state: "working" as const, queuePlace: 2, moveError: "no worktree" };
    const { container, unmount } = render(<CardTile projectColor="blue" projectIcon={null} card={working} onOpen={onOpen} showLane />);
    fireEvent.click(container.querySelector("article")!);
    fireEvent.click(screen.getByText("▶ working"));
    fireEvent.click(screen.getByText("Queued · 2nd"));
    fireEvent.click(screen.getByText("Ship"));
    fireEvent.click(screen.getByRole("alert"));
    expect(onOpen).toHaveBeenCalledTimes(5);
    expect(onOpen).toHaveBeenCalledWith(working);
    unmount();
    onOpen.mockClear();
    render(<CardTile projectColor="blue" projectIcon={null} compact card={{ ...base, lane: "refine" }} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole("img", { name: "needs you" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("opens once from the title", () => {
    const onOpen = vi.fn();
    render(<CardTile projectColor="blue" projectIcon={null} card={base} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole("button", { name: "Seed price history" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("leaves Start, Delete and the delete question alone", async () => {
    const onOpen = vi.fn();
    const onStart = vi.fn().mockResolvedValue(undefined);
    const deleted = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: binEntry });
    render(<CardTile projectColor="blue" projectIcon={null} card={base} onOpen={onOpen} onStart={onStart} />);
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(onStart).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByText("Delete this idea? It goes to the bin for an hour, where you can restore it."));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(deleted).toHaveBeenCalledWith("c1", []);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("doesn't open when the click ends a selection on the tile, and does for one elsewhere", () => {
    const onOpen = vi.fn();
    render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, moveError: "fatal: boom" }} onOpen={onOpen} />);
    const range = document.createRange();
    range.selectNodeContents(screen.getByRole("alert"));
    window.getSelection()!.addRange(range);
    fireEvent.click(screen.getByRole("alert"));
    expect(onOpen).not.toHaveBeenCalled();
    window.getSelection()!.removeAllRanges();

    const outside = document.createElement("p");
    outside.textContent = "elsewhere";
    document.body.appendChild(outside);
    const other = document.createRange();
    other.selectNodeContents(outside);
    window.getSelection()!.addRange(other);
    fireEvent.click(screen.getByRole("alert"));
    expect(onOpen).toHaveBeenCalledTimes(1);
    outside.remove();
  });

  it("marks a tile that opens with data-opens, alongside data-draggable", () => {
    const { container, rerender } = render(<CardTile projectColor="blue" projectIcon={null} card={base} />);
    const tile = () => container.querySelector("article")!;
    expect(tile()).not.toHaveAttribute("data-opens");
    expect(() => fireEvent.click(tile())).not.toThrow();
    rerender(<CardTile projectColor="blue" projectIcon={null} card={base} onOpen={vi.fn()} onDragStart={vi.fn()} />);
    expect(tile()).toHaveAttribute("data-opens");
    expect(tile()).toHaveAttribute("data-draggable");
  });
});

describe("CardTile, an idea that waits for another card", () => {
  afterEach(() => vi.restoreAllMocks());
  const waiting: CardSummary = { ...base, waitsFor: { id: "w1", title: "Phase 1", lane: "build" } };
  const tile = (card: CardSummary, extra: Partial<React.ComponentProps<typeof CardTile>> = {}) => (
    <MemoryRouter>
      <CardTile projectColor="blue" projectIcon={null} card={card} onStart={async () => {}} onDragStart={() => {}} {...extra} />
    </MemoryRouter>
  );

  it("says what it waits for with the lane in a chip, linking the card", () => {
    render(tile(waiting));
    expect(screen.getByText(/^Waits for/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Phase 1" })).toHaveAttribute("href", "/cards/w1");
    expect(screen.getByText("Build")).toBeInTheDocument();
    expect(screen.queryByText("● needs you")).toBeNull();
  });

  it("greys Start with the reason as its tooltip, and can't be dragged", () => {
    const { container } = render(tile(waiting));
    const start = screen.getByRole("button", { name: "Start" });
    expect(start).toBeDisabled();
    expect(start).toHaveAttribute("title", "Start waits until “Phase 1” is on main.");
    expect(container.querySelector("article")).toHaveAttribute("draggable", "false");
  });

  it("is ready once the card is on main: ✓ line, ● needs you, Start enabled, draggable", () => {
    const { container } = render(tile({ ...waiting, waitsFor: { id: "w1", title: "Phase 1", lane: "done" } }));
    expect(container.querySelector("p")).toHaveTextContent("✓ Phase 1 is on main");
    expect(screen.getByText("● needs you")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
    expect(container.querySelector("article")).toHaveAttribute("draggable", "true");
  });

  it("says the card it waited for is on main when that card is gone", () => {
    render(tile({ ...waiting, waitsFor: { id: "w1", title: null, lane: null } }));
    expect(screen.getByText("✓ The card it waited for is on main")).toBeInTheDocument();
  });

  it("lists a chain of two in the delete question, marks the one that waits through another, and sends their ids", async () => {
    const deleted = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: binEntry });
    const chain = [
      { id: "i2", title: "Phase 2", through: null },
      { id: "i3", title: "Phase 3", through: { id: "i2", title: "Phase 2" } },
    ];
    render(tile({ ...base, lane: "build" }, { chain }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText(/These 2 ideas wait for it, and go to the bin with it:/)).toBeInTheDocument();
    expect(screen.getByText("Phase 2")).toBeInTheDocument();
    expect(screen.getByText("Phase 3 (waits for Phase 2)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(deleted).toHaveBeenCalledWith("c1", ["i2", "i3"]);
  });

  it("says one idea in the singular", async () => {
    render(tile({ ...base, lane: "build" }, { chain: [{ id: "i2", title: "Phase 2", through: null }] }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText(/This idea waits for it, and goes to the bin with it:/)).toBeInTheDocument();
  });

  // docs/specs/2026-12-01-hands-off-lanes-in-their-own-color-on-th.md: the By project tile shows the same strip.
  it("marks Plan, Build, Check and Ship on its strip, with Build current", () => {
    const { container } = render(<CardTile projectColor="blue" projectIcon={null} card={{ ...base, lane: "build", state: "working" }} showLane />);
    const lis = [...container.querySelectorAll("ol li")];
    const marked = lis.filter((li) => li.hasAttribute("data-hands-off"));
    expect(marked.map((li) => lis.indexOf(li))).toEqual([4, 5, 6, 8]);
    expect(marked[1]!.getAttribute("data-status")).toBe("current");
  });
});
const printer: ProjectIcon = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] };

describe("CardTile, project icon", () => {
  it("draws the icon in the title before its text, in either size", () => {
    const { container, rerender } = render(<CardTile projectColor="orange" projectIcon={printer} card={base} />);
    const title = screen.getByRole("button", { name: /Seed price history/ });
    expect(title.firstElementChild!.querySelector("svg")).not.toBeNull();
    expect(title.firstElementChild!.getAttribute("data-project-color")).toBe("orange");
    expect(title).toHaveTextContent("Seed price history");
    rerender(<CardTile projectColor="orange" projectIcon={printer} compact card={base} />);
    const compactTitle = screen.getByRole("button", { name: /Seed price history/ });
    expect(compactTitle.querySelector("svg")).not.toBeNull();
    expect(compactTitle.lastElementChild).toHaveTextContent("Seed price history");
    expect(container.querySelector("article")).toHaveAttribute("data-project-color", "orange");
  });

  it("without one keeps the stripe and has no icon element and no dot", () => {
    const { container } = render(<CardTile projectColor="orange" projectIcon={null} card={base} />);
    expect(container.querySelector("article")).toHaveAttribute("data-project-color", "orange");
    expect(container.querySelectorAll("[data-project-color]")).toHaveLength(1);
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.getByRole("button", { name: "Seed price history" }).children).toHaveLength(0);
  });
});
