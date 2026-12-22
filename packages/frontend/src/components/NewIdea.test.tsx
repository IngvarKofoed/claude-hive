import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, FileMatches, HiveEvent, ProjectSummary } from "@hive/shared";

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

import { api, HttpError } from "../api/client";
import { AddProjectProvider } from "./addProjectContext";
import { NewIdea } from "./NewIdea";
import css from "./NewIdea.module.css?raw";
import { ProjectFilter } from "./ProjectFilter";
import { NewIdeaProvider, useNewIdea } from "./newIdeaContext";
import { PHONE_QUERY } from "./phone";
import { mockMedia } from "../test-setup";
import { PROJECT_FILTER_KEY, ProjectFilterProvider, useProjectFilter } from "./projectFilterContext";
import { LAST_IDEA_PROJECT_KEY } from "./lastIdeaProject";

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
  vi.spyOn(api, "waitOptions").mockResolvedValue({
    options: [{ id: "w1", title: "Phase 1", lane: "build", loop: false }],
  });
});
afterEach(() => vi.restoreAllMocks());

const project = (id: string, name: string) => ({ id, name, path: `/r/${id}` }) as unknown as ProjectSummary;

function board(...projects: ProjectSummary[]) {
  return vi.spyOn(api, "board").mockResolvedValue({ projects, cards: [], chats: [] } as BoardResponse);
}

/** A stand-in for the board's field: opens the form with a preset. */
function Opener({ projectId, title }: { projectId?: string; title?: string }) {
  const { openNewIdea } = useNewIdea();
  return <button onClick={() => openNewIdea({ projectId, title })}>From the board</button>;
}

function renderForm(opener?: { projectId?: string; title?: string }) {
  return render(
    <NewIdeaProvider>
      <NewIdea />
      {opener ? <Opener {...opener} /> : null}
    </NewIdeaProvider>,
  );
}

async function openForm() {
  await userEvent.click(screen.getByRole("button", { name: "New idea" }));
}

