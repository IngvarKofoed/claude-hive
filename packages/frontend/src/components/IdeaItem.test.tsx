import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardSummary, ProjectIdea, ProjectSummary, BinEntry } from "@hive/shared";
import { api } from "../api/client";
import { IdeaItem, type IdeaMode } from "./IdeaItem";

const binEntry: BinEntry = {
  card: { id: "c1", projectId: "p1", title: "Seed price history", lane: "build", branch: "hive/seed-c1" },
  binnedAt: "2026-12-14T14:58:00Z",
  goesAt: "2026-12-14T15:58:00Z",
  stopped: [],
  ideas: [],
};

afterEach(() => vi.restoreAllMocks());
beforeEach(() => {
  vi.spyOn(api, "waitOptions").mockResolvedValue({ options: [] });
});

const project = { id: "p1", name: "flux", path: "/r/p1", trustWarning: false, color: "blue" } as ProjectSummary;
const card = (extra: Partial<CardSummary> = {}) =>
  ({ id: "c1", projectId: "p1", title: "Bigger font", lane: "ideas", moveError: null, waitsFor: null, ...extra }) as CardSummary;
const idea = (extra: Partial<ProjectIdea> = {}, cardExtra: Partial<CardSummary> = {}): ProjectIdea => ({
  card: card(cardExtra),
  text: "Make it bigger.\nPer printer.",
  fromChat: null,
  ...extra,
});

function Harness({
  value,
  onStarted = () => {},
  onDeleted = () => {},
}: {
  value: ProjectIdea;
  onStarted?: (card: CardSummary) => void;
  onDeleted?: (id: string, entry: BinEntry) => void;
}) {
  const [mode, setMode] = useState<IdeaMode>("view");
  return (
    <MemoryRouter>
      <ul>
        <IdeaItem idea={value} project={project} mode={mode} onMode={setMode} onStarted={onStarted} onDeleted={onDeleted} />
      </ul>
    </MemoryRouter>
  );
}

