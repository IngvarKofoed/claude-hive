import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddProjectResponse, BoardResponse, HiveEvent, ProjectSummary } from "@hive/shared";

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
import { NewIdea } from "./NewIdea";
import { NewIdeaProvider } from "./newIdeaContext";
import { ProjectFilter } from "./ProjectFilter";
import { ProjectFilterProvider } from "./projectFilterContext";

const project = (id: string, name = id): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notify: true, notifyPhone: true, icon: null,
  color: "blue",
});
const boardOf = (...projects: ProjectSummary[]): BoardResponse => ({ projects, cards: [], chats: [] });
const A = project("A", "alpha");
const B = project("B", "beta");

function emit(event: HiveEvent) {
  act(() => {
    for (const listener of listeners) listener(event);
  });
}

/** A header's worth: the selector and New idea, under the providers main.tsx mounts. */
async function show(projects: ProjectSummary[] = [A]) {
  const board = vi.spyOn(api, "board").mockResolvedValue(boardOf(...projects));
  const view = render(
    <MemoryRouter>
      <ProjectFilterProvider>
        <NewIdeaProvider>
          <AddProjectProvider>
            <ProjectFilter />
            <NewIdea />
            <button>outside</button>
          </AddProjectProvider>
        </NewIdeaProvider>
      </ProjectFilterProvider>
    </MemoryRouter>,
  );
  await vi.waitFor(() => expect(board).toHaveBeenCalled());
  return view;
}

const selector = () => screen.getByRole("button", { name: /^Projects/ });
const dialog = () => screen.queryByRole("form", { name: "Add project" });
const field = () => screen.getByLabelText("Project path") as HTMLInputElement;
const question = () => screen.queryByRole("group", { name: "Create this folder" });

async function openDialog() {
  await userEvent.click(await screen.findByRole("button", { name: /^Projects/ }));
  await userEvent.click(screen.getByRole("button", { name: "Add project…" }));
  return dialog()!;
}