describe("NewIdea", () => {
  it("shows its words above 40rem, with no aria-label and no data-icon", () => {
    renderForm();
    const trigger = screen.getByRole("button", { name: "New idea" });
    expect(trigger.textContent).toBe("New idea");
    expect(trigger).not.toHaveAttribute("aria-label");
    expect(trigger).not.toHaveAttribute("data-icon");
    expect(trigger.querySelector("svg")).toBeNull();
  });

  it("has one project already chosen, and focus in the form", async () => {
    board(project("p1", "flux"));
    renderForm();
    await openForm();
    const select = await screen.findByLabelText("Project");
    expect(select).toHaveValue("p1");
    expect(screen.getByLabelText("Title")).toHaveFocus();
    expect(screen.getByRole("button", { name: "New idea" })).toHaveAttribute("aria-expanded", "true");
    await userEvent.type(screen.getByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
  });

  it("keeps Add disabled with several projects until one is picked", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    renderForm();
    await openForm();
    const select = await screen.findByLabelText("Project");
    expect(select).toHaveValue("");
    await userEvent.type(screen.getByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    await userEvent.selectOptions(select, "hive");
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
  });

  it("posts the idea, then closes and empties the form", async () => {
    board(project("p1", "flux"));
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger font" });
    expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
    await openForm();
    expect(await screen.findByLabelText("Idea")).toHaveValue("");
    expect(screen.getByLabelText("Title")).toHaveValue("");
  });

  it("keeps Add disabled until there is a title and a text", async () => {
    board(project("p1", "flux"));
    renderForm();
    await openForm();
    const add = await screen.findByRole("button", { name: "Add" });
    await userEvent.type(screen.getByLabelText("Title"), "Font");
    expect(add).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
    expect(add).toBeEnabled();
    await userEvent.clear(screen.getByLabelText("Title"));
    expect(add).toBeDisabled();
  });

  it("starts with the project and title it was opened with, and focus in the text", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    renderForm({ projectId: "p2", title: "Bigger font" });
    await userEvent.click(screen.getByRole("button", { name: "From the board" }));
    expect(await screen.findByLabelText("Project")).toHaveValue("p2");
    expect(screen.getByLabelText("Title")).toHaveValue("Bigger font");
    expect(screen.getByLabelText("Idea")).toHaveFocus();
  });

  it("puts focus in the title when only the project was passed", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    renderForm({ projectId: "p2", title: "" });
    await userEvent.click(screen.getByRole("button", { name: "From the board" }));
    expect(await screen.findByLabelText("Project")).toHaveValue("p2");
    expect(screen.getByLabelText("Title")).toHaveFocus();
  });

  it("when already open, replaces the project and title and keeps the typed text", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    renderForm({ projectId: "p2", title: "From the board" });
    await openForm();
    await userEvent.selectOptions(await screen.findByLabelText("Project"), "flux");
    await userEvent.type(screen.getByLabelText("Title"), "Old");
    await userEvent.type(screen.getByLabelText("Idea"), "Typed text");
    await userEvent.click(screen.getByRole("button", { name: "From the board" }));
    expect(screen.getByLabelText("Project")).toHaveValue("p2");
    expect(screen.getByLabelText("Title")).toHaveValue("From the board");
    expect(screen.getByLabelText("Idea")).toHaveValue("Typed text");
  });

  /** Each page has its own header and so its own form: a new `page` key stands for moving to another page. */
  const onPage = (page: string) => (
    <NewIdeaProvider>
      <NewIdea key={page} />
      <Opener projectId="p2" title="Bigger font" />
    </NewIdeaProvider>
  );

  it("doesn't bring back a title already added on the next page's form", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    const { rerender } = render(onPage("board"));
    await userEvent.click(screen.getByRole("button", { name: "From the board" }));
    await userEvent.type(await screen.findByLabelText("Idea"), "Some text");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    rerender(onPage("card"));
    await openForm();
    expect(await screen.findByLabelText("Title")).toHaveValue("");
  });

  it("closes when its page goes, and the next page's form doesn't take the title it was opened with", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    const { rerender } = render(onPage("board"));
    await userEvent.click(screen.getByRole("button", { name: "From the board" }));
    expect(await screen.findByLabelText("Title")).toHaveValue("Bigger font");
    rerender(onPage("card"));
    expect(screen.getByRole("button", { name: "New idea" })).toHaveAttribute("aria-expanded", "false");
    await act(async () => {});
    expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
    await openForm();
    expect(await screen.findByLabelText("Title")).toHaveValue("");
  });

  it("keeps the text and shows the error when adding fails", async () => {
    board(project("p1", "flux"));
    vi.spyOn(api, "newCard").mockRejectedValue(new Error("Disk full"));
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("Disk full")).toBeInTheDocument();
    expect(screen.getByLabelText("Idea")).toHaveValue("Bigger font");
  });

  it("shows a failed load, and says to add a project when there are none", async () => {
    const spy = vi.spyOn(api, "board").mockRejectedValue(new Error("Backend down"));
    renderForm();
    await openForm();
    expect(await screen.findByText("Backend down")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    spy.mockResolvedValue({ projects: [], cards: [], chats: [] } as BoardResponse);
    await openForm();
    const note = await screen.findByText(/^There are no projects yet\./);
    expect(note).toHaveTextContent(
      "There are no projects yet. Add one with Add project… in the header's Projects selector first.",
    );
    expect(screen.queryByRole("button", { name: "Add" })).not.toBeInTheDocument();
  });

  // Check round 1: the phone's header has no Projects selector; the link itself opens ☰ with the dialog in place.
  it("on the phone, says to add a project without pointing at the header's Projects selector", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "board").mockResolvedValue({ projects: [], cards: [], chats: [] } as BoardResponse);
    renderForm();
    await openForm();
    expect(await screen.findByText(/^There are no projects yet\./)).toHaveTextContent(
      "There are no projects yet. Add one with Add project… first.",
    );
  });

  describe("beside the Add project dialog", () => {
    /** The header's selector and New idea, under the providers main.tsx mounts. */
    function renderHeader() {
      vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
      return render(
        <ProjectFilterProvider>
          <NewIdeaProvider>
            <AddProjectProvider>
              <ProjectFilter />
              <NewIdea />
            </AddProjectProvider>
          </NewIdeaProvider>
        </ProjectFilterProvider>,
      );
    }

    it("with no projects, the note's Add project… closes New idea and opens the dialog", async () => {
      board();
      renderHeader();
      await openForm();
      const note = await screen.findByText(/^There are no projects yet\./);
      await userEvent.click(within(note).getByRole("button", { name: "Add project…" }));
      expect(screen.queryByRole("form", { name: "New idea" })).toBeNull();
      expect(screen.getByRole("button", { name: "New idea" })).toHaveAttribute("aria-expanded", "false");
      const dialog = screen.getByRole("form", { name: "Add project" });
      expect(within(dialog).getByLabelText("Project path")).toHaveFocus();
    });

    it("a failed Add's error doesn't come back when New idea reopens after the dialog closed it", async () => {
      board(project("p1", "flux"), project("p2", "hive"));
      vi.spyOn(api, "newCard").mockRejectedValue(new HttpError("Disk full", 400));
      renderHeader();
      await openForm();
      await userEvent.selectOptions(await screen.findByLabelText("Project"), "p1");
      await userEvent.type(screen.getByLabelText("Title"), "Font");
      await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      expect(await screen.findByText("Disk full")).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: /^Projects/ }));
      await userEvent.click(screen.getByRole("button", { name: "Add project…" }));
      expect(screen.queryByRole("form", { name: "New idea" })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("form", { name: "Add project" })).toBeNull();

      await openForm();
      await screen.findByLabelText("Title");
      expect(screen.queryByText("Disk full")).toBeNull();
    });

    type Answer = Awaited<ReturnType<typeof api.newCard>>;
    const started = (lane: string, moveError: string | null = null) =>
      ({ id: "k1", lane, moveError }) as unknown as Answer;

    /** New idea's Add & start, running until `done` is called with its answer. */
    async function startRunning() {
      let done: (answer: Answer) => void = () => {};
      vi.spyOn(api, "newCard").mockImplementation(() => new Promise((resolve) => (done = resolve)));
      board(project("p1", "flux"));
      renderHeader();
      await openForm();
      await userEvent.type(await screen.findByLabelText("Title"), "Font");
      await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
      await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
      expect(screen.getByRole("button", { name: "Starting…" })).toBeDisabled();
      return (answer: Answer) => act(async () => done(answer));
    }

    async function openAddProject() {
      await userEvent.click(screen.getByRole("button", { name: /^Projects/ }));
      await userEvent.click(screen.getByRole("button", { name: "Add project…" }));
      return screen.getByRole("form", { name: "Add project" });
    }

    it("stays open while its Add & start runs, beside the dialog, and its answer leaves the cursor in Project path", async () => {
      const answer = await startRunning();
      const dialog = await openAddProject();
      expect(screen.getByRole("form", { name: "New idea" })).toBeInTheDocument();
      expect(screen.getByLabelText("Title")).toHaveValue("Font");
      const path = within(dialog).getByLabelText("Project path");
      expect(path).toHaveFocus();
      await userEvent.type(path, "/r/new");

      await answer(started("refine"));
      expect(screen.queryByRole("form", { name: "New idea" })).toBeNull();
      expect(screen.getByRole("form", { name: "Add project" })).toBeInTheDocument();
      expect(path).toHaveFocus();
      expect(path).toHaveValue("/r/new");
    });

    it("holds a start that failed while the dialog is open, without taking the cursor from Project path", async () => {
      const answer = await startRunning();
      const dialog = await openAddProject();
      await answer(started("ideas", "Setup failed"));
      expect(screen.getByText("Added to Ideas, but it didn't start: Setup failed")).toBeInTheDocument();
      expect(screen.getByRole("form", { name: "New idea" })).toBeInTheDocument();
      expect(within(dialog).getByLabelText("Project path")).toHaveFocus();
    });

    it("shows a refused Add's error in the form it stayed open in", async () => {
      let refuse: (err: Error) => void = () => {};
      vi.spyOn(api, "newCard").mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
      board(project("p1", "flux"));
      renderHeader();
      await openForm();
      await userEvent.type(await screen.findByLabelText("Title"), "Font");
      await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      await openAddProject();
      await act(async () => refuse(new HttpError("Disk full", 400)));
      const form = screen.getByRole("form", { name: "New idea" });
      expect(within(form).getByText("Disk full")).toBeInTheDocument();
      expect(screen.getByLabelText("Project path")).toHaveFocus();
    });

    it("closes once its request has ended, when Add project… opens", async () => {
      const answer = await startRunning();
      await answer(started("ideas", "Setup failed"));
      await openAddProject();
      expect(screen.queryByRole("form", { name: "New idea" })).toBeNull();
    });

    it("still moves the cursor to its button when the answer finds it nowhere", async () => {
      const answer = await startRunning();
      (document.activeElement as HTMLElement | null)?.blur();
      await answer(started("refine"));
      expect(screen.queryByRole("form", { name: "New idea" })).toBeNull();
      expect(screen.getByRole("button", { name: "New idea" })).toHaveFocus();
    });

    it("leaving the page mid-request closes it and clears busy, so the next page's form closes for the dialog", async () => {
      vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
      vi.spyOn(api, "newCard").mockImplementation(() => new Promise(() => {}));
      board(project("p1", "flux"));
      // Each page has its own header: a new key stands in for leaving the page.
      function Pages() {
        const [page, setPage] = useState(1);
        return (
          <>
            <ProjectFilter key={`filter-${page}`} />
            <NewIdea key={`idea-${page}`} />
            <button onClick={() => setPage(page + 1)}>next page</button>
          </>
        );
      }
      render(
        <ProjectFilterProvider>
          <NewIdeaProvider>
            <AddProjectProvider>
              <Pages />
            </AddProjectProvider>
          </NewIdeaProvider>
        </ProjectFilterProvider>,
      );
      await openForm();
      await userEvent.type(await screen.findByLabelText("Title"), "Font");
      await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
      await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
      await userEvent.click(screen.getByRole("button", { name: "next page" }));
      expect(screen.queryByRole("form", { name: "New idea" })).toBeNull();

      await openForm();
      await screen.findByLabelText("Title");
      await openAddProject();
      expect(screen.queryByRole("form", { name: "New idea" })).toBeNull();
    });
  });

  it("closes on Escape and on Cancel, adding nothing, and returns focus to the button", async () => {
    board(project("p1", "flux"));
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    renderForm();
    const button = screen.getByRole("button", { name: "New idea" });
    await openForm();
    await userEvent.type(await screen.findByLabelText("Idea"), "x");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    await openForm();
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(add).not.toHaveBeenCalled();
  });

  it("stays open while Add runs, so a late answer can't close a reopened form", async () => {
    board(project("p1", "flux"));
    let finish = () => {};
    vi.spyOn(api, "newCard").mockImplementation(() => new Promise((resolve) => (finish = () => resolve(undefined))));
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByLabelText("Idea")).toBeInTheDocument();
    await act(async () => finish());
    expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
  });

  it("keeps Escape to itself, so a Delete question elsewhere stays open", async () => {
    board(project("p1", "flux"));
    const onWindowKey = vi.fn();
    window.addEventListener("keydown", onWindowKey);
    renderForm();
    await openForm();
    await screen.findByLabelText("Idea");
    await userEvent.keyboard("{Escape}");
    window.removeEventListener("keydown", onWindowKey);
    expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
    expect(onWindowKey).not.toHaveBeenCalled();
  });
});