describe("IdeaItem", () => {
  it("links its title to the card and shows the whole text with its line breaks", () => {
    render(<Harness value={idea()} />);
    expect(screen.getByRole("link", { name: "Bigger font" })).toHaveAttribute("href", "/cards/c1");
    const text = screen.getByText(/Make it bigger/);
    expect(text.textContent).toBe("Make it bigger.\nPer printer.");
  });

  it("links the chat it came from only when there is one", () => {
    const { unmount } = render(<Harness value={idea()} />);
    expect(screen.queryByText(/From the chat/)).not.toBeInTheDocument();
    unmount();
    render(<Harness value={idea({ fromChat: { id: "ch1", title: "Fonts" } })} />);
    expect(screen.getByText(/From the chat/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fonts" })).toHaveAttribute("href", "/projects/p1/chat/ch1");
  });

  it("starts the idea with a move to Refine, greyed while it runs", async () => {
    let finish = (_: CardSummary) => {};
    const move = vi.spyOn(api, "moveCard").mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const onStarted = vi.fn();
    render(<Harness value={idea()} onStarted={onStarted} />);
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(move).toHaveBeenCalledWith("c1", { lane: "refine" });
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
    const moved = card({ lane: "refine" });
    finish(moved);
    await vi.waitFor(() => expect(onStarted).toHaveBeenCalledWith(moved));
    expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
  });

  it("shows a failed Start, and a stored move error, on the idea", async () => {
    vi.spyOn(api, "moveCard").mockRejectedValue(new Error("Git said no"));
    const { unmount } = render(<Harness value={idea()} />);
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("Git said no")).toBeInTheDocument();
    unmount();
    render(<Harness value={idea({}, { moveError: "Worktree failed" })} />);
    expect(screen.getByText("Worktree failed")).toBeInTheDocument();
  });

  describe("waiting for another card", () => {
    const waiting = { waitsFor: { id: "w1", title: "Phase 1", lane: "build" as const, at: "2026-12-12T15:05:00.000Z" } };

    it("shows the Waits for line, greys Start with the reason under the actions, and has no badge", () => {
      render(<Harness value={idea({}, waiting)} />);
      expect(screen.getByText(/^Waits for/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Phase 1" })).toHaveAttribute("href", "/cards/w1");
      expect(screen.getByText("Build")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
      expect(screen.getAllByText("Start waits until “Phase 1” is on main.")).toHaveLength(1);
      expect(screen.queryByText("● needs you")).toBeNull();
    });

    it("is ready, with the badge and Start enabled, once the card is on main", () => {
      render(<Harness value={idea({}, { waitsFor: { id: "w1", title: "Phase 1", lane: "done" } })} />);
      expect(screen.getByText(/✓/)).toHaveTextContent("✓ Phase 1 is on main");
      expect(screen.getByText("● needs you")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
    });

    it("lists the chain in the delete question and sends its ids", async () => {
      const del = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: binEntry });
      const chain = [
        { id: "c2", title: "Two", through: null },
        { id: "c3", title: "Three", through: { id: "c2", title: "Two" } },
      ];
      function WithChain() {
        const [mode, setMode] = useState<IdeaMode>("delete");
        return (
          <MemoryRouter>
            <ul>
              <IdeaItem idea={idea()} project={project} mode={mode} onMode={setMode} onStarted={() => {}} onDeleted={() => {}} chain={chain} />
            </ul>
          </MemoryRouter>
        );
      }
      render(<WithChain />);
      expect(screen.getByText(/These 2 ideas wait for it, and go to the bin with it:/)).toBeInTheDocument();
      expect(screen.getByText("Three (waits for Two)")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(del).toHaveBeenCalledWith("c1", ["c2", "c3"]);
    });

    it("saves the pick from Edit's Waits for, and sends null once it's set to Nothing", async () => {
      vi.mocked(api.waitOptions).mockResolvedValue({
        options: [{ id: "w1", title: "Phase 1", lane: "build", loop: false }],
      });
      const update = vi.spyOn(api, "updateIdea").mockResolvedValue(card());
      render(<Harness value={idea({}, waiting)} />);
      await userEvent.click(screen.getByRole("button", { name: "Edit" }));
      await screen.findByRole("option", { name: "Phase 1" });
      expect(screen.getByLabelText("Waits for")).toHaveValue("w1");
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
      await userEvent.selectOptions(screen.getByLabelText("Waits for"), "");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(update).toHaveBeenCalledWith("c1", { title: "Bigger font", text: "Make it bigger.\nPer printer.", waitsFor: null });
    });
  });

  describe("Edit", () => {
    async function openEdit() {
      render(<Harness value={idea()} />);
      await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    }

    it("opens a Title field and an Idea box with the saved words", async () => {
      await openEdit();
      expect(screen.getByLabelText("Title")).toHaveValue("Bigger font");
      expect(screen.getByLabelText("Idea")).toHaveValue("Make it bigger.\nPer printer.");
    });

    it("greys Save until a field changed and both are filled", async () => {
      await openEdit();
      const save = screen.getByRole("button", { name: "Save" });
      expect(save).toBeDisabled();
      await userEvent.type(screen.getByLabelText("Title"), "!");
      expect(save).toBeEnabled();
      await userEvent.clear(screen.getByLabelText("Idea"));
      expect(save).toBeDisabled();
    });

    it("saves trimmed values on Enter in the box, and closes", async () => {
      const update = vi.spyOn(api, "updateIdea").mockResolvedValue(card());
      await openEdit();
      await userEvent.clear(screen.getByLabelText("Idea"));
      await userEvent.type(screen.getByLabelText("Idea"), "  New text {Enter}");
      expect(update).toHaveBeenCalledWith("c1", { title: "Bigger font", text: "New text", waitsFor: null });
      await vi.waitFor(() => expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument());
    });

    it("keeps the form and shows the error when saving fails", async () => {
      vi.spyOn(api, "updateIdea").mockRejectedValue(new Error("Disk full"));
      await openEdit();
      await userEvent.type(screen.getByLabelText("Title"), "!");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("Disk full")).toBeInTheDocument();
      expect(screen.getByLabelText("Title")).toHaveValue("Bigger font!");
    });

    it("closes on Cancel and on Escape, saving nothing", async () => {
      const update = vi.spyOn(api, "updateIdea").mockResolvedValue(card());
      await openEdit();
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Edit" }));
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
      expect(update).not.toHaveBeenCalled();
    });
  });

  describe("Delete", () => {
    it("asks, then deletes with Deleting… while it runs", async () => {
      let finish = () => {};
      const del = vi.spyOn(api, "deleteCard").mockImplementation(() => new Promise((resolve) => (finish = () => resolve({ entry: binEntry }))));
      const onDeleted = vi.fn();
      render(<Harness value={idea()} onDeleted={onDeleted} />);
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(screen.getByText("Delete this idea? It goes to the bin for an hour, where you can restore it.")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(del).toHaveBeenCalledWith("c1", []);
      expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled();
      finish();
      await vi.waitFor(() => expect(onDeleted).toHaveBeenCalledWith("c1", binEntry));
    });

    it("names the old branch of a parked idea", async () => {
      render(<Harness value={idea({}, { parkCount: 1 })} />);
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(screen.getByText("Delete this idea and its old branch? It goes to the bin for an hour, where you can restore it. Work that isn't on main is lost.")).toBeInTheDocument();
    });

    it("shows an error under the question", async () => {
      vi.spyOn(api, "deleteCard").mockRejectedValue(new Error("Busy"));
      render(<Harness value={idea()} />);
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(await screen.findByText("Busy")).toBeInTheDocument();
      expect(screen.getByText("Delete this idea? It goes to the bin for an hour, where you can restore it.")).toBeInTheDocument();
    });

    it("closes on Cancel and on Escape, deleting nothing", async () => {
      const del = vi.spyOn(api, "deleteCard");
      render(<Harness value={idea()} />);
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByText("Delete this idea? It goes to the bin for an hour, where you can restore it.")).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByText("Delete this idea? It goes to the bin for an hour, where you can restore it.")).not.toBeInTheDocument();
      expect(del).not.toHaveBeenCalled();
    });
  });
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: an idea's Edit lists the card's files, its project's
// main, since an idea has no worktree.
describe("IdeaItem's @ list", () => {
  const FOUND = {
    entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] as [number, number] }],
    more: 0,
    from: "base" as const,
    projectName: "flux",
  };

  it("lists the card's files in Edit, and its Esc keeps Edit open", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue(FOUND);
    render(<Harness value={idea()} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.type(screen.getByLabelText("Idea"), " @conc");
    expect(files).toHaveBeenLastCalledWith({ cardId: "c1" }, "conc");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByLabelText("Idea")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("Idea")).toBeNull();
  });
});

