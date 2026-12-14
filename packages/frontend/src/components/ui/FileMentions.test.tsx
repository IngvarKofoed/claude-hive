import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileMatch, FileMatches } from "@hive/shared";
import { api } from "../../api/client";
import { FileMentionList, fromLine, keepInView } from "./FileMentions";
import { TextBox } from "./TextBox";
import styles from "./FileMentions.module.css";

afterEach(() => vi.restoreAllMocks());

const file = (path: string, hit: [number, number] | null = null): FileMatch => ({ path, folder: false, hit });
const folder = (path: string): FileMatch => ({ path, folder: true, hit: null });
const answer = (entries: FileMatch[], extra: Partial<FileMatches> = {}): FileMatches => ({
  entries,
  more: 0,
  from: "worktree",
  projectName: "claude-hive",
  ...extra,
});

function Box() {
  const [value, setValue] = useState("");
  return (
    <TextBox
      aria-label="Box"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onSend={() => {}}
      canSend
      files={{ source: { cardId: "c1" }, place: "above" }}
    />
  );
}

describe("the @ list's rows", () => {
  it("shows the name with its matched letters in bold, and its folder muted", async () => {
    vi.spyOn(api, "files").mockResolvedValue(answer([file("docs/CONCEPT.md", [0, 4]), folder("docs/architecture/")]));
    render(<Box />);
    await userEvent.type(screen.getByRole("combobox"), "Look at @conc");
    const [first, second] = await screen.findAllByRole("option");
    expect(first!.querySelector("strong")).toHaveTextContent(/^CONC$/);
    expect(within(first!).getByText("docs/").parentElement).toHaveClass(styles.folder!);
    expect(first).toHaveTextContent("CONCEPT.md");
    expect(second).toHaveAttribute("data-folder");
    expect(second).toHaveTextContent("architecture/");
  });

  it("says how many more there are, the keys, and which files it searched", async () => {
    vi.spyOn(api, "files").mockResolvedValue(answer([file("a.md")], { more: 7 }));
    render(<Box />);
    await userEvent.type(screen.getByRole("combobox"), "@a");
    expect(await screen.findByText("and 7 more — keep typing")).toBeInTheDocument();
    expect(screen.getByText("↑ ↓ to move · Enter or Tab to pick · Esc to close · Files in git · this card's worktree")).toBeInTheDocument();
  });

  it("names the checkout by the project, and main as the project's main", () => {
    expect(fromLine(answer([], { from: "checkout" }))).toBe("Files in git · claude-hive");
    expect(fromLine(answer([], { from: "base" }))).toBe("Files in git · claude-hive's main");
    expect(fromLine(answer([]))).toBe("Files in git · this card's worktree");
  });

  it("shows Looking… while there's nothing earlier to show", () => {
    render(
      <FileMentionList
        panelRef={{ current: null }}
        place="below"
        listId="l"
        optionId={(i) => `o${i}`}
        entries={[]}
        looking
        highlight={0}
        more={0}
        from={null}
        onPick={() => {}}
        onHover={() => {}}
      />,
    );
    expect(screen.getByRole("listbox")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("option")).toHaveTextContent("Looking…");
    expect(screen.getByRole("option")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("↑ ↓ to move · Enter or Tab to pick · Esc to close")).toBeInTheDocument();
  });

  it("leaves the highlight on the best match when the list opens or scrolls under a resting pointer", async () => {
    vi.spyOn(api, "files").mockResolvedValue(answer([file("a.md"), file("b.md")]));
    render(<Box />);
    await userEvent.type(screen.getByRole("combobox"), "@x");
    const options = await screen.findAllByRole("option");
    fireEvent.mouseOver(options[1]!);
    fireEvent.mouseEnter(options[1]!);
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.mouseMove(options[1]!);
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
  });

  it("moves the highlight to a hovered row", async () => {
    vi.spyOn(api, "files").mockResolvedValue(answer([file("a.md"), file("b.md")]));
    render(<Box />);
    await userEvent.type(screen.getByRole("combobox"), "@x");
    const options = await screen.findAllByRole("option");
    await userEvent.hover(options[1]!);
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "false");
  });
});

// Check round 1: ↑ and ↓ past the list's eight rows keep the highlighted row in view, scrolling the list alone.
describe("the @ list's scroll", () => {
  const ROW = 20;
  const VIEW = 160; // eight rows
  const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

  it("scrolls by the least that shows the row, up or down, and leaves a row in view alone", () => {
    const list = document.createElement("ul");
    const row = document.createElement("li");
    let rowTop = 0;
    list.getBoundingClientRect = () => rect(100, 100 + VIEW);
    row.getBoundingClientRect = () => rect(rowTop, rowTop + ROW);
    rowTop = 250; // 10 px below the list's bottom
    keepInView(list, row);
    expect(list.scrollTop).toBe(10);
    rowTop = 80; // 20 px above its top
    keepInView(list, row);
    expect(list.scrollTop).toBe(-10);
    list.scrollTop = 40;
    rowTop = 120;
    keepInView(list, row);
    expect(list.scrollTop).toBe(40);
  });

  it("follows the highlight as the arrows move it, wrapping to the last row and back to the first", async () => {
    // Rows laid out 20 px apart under the list's own scroll, which jsdom doesn't lay out.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const list = this.closest<HTMLElement>('[role="listbox"]');
      if (this === list) return rect(0, VIEW);
      if (list && this.getAttribute("role") === "option") {
        const top = [...list.children].indexOf(this) * ROW - list.scrollTop;
        return rect(top, top + ROW);
      }
      return rect(0, 0);
    });
    const many = Array.from({ length: 15 }, (_, i) => file(`docs/f${String(i).padStart(2, "0")}.md`));
    vi.spyOn(api, "files").mockResolvedValue(answer(many, { more: 584 }));
    render(<Box />);
    await userEvent.type(screen.getByRole("combobox"), "@f");
    const list = await screen.findByRole("listbox");
    expect(list.scrollTop).toBe(0);
    await userEvent.keyboard("{ArrowUp}"); // wraps to the 15th row
    expect(screen.getAllByRole("option")[14]).toHaveAttribute("aria-selected", "true");
    expect(list.scrollTop).toBe(15 * ROW - VIEW);
    await userEvent.keyboard("{ArrowDown}"); // back to the first
    expect(list.scrollTop).toBe(0);
    for (let i = 0; i < 8; i++) await userEvent.keyboard("{ArrowDown}"); // the 9th row, one past the view
    expect(screen.getAllByRole("option")[8]).toHaveAttribute("aria-selected", "true");
    expect(list.scrollTop).toBe(9 * ROW - VIEW);
  });
});