describe("NewIdea's keys", () => {
  it.each([
    ["Enter", "{Enter}"],
    ["Cmd+Enter", "{Meta>}{Enter}{/Meta}"],
  ])("adds the two-line idea on %s after Shift+Enter, and closes", async (_name, keys) => {
    board(project("p1", "flux"));
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), `one{Shift>}{Enter}{/Shift}two${keys}`);
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "one\ntwo" });
    expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
  });

  it("does nothing on Enter with no title: nothing added and no new line", async () => {
    board(project("p1", "flux"));
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Idea"), "Bigger font{Enter}");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(add).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Idea")).toHaveValue("Bigger font");
  });
});

describe("NewIdea under the Projects filter", () => {
  /** Stand-ins for ticking boxes in the header's dropdown, shown once the filter has its projects. */
  function Ticks() {
    const { projects, toggle } = useProjectFilter();
    if (projects.length === 0) return null;
    return (
      <>
        {projects.map((p) => (
          <button key={p.id} onClick={() => toggle(p.id)}>
            tick {p.id}
          </button>
        ))}
      </>
    );
  }

  function renderFiltered(opener?: { projectId?: string; title?: string }) {
    return render(
      <ProjectFilterProvider>
        <NewIdeaProvider>
          <NewIdea />
          <Ticks />
          {opener ? <Opener {...opener} /> : null}
        </NewIdeaProvider>
      </ProjectFilterProvider>,
    );
  }

  it("lists only the shown project, already chosen, with focus in the title", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p2"]));
    board(project("p1", "flux"), project("p2", "hive"));
    renderFiltered();
    await openForm();
    const select = await screen.findByLabelText("Project");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["flux"]);
    expect(select).toHaveValue("p1");
    expect(screen.getByLabelText("Title")).toHaveFocus();
  });

  it("keeps a preset project that is hidden, in board order, and chosen", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p2"]));
    board(project("p1", "flux"), project("p2", "hive"));
    renderFiltered({ projectId: "p2", title: "Bigger font" });
    await userEvent.click(screen.getByRole("button", { name: "From the board" }));
    const select = await screen.findByLabelText("Project");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a project", "flux", "hive"]);
    expect(select).toHaveValue("p2");
  });

  it("adds a hidden preset project that arrives while the form is already open", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p2"]));
    board(project("p1", "flux"), project("p2", "hive"));
    renderFiltered({ projectId: "p2", title: "Bigger font" });
    await openForm();
    const select = await screen.findByLabelText("Project");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["flux"]);
    await userEvent.click(screen.getByRole("button", { name: "From the board" }));
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a project", "flux", "hive"]);
    expect(select).toHaveValue("p2");
  });

  it("drops an earlier choice of a project hidden since", async () => {
    board(project("p1", "flux"), project("p2", "hive"), project("p3", "gold"));
    renderFiltered();
    await openForm();
    await userEvent.selectOptions(await screen.findByLabelText("Project"), "hive");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(await screen.findByRole("button", { name: "tick p1" }));
    await userEvent.click(screen.getByRole("button", { name: "tick p3" }));
    await openForm();
    const select = await screen.findByLabelText("Project");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a project", "flux", "gold"]);
    expect(select).toHaveValue("");
  });

  describe("Add & start", () => {
    const card = (over: Record<string, unknown> = {}) =>
      ({ id: "k1", lane: "refine", moveError: null, ...over }) as unknown as Awaited<ReturnType<typeof api.newCard>>;

    async function fill(opener?: { projectId?: string; title?: string }) {
      board(project("p1", "flux"));
      renderForm(opener);
      await openForm();
      await userEvent.type(await screen.findByLabelText("Title"), "Font");
      await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
    }

    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const emit = (event: unknown) => act(() => listeners.forEach((l) => l(event as HiveEvent)));
    const formButtons = () => within(screen.getByRole("form", { name: "New idea" })).getAllByRole("button").map((b) => b.textContent);

    /** Add & start whose answer never came: the form holds the id it chose. */
    async function noAnswer(error: Error = new TypeError("Failed to fetch"), opener?: { projectId?: string; title?: string }) {
      const add = vi.spyOn(api, "newCard").mockRejectedValueOnce(error);
      await fill(opener);
      await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
      await screen.findByRole("alert");
      const id = (add.mock.calls[0]![0] as { id: string }).id;
      return { add, id };
    }

    async function failToStart(reason = "Setup failed") {
      const add = vi.spyOn(api, "newCard").mockResolvedValue(card({ lane: "ideas", moveError: reason }));
      await fill();
      await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
      await screen.findByRole("alert");
      return add;
    }

    it("sits between Add and Cancel, and is disabled exactly when Add is", async () => {
      board(project("p1", "flux"));
      renderForm();
      await openForm();
      const form = await screen.findByRole("form", { name: "New idea" });
      const names = within(form).getAllByRole("button").map((b) => b.textContent);
      expect(names).toEqual(["Add", "Add & start", "Cancel"]);
      expect(screen.getByRole("button", { name: "Add & start" })).toBeDisabled();
      await userEvent.type(screen.getByLabelText("Title"), "Font");
      await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
      expect(screen.getByRole("button", { name: "Add & start" })).toBeEnabled();
    });

    it("posts with start, shows Starting…, and closes empty on an answer in Refine", async () => {
      let done: (c: ReturnType<typeof card>) => void = () => {};
      const add = vi.spyOn(api, "newCard").mockReturnValue(new Promise((r) => (done = r)));
      await fill();
      await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
      expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger font", start: true, id: expect.stringMatching(UUID) });
      expect(screen.getByRole("button", { name: "Starting…" })).toBeInTheDocument();
      await act(async () => done(card()));
      expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
      await openForm();
      expect(await screen.findByLabelText("Idea")).toHaveValue("");
      expect(screen.getByLabelText("Title")).toHaveValue("");
    });

    it("locks Project, Title and Idea while Add & start runs, so they keep what was added; plain Add doesn't", async () => {
      let done: (c: ReturnType<typeof card>) => void = () => {};
      vi.spyOn(api, "newCard").mockReturnValueOnce(new Promise((r) => (done = r)));
      await fill();
      await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
      for (const field of ["Project", "Title", "Idea"]) expect(screen.getByLabelText(field)).toBeDisabled();
      await act(async () => done(card({ lane: "ideas", moveError: "Setup failed" })));
      expect(screen.getByRole("alert")).toHaveTextContent("Added to Ideas, but it didn't start: Setup failed");
      expect(screen.getByLabelText("Title")).toHaveValue("Font");
      expect(screen.getByLabelText("Idea")).toHaveValue("Bigger font");
      cleanup();

      let added: (c: ReturnType<typeof card>) => void = () => {};
      vi.spyOn(api, "newCard").mockReturnValueOnce(new Promise((r) => (added = r)));
      await fill();
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      for (const field of ["Project", "Title", "Idea"]) expect(screen.getByLabelText(field)).toBeEnabled();
      await act(async () => added(card({ lane: "ideas" })));
    });

    it("keeps the form open on an answer in Ideas, read-only, with the alert, Start and Close", async () => {
      await failToStart("Setup failed");
      expect(screen.getByRole("alert")).toHaveTextContent("Added to Ideas, but it didn't start: Setup failed");
      expect(screen.getByLabelText("Title")).toBeDisabled();
      expect(screen.getByLabelText("Title")).toHaveValue("Font");
      expect(screen.getByLabelText("Idea")).toBeDisabled();
      expect(screen.getByLabelText("Idea")).toHaveValue("Bigger font");
      expect(screen.getByLabelText("Project")).toBeDisabled();
      const form = screen.getByRole("form", { name: "New idea" });
      expect(within(form).getAllByRole("button").map((b) => b.textContent)).toEqual(["Start", "Close"]);
    });

    it("Start moves the card to Refine and closes, or shows the new reason", async () => {
      await failToStart();
      const move = vi
        .spyOn(api, "moveCard")
        .mockRejectedValueOnce(new Error("Still broken"))
        .mockResolvedValueOnce(undefined);
      await userEvent.click(screen.getByRole("button", { name: "Start" }));
      expect(move).toHaveBeenCalledWith("k1", { lane: "refine" });
      expect(await screen.findByText("Added to Ideas, but it didn't start: Still broken")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Start" }));
      expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
    });

    it("Close, Escape and the New idea button clear and hide the failed form", async () => {
      for (const close of [
        () => userEvent.click(screen.getByRole("button", { name: "Close" })),
        () => userEvent.keyboard("{Escape}"),
        () => userEvent.click(screen.getByRole("button", { name: "New idea" })),
      ]) {
        const view = (await failToStart(), null);
        void view;
        await close();
        expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
        await openForm();
        expect(await screen.findByLabelText("Idea")).toHaveValue("");
        expect(screen.getByLabelText("Idea")).toBeEnabled();
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
        vi.restoreAllMocks();
        cleanup();
      }
    });

    it("closes when the card leaves Ideas or is deleted, and ignores other cards", async () => {
      await failToStart();
      act(() => listeners.forEach((l) => l({ type: "card.updated", card: { id: "k1", lane: "ideas" } } as HiveEvent)));
      act(() => listeners.forEach((l) => l({ type: "card.updated", card: { id: "k2", lane: "refine" } } as HiveEvent)));
      expect(screen.getByLabelText("Idea")).toBeInTheDocument();
      act(() => listeners.forEach((l) => l({ type: "card.updated", card: { id: "k1", lane: "refine" } } as HiveEvent)));
      expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
      cleanup();
      vi.restoreAllMocks();
      await failToStart();
      act(() => listeners.forEach((l) => l({ type: "card.deleted", cardId: "k1" } as HiveEvent)));
      expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
    });

    it("replaces the failed form with a fresh one on a new preset", async () => {
      board(project("p1", "flux"), project("p2", "hive"));
      vi.spyOn(api, "newCard").mockResolvedValue(card({ lane: "ideas", moveError: "No" }));
      renderForm({ projectId: "p2", title: "Next" });
      await userEvent.click(screen.getByRole("button", { name: "New idea" }));
      await userEvent.selectOptions(await screen.findByLabelText("Project"), "flux");
      await userEvent.type(screen.getByLabelText("Title"), "Font");
      await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
      await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
      await screen.findByRole("alert");
      await userEvent.click(screen.getByRole("button", { name: "From the board" }));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Title")).toHaveValue("Next");
      expect(screen.getByLabelText("Title")).toBeEnabled();
      expect(screen.getByLabelText("Idea")).toHaveValue("");
    });

    it("shows a refusal from the hive as Add's error does, with the form editable", async () => {
      vi.spyOn(api, "newCard").mockRejectedValue(new HttpError("Nope", 404));
      await fill();
      await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
      expect(screen.getByLabelText("Title")).toBeEnabled();
      expect(screen.getByRole("button", { name: "Add & start" })).toBeEnabled();
    });

    describe("with no answer", () => {
      it("holds the idea read-only with Add & start and Close, for a lost answer or a server error", async () => {
        const { id } = await noAnswer();
        expect(id).toMatch(UUID);
        expect(screen.getByRole("alert")).toHaveTextContent("The hive didn't answer, so the idea may be added already: Failed to fetch");
        expect(screen.getByText("Add & start looks for it first, so it's never added twice.")).toBeInTheDocument();
        expect(formButtons()).toEqual(["Add & start", "Close"]);
        expect(screen.getByLabelText("Title")).toBeDisabled();
        expect(screen.getByLabelText("Title")).toHaveValue("Font");
        expect(screen.getByLabelText("Idea")).toBeDisabled();
        expect(screen.getByLabelText("Project")).toBeDisabled();
        cleanup();

        await noAnswer(new HttpError("Something broke", 500));
        expect(screen.getByRole("alert")).toHaveTextContent("may be added already: Something broke");
        expect(formButtons()).toEqual(["Add & start", "Close"]);
      });

      it("starts the card it finds in Ideas instead of adding it again", async () => {
        const { add, id } = await noAnswer();
        const look = vi.spyOn(api, "card").mockResolvedValue({ id, lane: "ideas", moveError: null } as never);
        const move = vi.spyOn(api, "moveCard").mockResolvedValue(card() as never);
        await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
        expect(look).toHaveBeenCalledWith(id);
        expect(move).toHaveBeenCalledWith(id, { lane: "refine" });
        expect(add).toHaveBeenCalledTimes(1);
        expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
        await openForm();
        expect(await screen.findByLabelText("Title")).toHaveValue("");
      });

      it("closes for a card it finds already started, and shows why a start it makes fails", async () => {
        const { add, id } = await noAnswer();
        vi.spyOn(api, "card").mockResolvedValue({ id, lane: "refine", moveError: null } as never);
        const move = vi.spyOn(api, "moveCard");
        await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
        expect(move).not.toHaveBeenCalled();
        expect(add).toHaveBeenCalledTimes(1);
        expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
        cleanup();

        const second = await noAnswer();
        vi.spyOn(api, "card").mockResolvedValue({ id: second.id, lane: "ideas", moveError: null } as never);
        vi.spyOn(api, "moveCard").mockRejectedValue(new HttpError("invalid reference: main", 409));
        await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("Added to Ideas, but it didn't start: invalid reference: main");
        expect(formButtons()).toEqual(["Start", "Close"]);
      });

      it("adds the idea under the same id when the hive has no such card", async () => {
        const { add, id } = await noAnswer();
        vi.spyOn(api, "card").mockRejectedValue(new HttpError("No such card.", 404));
        add.mockResolvedValueOnce(card({ id }));
        await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
        expect(add).toHaveBeenCalledTimes(2);
        expect(add).toHaveBeenLastCalledWith({ projectId: "p1", title: "Font", text: "Bigger font", start: true, id });
        expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
      });

      it("stays held with the new reason while the hive still doesn't answer", async () => {
        const { add } = await noAnswer();
        vi.spyOn(api, "card").mockRejectedValue(new TypeError("Load failed"));
        await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
        expect(await screen.findByText(/may be added already: Load failed/)).toBeInTheDocument();
        expect(formButtons()).toEqual(["Add & start", "Close"]);
        expect(add).toHaveBeenCalledTimes(1);
      });

      it("follows the card's events: a failed start shows its reason, a started one closes the form", async () => {
        const { id } = await noAnswer();
        emit({ type: "card.updated", card: { id: "other", lane: "ideas", moveError: "Not this one" } });
        expect(screen.getByRole("alert")).toHaveTextContent("may be added already");
        emit({ type: "card.updated", card: { id, lane: "ideas", moveError: "invalid reference: main" } });
        expect(screen.getByRole("alert")).toHaveTextContent("Added to Ideas, but it didn't start: invalid reference: main");
        expect(formButtons()).toEqual(["Start", "Close"]);
        emit({ type: "card.updated", card: { id, lane: "refine", moveError: null } });
        expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
      });

      it("Close and Escape clear the held form, so reopening it can't add the idea again", async () => {
        await noAnswer();
        await userEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
        await openForm();
        expect(await screen.findByLabelText("Title")).toHaveValue("");
        expect(screen.getByLabelText("Title")).toBeEnabled();
        cleanup();

        await noAnswer();
        await userEvent.keyboard("{Escape}");
        expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
      });
    });

    describe("a preset that comes while it runs", () => {
      /** Add & start for flux, then the board's field opens the form for hive with "Next" while the answer waits. */
      async function presetWhileRunning() {
        let answer: (value: unknown) => void = () => {};
        let fail: (error: unknown) => void = () => {};
        const add = vi.spyOn(api, "newCard").mockReturnValueOnce(
          new Promise((resolve, reject) => ((answer = resolve), (fail = reject))) as never);
        board(project("p1", "flux"), project("p2", "hive"));
        renderForm({ projectId: "p2", title: "Next" });
        await openForm();
        await userEvent.selectOptions(await screen.findByLabelText("Project"), "p1");
        await userEvent.type(screen.getByLabelText("Title"), "Font");
        await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
        await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
        await userEvent.click(screen.getByRole("button", { name: "From the board" }));
        return { add, answer: (c: unknown) => act(async () => answer(c)), fail: (e: unknown) => act(async () => fail(e)) };
      }
      const fields = () => ["Project", "Title", "Idea"].map((f) => (screen.getByLabelText(f) as HTMLInputElement).value);

      it("waits, so the fields keep what was sent, then opens the form afresh with it once the idea started", async () => {
        const { add, answer } = await presetWhileRunning();
        expect(fields()).toEqual(["p1", "Font", "Bigger font"]);
        expect(add).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1", title: "Font", text: "Bigger font" }));
        await answer(card({ lane: "refine" }));
        expect(screen.getByRole("form", { name: "New idea" })).toBeInTheDocument();
        expect(fields()).toEqual(["p2", "Next", ""]);
        expect(screen.getByLabelText("Title")).toBeEnabled();
        expect(screen.queryByRole("alert")).toBeNull();
      });

      it("ends a failed start as Close does, then takes it", async () => {
        const { answer } = await presetWhileRunning();
        await answer(card({ lane: "ideas", moveError: "Setup failed" }));
        expect(screen.queryByRole("alert")).toBeNull();
        expect(fields()).toEqual(["p2", "Next", ""]);
        expect(formButtons()).toEqual(["Add", "Add & start", "Cancel"]);
      });

      it("ends a no-answer state as Close does, then takes it", async () => {
        const { fail } = await presetWhileRunning();
        await fail(new TypeError("Failed to fetch"));
        expect(screen.queryByRole("alert")).toBeNull();
        expect(fields()).toEqual(["p2", "Next", ""]);
        expect(formButtons()).toEqual(["Add", "Add & start", "Cancel"]);
      });

      it("fills an open form as any preset does after a refusal", async () => {
        const { fail } = await presetWhileRunning();
        await fail(new HttpError("No such project.", 404));
        expect(screen.getByRole("alert")).toHaveTextContent("No such project.");
        expect(fields()).toEqual(["p2", "Next", "Bigger font"]);
      });

      it("waits through the no-answer state's Add & start too, which sends what was sent first", async () => {
        const { id } = await noAnswer(undefined, { projectId: "p1", title: "Next" });
        let look: (value: unknown) => void = () => {};
        vi.spyOn(api, "card").mockReturnValueOnce(new Promise((_, reject) => (look = reject)) as never);
        await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
        await userEvent.click(screen.getByRole("button", { name: "From the board" }));
        expect(fields()).toEqual(["p1", "Font", "Bigger font"]);
        const add = vi.spyOn(api, "newCard").mockResolvedValueOnce(card({ id }));
        await act(async () => look(new HttpError("No such card.", 404)));
        expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger font", start: true, id });
        expect(fields()).toEqual(["p1", "Next", ""]);
      });
    });

    it("keeps Enter in the Idea box a plain Add", async () => {
      const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
      await fill();
      await userEvent.type(screen.getByLabelText("Idea"), "{Enter}");
      expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger font" });
    });
  });
});

