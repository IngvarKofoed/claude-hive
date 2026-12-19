import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, CardSummary, HiveEvent, ProjectSummary } from "@hive/shared";

// Subscribes in an effect, as the real hook does, so every mounted listener hears every event.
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
      return () => {
        listeners.delete(listener);
      };
    },
    onStreamOpen: () => () => {},
  };
});

import { api } from "../api/client";
import { AddProjectProvider } from "./addProjectContext";
import { NewIdeaProvider } from "./newIdeaContext";
import { ProjectFilter } from "./ProjectFilter";
import { ProjectFilterProvider } from "./projectFilterContext";

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notify: true, notifyPhone: true, icon: null,
  color: "blue",
});
const boardOf = (...projects: ProjectSummary[]): BoardResponse => ({ projects, cards: [], chats: [] });
const printer: import("@hive/shared").ProjectIcon = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] };
const three = [project("A", "A"), project("B", "B"), project("C", "C")];

async function show(projects: ProjectSummary[] = three) {
  const spy = vi.spyOn(api, "board").mockResolvedValue(boardOf(...projects));
  vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
  const view = render(
    <MemoryRouter>
      <ProjectFilterProvider>
        <NewIdeaProvider>
          <AddProjectProvider>
            <ProjectFilter />
            <button>outside</button>
          </AddProjectProvider>
        </NewIdeaProvider>
      </ProjectFilterProvider>
    </MemoryRouter>,
  );
  await vi.waitFor(() => expect(spy).toHaveBeenCalled());
  return view;
}

