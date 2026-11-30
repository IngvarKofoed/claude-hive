import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, HiveEvent, ProjectSummary } from "@hive/shared";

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
    subscribe: () => () => {},
    onStreamOpen: () => () => {},
  };
});

import { api } from "../api/client";
import { NewIdea } from "./NewIdea";
import { NewIdeaProvider, useNewIdea } from "./newIdeaContext";
import { PROJECT_FILTER_KEY, ProjectFilterProvider, useProjectFilter } from "./projectFilterContext";

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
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
    expect(await screen.findByText(/Add one on the Board first/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add" })).not.toBeInTheDocument();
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
});
