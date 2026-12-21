import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROJECT_COLORS, type HiveEvent, type ProjectRemoval, type ProjectSummary } from "@hive/shared";

vi.mock("../components/Header", () => ({ Header: () => null }));

const listeners = new Set<(event: HiveEvent) => void>();
const openers = new Set<() => void>();
// One live handler per component: Projects and each project's Rulebook register their own.
vi.mock("../api/events", async () => {
  const { useRef } = await import("react");
  return {
    subscribe: (listener: (event: HiveEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onStreamOpen: (listener: () => void) => {
      openers.add(listener);
      return () => openers.delete(listener);
    },
    useHiveEvents: (handler: (event: HiveEvent) => void) => {
      const ref = useRef(handler);
      if (ref.current !== handler) {
        listeners.delete(ref.current);
        ref.current = handler;
      }
      listeners.add(handler);
    },
    useStreamOpen: (handler: () => void) => {
      const ref = useRef(handler);
      if (ref.current !== handler) {
        openers.delete(ref.current);
        ref.current = handler;
      }
      openers.add(handler);
    },
  };
});

import { api } from "../api/client";
import { resetIconCatalog } from "../components/iconCatalog";
import { AddProjectProvider, useAddProject } from "../components/addProjectContext";
import { NewIdeaProvider } from "../components/newIdeaContext";
import { Projects, removalText } from "./Projects";

const flux: ProjectSummary = { id: "p1", name: "flux", path: "~/work/flux", trustWarning: false, notifyOff: [], icon: null, color: "blue" };
const hive: ProjectSummary = { id: "p2", name: "hive", path: "~/work/hive", trustWarning: true, notifyOff: [], icon: null, color: "green" };

function emit(event: HiveEvent) {
  act(() => {
    for (const listener of listeners) listener(event);
  });
}

async function show(projects: ProjectSummary[] = [flux, hive]) {
  vi.spyOn(api, "rulebook").mockResolvedValue({ path: "docs/hive/rulebook.md", blob: null, groups: [], unread: 0, changed: null });
  vi.spyOn(api, "roles").mockResolvedValue({ roles: [] });
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects });
  render(
    <MemoryRouter>
      <NewIdeaProvider>
        <AddProjectProvider>
          <Projects />
          <DialogProbe />
        </AddProjectProvider>
      </NewIdeaProvider>
    </MemoryRouter>,
  );
  if (projects.length > 0) await screen.findByRole("region", { name: projects[0]!.name });
}

/** The header is mocked away, so this says whether the Add project dialog is open. */
function DialogProbe() {
  const { open } = useAddProject();
  return <p data-testid="add-project">{open ? "open" : "closed"}</p>;
}

const rulebookSection = () => screen.getAllByRole("region", { name: "Rulebook" });

const panel = (name: string) => screen.getByRole("region", { name });

/** Open the confirm for a project, and wait for the preview's answer. */
async function openConfirm(name: string, removal: ProjectRemoval = { cards: 3, unlanded: 1, chats: 0, chatsWithFiles: 0 }) {
  vi.spyOn(api, "projectRemoval").mockResolvedValue(removal);
  await userEvent.click(within(panel(name)).getByRole("button", { name: "Remove project" }));
  await screen.findByText(new RegExp(`^Remove ${name}\\?`));
}

