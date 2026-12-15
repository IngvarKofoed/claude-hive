import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardDetail, WaitLink } from "@hive/shared";
import { api } from "../api/client";
import { IdeaPanel, ideaChanged, ideaFilled } from "./IdeaPanel";

afterEach(() => vi.restoreAllMocks());

const options = [
  { id: "a", title: "First phase", lane: "build" as const, loop: false },
  { id: "b", title: "Third phase", lane: "ideas" as const, loop: true },
];

const detail = { id: "c1", projectId: "p1", ideaTitle: "Bigger font", ideaText: "Make it bigger.", waitsFor: null } as unknown as CardDetail;

/** Holds the typed title and text, as the Ideas view does. */
function Harness({ onChanged }: { onChanged: () => void }) {
  const [title, setTitle] = useState(detail.ideaTitle);
  const [text, setText] = useState(detail.ideaText);
  const [waitsFor, setWaitsFor] = useState<WaitLink | null>(detail.waitsFor);
  return (
    <IdeaPanel
      detail={detail}
      title={title}
      text={text}
      onTitle={setTitle}
      onText={setText}
      waitsFor={waitsFor}
      onWaitsFor={setWaitsFor}
      onChanged={onChanged}
    />
  );
}

function setup() {
  vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
  const onChanged = vi.fn();
  render(<Harness onChanged={onChanged} />);
  return onChanged;
}

describe("IdeaPanel", () => {
  it("shows the controlled title and text, with Save off until something changed", async () => {
    setup();
    expect(screen.getByLabelText("Title")).toHaveValue("Bigger font");
    expect(screen.getByLabelText("Idea")).toHaveValue("Make it bigger.");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Title"), "!");
    expect(screen.getByLabelText("Title")).toHaveValue("Bigger font!");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    await userEvent.clear(screen.getByLabelText("Idea"));
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("has no Start: it's in the lane bar", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("saves the edit and tells the page", async () => {
    const save = vi.spyOn(api, "updateIdea").mockResolvedValue({} as never);
    const onChanged = setup();
    await userEvent.type(screen.getByLabelText("Title"), "!");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith("c1", { title: "Bigger font!", text: "Make it bigger.", waitsFor: null });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("saves a picked Waits for with the title and text, and Save wakes up on the pick alone", async () => {
    const save = vi.spyOn(api, "updateIdea").mockResolvedValue({} as never);
    setup();
    expect(await screen.findByRole("option", { name: "First phase" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText("Waits for"), "a");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith("c1", { title: "Bigger font", text: "Make it bigger.", waitsFor: "a" });
  });

  it("shows a failed save and doesn't tell the page", async () => {
    vi.spyOn(api, "updateIdea").mockRejectedValue(new Error("Disk full"));
    const onChanged = setup();
    await userEvent.type(screen.getByLabelText("Idea"), " More.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Disk full");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("saves the two-line text on Enter after Shift+Enter, and never starts", async () => {
    const save = vi.spyOn(api, "updateIdea").mockResolvedValue({} as never);
    const move = vi.spyOn(api, "moveCard").mockResolvedValue(undefined);
    const onChanged = setup();
    await userEvent.clear(screen.getByLabelText("Idea"));
    await userEvent.type(screen.getByLabelText("Idea"), "one{Shift>}{Enter}{/Shift}two{Enter}");
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("c1", { title: "Bigger font", text: "one\ntwo", waitsFor: null });
    expect(move).not.toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("does nothing on Enter when nothing changed: no save and no new line", async () => {
    const save = vi.spyOn(api, "updateIdea").mockResolvedValue({} as never);
    const move = vi.spyOn(api, "moveCard").mockResolvedValue(undefined);
    setup();
    await userEvent.type(screen.getByLabelText("Idea"), "{Enter}");
    expect(save).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Idea")).toHaveValue("Make it bigger.");
  });
});

describe("ideaFilled and ideaChanged", () => {
  it("needs both fields to have something in them", () => {
    expect(ideaFilled("a", "b")).toBe(true);
    expect(ideaFilled(" ", "b")).toBe(false);
    expect(ideaFilled("a", "\n")).toBe(false);
  });

  it("compares the trimmed words with the saved idea", () => {
    expect(ideaChanged(detail, " Bigger font ", "Make it bigger. ")).toBe(false);
    expect(ideaChanged(detail, "Bigger font!", "Make it bigger.")).toBe(true);
    expect(ideaChanged(detail, "Bigger font", "Other")).toBe(true);
  });

  it("takes just the saved title and text, so a list's idea works too", () => {
    const saved = { ideaTitle: "Bigger font", ideaText: "Make it bigger." };
    expect(ideaChanged(saved, "Bigger font", "Make it bigger.")).toBe(false);
    expect(ideaChanged(saved, "Bigger font", "Other")).toBe(true);
  });
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: the Ideas card's panel lists the card's files.
describe("IdeaPanel's @ list", () => {
  it("lists the card's files under the Idea box", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue({
      entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] }],
      more: 0,
      from: "base",
      projectName: "flux",
    });
    setup();
    await userEvent.type(screen.getByLabelText("Idea"), " @conc");
    expect(files).toHaveBeenLastCalledWith({ cardId: "c1" }, "conc");
    const list = await screen.findByRole("listbox");
    expect(list.closest("[data-place]")).toHaveAttribute("data-place", "below");
  });
});

// docs/specs/2026-12-15-list-in-an-idea-s-text.md: the card page's Idea lists /hive:list and /hive:read alone.
describe("IdeaPanel's / list", () => {
  it("lists the two entries under the box, reads the card's cards, and picks without saving", async () => {
    const read = vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [{ id: "zz99-1", title: "Earlier card", lane: "done", at: "2026-12-12T15:05:00.000Z" }] });
    const save = vi.spyOn(api, "updateIdea").mockResolvedValue(undefined as never);
    setup();
    const box = screen.getByLabelText("Idea");
    await userEvent.clear(box);
    await userEvent.type(box, "/");
    const list = await screen.findByRole("listbox");
    expect(list.closest("[data-place]")).toHaveAttribute("data-place", "below");
    expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual([
      expect.stringMatching(/^\/hive:list/),
      expect.stringMatching(/^\/hive:read/),
    ]);
    await userEvent.type(box, "hive:read ");
    await screen.findByRole("option", { name: /Earlier card/ });
    expect(read).toHaveBeenCalledWith({ cardId: "c1" });
    await userEvent.keyboard("{Enter}");
    expect(box).toHaveValue("/hive:read zz99-1 ");
    expect(save).not.toHaveBeenCalled();
  });
});