describe("NewIdea, Waits for", () => {
  async function fill() {
    await userEvent.type(await screen.findByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
  }

  it("is disabled with its note until a project is chosen, then lists that project's cards", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    renderForm();
    await openForm();
    const picker = await screen.findByLabelText("Waits for");
    expect(picker).toBeDisabled();
    expect(screen.getByText("Choose a project first.")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Project"), "hive");
    expect(screen.getByLabelText("Waits for")).toBeEnabled();
    expect(api.waitOptions).toHaveBeenCalledWith("p2", undefined);
  });

  it("is cleared when the project changes", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    renderForm();
    await openForm();
    await userEvent.selectOptions(await screen.findByLabelText("Project"), "flux");
    await screen.findByRole("option", { name: "Phase 1" });
    await userEvent.selectOptions(screen.getByLabelText("Waits for"), "w1");
    expect(screen.getByLabelText("Waits for")).toHaveValue("w1");
    await userEvent.selectOptions(screen.getByLabelText("Project"), "hive");
    expect(screen.getByLabelText("Waits for")).toHaveValue("");
  });

  it("sends waitsFor with Add, and greys Add & start with its note while a card is picked", async () => {
    board(project("p1", "flux"));
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    renderForm();
    await openForm();
    await fill();
    await screen.findByRole("option", { name: "Phase 1" });
    expect(screen.getByRole("button", { name: "Add & start" })).toBeEnabled();
    expect(screen.queryByText("Add & start is greyed until then.")).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText("Waits for"), "w1");
    expect(screen.getByRole("button", { name: "Add & start" })).toBeDisabled();
    expect(screen.getByText("Add & start is greyed until then.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger font", waitsFor: "w1" });
  });
});