// docs/specs/2026-12-15-list-in-an-idea-s-text.md: Edit's Idea lists /hive:read about the other cards of the project.
describe("IdeaItem's / list", () => {
  const CARDS = { cards: [{ id: "zz99-1", title: "Earlier card", lane: "done" as const, at: "2026-12-12T15:05:00.000Z" }] };

  it("opens the card list for the idea's own card, and Enter picks without saving", async () => {
    const read = vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    const save = vi.spyOn(api, "updateIdea").mockResolvedValue(undefined as never);
    render(<Harness value={idea()} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    const box = screen.getByLabelText("Idea");
    await userEvent.clear(box);
    await userEvent.type(box, "/hive:read ");
    await screen.findByRole("option", { name: /Earlier card/ });
    expect(read).toHaveBeenCalledWith({ cardId: "c1" });
    await userEvent.keyboard("{Enter}");
    expect(box).toHaveValue("/hive:read zz99-1 ");
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Idea")).toBeInTheDocument();
  });

  it("closes the list on Esc and keeps Edit open, then a second Esc closes Edit with no save", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    const save = vi.spyOn(api, "updateIdea").mockResolvedValue(undefined as never);
    render(<Harness value={idea()} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    const box = screen.getByLabelText("Idea");
    await userEvent.clear(box);
    await userEvent.type(box, "/hive:read ");
    await screen.findByRole("option", { name: /Earlier card/ });
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByLabelText("Idea")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("Idea")).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });
});
