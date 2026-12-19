import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joinImages, type BoardResponse, type CardSummary, type ProjectSummary } from "@hive/shared";
import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { BackendScope } from "./backendScope";
import { imageId, paste, picture, stubImages } from "./imageTestUtils";
import { NewIdea } from "./NewIdea";
import { NewIdeaProvider } from "./newIdeaContext";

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
    await waitFor(() => expect(studioUpload).toHaveBeenCalledWith(bytes));
    const add = screen.getByRole("button", { name: "Add" });
    await waitFor(() => expect(add).toBeEnabled());
    await userEvent.click(add);
    await waitFor(() => expect(studioAdd).toHaveBeenCalledTimes(1));
    expect(studioAdd).toHaveBeenCalledWith({ projectId: "s1", title: "A sketch", text: joinImages("", [imageId(77)]) });
  });
});