describe("NewIdea on a phone", () => {
  beforeEach(() => {
    mockMedia({ [PHONE_QUERY]: true });
  });

  // docs/specs/2026-12-06-usage-on-the-phone.md (Verify 1): a + on the phone, named in words.
  it("is a + named New idea, with no visible words, and opens the same sheet", async () => {
    board(project("p1", "flux"));
    renderForm();
    const trigger = screen.getByRole("button", { name: "New idea" });
    expect(trigger).toHaveAttribute("aria-label", "New idea");
    expect(trigger).toHaveAttribute("data-icon");
    expect(trigger.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(trigger.textContent).toBe("");
    expect(trigger).toHaveAttribute("data-variant", "primary");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).not.toHaveAttribute("aria-controls");
    await openForm();
    const sheet = screen.getByRole("dialog", { name: "New idea" });
    expect(sheet).toHaveAttribute("data-full");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(trigger.getAttribute("aria-controls")!)).toBe(within(sheet).getByRole("form"));
  });

  it("makes the + a --target-min square in the 40rem block", () => {
    const block = css.slice(css.indexOf("@media (max-width: 40rem)"));
    const rule = block.slice(block.indexOf(".wrap .trigger[data-icon] {"), block.indexOf("}", block.indexOf(".wrap .trigger[data-icon] {")));
    expect(rule).toContain("width: var(--target-min)");
    expect(rule).toContain("height: var(--target-min)");
    expect(rule).toMatch(/padding:\s*0;/);
  });

  it("opens a full-height sheet with Project, Title, Idea, Waits for, Add and Add & start", async () => {
    board(project("p1", "flux"));
    renderForm();
    await openForm();
    const sheet = screen.getByRole("dialog", { name: "New idea" });
    expect(sheet).toHaveAttribute("data-full");
    expect(await within(sheet).findByLabelText("Project")).toHaveValue("p1");
    expect(within(sheet).getByLabelText("Title")).toBeInTheDocument();
    expect(within(sheet).getByLabelText("Idea")).toBeInTheDocument();
    expect(within(sheet).getByLabelText("Waits for")).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Add" })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Add & start" })).toBeInTheDocument();
    // No popover form beside the sheet.
    expect(screen.getAllByRole("form")).toHaveLength(1);
  });

  it("adds and closes the sheet", async () => {
    board(project("p1", "flux"));
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger font" });
    expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
  });

  it("adds and starts from the sheet", async () => {
    board(project("p1", "flux"));
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
    await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1", title: "Font", start: true }));
  });

  it("closes on Esc", async () => {
    board(project("p1", "flux"));
    renderForm();
    await openForm();
    await screen.findByLabelText("Title");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  });

  // docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md, Pinned buttons (Verify 2).
  describe("with its buttons pinned under the fields", () => {
    /** The form's own children: the fields' box, the button row, and the note after it. */
    function parts() {
      const form = screen.getByRole("form", { name: "New idea" });
      const row = screen.getByRole("button", { name: "Add" }).parentElement!;
      const box = row.previousElementSibling as HTMLElement;
      return { form, row, box };
    }

    it("puts Add, Add & start and Cancel in a row after the fields' box, inside the form, and the note after the buttons", async () => {
      board(project("p1", "flux"));
      renderForm();
      await openForm();
      await screen.findByLabelText("Title");
      const { form, row, box } = parts();
      expect(row.parentElement).toBe(form);
      expect(box.parentElement).toBe(form);
      expect(box.className).toMatch(/fields/);
      expect([...form.children]).toEqual([box, row]);
      expect(within(row).getAllByRole("button").map((b) => b.textContent)).toEqual(["Add", "Add & start", "Cancel"]);
      for (const label of ["Project", "Title", "Idea", "Waits for"]) expect(box).toContainElement(screen.getByLabelText(label));
      await screen.findByRole("option", { name: "Phase 1" });
      await userEvent.selectOptions(screen.getByLabelText("Waits for"), "w1");
      const note = screen.getByText("Add & start is greyed until then.");
      expect(row.nextElementSibling).toBe(note);
      expect(box).not.toContainElement(note);
    });

    it("keeps its error lines in the fields' box", async () => {
      board(project("p1", "flux"));
      vi.spyOn(api, "newCard").mockRejectedValue(new HttpError("A title is too long.", 400));
      renderForm();
      await openForm();
      await userEvent.type(await screen.findByLabelText("Title"), "Font");
      await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("A title is too long.");
      expect(parts().box).toContainElement(alert);
    });

    it("still adds with Enter in Idea", async () => {
      board(project("p1", "flux"));
      const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
      renderForm();
      await openForm();
      await userEvent.type(await screen.findByLabelText("Title"), "Font");
      await userEvent.type(screen.getByLabelText("Idea"), "Bigger font{Enter}");
      expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger font" });
    });

    it("still adds with the form's submit, Enter in Title", async () => {
      board(project("p1", "flux"));
      const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
      renderForm();
      await openForm();
      await userEvent.type(await screen.findByLabelText("Idea"), "Bigger font");
      await userEvent.type(screen.getByLabelText("Title"), "Font{Enter}");
      expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger font" });
    });
  });
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: New idea's Idea lists the chosen project's main.
describe("NewIdea's @ list", () => {
  const FOUND: FileMatches = {
    entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] }],
    more: 0,
    from: "base",
    projectName: "flux",
  };

  it("asks nothing until a project is chosen, then lists that project's main", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    const files = vi.spyOn(api, "files").mockResolvedValue(FOUND);
    renderForm();
    await openForm();
    const select = await screen.findByLabelText("Project");
    await userEvent.type(screen.getByLabelText("Idea"), "See @conc");
    expect(files).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
    await userEvent.selectOptions(select, "hive");
    await userEvent.type(screen.getByLabelText("Idea"), " @conc");
    expect(files).toHaveBeenLastCalledWith({ projectId: "p2", from: "base" }, "conc");
    const list = await screen.findByRole("listbox");
    expect(list.closest("[data-place]")).toHaveAttribute("data-place", "below");
  });

  it("keeps the same Idea box, and its focus, when a project is chosen", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    vi.spyOn(api, "files").mockResolvedValue(FOUND);
    renderForm();
    await openForm();
    const select = await screen.findByLabelText("Project");
    const before = screen.getByLabelText("Idea");
    await userEvent.type(before, "Bigger");
    // A project chosen while the Idea box has the focus, as a preset from a project's Ideas cell does.
    act(() => {
      fireEvent.change(select, { target: { value: "p2" } });
    });
    expect(screen.getByLabelText("Idea")).toBe(before);
    expect(before).toHaveFocus();
    expect(before).toHaveValue("Bigger");
  });

  it("closes the list on Esc and keeps the form open, then the form takes the next Esc", async () => {
    board(project("p1", "flux"));
    vi.spyOn(api, "files").mockResolvedValue(FOUND);
    renderForm();
    await openForm();
    await screen.findByLabelText("Project");
    await userEvent.type(screen.getByLabelText("Idea"), "@conc");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByLabelText("Idea")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("Idea")).toBeNull();
  });

  it("asks nothing for an @ in the Title", async () => {
    board(project("p1", "flux"));
    const files = vi.spyOn(api, "files").mockResolvedValue(FOUND);
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Title"), "@conc");
    expect(files).not.toHaveBeenCalled();
  });
});

