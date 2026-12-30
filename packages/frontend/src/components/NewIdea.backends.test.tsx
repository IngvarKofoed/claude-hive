import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joinImages, type BoardResponse, type CardSummary, type ProjectSummary } from "@hive/shared";
import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { BackendScope } from "./backendScope";
import { imageId, paste, picture, stubImages } from "./imageTestUtils";
import { NewIdea } from "./NewIdea";
import { NewIdeaProvider, useNewIdea } from "./newIdeaContext";
import { LAST_IDEA_PROJECT_KEY } from "./lastIdeaProject";
import { PROJECT_FILTER_KEY, ProjectFilterProvider } from "./projectFilterContext";

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(api, "waitOptions").mockResolvedValue({ options: [] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const project = (id: string, name: string) => ({ id, name, path: `/r/${id}`, color: "blue" }) as unknown as ProjectSummary;
const boardOf = (...projects: ProjectSummary[]): BoardResponse => ({ projects, cards: [], chats: [] });

/** `inside`: the scope the form sits in, as the header does on another machine's card, chat or Ideas page. */
function setup(inside?: typeof STUDIO) {
  const fx = installBackends([MAC, STUDIO]);
  vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
  fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe")));
  fx.api(STUDIO).waitOptions.mockResolvedValue({ options: [] });
  const form = (
    <NewIdeaProvider>
      <NewIdea />
    </NewIdeaProvider>
  );
  render(inside ? <BackendScope backend={inside}>{form}</BackendScope> : form);
  return fx;
}

async function openForm() {
  await userEvent.click(screen.getByRole("button", { name: "New idea" }));
  return screen.findByLabelText("Project");
}

describe("New idea with two backends", () => {
  it("groups the project list by machine, the page's own first", async () => {
    setup();
    const select = await openForm();
    await waitFor(() => expect(within(select).getAllByRole("option").map((o) => o.textContent)).toContain("lathe"));
    const groups = Array.from(select.querySelectorAll("optgroup")).map((g) => [
      g.label,
      Array.from(g.querySelectorAll("option")).map((o) => o.textContent),
    ]);
    expect(groups).toEqual([
      ["mac", ["flux"]],
      ["studio", ["lathe"]],
    ]);
  });

  it("reads and adds to each project's own backend from inside another machine's scope", async () => {
    setup(STUDIO);
    const ownAdd = vi.spyOn(api, "newCard").mockResolvedValue({ id: "c1", lane: "ideas" } as CardSummary);
    const select = await openForm();
    await waitFor(() => expect(within(select).getAllByRole("option").map((o) => o.textContent)).toContain("lathe"));
    const groups = Array.from(select.querySelectorAll("optgroup")).map((g) => [
      g.label,
      Array.from(g.querySelectorAll("option")).map((o) => o.textContent),
    ]);
    expect(groups).toEqual([
      ["mac", ["flux"]],
      ["studio", ["lathe"]],
    ]);
    await userEvent.selectOptions(select, "flux");
    await waitFor(() => expect(vi.mocked(api.waitOptions).mock.calls.map((c) => c[0])).toContain("m1"));
    await userEvent.type(screen.getByLabelText("Title"), "Brighter");
    await userEvent.type(screen.getByLabelText("Idea"), "The flux screen is dim.");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(ownAdd).toHaveBeenCalledTimes(1));
    expect(ownAdd).toHaveBeenCalledWith({ projectId: "m1", title: "Brighter", text: "The flux screen is dim." });
  });

  it("adds to the chosen project's backend", async () => {
    const fx = setup();
    const ownAdd = vi.spyOn(api, "newCard").mockResolvedValue({ id: "c1", lane: "ideas" } as CardSummary);
    const studioAdd = fx.api(STUDIO).newCard.mockResolvedValue({ id: "c2", lane: "ideas" } as CardSummary);
    const select = await openForm();
    await waitFor(() => expect(within(select).getAllByRole("option").map((o) => o.textContent)).toContain("lathe"));
    await userEvent.selectOptions(select, "lathe");
    await userEvent.type(screen.getByLabelText("Title"), "Spin faster");
    await userEvent.type(screen.getByLabelText("Idea"), "The lathe spins slowly.");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(studioAdd).toHaveBeenCalledTimes(1));
    expect(studioAdd).toHaveBeenCalledWith({ projectId: "s1", title: "Spin faster", text: "The lathe spins slowly." });
    expect(ownAdd).not.toHaveBeenCalled();
  });

  describe("while another machine is still reading", () => {
    /** A promise the test settles itself, for a machine that answers late or not at all. */
    function later<T>() {
      let resolve!: (value: T) => void;
      let reject!: (err: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    /** What an Ideas page's Add an idea does: opens New idea with its project chosen. */
    function Opener({ projectId }: { projectId: string }) {
      const { openNewIdea } = useNewIdea();
      return <button onClick={() => openNewIdea({ projectId, title: "Bigger font" })}>From the Ideas page</button>;
    }

    /** The page's own machine answers at once with one project; studio, with two, answers when the test says. */
    function slowStudio(preset?: string) {
      const fx = installBackends([MAC, STUDIO]);
      vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
      const studio = later<BoardResponse>();
      fx.api(STUDIO).board.mockReturnValue(studio.promise);
      fx.api(STUDIO).waitOptions.mockResolvedValue({ options: [] });
      render(
        <NewIdeaProvider>
          <NewIdea />
          {preset ? <Opener projectId={preset} /> : null}
        </NewIdeaProvider>,
      );
      const answer = () => act(async () => studio.resolve(boardOf(project("s1", "lathe"), project("s2", "drill"))));
      const fail = () => act(async () => studio.reject(new Error("Can't reach studio.")));
      return { fx, answer, fail };
    }

    it("keeps an Ideas page's project on the slower machine, and adds the idea there", async () => {
      const { fx, answer } = slowStudio("s1");
      const ownAdd = vi.spyOn(api, "newCard").mockResolvedValue({ id: "c1", lane: "ideas" } as CardSummary);
      const studioAdd = fx.api(STUDIO).newCard.mockResolvedValue({ id: "c2", lane: "ideas" } as CardSummary);
      await userEvent.click(screen.getByRole("button", { name: "From the Ideas page" }));
      const select = await screen.findByLabelText("Project");
      await userEvent.type(screen.getByLabelText("Idea"), "The lathe's labels are small.");
      // Not yet chosen where it shows, and Add waits: the machine that holds it hasn't answered.
      expect(select).toHaveDisplayValue("Choose a project");
      expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
      await answer();
      expect(select).toHaveValue("s1");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      await waitFor(() => expect(studioAdd).toHaveBeenCalledTimes(1));
      expect(studioAdd).toHaveBeenCalledWith({
        projectId: "s1",
        title: "Bigger font",
        text: "The lathe's labels are small.",
      });
      expect(ownAdd).not.toHaveBeenCalled();
    });

    it("chooses no project until every machine has answered", async () => {
      const { answer } = slowStudio();
      const select = await openForm();
      await answer();
      expect(within(select).getAllByRole("option").map((o) => o.textContent)).toContain("lathe");
      expect(select).toHaveValue("");
      expect(select).toHaveDisplayValue("Choose a project");
    });

    it("leaves the cursor in the title when the slower machine's projects arrive", async () => {
      const { answer } = slowStudio();
      await openForm();
      const title = screen.getByLabelText("Title");
      await userEvent.click(title);
      await userEvent.type(title, "Bigger");
      await answer();
      expect(title).toHaveFocus();
    });

    it("chooses the only project once the other machine can't be reached", async () => {
      const { fail } = slowStudio();
      const select = await openForm();
      await fail();
      expect(select).toHaveValue("m1");
    });

    it("never swaps an Ideas page's project for another when its machine doesn't answer", async () => {
      const { fail } = slowStudio("s1");
      await userEvent.click(screen.getByRole("button", { name: "From the Ideas page" }));
      const select = await screen.findByLabelText("Project");
      await fail();
      expect(select).not.toHaveValue("m1");
      expect(select).toHaveDisplayValue("Choose a project");
      await userEvent.type(screen.getByLabelText("Idea"), "The lathe's labels are small.");
      expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    });

    it("drops an earlier choice the filter hides since, without waiting for the slower machine", async () => {
      localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["m1"]));
      const fx = installBackends([MAC, STUDIO]);
      vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux"), project("m2", "gold")));
      fx.api(STUDIO).board.mockReturnValue(later<BoardResponse>().promise);
      render(
        <ProjectFilterProvider>
          <NewIdeaProvider>
            <NewIdea />
            <Opener projectId="m1" />
          </NewIdeaProvider>
        </ProjectFilterProvider>,
      );
      // An Ideas page chooses the hidden project; closing the form drops what that page passed in.
      await userEvent.click(screen.getByRole("button", { name: "From the Ideas page" }));
      await waitFor(() => expect(screen.getByLabelText("Project")).toHaveValue("m1"));
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      const select = await openForm();
      await waitFor(() => expect(select).toHaveValue(""));
      await userEvent.type(screen.getByLabelText("Idea"), "Bigger labels.");
      expect(screen.getByLabelText("Title")).toHaveValue("Bigger font");
      expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
      // Nothing is read for it either: Waits for waits for a project to be chosen.
      expect(screen.getByLabelText("Waits for")).toBeDisabled();
      expect(screen.getByText("Choose a project first.")).toBeInTheDocument();
    });
  });

  it("uploads the tray's images again to the machine a new project choice names", async () => {
    const fx = setup();
    const ownUpload = stubImages().upload;
    const studioUpload = fx.api(STUDIO).uploadImage.mockResolvedValue({ id: imageId(77) });
    const studioAdd = fx.api(STUDIO).newCard.mockResolvedValue({ id: "c2", lane: "ideas" } as CardSummary);
    const select = await openForm();
    await waitFor(() => expect(within(select).getAllByRole("option").map((o) => o.textContent)).toContain("lathe"));
    await userEvent.selectOptions(select, "flux");
    await userEvent.type(screen.getByLabelText("Title"), "A sketch");
    paste(screen.getByLabelText("Idea"), [picture()]);
    await waitFor(() => expect(ownUpload).toHaveBeenCalledTimes(1));
    const bytes = ownUpload.mock.calls[0]![0];
    expect(studioUpload).not.toHaveBeenCalled();
    await userEvent.selectOptions(select, "lathe");
    await waitFor(() => expect(studioUpload).toHaveBeenCalledWith(bytes, undefined, undefined));
    const add = screen.getByRole("button", { name: "Add" });
    await waitFor(() => expect(add).toBeEnabled());
    await userEvent.click(add);
    await waitFor(() => expect(studioAdd).toHaveBeenCalledTimes(1));
    expect(studioAdd).toHaveBeenCalledWith({ projectId: "s1", title: "A sketch", text: joinImages("", [imageId(77)]) });
  });
});

