import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileMatches, IdeaDraft } from "@hive/shared";
import { api } from "../api/client";
import { PhaseListForm } from "./PhaseListForm";

beforeEach(() => {
  vi.spyOn(api, "waitOptions").mockResolvedValue({ options: [{ id: "k1", title: "Printer list", lane: "build", loop: false }] });
});
afterEach(() => vi.restoreAllMocks());

const ready: IdeaDraft = {
  status: "ready", kind: "phases", title: "", text: "", reason: "",
  phases: [{ title: "Settings", text: "A page." }, { title: "Font", text: "Adjustable." }, { title: "Presets", text: "Saved sizes." }],
};

const titles = () => screen.getAllByLabelText(/^Title of phase/).map((el) => (el as HTMLInputElement).value);
const renderForm = (draft: IdeaDraft = ready, onChanged = () => {}) =>
  render(<PhaseListForm projectId="p1" chatId="c1" draft={draft} onChanged={onChanged} />);

describe("PhaseListForm", () => {
  it("shows the phases in order under a header, and 'Waits for phase N' on the later ones", () => {
    renderForm();
    expect(screen.getByText("Phases · 3")).toBeInTheDocument();
    expect(screen.getByText("Added as 3 ideas in this order, each waiting for the one before it to be on main.")).toBeInTheDocument();
    expect(titles()).toEqual(["Settings", "Font", "Presets"]);
    expect(screen.getByText("Waits for phase 1")).toBeInTheDocument();
    expect(screen.getByText("Waits for phase 2")).toBeInTheDocument();
    // Phase 1 has the picker, with no note.
    expect(screen.getByLabelText("Waits for")).toBeInTheDocument();
    expect(screen.queryByText(/Pick a card this idea builds on/)).not.toBeInTheDocument();
  });

  it("swaps phases with ↑ and ↓, and greys them at the ends", async () => {
    renderForm();
    expect(screen.getByRole("button", { name: "Move phase 1 up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move phase 3 down" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Move phase 1 down" }));
    expect(titles()).toEqual(["Font", "Settings", "Presets"]);
    await userEvent.click(screen.getByRole("button", { name: "Move phase 3 up" }));
    expect(titles()).toEqual(["Font", "Presets", "Settings"]);
  });

  it("greys Remove at one phase, and removes and adds phases", async () => {
    renderForm();
    await userEvent.click(screen.getByRole("button", { name: "Remove phase 2" }));
    expect(titles()).toEqual(["Settings", "Presets"]);
    await userEvent.click(screen.getByRole("button", { name: "Remove phase 1" }));
    expect(screen.getByText("Phases · 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove phase 1" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "+ Add a phase" }));
    expect(screen.getByText("Phases · 2")).toBeInTheDocument();
  });

  it("greys Add and Add & start while a field is empty", async () => {
    renderForm();
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "+ Add a phase" }));
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add & start" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Title of phase 4"), "Four");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Idea of phase 4"), "Fourth.");
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
  });

  it("sends the phases in the shown order, with the pick, and refetches", async () => {
    const add = vi.spyOn(api, "addPhases").mockResolvedValue({ cards: [] });
    const onChanged = vi.fn();
    renderForm(ready, onChanged);
    await userEvent.click(screen.getByRole("button", { name: "Move phase 1 down" }));
    await screen.findByRole("option", { name: "Printer list" });
    await userEvent.selectOptions(screen.getByLabelText("Waits for"), "k1");
    expect(screen.getByRole("button", { name: "Add & start" })).toBeDisabled();
    expect(screen.getByText("Add & start is greyed until then.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(add).toHaveBeenCalledWith("c1", {
      phases: [
        { title: "Font", text: "Adjustable." }, { title: "Settings", text: "A page." }, { title: "Presets", text: "Saved sizes." },
      ],
      waitsFor: "k1",
    });
    expect(onChanged).toHaveBeenCalled();
  });

  it("Add & start sends start", async () => {
    const add = vi.spyOn(api, "addPhases").mockResolvedValue({ cards: [] });
    renderForm();
    await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
    expect(add).toHaveBeenCalledWith("c1", expect.objectContaining({ start: true }));
  });

  it("shows a failed draft's reason above one empty phase", () => {
    renderForm({ status: "failed", kind: "phases", title: "", text: "", reason: "No phases were settled.", phases: [] });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("No phases were settled.");
    expect(screen.getByText("Phases · 1")).toBeInTheDocument();
    expect(titles()).toEqual([""]);
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  });

  it("Cancel closes the draft", async () => {
    const close = vi.spyOn(api, "closeDraft").mockResolvedValue(undefined);
    renderForm();
    await userEvent.click(within(screen.getByRole("button", { name: "Cancel" }).parentElement!).getByRole("button", { name: "Cancel" }));
    expect(close).toHaveBeenCalledWith("c1");
  });

  // docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md, Pinned buttons (Verify 3).
  it("puts the action row, + Add a phase included, after the fields' box inside the form, and the note after it", async () => {
    const { container } = renderForm();
    const root = container.firstElementChild as HTMLElement;
    const row = screen.getByRole("button", { name: "+ Add a phase" }).parentElement!;
    const box = row.previousElementSibling as HTMLElement;
    expect(row.parentElement).toBe(root);
    expect(box.parentElement).toBe(root);
    expect(box.className).toMatch(/fields/);
    expect([...root.children]).toEqual([box, row]);
    expect(within(row).getAllByRole("button").map((b) => b.textContent)).toEqual(["+ Add a phase", "Add", "Add & start", "Cancel"]);
    expect(box).toContainElement(screen.getByText("Phases · 3"));
    expect(box).toContainElement(screen.getByLabelText("Title of phase 3"));
    await screen.findByRole("option", { name: "Printer list" });
    await userEvent.selectOptions(screen.getByLabelText("Waits for"), "k1");
    const note = screen.getByText("Add & start is greyed until then.");
    expect(row.nextElementSibling).toBe(note);
  });

  it("keeps a failed draft's reason in the fields' box", () => {
    renderForm({ status: "failed", kind: "phases", title: "", text: "", reason: "No phases were settled.", phases: [] });
    const row = screen.getByRole("button", { name: "Add" }).parentElement!;
    expect(row.previousElementSibling).toContainElement(screen.getByRole("alert"));
  });
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: each phase's Idea lists the chat's project's main.
describe("PhaseListForm's @ list", () => {
  const FOUND: FileMatches = {
    entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] }],
    more: 0,
    from: "base",
    projectName: "flux",
  };

  it("lists the project's main in a phase's Idea, under the box", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue(FOUND);
    renderForm();
    await userEvent.type(screen.getAllByLabelText(/^Idea of phase/)[0]!, " @conc");
    expect(files).toHaveBeenLastCalledWith({ projectId: "p1", from: "base" }, "conc");
    const list = await screen.findByRole("listbox");
    expect(list.closest("[data-place]")).toHaveAttribute("data-place", "below");
  });
});