// docs/specs/2026-12-15-list-in-an-idea-s-text.md: New idea's Idea lists /hive:list and /hive:read about the chosen project.
describe("NewIdea's / list", () => {
  const CARDS = { cards: [{ id: "abcd1234-1", title: "Earlier printer card", lane: "done" as const, at: "2026-12-12T15:05:00.000Z" }] };

  it("opens nothing before a project is chosen", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    const read = vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    renderForm();
    await openForm();
    await screen.findByLabelText("Project");
    await userEvent.type(screen.getByLabelText("Idea"), "/");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it("lists the two Hive entries and a card list, and picking adds nothing", async () => {
    board(project("p1", "flux"));
    const commands = vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const read = vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Title"), "Font");
    const box = screen.getByLabelText("Idea");
    await userEvent.type(box, "/");
    const options = within(await screen.findByRole("listbox")).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringMatching(/^\/hive:list.*Hive/),
      expect.stringMatching(/^\/hive:read.*Hive/),
    ]);
    expect(screen.getByText("↑ ↓ to move · Enter or Tab to pick · Esc to close")).toBeInTheDocument();
    expect(screen.queryByText(/Commands for/)).toBeNull();
    await userEvent.type(box, "read{Enter}");
    expect(box).toHaveValue("/hive:read ");
    expect(add).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Idea")).toBeInTheDocument();
    await screen.findByRole("option", { name: /Earlier printer card/ });
    expect(read).toHaveBeenCalledWith({ projectId: "p1" });
    await userEvent.keyboard("{Enter}");
    expect(box).toHaveValue("/hive:read abcd1234-1 ");
    expect(add).not.toHaveBeenCalled();
    expect(commands).not.toHaveBeenCalled();
  });

  it("reads the new project's cards after another is chosen", async () => {
    board(project("p1", "flux"), project("p2", "hive"));
    const read = vi.spyOn(api, "readableCards").mockImplementation(async (source) =>
      "projectId" in source && source.projectId === "p2" ? { cards: [{ id: "p2card-1", title: "Hive card", lane: "build" as const, at: "2026-12-12T15:05:00.000Z" }] } : CARDS,
    );
    renderForm();
    await openForm();
    const select = await screen.findByLabelText("Project");
    await userEvent.selectOptions(select, "p1");
    const box = screen.getByLabelText("Idea");
    await userEvent.type(box, "/hive:read ");
    await screen.findByRole("option", { name: /Earlier printer card/ });
    await userEvent.keyboard("{Escape}");
    await userEvent.selectOptions(select, "p2");
    // The cursor right after "/hive:read " again.
    await userEvent.click(box);
    await userEvent.keyboard("{ArrowLeft}{ArrowRight}");
    await screen.findByRole("option", { name: /Hive card/ });
    expect(read).toHaveBeenLastCalledWith({ projectId: "p2" });
  });

  it("closes the list on Esc and keeps the form open, then the form takes the next Esc", async () => {
    board(project("p1", "flux"));
    renderForm();
    await openForm();
    await screen.findByLabelText("Project");
    await userEvent.type(screen.getByLabelText("Idea"), "/");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByLabelText("Idea")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("Idea")).toBeNull();
  });

  it("opens partway with /hive:list and /hive:read only, Enter adds as typed; at the start Enter picks; Esc closes only the list", async () => {
    board(project("p1", "flux"));
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Title"), "Font");
    const idea = screen.getByLabelText("Idea");
    await userEvent.type(idea, "Bigger /");
    const list = await screen.findByRole("listbox");
    expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual([
      expect.stringMatching(/^\/hive:list/),
      expect.stringMatching(/^\/hive:read/),
    ]);
    expect(within(list).queryAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true")).toHaveLength(0);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByLabelText("Idea")).toBeInTheDocument();
    await userEvent.type(idea, "{Backspace}/");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{Enter}");
    expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger /" });
  });

  it("picks on Enter at the start of the text, and adds the text as typed after a /hive:read", async () => {
    board(project("p1", "flux"));
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    renderForm();
    await openForm();
    await userEvent.type(await screen.findByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), "/hive:rea");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{Enter}");
    expect(screen.getByLabelText("Idea")).toHaveValue("/hive:read ");
    expect(add).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText("Idea"));
    await userEvent.type(screen.getByLabelText("Idea"), "/hive:read abcd1234-1 Use its layout.");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "/hive:read abcd1234-1 Use its layout." });
  });
});