beforeEach(() => {
  listeners.clear();
  openers.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("Projects page", () => {
  it("loads on open and again when the stream reconnects", async () => {
    await show();
    expect(api.listProjects).toHaveBeenCalledTimes(1);
    await act(async () => {
      for (const open of openers) open();
    });
    expect(api.listProjects).toHaveBeenCalledTimes(2);
  });

  it("shows each project's dot, name, path in mono, and trust warning", async () => {
    await show();
    expect(screen.getByRole("heading", { name: "Projects" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Projects" }).nextElementSibling).toHaveTextContent(
      "Every repo on the board. Add one with Add project… in the header's Projects selector.",
    );
    const p = within(panel("flux"));
    const heading = p.getByRole("heading", { name: "flux" });
    expect(heading.querySelector("[data-project-color]")).toHaveAttribute("data-project-color", "blue");
    expect(p.getByText("~/work/flux")).toBeInTheDocument();
    expect(p.queryByRole("button", { name: "Check again" })).toBeNull();
    expect(within(panel("hive")).getByRole("button", { name: "Check again" })).toBeInTheDocument();
  });

  it("takes a project from the board Check again returns", async () => {
    await show();
    vi.spyOn(api, "checkProject").mockResolvedValue({ projects: [flux, { ...hive, trustWarning: false }], cards: [], chats: [] });
    await userEvent.click(within(panel("hive")).getByRole("button", { name: "Check again" }));
    expect(within(panel("hive")).queryByRole("button", { name: "Check again" })).toBeNull();
  });

  describe("Color", () => {
    it("is a radio group of the 8 colors, labelled by name, with the current one checked", async () => {
      await show();
      const group = within(panel("flux")).getByRole("group", { name: "Color" });
      const radios = within(group).getAllByRole("radio");
      expect(radios.map((r) => (r as HTMLInputElement).labels?.[0]?.textContent)).toEqual(PROJECT_COLORS.map((c) => c.name));
      expect(within(group).getByRole("radio", { name: "Blue" })).toBeChecked();
      expect(within(group).getByRole("radio", { name: "Orange" })).not.toBeChecked();
      expect(within(group).getByTitle("Orange")).toBeInTheDocument();
      expect(within(panel("hive")).getByRole("radio", { name: "Green" })).toBeChecked();
    });

    it("saves a pick at once, and shows the saved color", async () => {
      await show();
      const update = vi.spyOn(api, "updateProject").mockResolvedValue({ ...flux, color: "pink" });
      await userEvent.click(within(panel("flux")).getByRole("radio", { name: "Pink" }));
      expect(update).toHaveBeenCalledWith("p1", "pink");
      expect(within(panel("flux")).getByRole("radio", { name: "Pink" })).toBeChecked();
      expect(
        within(panel("flux")).getByRole("heading", { name: "flux" }).querySelector("[data-project-color]"),
      ).toHaveAttribute("data-project-color", "pink");
    });

    it("shows an error and goes back to the stored color when saving fails", async () => {
      await show();
      vi.spyOn(api, "updateProject").mockRejectedValue(new Error("Pick one of the palette's colors."));
      await userEvent.click(within(panel("flux")).getByRole("radio", { name: "Pink" }));
      expect(await within(panel("flux")).findByRole("alert")).toHaveTextContent("Pick one of the palette's colors.");
      expect(within(panel("flux")).getByRole("radio", { name: "Blue" })).toBeChecked();
      expect(within(panel("flux")).getByRole("radio", { name: "Pink" })).not.toBeChecked();
    });
  });

  it("upserts on project.updated and drops a panel on project.deleted", async () => {
    await show();
    emit({ type: "project.updated", project: { ...flux, color: "teal", name: "flux2" } });
    expect(within(panel("flux2")).getByRole("radio", { name: "Teal" })).toBeChecked();
    emit({ type: "project.deleted", projectId: "p2" });
    expect(screen.queryByRole("region", { name: "hive" })).toBeNull();
    expect(api.listProjects).toHaveBeenCalledTimes(1);
  });

  it("follows projects.reordered without another load", async () => {
    await show();
    const names = () => screen.getAllByRole("region").map((r) => r.getAttribute("aria-label")).filter((n) => n === "flux" || n === "hive");
    expect(names()).toEqual(["flux", "hive"]);
    emit({ type: "projects.reordered", projectIds: ["p2", "p1"] });
    expect(names()).toEqual(["hive", "flux"]);
    expect(api.listProjects).toHaveBeenCalledTimes(1);
  });

  it("says so, with an Add project… link, when there are no projects", async () => {
    await show([]);
    const empty = await screen.findByText(/^No projects yet\./);
    expect(empty).toHaveTextContent("No projects yet. Add one with Add project… in the header's Projects selector.");
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
    expect(screen.getByTestId("add-project")).toHaveTextContent("closed");
    await userEvent.click(within(empty).getByRole("button", { name: "Add project…" }));
    expect(screen.getByTestId("add-project")).toHaveTextContent("open");
  });

  it("opens the Add project dialog from the subtitle's link", async () => {
    await show();
    const subtitle = screen.getByRole("heading", { name: "Projects" }).nextElementSibling as HTMLElement;
    await userEvent.click(within(subtitle).getByRole("button", { name: "Add project…" }));
    expect(screen.getByTestId("add-project")).toHaveTextContent("open");
  });

  describe("Remove project", () => {
    it("says Counting the cards… until the preview arrives, with Remove disabled until then", async () => {
      await show();
      let answer: (r: ProjectRemoval) => void = () => {};
      vi.spyOn(api, "projectRemoval").mockReturnValue(new Promise((r) => (answer = r)));
      const remove = vi.spyOn(api, "removeProject");
      await userEvent.click(within(panel("flux")).getByRole("button", { name: "Remove project" }));
      expect(screen.getByText("Counting the cards…")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
      await userEvent.click(screen.getByRole("button", { name: "Remove" }));
      expect(remove).not.toHaveBeenCalled();
      await act(async () => answer({ cards: 3, unlanded: 1, chats: 0, chatsWithFiles: 0 }));
      expect(screen.queryByText("Counting the cards…")).toBeNull();
      expect(screen.getByText(/^Remove flux\? Its 3 cards/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
    });

    it("words the loss for unlanded work, none, and no cards", async () => {
      await show();
      await openConfirm("flux", { cards: 7, unlanded: 3, chats: 0, chatsWithFiles: 0 });
      expect(
        await screen.findByText(
          "Remove flux? Its 7 cards are deleted with their worktrees, branches and history. 3 of them have work that isn't on main, which is lost. The folder and its main stay as they are.",
        ),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

      await openConfirm("flux", { cards: 2, unlanded: 0, chats: 0, chatsWithFiles: 0 });
      expect(
        await screen.findByText(
          "Remove flux? Its 2 cards are deleted with their worktrees, branches and history. None has work that isn't on main. The folder and its main stay as they are.",
        ),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

      await openConfirm("flux", { cards: 0, unlanded: 0, chats: 0, chatsWithFiles: 0 });
      expect(await screen.findByText("Remove flux? It has no cards. The folder stays as it is.")).toBeInTheDocument();
    });

    it("names the chats that go with the project, with cards and without", async () => {
      await show();
      await openConfirm("flux", { cards: 7, unlanded: 3, chats: 2, chatsWithFiles: 0 });
      expect(
        await screen.findByText(
          "Remove flux? Its 7 cards are deleted with their worktrees, branches and history. 3 of them have work that isn't on main, which is lost. Its 2 chats are deleted too. The folder and its main stay as they are.",
        ),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

      await openConfirm("flux", { cards: 0, unlanded: 0, chats: 1, chatsWithFiles: 0 });
      expect(
        await screen.findByText("Remove flux? It has no cards. Its 1 chat is deleted. The folder stays as it is."),
      ).toBeInTheDocument();
    });

    it("adds the chats that have files", async () => {
      await show();
      await openConfirm("flux", { cards: 0, unlanded: 0, chats: 3, chatsWithFiles: 2 });
      expect(
        await screen.findByText(
          "Remove flux? It has no cards. Its 3 chats are deleted. 2 of its chats have files, deleted with them. The folder stays as it is.",
        ),
      ).toBeInTheDocument();
      expect(removalText("flux", { cards: 1, unlanded: 0, chats: 1, chatsWithFiles: 1 })).toContain(
        "Its 1 chat is deleted too. 1 of its chats has files, deleted with it. The folder and its main stay as they are.",
      );
    });

    it("reads right for one card", () => {
      expect(removalText("flux", { cards: 1, unlanded: 1, chats: 0, chatsWithFiles: 0 })).toBe(
        "Remove flux? Its 1 card is deleted with its worktree, branch and history. It has work that isn't on main, which is lost. The folder and its main stay as they are.",
      );
      expect(removalText("flux", { cards: 1, unlanded: 0, chats: 0, chatsWithFiles: 0 })).toBe(
        "Remove flux? Its 1 card is deleted with its worktree, branch and history. It has no work that isn't on main. The folder and its main stay as they are.",
      );
      expect(removalText("flux", { cards: 4, unlanded: 1, chats: 0, chatsWithFiles: 0 })).toContain("1 of them has work that isn't on main");
      expect(removalText("flux", { cards: 1, unlanded: 0, chats: 1, chatsWithFiles: 0 })).toContain(
        "It has no work that isn't on main. Its 1 chat is deleted too. The folder and its main stay as they are.",
      );
    });

    it("shows why the count failed, and enables Remove once it has", async () => {
      await show();
      let fail: (error: Error) => void = () => {};
      vi.spyOn(api, "projectRemoval").mockReturnValue(new Promise((_, reject) => (fail = reject)));
      await userEvent.click(within(panel("flux")).getByRole("button", { name: "Remove project" }));
      expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
      await act(async () => fail(new Error("git isn't answering.")));
      expect(screen.getByText("Remove flux? Couldn't count its cards: git isn't answering.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
    });

    it("closes on Cancel and on Escape, with nothing removed", async () => {
      await show();
      const remove = vi.spyOn(api, "removeProject");
      await openConfirm("flux");
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
      await openConfirm("flux");
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
      expect(within(panel("flux")).getByRole("button", { name: "Remove project" })).toBeInTheDocument();
      expect(remove).not.toHaveBeenCalled();
    });

    it("says Removing… while it runs, and drops the panel when it is clean", async () => {
      await show();
      let finish: (r: { left: string[] }) => void = () => {};
      const remove = vi.spyOn(api, "removeProject").mockReturnValue(new Promise((r) => (finish = r)));
      await openConfirm("flux");
      await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
      expect(remove).toHaveBeenCalledWith("p1");
      expect(screen.getByRole("button", { name: "Removing…" })).toBeDisabled();
      await act(async () => finish({ left: [] }));
      expect(screen.queryByRole("region", { name: "flux" })).toBeNull();
      expect(screen.queryByText(/was removed/)).toBeNull();
    });

    it("shows a refusal's message in the row", async () => {
      await show();
      vi.spyOn(api, "removeProject").mockRejectedValue(
        new Error("A card of this project is landing on main. Wait for it to finish."),
      );
      await openConfirm("flux");
      await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
      expect(await within(panel("flux")).findByRole("alert")).toHaveTextContent("A card of this project is landing on main.");
      expect(panel("flux")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
    });

    it("puts what was left behind in a note at the top of the page", async () => {
      await show();
      vi.spyOn(api, "removeProject").mockResolvedValue({
        left: ["Seed it: the branch hive/seed-it is checked out elsewhere."],
      });
      await openConfirm("flux");
      await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
      const note = await screen.findByRole("status");
      expect(note).toHaveTextContent("flux was removed. Left behind:");
      expect(within(note).getByText("Seed it: the branch hive/seed-it is checked out elsewhere.")).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "flux" })).toBeNull();
    });
  });
});

describe("Projects page rulebook", () => {
  it("puts each project's Rulebook between Color and Remove project", async () => {
    await show();
    const p = panel("flux");
    const text = p.textContent!;
    expect(rulebookSection()).toHaveLength(2);
    expect(await within(p).findByText(/No rulebook yet/)).toBeTruthy();
    expect(text.indexOf("Color")).toBeLessThan(text.indexOf("Rulebook"));
    expect(p.textContent!.indexOf("Rulebook")).toBeLessThan(p.textContent!.indexOf("Remove project"));
  });
});

describe("Projects page icon", () => {
  beforeEach(() => resetIconCatalog());
  const node: NonNullable<ProjectSummary["icon"]>["node"] = [["circle", { cx: "12", cy: "12", r: "4" }]];
  const sun = { name: "cloud-sun", node };
  const catalog = { version: "1", icons: [{ name: "cloud-sun", node, tags: ["weather"] }, { name: "printer", node, tags: [] }] };

  async function choose(name = "flux") {
    await userEvent.click(within(panel(name)).getByRole("button", { name: "Choose an icon" }));
    return screen.findByRole("textbox", { name: "Search Lucide's icons" });
  }

  it("shows none yet with Choose an icon, and opens the picker", async () => {
    vi.spyOn(api, "projectIcons").mockResolvedValue(catalog);
    await show();
    const p = panel("flux");
    expect(within(p).getByText("None yet: its dot shows.")).toBeInTheDocument();
    expect(within(p).getByRole("button", { name: "No icon. Choose one" })).toBeInTheDocument();
    await choose();
    expect(await screen.findByText("All 2 icons, A to Z")).toBeInTheDocument();
  });

  it("shows a pick at once in the field and the heading, and sends it", async () => {
    vi.spyOn(api, "projectIcons").mockResolvedValue(catalog);
    let finish: (project: ProjectSummary) => void = () => {};
    const save = vi.spyOn(api, "setProjectIcon").mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await show();
    await choose();
    await userEvent.click(await screen.findByRole("button", { name: "cloud sun" }));
    expect(save).toHaveBeenCalledWith("p1", "cloud-sun");
    const p = panel("flux");
    expect(await within(p).findByText("cloud-sun")).toBeInTheDocument();
    expect(within(p).getByRole("button", { name: "Icon: cloud sun. Change it" })).toBeInTheDocument();
    expect(within(p).getByRole("heading", { level: 2 }).querySelector("svg")).not.toBeNull();
    act(() => finish({ ...flux, icon: sun }));
    expect(await within(p).findByText("cloud-sun")).toBeInTheDocument();
  });

  it("puts the stored icon back and shows the server's words when the save is refused", async () => {
    vi.spyOn(api, "projectIcons").mockResolvedValue(catalog);
    vi.spyOn(api, "setProjectIcon").mockRejectedValue(new Error("Not an icon Lucide has."));
    await show();
    await choose();
    await userEvent.click(await screen.findByRole("button", { name: "printer" }));
    expect(await within(panel("flux")).findByRole("alert")).toHaveTextContent("Not an icon Lucide has.");
    expect(within(panel("flux")).getByText("None yet: its dot shows.")).toBeInTheDocument();
  });

  it("Remove icon sends null with no confirm and the dot returns", async () => {
    const withIcon = { ...flux, icon: sun };
    const save = vi.spyOn(api, "setProjectIcon").mockResolvedValue(flux);
    await show([withIcon, hive]);
    const p = panel("flux");
    expect(within(p).getByText("cloud-sun")).toBeInTheDocument();
    await userEvent.click(within(p).getByRole("button", { name: "Remove icon" }));
    expect(save).toHaveBeenCalledWith("p1", null);
    expect(await within(p).findByText("None yet: its dot shows.")).toBeInTheDocument();
    expect(within(p).getByRole("heading", { level: 2 }).querySelector("svg")).toBeNull();
  });
});