const button = (name = /^Projects:/) => screen.getByRole("button", { name });
// A project's box is named "<name>, 0 ideas, 0 in progress"; All projects stays exact.
const box = (name: string) =>
  screen.getByRole("checkbox", { name: name === "All projects" ? name : new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(,|$)`) });
/** What the selector's button says it controls: the list or the dialog. */
const controlled = () => document.getElementById(screen.getByRole("button", { name: /^Projects/ }).getAttribute("aria-controls")!)!;
const dialog = () => screen.queryByRole("form", { name: "Add project" });

function emit(event: HiveEvent) {
  act(() => {
    for (const listener of listeners) listener(event);
  });
}

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("ProjectFilter", () => {
  it("with no projects, is a button named Projects whose list holds only Add project…", async () => {
    await show([]);
    const projects = await screen.findByRole("button", { name: "Projects" });
    expect(projects).toHaveTextContent("Projects");
    await userEvent.click(projects);
    const panel = controlled();
    expect(within(panel).queryAllByRole("checkbox")).toEqual([]);
    expect(within(panel).queryByRole("separator")).toBeNull();
    expect(within(panel).getAllByRole("button").map((b) => b.textContent)).toEqual(["+Add project…"]);
    expect(within(panel).getByRole("button")).toHaveAccessibleName("Add project…");
  });

  it("says All projects before the list has loaded", async () => {
    vi.spyOn(api, "board").mockImplementation(() => new Promise(() => {}));
    render(
      <ProjectFilterProvider>
        <ProjectFilter />
      </ProjectFilterProvider>,
    );
    expect(screen.getByRole("button", { name: "Projects: All projects" })).toBeInTheDocument();
  });

  it("with one project, names it with its color dot as a plain line, then Add project…", async () => {
    await show([{ ...project("A", "alpha"), color: "pink" }]);
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    const panel = controlled();
    expect(within(panel).queryAllByRole("checkbox")).toEqual([]);
    expect(within(panel).queryByText("All projects")).toBeNull();
    const line = within(panel).getByText("alpha").parentElement!;
    expect(line.tagName).toBe("P");
    expect(line.querySelector('[data-project-color="pink"]')).not.toBeNull();
    expect(within(panel).getAllByRole("separator")).toHaveLength(1);
    expect(within(panel).getAllByRole("button").map((b) => b.textContent)).toEqual(["+Add project…"]);
  });

  it("draws a mark on every row, the icon where a project has one and a boxed dot where it has none", async () => {
    await show([{ ...project("A", "alpha"), icon: printer }, project("B", "beta")]);
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    const panel = controlled();
    const rows = within(panel).getAllByRole("checkbox").slice(1).map((box) => box.closest("label")!);
    expect(rows[0]!.querySelector("svg")).not.toBeNull();
    expect(rows[1]!.querySelector("svg")).toBeNull();
    expect(rows[1]!.querySelector('[data-project-color="blue"]')).not.toBeNull();
  });

  it("draws the icon on the one-project line", async () => {
    await show([{ ...project("A", "alpha"), icon: printer }]);
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    expect(within(controlled()).getByText("alpha").parentElement!.querySelector("svg")).not.toBeNull();
  });

  it("is a closed button named for what's shown, with three projects", async () => {
    await show();
    const projects = await screen.findByRole("button", { name: "Projects: All projects" });
    expect(projects).toHaveAttribute("aria-expanded", "false");
    expect(projects).not.toHaveAttribute("data-filtered");
  });

  it("opens to All projects ticked and empty project boxes, in board order", async () => {
    await show();
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    expect(button()).toHaveAttribute("aria-expanded", "true");
    const group = screen.getByRole("group", { name: "Show projects" });
    expect(controlled()).toContainElement(group);
    const boxes = within(group).getAllByRole("checkbox");
    expect(boxes.map((b) => b.closest("label")!.querySelector("[class*=name]")?.textContent ?? "All projects")).toEqual([
      "All projects",
      "A",
      "B",
      "C",
    ]);
    expect(box("All projects")).toBeChecked();
    for (const name of ["A", "B", "C"]) expect(box(name)).not.toBeChecked();
  });

  it("ticks a project, staying open, and names the button after it", async () => {
    await show();
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    await userEvent.click(box("A"));
    expect(screen.getByRole("group", { name: "Show projects" })).toBeInTheDocument();
    expect(box("A")).toBeChecked();
    expect(box("B")).not.toBeChecked();
    expect(box("C")).not.toBeChecked();
    expect(box("All projects")).not.toBeChecked();
    expect(button()).toHaveAccessibleName("Projects: A");
    expect(button()).toHaveAttribute("data-filtered", "true");
  });

  it("changes nothing when All projects is clicked while ticked, and clears a filter when it isn't", async () => {
    await show();
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    await userEvent.click(box("All projects"));
    expect(box("All projects")).toBeChecked();
    expect(button()).toHaveAccessibleName("Projects: All projects");
    await userEvent.click(box("B"));
    expect(button()).toHaveAccessibleName("Projects: B");
    await userEvent.click(box("All projects"));
    expect(box("All projects")).toBeChecked();
    expect(box("B")).not.toBeChecked();
    expect(button()).toHaveAccessibleName("Projects: All projects");
    expect(button()).not.toHaveAttribute("data-filtered");
  });

  it("closes on Escape, with focus back on the button, and keeps the Escape to itself", async () => {
    const seen: string[] = [];
    const onKey = (event: KeyboardEvent) => seen.push(event.key);
    window.addEventListener("keydown", onKey);
    try {
      await show();
      await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
      box("B").focus();
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("group", { name: "Show projects" })).toBeNull();
      expect(button()).toHaveFocus();
      expect(button()).toHaveAttribute("aria-expanded", "false");
      expect(seen).not.toContain("Escape");
    } finally {
      window.removeEventListener("keydown", onKey);
    }
  });

  it("closes on a mousedown outside", async () => {
    await show();
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    await userEvent.click(screen.getByRole("button", { name: "outside" }));
    expect(screen.queryByRole("group", { name: "Show projects" })).toBeNull();
  });

  it("with three, ends today's list with a divider and Add project…", async () => {
    await show();
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    const panel = controlled();
    const group = within(panel).getByRole("group", { name: "Show projects" });
    const add = within(panel).getByRole("button", { name: "Add project…" });
    expect(group.nextElementSibling?.tagName).toBe("HR");
    expect(group.nextElementSibling?.nextElementSibling).toBe(add);
    expect(group).not.toContainElement(add);
  });

  describe("Add project…", () => {
    async function openDialog(projects: ProjectSummary[] = three) {
      await show(projects);
      await userEvent.click(await screen.findByRole("button", { name: /^Projects/ }));
      await userEvent.click(screen.getByRole("button", { name: "Add project…" }));
      return screen.getByRole("form", { name: "Add project" });
    }

    it("closes the list and opens the dialog with the cursor in Project path", async () => {
      const form = await openDialog();
      expect(screen.queryByRole("group", { name: "Show projects" })).toBeNull();
      expect(within(form).getByRole("heading", { name: "Add project" })).toBeInTheDocument();
      expect(within(form).getByLabelText("Project path")).toHaveFocus();
      expect(within(form).getByLabelText("Project path")).toHaveAttribute(
        "placeholder",
        "~/path/to/a/repo or an empty folder",
      );
      expect(button()).toHaveAttribute("aria-expanded", "true");
      expect(button()).toHaveAttribute("aria-controls", form.id);
    });

    it("is closed by the selector's button, which then opens the list again", async () => {
      await openDialog();
      await userEvent.click(button());
      expect(dialog()).toBeNull();
      expect(button()).toHaveAttribute("aria-expanded", "false");
      await userEvent.click(button());
      expect(screen.getByRole("group", { name: "Show projects" })).toBeInTheDocument();
    });

    it("stays open on a mousedown outside, while the list closes on one", async () => {
      await openDialog();
      await userEvent.click(screen.getByRole("button", { name: "outside" }));
      expect(dialog()).toBeInTheDocument();
    });

    it("sets data-takes-escape while the dialog is open, and drops it once closed", async () => {
      await openDialog();
      const wrap = document.querySelector("[data-takes-escape]");
      expect(wrap).toContainElement(dialog());
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(document.querySelector("[data-takes-escape]")).toBeNull();
      expect(button()).toHaveFocus();
    });

    it("keeps a project added while the filter is on ticked, and counts it in the label", async () => {
      localStorage.setItem("hive.projectFilter", JSON.stringify(["B", "C"]));
      const post = vi.spyOn(api, "addProject").mockResolvedValue(boardOf(...three, project("D", "D")));
      await show();
      await userEvent.click(await screen.findByRole("button", { name: "Projects: A" }));
      await userEvent.click(screen.getByRole("button", { name: "Add project…" }));
      await userEvent.type(screen.getByLabelText("Project path"), "/r/D");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      expect(post).toHaveBeenCalledWith({ path: "/r/D", create: false });
      await vi.waitFor(() => expect(dialog()).toBeNull());
      emit({ type: "project.updated", project: project("D", "D") });
      expect(button()).toHaveAccessibleName("Projects: 2 projects");
      await userEvent.click(button());
      expect(box("A")).toBeChecked();
      expect(box("B")).not.toBeChecked();
      expect(box("C")).not.toBeChecked();
      expect(box("D")).toBeChecked();
    });
  });

  it("follows projects.reordered in the list without another load", async () => {
    await show();
    await userEvent.click(button());
    const order = () =>
      within(controlled())
        .getAllByRole("checkbox")
        .map((c) => c.closest("label")?.textContent ?? "")
        .filter((t) => !t.startsWith("All projects"))
        .map((t) => t[0]);
    expect(order()).toEqual(["A", "B", "C"]);
    emit({ type: "projects.reordered", projectIds: ["C", "A", "B"] });
    expect(order()).toEqual(["C", "A", "B"]);
    expect(api.board).toHaveBeenCalledTimes(1);
  });

  describe("counts", () => {
    const card = (id: string, projectId: string, lane: CardSummary["lane"], state: CardSummary["state"] = "working"): CardSummary => ({
      id,
      projectId,
      title: id,
      lane,
      state,
      moveError: null,
      queuePlace: null,
      waiting: null,
      turnStatus: null,
      parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
    });
    const cards = [
      card("a1", "A", "ideas"),
      card("a2", "A", "ideas"),
      card("a3", "A", "refine"),
      card("a4", "A", "build", "needs-you"),
      card("a5", "A", "ship"),
      card("a6", "A", "done"),
      card("a7", "A", "done"),
      card("b1", "B", "ideas"),
      card("c1", "C", "done"),
    ];
    async function showCards(projects: ProjectSummary[] = three) {
      vi.spyOn(api, "board").mockResolvedValue({ projects, cards, chats: [] });
      vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
      render(
        <MemoryRouter>
          <ProjectFilterProvider>
            <NewIdeaProvider>
              <AddProjectProvider>
                <ProjectFilter />
              </AddProjectProvider>
            </NewIdeaProvider>
          </ProjectFilterProvider>
        </MemoryRouter>,
      );
      await userEvent.click(await screen.findByRole("button", { name: /^Projects/ }));
    }
    const pair = (name: string) => box(name).closest("label")!.querySelector("[title]") as HTMLElement;

    it("ends each row with an aria-hidden pair titled with its words, Done leaving out", async () => {
      await showCards();
      const a = pair("A");
      expect(a.title).toBe("2 ideas, 3 in progress");
      expect(a.querySelector("[aria-hidden]")).toHaveTextContent("2 · 3");
      expect(pair("C").querySelector("[aria-hidden]")).toHaveTextContent("0 · 0");
    });

    it("puts the words after the name in the checkbox's accessible name, once", async () => {
      await showCards();
      expect(screen.getByRole("checkbox", { name: "A, 2 ideas, 3 in progress" })).toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: "B, 1 idea, 0 in progress" })).toBeInTheDocument();
    });

    it("gives All projects and Add project… no pair, and the button keeps its name", async () => {
      await showCards();
      expect(screen.getByRole("checkbox", { name: "All projects" }).closest("label")!.querySelector("[title]")).toBeNull();
      expect(screen.getByRole("button", { name: "Add project…" }).querySelector("[title]")).toBeNull();
      expect(button()).toHaveAccessibleName("Projects: All projects");
    });

    it("still shows a hidden project's pair", async () => {
      localStorage.setItem("hive.projectFilter", JSON.stringify(["A"]));
      await showCards();
      expect(box("A")).not.toBeChecked();
      expect(pair("A").querySelector("[aria-hidden]")).toHaveTextContent("2 · 3");
    });

    it("ends the one-project line with its pair and words", async () => {
      await showCards([project("A", "A")]);
      const line = screen.getByText("A").parentElement!;
      expect(line.tagName).toBe("P");
      expect(line.querySelector("[title] [aria-hidden]")).toHaveTextContent("2 · 3");
      expect(line).toHaveTextContent("A2 · 3, 2 ideas, 3 in progress");
    });

    it("follows card events with the list open", async () => {
      await showCards();
      const shown = () => pair("A").querySelector("[aria-hidden]")!.textContent!.replace(/\s+/g, " ");
      expect(shown()).toBe("2 · 3");
      emit({ type: "card.updated", card: card("a8", "A", "ideas") });
      expect(shown()).toBe("3 · 3");
      emit({ type: "card.updated", card: card("a8", "A", "refine") });
      expect(shown()).toBe("2 · 4");
      emit({ type: "card.deleted", cardId: "a8" });
      expect(shown()).toBe("2 · 3");
    });
  });

  it("puts a long name in the button's title", async () => {
    const long = "a-very-long-project-name-that-will-not-fit-in-the-header";
    localStorage.setItem("hive.projectFilter", JSON.stringify(["B"]));
    await show([project("A", long), project("B", "B")]);
    const projects = await screen.findByRole("button", { name: `Projects: ${long}` });
    expect(projects).toHaveAttribute("title", long);
  });
});
