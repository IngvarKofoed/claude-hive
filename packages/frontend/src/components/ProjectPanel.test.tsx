import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { CardSummary, ProjectSummary } from "@hive/shared";
import { ProjectPanel } from "./ProjectPanel";
import styles from "./ProjectPanel.module.css";

const project: ProjectSummary = { id: "p1", name: "flux", path: "~/work/flux", trustWarning: false, notify: true, notifyPhone: true, icon: null, color: "blue" };

const card = (id: string, lane: CardSummary["lane"], state: CardSummary["state"] = "needs-you"): CardSummary => ({
  id,
  projectId: "p1",
  title: `Card ${id}`,
  lane,
  state,
  moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
});

function renderPanel(cards: CardSummary[], extra: Partial<Parameters<typeof ProjectPanel>[0]> = {}) {
  const props = {
    project,
    cards,
    onOpen: vi.fn(),
    onStart: vi.fn().mockResolvedValue(undefined),
    onBoard: vi.fn(),
    ...extra,
  };
  return { props, ...render(<ProjectPanel {...props} />) };
}

describe("ProjectPanel", () => {
  it("puts the cards in progress in lane order, oldest first within a lane, whatever their state", () => {
    renderPanel([
      card("tryit-1", "tryit"),
      card("build-1", "build", "working"),
      card("refine-1", "refine"),
      card("build-2", "build"),
    ]);
    const titles = screen.getAllByRole("button", { name: /^Card / }).map((b) => b.textContent);
    expect(titles).toEqual(["Card refine-1", "Card build-1", "Card build-2", "Card tryit-1"]);
  });

  it("names each card's lane", () => {
    renderPanel([card("b", "build", "working")]);
    expect(screen.getByText("Build")).toBeInTheDocument();
  });

  it("lists ideas under their own heading, with Start and no drag", async () => {
    const { props, container } = renderPanel([card("i1", "ideas"), card("r1", "refine")]);
    expect(screen.getByRole("heading", { name: "Ideas" })).toBeInTheDocument();
    const idea = screen.getByText("Card i1").closest("article")!;
    expect(idea).toHaveAttribute("draggable", "false");
    await userEvent.click(within(idea).getByRole("button", { name: "Start" }));
    expect(props.onStart).toHaveBeenCalledWith(expect.objectContaining({ id: "i1" }));
    expect(container.querySelectorAll("[draggable='true']")).toHaveLength(0);
  });

  it("opens an idea from its title, like any other card", async () => {
    const { props } = renderPanel([card("i1", "ideas")]);
    await userEvent.click(screen.getByRole("button", { name: "Card i1" }));
    expect(props.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "i1" }));
  });

  it("folds landed cards into a count that opens and closes", async () => {
    renderPanel([card("d1", "done"), card("d2", "done")]);
    expect(screen.queryByText("Card d1")).toBeNull();
    const toggle = screen.getByRole("button", { name: /2 landed/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Card d1")).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(screen.queryByText("Card d1")).toBeNull();
  });

  it("shows just the heading and the idea field for a project with nothing yet", () => {
    renderPanel([]);
    expect(screen.getByRole("heading", { name: "flux" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Add an idea to flux" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /landed/ })).toBeNull();
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });

  it("shows the trust warning", () => {
    renderPanel([], { project: { ...project, trustWarning: true } });
    expect(screen.getByRole("alert")).toHaveTextContent("doesn't trust this folder");
  });
});

describe("ProjectPanel, project color", () => {
  it("gives every tile its project's color, landed ones too, and the heading its dot", async () => {
    const { container } = renderPanel(
      [card("r1", "refine"), card("i1", "ideas"), card("d1", "done")],
      { project: { ...project, color: "green" } },
    );
    await userEvent.click(screen.getByRole("button", { name: /1 landed/ }));
    const colors = [...container.querySelectorAll("article")].map((t) => t.getAttribute("data-project-color"));
    expect(colors).toEqual(["green", "green", "green"]);
    expect(container.querySelector("h2 [data-project-color]")).toHaveAttribute("data-project-color", "green");
  });
});

// docs/specs/2026-11-29-by-project-columns-follow-the-number-of.md: a wide panel shows as many card columns as fit.
describe("ProjectPanel, card columns", () => {
  const raw = import.meta.glob<string>(["./ProjectPanel.module.css", "../styles/tokens.css"], {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const rule = (source: string, selector: string) =>
    source.slice(source.indexOf(`${selector} {`), source.indexOf("}", source.indexOf(`${selector} {`)));

  it("fills each cards grid with as many tile-wide columns as fit, never fewer than two", () => {
    expect(rule(raw["./ProjectPanel.module.css"]!, ".cards")).toContain(
      "grid-template-columns: repeat(auto-fill, minmax(min(var(--tile-min-width), calc((100% - var(--space-3)) / 2)), 1fr));",
    );
  });

  it("derives --tile-min-width from the narrowest panel, right after --board-panel-min-width", () => {
    const lines = raw["../styles/tokens.css"]!.split("\n").map((line) => line.trim());
    const at = lines.findIndex((line) => line.startsWith("--board-panel-min-width:"));
    const next = lines.slice(at + 1).find((line) => !line.startsWith("/*"));
    expect(next).toBe(
      "--tile-min-width: calc((var(--board-panel-min-width) - 2 * var(--space-6) - 2 * var(--border-width) - var(--space-3)) / 2);",
    );
  });

  it("puts the cards in progress, the ideas and the opened landed cards in cards grids alike", async () => {
    const { container } = renderPanel([card("r1", "refine"), card("i1", "ideas"), card("d1", "done")]);
    await userEvent.click(screen.getByRole("button", { name: /1 landed/ }));
    const grids = container.querySelectorAll(`.${styles.cards}`);
    expect(grids).toHaveLength(3);
    expect([...grids].map((grid) => within(grid as HTMLElement).getByRole("article").textContent)).toEqual([
      expect.stringContaining("Card r1"),
      expect.stringContaining("Card i1"),
      expect.stringContaining("Card d1"),
    ]);
  });
});

describe("ProjectPanel, opening a card from its tile", () => {
  it("opens from a tile's lane line, and from a tile in the opened landed list", async () => {
    const { props } = renderPanel([card("b1", "build", "working"), card("d1", "done")]);
    await userEvent.click(screen.getByText("Build"));
    expect(props.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "b1" }));
    await userEvent.click(screen.getByRole("button", { name: /1 landed/ }));
    await userEvent.click(screen.getByText("Card d1").closest("article")!);
    expect(props.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "d1" }));
  });
});