// docs/specs/2026-12-22-new-idea-opens-on-the-last-project-used.md
describe("New idea's remembered project with two backends", () => {
  function later<T>() {
    let resolve!: (value: T) => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }
  const remember = (backend: string, projectId: string) =>
    localStorage.setItem(LAST_IDEA_PROJECT_KEY, JSON.stringify({ backend, projectId }));
  const stored = () => JSON.parse(localStorage.getItem(LAST_IDEA_PROJECT_KEY) ?? "null");
  const inForm = () => !!screen.queryByRole("form", { name: "New idea" })?.contains(document.activeElement);

  /** Both machines answer when the test says: the page's own with flux, studio with lathe and drill. */
  function deferred() {
    const fx = installBackends([MAC, STUDIO]);
    const mac = later<BoardResponse>();
    const studio = later<BoardResponse>();
    vi.spyOn(api, "board").mockReturnValue(mac.promise);
    fx.api(STUDIO).board.mockReturnValue(studio.promise);
    fx.api(STUDIO).waitOptions.mockResolvedValue({ options: [] });
    render(
      <NewIdeaProvider>
        <NewIdea />
      </NewIdeaProvider>,
    );
    return {
      fx,
      macAnswers: () => act(async () => mac.resolve(boardOf(project("m1", "flux"), project("s1", "twin")))),
      studioAnswers: () => act(async () => studio.resolve(boardOf(project("s1", "lathe"), project("s2", "drill")))),
      studioFails: () => act(async () => studio.reject(new Error("Can't reach studio."))),
    };
  }

  async function openNow() {
    await userEvent.click(screen.getByRole("button", { name: "New idea" }));
  }

  it("places no cursor until the remembered machine answers, then chooses its project with the cursor in Title", async () => {
    remember(STUDIO.base, "s2");
    const { macAnswers, studioAnswers } = deferred();
    await openNow();
    await macAnswers();
    const select = screen.getByLabelText("Project");
    expect(select).toHaveValue("");
    expect(inForm()).toBe(false);
    await studioAnswers();
    expect(select).toHaveValue("s2");
    expect(screen.getByLabelText("Title")).toHaveFocus();
  });

  it("chooses the remembered project as soon as its machine answers, without waiting for the others", async () => {
    remember(STUDIO.base, "s2");
    const { studioAnswers } = deferred();
    await openNow();
    await studioAnswers();
    expect(screen.getByLabelText("Project")).toHaveValue("s2");
    expect(screen.getByLabelText("Title")).toHaveFocus();
  });

  it("falls back to the usual rule when the remembered machine fails, and never adds to another machine's project", async () => {
    remember(STUDIO.base, "s1");
    const { fx, macAnswers, studioFails } = deferred();
    const ownAdd = vi.spyOn(api, "newCard");
    await openNow();
    await macAnswers();
    await studioFails();
    const select = screen.getByLabelText("Project");
    // The page's own machine has a project with the same id: it's never taken for the remembered one.
    expect(select).toHaveValue("");
    expect(select).toHaveFocus();
    await userEvent.type(screen.getByLabelText("Title"), "Spin");
    await userEvent.type(screen.getByLabelText("Idea"), "Faster");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(ownAdd).not.toHaveBeenCalled();
    expect(fx.api(STUDIO).newCard).not.toHaveBeenCalled();
  });

  it("takes a project only from the machine it was remembered with", async () => {
    remember(MAC.base, "s2");
    const { macAnswers, studioAnswers } = deferred();
    await openNow();
    await macAnswers();
    await studioAnswers();
    const select = screen.getByLabelText("Project");
    expect(select).toHaveValue("");
    expect(select).toHaveFocus();
  });

  it("ignores a remembered machine no longer in the page's list", async () => {
    remember("https://gone:4317/api", "s2");
    const { macAnswers, studioAnswers } = deferred();
    await openNow();
    await macAnswers();
    // Nothing waits for the gone machine: today's rule, which waits for studio.
    expect(screen.getByLabelText("Project")).toHaveValue("");
    await studioAnswers();
    expect(screen.getByLabelText("Project")).toHaveValue("");
    expect(screen.getByLabelText("Project")).toHaveFocus();
  });

  it("remembers an add on another machine with that machine's base", async () => {
    const fx = setup();
    fx.api(STUDIO).newCard.mockResolvedValue({ id: "c2", lane: "ideas", projectId: "s1" } as CardSummary);
    const select = await openForm();
    await waitFor(() => expect(within(select).getAllByRole("option").map((o) => o.textContent)).toContain("lathe"));
    await userEvent.selectOptions(select, "lathe");
    await userEvent.type(screen.getByLabelText("Title"), "Spin faster");
    await userEvent.type(screen.getByLabelText("Idea"), "The lathe spins slowly.");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(stored()).toEqual({ backend: STUDIO.base, projectId: "s1" }));
  });
});
