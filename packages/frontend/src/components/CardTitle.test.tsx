import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardTitle } from "./CardTitle";

const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const writeText = vi.fn();

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function show(over: { branch?: string | null; worktreePath?: string | null; title?: string } = {}, at = "/cards/c1/sessions") {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <CardTitle
        cardId="c1"
        title={over.title ?? "Bigger font"}
        projectName="flux"
        branch={"branch" in over ? over.branch! : "hive/bigger-font-1"}
        worktreePath={"worktreePath" in over ? over.worktreePath! : "/repo/.claude/worktrees/bigger-font-1"}
      />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  writeText.mockReset();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  if (original) Object.defineProperty(navigator, "clipboard", original);
  else delete (navigator as { clipboard?: unknown }).clipboard;
});

// docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md: the title opens the card's lane view.
describe("CardTitle", () => {
  it("makes the title a link to the card, with no button, with or without a worktree", () => {
    for (const over of [{}, { worktreePath: null }, { worktreePath: null, branch: null }]) {
      const { unmount } = show(over);
      const heading = screen.getByRole("heading", { level: 1, name: "Bigger font" });
      const link = within(heading).getByRole("link", { name: "Bigger font" });
      expect(link).toHaveAttribute("href", "/cards/c1");
      expect(screen.queryByRole("button")).toBeNull();
      unmount();
    }
  });

  it("opens the card's lane view on click and never touches the clipboard", () => {
    show();
    fireEvent.click(screen.getByRole("link", { name: "Bigger font" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/cards\/c1$/);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("opens the current lane from a look-back", () => {
    show({}, "/cards/c1?lane=spec");
    fireEvent.click(screen.getByRole("link", { name: "Bigger font" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/cards\/c1$/);
  });

  it("encodes the card's id in the link", () => {
    render(
      <MemoryRouter>
        <CardTitle cardId="a b" title="T" projectName="p" branch={null} worktreePath={null} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "T" })).toHaveAttribute("href", "/cards/a%20b");
  });

  it("lists the project, branch and path as the link's description, with no copy line", () => {
    show();
    const link = screen.getByRole("link", { name: "Bigger font" });
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    for (const text of ["flux", "hive/bigger-font-1", "/repo/.claude/worktrees/bigger-font-1"]) {
      expect(link).toHaveAccessibleDescription(expect.stringContaining(text));
    }
    for (const gone of ["Click to copy the path", "Copied", "Couldn't copy the path"]) {
      expect(screen.queryByText(gone)).toBeNull();
    }
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("tooltip")).not.toHaveAttribute("data-copied");
  });

  it("describes the title by the project and branch when only the branch is kept", () => {
    show({ worktreePath: null });
    const link = screen.getByRole("link", { name: "Bigger font" });
    expect(link).toHaveAccessibleDescription(expect.stringContaining("flux"));
    expect(link).toHaveAccessibleDescription(expect.stringContaining("hive/bigger-font-1"));
  });

  it("describes the title by the project alone with no worktree and no branch", () => {
    show({ worktreePath: null, branch: null });
    expect(screen.getByRole("link", { name: "Bigger font" })).toHaveAccessibleDescription("flux");
  });

  it("puts the whole title first in the hover card, above the project, branch and path", () => {
    show();
    const lines = [...screen.getByRole("tooltip").querySelectorAll("p")];
    expect(lines[0]).toHaveTextContent("Bigger font");
    for (const text of ["flux", "hive/bigger-font-1", "/repo/.claude/worktrees/bigger-font-1"]) {
      const line = screen.getByText(text);
      expect(lines[0]!.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("starts the hover card with the title on a card with no worktree", () => {
    for (const over of [{ worktreePath: null }, { worktreePath: null, branch: null }]) {
      const { unmount } = show(over);
      const lines = [...screen.getByRole("tooltip").querySelectorAll("p")];
      expect(lines[0]).toHaveTextContent("Bigger font");
      expect(lines[1]).toHaveTextContent("flux");
      unmount();
    }
  });

  it("hides the title line from screen readers", () => {
    show();
    const first = screen.getByRole("tooltip").querySelector("p")!;
    expect(first).toHaveTextContent("Bigger font");
    expect(first).toHaveAttribute("aria-hidden", "true");
    const link = screen.getByRole("link", { name: "Bigger font" });
    expect(link).not.toHaveAccessibleDescription(expect.stringContaining("Bigger font"));
  });

  it("names the title in full however long it is", () => {
    const title = "Keep the gauge paging query typing quickly by grouping your plugins apart";
    expect(title.length).toBeGreaterThanOrEqual(70);
    show({ title });
    expect(
      within(screen.getByRole("heading", { level: 1 })).getByRole("link", { name: title }),
    ).toBeInTheDocument();
  });
});

// docs/specs/2026-11-29-one-line-title-on-the-card-page.md: jsdom has no layout, so the stylesheet is read as text.
describe("CardTitle, one line", () => {
  const raw = import.meta.glob<string>("./CardTitle.module.css", {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const source = raw["./CardTitle.module.css"]!;
  const rule = (selector: string) =>
    source.slice(source.indexOf(`${selector} {`), source.indexOf("}", source.indexOf(`${selector} {`)));

  it("keeps the title on one line in its stylesheet", () => {
    for (const declaration of [
      "white-space: nowrap;",
      "text-overflow: ellipsis;",
      "overflow: hidden;",
      "display: block;",
      "max-width: 100%;",
    ]) {
      expect(rule(".line")).toContain(declaration);
    }
    expect(rule(".wrap")).toContain("min-width: 0;");
    expect(rule(".title")).not.toContain("overflow-wrap");
  });

  it("draws the link as the heading, shows the hover card at once on keyboard focus, and has no copy styles", () => {
    expect(rule(".link")).toContain("color: inherit;");
    expect(rule(".link")).toContain("text-decoration: none;");
    expect(rule(".link:hover")).toContain("text-decoration: underline;");
    expect(source).toContain(".wrap:has(:focus-visible) .box {");
    expect(source).not.toContain("data-copied");
    expect(source).not.toContain("cursor: copy");
  });
});