// docs/specs/2026-12-15-list-in-an-idea-s-text.md: each phase's Idea lists /hive:list and /hive:read alone.
describe("PhaseListForm's / list", () => {
  it("lists the two entries, reads the project's cards, and picks without adding", async () => {
    const read = vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [{ id: "zz99-1", title: "Earlier card", lane: "done", at: "2026-12-12T15:05:00.000Z" }] });
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    renderForm();
    const box = screen.getAllByLabelText(/^Idea of phase/)[0]!;
    await userEvent.clear(box);
    await userEvent.type(box, "/");
    const list = await screen.findByRole("listbox");
    expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual([
      expect.stringMatching(/^\/hive:list/),
      expect.stringMatching(/^\/hive:read/),
    ]);
    await userEvent.type(box, "hive:read ");
    await screen.findByRole("option", { name: /Earlier card/ });
    expect(read).toHaveBeenCalledWith({ projectId: "p1" });
    await userEvent.keyboard("{Enter}");
    expect(box).toHaveValue("/hive:read zz99-1 ");
    expect(add).not.toHaveBeenCalled();
  });

  it("opens partway with /hive:list and /hive:read only, and nothing is highlighted", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [] });
    renderForm();
    const box = screen.getAllByLabelText(/^Idea of phase/)[0]!;
    await userEvent.type(box, " More /");
    const list = await screen.findByRole("listbox");
    expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual([
      expect.stringMatching(/^\/hive:list/),
      expect.stringMatching(/^\/hive:read/),
    ]);
    expect(within(list).queryAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true")).toHaveLength(0);
  });
});