// docs/specs/2026-12-22-new-idea-opens-on-the-last-project-used.md
describe("NewIdea opens on the last project used", () => {
  const stored = () => JSON.parse(localStorage.getItem(LAST_IDEA_PROJECT_KEY) ?? "null");
  const remember = (projectId: string, backend = "/api") =>
    localStorage.setItem(LAST_IDEA_PROJECT_KEY, JSON.stringify({ backend, projectId }));
  const card = (over: Record<string, unknown> = {}) =>
    ({ id: "k1", lane: "ideas", moveError: null, projectId: "p2", ...over }) as unknown as Awaited<ReturnType<typeof api.newCard>>;
  const three = () => board(project("p1", "flux"), project("p2", "hive"), project("p3", "gold"));

  function Ticks() {
    const { projects, toggle } = useProjectFilter();
    return (
      <>
        {projects.map((p) => (
          <button key={p.id} onClick={() => toggle(p.id)}>
            tick {p.id}
          </button>
        ))}
      </>
    );
  }

  function renderFiltered(opener?: { projectId?: string; title?: string }) {
    return render(
      <ProjectFilterProvider>
        <NewIdeaProvider>
          <NewIdea />
          <Ticks />
          {opener ? <Opener {...opener} /> : null}
        </NewIdeaProvider>
      </ProjectFilterProvider>,
    );
  }

  async function fillAndAdd(button = "Add") {
    await userEvent.type(screen.getByLabelText("Title"), "Font");
    await userEvent.type(screen.getByLabelText("Idea"), "Bigger font");
    await userEvent.click(screen.getByRole("button", { name: button }));
  }

  it("remembers the project an idea was added to, and opens on it next time with the cursor in Title", async () => {
    three();
    vi.spyOn(api, "newCard").mockResolvedValue(card({ projectId: "p2" }));
    renderForm();
    await openForm();
    await userEvent.selectOptions(await screen.findByLabelText("Project"), "hive");
    await fillAndAdd();
    expect(stored()).toEqual({ backend: "/api", projectId: "p2" });
    // Another page, or a reload: a fresh form.
    cleanup();
    renderForm();
    await openForm();
    const select = await screen.findByLabelText("Project");
    await vi.waitFor(() => expect(select).toHaveValue("p2"));
    expect(screen.getByLabelText("Title")).toHaveFocus();
  });

  it("doesn't remember a project picked and closed without adding", async () => {
    three();
    remember("p2");
    renderForm();
    await openForm();
    const select = await screen.findByLabelText("Project");
    await vi.waitFor(() => expect(select).toHaveValue("p2"));
    await userEvent.selectOptions(select, "gold");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(stored()).toEqual({ backend: "/api", projectId: "p2" });
    // On the same page the form keeps its own pick.
    await openForm();
    await vi.waitFor(() => expect(screen.getByLabelText("Project")).toHaveValue("p3"));
    cleanup();
    renderForm();
    await openForm();
    await vi.waitFor(() => expect(screen.getByLabelText("Project")).toHaveValue("p2"));
  });

  it("remembers a preset project's add, and the preset still wins over the remembered one", async () => {
    three();
    remember("p2");
    vi.spyOn(api, "newCard").mockResolvedValue(card({ projectId: "p3" }));
    renderForm({ projectId: "p3" });
    await userEvent.click(screen.getByRole("button", { name: "From the board" }));
    const select = await screen.findByLabelText("Project");
    await vi.waitFor(() => expect(select).toHaveValue("p3"));
    await fillAndAdd();
    expect(stored()).toEqual({ backend: "/api", projectId: "p3" });
    cleanup();
    renderForm();
    await openForm();
    await vi.waitFor(() => expect(screen.getByLabelText("Project")).toHaveValue("p3"));
  });

  it("skips a remembered project the filter hides, without forgetting it", async () => {
    three();
    remember("p2");
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p2"]));
    renderFiltered();
    await openForm();
    let select = await screen.findByLabelText("Project");
    expect(select).toHaveValue("");
    expect(select).toHaveDisplayValue("Choose a project");
    expect(select).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    // Only one project shown: it's chosen, with the cursor in Title.
    await userEvent.click(screen.getByRole("button", { name: "tick p3" }));
    await openForm();
    select = await screen.findByLabelText("Project");
    await vi.waitFor(() => expect(select).toHaveValue("p1"));
    expect(screen.getByLabelText("Title")).toHaveFocus();
    expect(stored()).toEqual({ backend: "/api", projectId: "p2" });
    cleanup();
    // Ticked again: it opens on it.
    localStorage.removeItem(PROJECT_FILTER_KEY);
    renderFiltered();
    await openForm();
    await vi.waitFor(() => expect(screen.getByLabelText("Project")).toHaveValue("p2"));
    expect(screen.getByLabelText("Title")).toHaveFocus();
  });

  it("puts the cursor in Project when the project it opened on before is hidden since, on the same page", async () => {
    three();
    remember("p2");
    renderFiltered();
    await openForm();
    await vi.waitFor(() => expect(screen.getByLabelText("Project")).toHaveValue("p2"));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    // Tick p1 and p3: p2 is hidden now.
    await userEvent.click(screen.getByRole("button", { name: "tick p1" }));
    await userEvent.click(screen.getByRole("button", { name: "tick p3" }));
    await openForm();
    const select = await screen.findByLabelText("Project");
    await vi.waitFor(() => expect(select).toHaveValue(""));
    expect(select).toHaveDisplayValue("Choose a project");
    expect(select).toHaveFocus();
  });

  it("falls back to the usual rule when the remembered project is gone", async () => {
    board(project("p1", "flux"), project("p3", "gold"));
    remember("p2");
    renderForm();
    await openForm();
    const select = await screen.findByLabelText("Project");
    expect(select).toHaveValue("");
    expect(select).toHaveFocus();
    cleanup();
    board(project("p1", "flux"));
    renderForm();
    await openForm();
    await vi.waitFor(() => expect(screen.getByLabelText("Project")).toHaveValue("p1"));
  });

  it("writes nothing for a refused or failed add", async () => {
    three();
    const add = vi.spyOn(api, "newCard").mockRejectedValueOnce(new HttpError("Nope", 400));
    renderForm();
    await openForm();
    await userEvent.selectOptions(await screen.findByLabelText("Project"), "hive");
    await fillAndAdd();
    expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
    expect(localStorage.getItem(LAST_IDEA_PROJECT_KEY)).toBeNull();
    add.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to fetch");
    expect(localStorage.getItem(LAST_IDEA_PROJECT_KEY)).toBeNull();
  });

  it("remembers an Add & start that was added but didn't start", async () => {
    three();
    vi.spyOn(api, "newCard").mockResolvedValue(card({ lane: "ideas", moveError: "Setup failed", projectId: "p2" }));
    renderForm();
    await openForm();
    await userEvent.selectOptions(await screen.findByLabelText("Project"), "hive");
    await fillAndAdd("Add & start");
    expect(await screen.findByRole("alert")).toHaveTextContent("didn't start");
    expect(stored()).toEqual({ backend: "/api", projectId: "p2" });
  });

  it("remembers the card Add & start finds after no answer", async () => {
    three();
    const add = vi.spyOn(api, "newCard").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderForm();
    await openForm();
    await userEvent.selectOptions(await screen.findByLabelText("Project"), "gold");
    await fillAndAdd("Add & start");
    await screen.findByRole("alert");
    expect(localStorage.getItem(LAST_IDEA_PROJECT_KEY)).toBeNull();
    const id = (add.mock.calls[0]![0] as { id: string }).id;
    vi.spyOn(api, "card").mockResolvedValue({ id, lane: "refine", moveError: null, projectId: "p3" } as never);
    await userEvent.click(screen.getByRole("button", { name: "Add & start" }));
    expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
    expect(stored()).toEqual({ backend: "/api", projectId: "p3" });
  });
});