/** A promise and the function that settles it, for an answer that hasn't arrived yet. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
  vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
});
afterEach(() => vi.restoreAllMocks());

describe("AddProject", () => {
  it("posts the trimmed path, closes and puts the cursor on the selector's button, ignoring the POST's board", async () => {
    const post = vi.spyOn(api, "addProject").mockResolvedValue(boardOf(A, B));
    await show();
    await openDialog();
    await userEvent.type(field(), "  /r/B  ");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(post).toHaveBeenCalledWith({ path: "/r/B", create: false });
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(selector()).toHaveFocus();
    expect(selector()).toHaveAttribute("aria-expanded", "false");

    // The answer's board isn't applied: the list still names only alpha until project.updated comes.
    await userEvent.click(selector());
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText("alpha")).toBeInTheDocument();
    emit({ type: "project.updated", project: B });
    expect(screen.getByRole("checkbox", { name: "beta, 0 ideas, 0 in progress" })).toBeInTheDocument();
  });

  it("puts Add and Cancel in the field's row, where the folder list drops below them", async () => {
    await show();
    await openDialog();
    const row = screen.getByRole("button", { name: "Add" }).parentElement!;
    expect(row).toContainElement(field());
    expect(row).toContainElement(screen.getByRole("button", { name: "Cancel" }));
  });

  it("greys Add while the field is empty or blank", async () => {
    await show();
    await openDialog();
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    await userEvent.type(field(), "   ");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    await userEvent.type(field(), "x");
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
  });

  it("adds on Enter in the field", async () => {
    const post = vi.spyOn(api, "addProject").mockResolvedValue(boardOf(A));
    await show();
    await openDialog();
    await userEvent.type(field(), "/r/C{Enter}");
    expect(post).toHaveBeenCalledWith({ path: "/r/C", create: false });
    await vi.waitFor(() => expect(dialog()).toBeNull());
  });

  describe("a missing folder", () => {
    async function typeMissing() {
      const post = vi.spyOn(api, "addProject").mockResolvedValue({ missing: "/tmp/newdir" });
      await show();
      await openDialog();
      await userEvent.type(field(), "/tmp/newdir");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      await screen.findByRole("group", { name: "Create this folder" });
      return post;
    }

    it("asks, with Create folder taking the cursor, and Create folder posts the same path with create: true", async () => {
      const post = await typeMissing();
      expect(screen.getByText("/tmp/newdir doesn't exist. Create it and make it a git repo?")).toBeInTheDocument();
      const create = within(question()!).getByRole("button", { name: "Create folder" });
      expect(create).toHaveFocus();
      // The field stays, and Add makes way for the question's buttons.
      expect(field()).toHaveValue("/tmp/newdir");
      expect(screen.queryByRole("button", { name: "Add" })).toBeNull();

      post.mockResolvedValue(boardOf(A, project("N", "newdir")));
      await userEvent.click(create);
      expect(post).toHaveBeenLastCalledWith({ path: "/tmp/newdir", create: true });
      await vi.waitFor(() => expect(dialog()).toBeNull());
      expect(selector()).toHaveFocus();
    });

    it("Cancel goes back to the form with the path kept and the cursor at its end", async () => {
      await typeMissing();
      await userEvent.click(within(question()!).getByRole("button", { name: "Cancel" }));
      expect(question()).toBeNull();
      expect(dialog()).toBeInTheDocument();
      expect(field()).toHaveValue("/tmp/newdir");
      expect(field()).toHaveFocus();
      expect(field().selectionStart).toBe("/tmp/newdir".length);
      expect(field().selectionEnd).toBe("/tmp/newdir".length);
      expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
    });

    it("typing in the field puts the question away", async () => {
      await typeMissing();
      await userEvent.type(field(), "x");
      expect(question()).toBeNull();
      expect(field()).toHaveValue("/tmp/newdirx");
    });

    it("Enter in the field while the question shows doesn't ask again", async () => {
      const post = await typeMissing();
      field().focus();
      await userEvent.keyboard("{Enter}");
      expect(post).toHaveBeenCalledTimes(1);
      expect(question()).toBeInTheDocument();
    });
  });

  describe("a refusal", () => {
    it("shows the hive's message as an alert in the dialog, keeps the path and puts the cursor in the field", async () => {
      vi.spyOn(api, "addProject").mockRejectedValue(new Error("/r/files has files and isn't a git repo."));
      await show();
      const form = await openDialog();
      await userEvent.type(field(), "/r/files");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      const alert = await within(form).findByRole("alert");
      expect(alert).toHaveTextContent("/r/files has files and isn't a git repo.");
      expect(field()).toHaveValue("/r/files");
      expect(field()).toHaveFocus();
    });

    it("puts the line above the field, where the field's folder list can't cover it", async () => {
      vi.spyOn(api, "addProject").mockRejectedValue(new Error("Not a repo."));
      await show();
      await openDialog();
      await userEvent.type(field(), "/r/x");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      const alert = await screen.findByRole("alert");
      expect(alert.compareDocumentPosition(field()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("says Could not add the project. when the refusal has no message", async () => {
      vi.spyOn(api, "addProject").mockRejectedValue(new Error(""));
      await show();
      await openDialog();
      await userEvent.type(field(), "/r/x");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Could not add the project.");
    });

    it("replaces the question when Create folder is refused, and typing puts the line away", async () => {
      const post = vi.spyOn(api, "addProject").mockResolvedValue({ missing: "/tmp/newdir" });
      await show();
      await openDialog();
      await userEvent.type(field(), "/tmp/newdir");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      post.mockRejectedValue(new Error("Permission denied"));
      await userEvent.click(await screen.findByRole("button", { name: "Create folder" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Permission denied");
      expect(question()).toBeNull();
      await userEvent.type(field(), "x");
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  describe("while a request runs", () => {
    it("says Adding…, greys every button and the field, and nothing closes the dialog until the answer", async () => {
      const answer = deferred<AddProjectResponse>();
      vi.spyOn(api, "addProject").mockReturnValue(answer.promise);
      await show();
      const form = await openDialog();
      await userEvent.type(field(), "/r/B");
      await userEvent.click(within(form).getByRole("button", { name: "Add" }));

      expect(within(form).getByRole("button", { name: "Adding…" })).toBeDisabled();
      expect(within(form).getByRole("button", { name: "Cancel" })).toBeDisabled();
      expect(field()).toBeDisabled();

      await userEvent.click(within(form).getByRole("button", { name: "Cancel" }));
      expect(dialog()).toBeInTheDocument();
      selector().focus();
      await userEvent.keyboard("{Escape}");
      expect(dialog()).toBeInTheDocument();
      await userEvent.click(selector());
      expect(dialog()).toBeInTheDocument();

      await act(async () => answer.resolve(boardOf(A, B)));
      expect(dialog()).toBeNull();
    });

    it("says Creating… while Create folder runs, and keeps the question until the answer", async () => {
      const post = vi.spyOn(api, "addProject").mockResolvedValue({ missing: "/tmp/newdir" });
      await show();
      await openDialog();
      await userEvent.type(field(), "/tmp/newdir");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      const answer = deferred<AddProjectResponse>();
      post.mockReturnValue(answer.promise);
      await userEvent.click(await screen.findByRole("button", { name: "Create folder" }));

      const group = question()!;
      expect(within(group).getByRole("button", { name: "Creating…" })).toBeDisabled();
      expect(within(group).getByRole("button", { name: "Cancel" })).toBeDisabled();
      expect(field()).toBeDisabled();
      selector().focus();
      await userEvent.keyboard("{Escape}");
      expect(question()).toBeInTheDocument();

      await act(async () => answer.reject(new Error("Permission denied")));
      expect(screen.getByRole("alert")).toHaveTextContent("Permission denied");
      expect(field()).toBeEnabled();
      expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
    });

    it("a late answer from a page that was left doesn't close the dialog opened on the next one", async () => {
      vi.spyOn(api, "board").mockResolvedValue(boardOf(A));
      const answer = deferred<AddProjectResponse>();
      vi.spyOn(api, "addProject").mockReturnValueOnce(answer.promise);
      // Each page has its own header: a new key stands in for leaving the page.
      function Pages() {
        const [page, setPage] = useState(1);
        return (
          <>
            <ProjectFilter key={page} />
            <button onClick={() => setPage(page + 1)}>next page</button>
          </>
        );
      }
      render(
        <MemoryRouter>
          <ProjectFilterProvider>
            <NewIdeaProvider>
              <AddProjectProvider>
                <Pages />
              </AddProjectProvider>
            </NewIdeaProvider>
          </ProjectFilterProvider>
        </MemoryRouter>,
      );
      await openDialog();
      await userEvent.type(field(), "/r/B");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      await userEvent.click(screen.getByRole("button", { name: "next page" }));
      expect(dialog()).toBeNull();

      await openDialog();
      expect(field()).toHaveValue("");
      await act(async () => answer.resolve(boardOf(A, B)));
      expect(dialog()).toBeInTheDocument();
      // And the new dialog isn't left busy: its Cancel closes it.
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(dialog()).toBeNull();
    });
  });

  it("Esc closes the folder list, then the question, then the dialog, and none reaches the window", async () => {
    const seen: string[] = [];
    const onKey = (event: KeyboardEvent) => seen.push(event.key);
    window.addEventListener("keydown", onKey);
    try {
      vi.spyOn(api, "folders").mockResolvedValue({ folders: [{ name: "newdir/", value: "/tmp/newdir/" }], more: 0 });
      vi.spyOn(api, "addProject").mockResolvedValue({ missing: "/tmp/newdir" });
      await show();
      await openDialog();
      await userEvent.type(field(), "/tmp/newdir");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      await screen.findByRole("group", { name: "Create this folder" });
      await userEvent.click(field());
      await screen.findByRole("listbox");

      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(question()).toBeInTheDocument();

      await userEvent.keyboard("{Escape}");
      expect(question()).toBeNull();
      expect(field()).toHaveValue("/tmp/newdir");
      expect(dialog()).toBeInTheDocument();

      await userEvent.keyboard("{Escape}");
      expect(dialog()).toBeNull();
      expect(selector()).toHaveFocus();
      expect(seen).not.toContain("Escape");
    } finally {
      window.removeEventListener("keydown", onKey);
    }

    // Each opening starts fresh.
    await userEvent.click(selector());
    await userEvent.click(screen.getByRole("button", { name: "Add project…" }));
    expect(field()).toHaveValue("");
    expect(question()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reopens with no error after a refusal", async () => {
    vi.spyOn(api, "addProject").mockRejectedValue(new Error("Not a repo."));
    await show();
    await openDialog();
    await userEvent.type(field(), "/r/x");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByRole("alert");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await openDialog();
    expect(field()).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("with a path typed, New idea closes the dialog and opens its form; reopening shows an empty field", async () => {
    await show();
    await openDialog();
    await userEvent.type(field(), "/r/typed");
    await userEvent.click(screen.getByRole("button", { name: "New idea" }));
    expect(dialog()).toBeNull();
    expect(screen.getByRole("form", { name: "New idea" })).toBeInTheDocument();
    expect(selector()).toHaveAttribute("aria-expanded", "false");

    await openDialog();
    expect(screen.queryByRole("form", { name: "New idea" })).toBeNull();
    expect(field()).toHaveValue("");
  });
});
