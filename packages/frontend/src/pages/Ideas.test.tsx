import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardSummary, HiveEvent, ProjectIdea, ProjectIdeas, ProjectSummary, BinEntry } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
const openListeners = new Set<() => void>();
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
    useStreamOpen: (handler: () => void) => {
      const ref = useRef(handler);
      ref.current = handler;
      useEffect(() => {
        const listener = () => ref.current();
        openListeners.add(listener);
        return () => {
          openListeners.delete(listener);
        };
      }, []);
    },
    subscribe: () => () => {},
    onStreamOpen: () => () => {},
  };
});

import { api } from "../api/client";
import { NewIdeaProvider } from "../components/newIdeaContext";
import { PROJECT_FILTER_KEY, ProjectFilterProvider } from "../components/projectFilterContext";
import { clockTime } from "../components/usageTime";
import { Ideas } from "./Ideas";

const binEntry: BinEntry = {
  card: { id: "c1", projectId: "p1", title: "Seed price history", lane: "build", branch: "hive/seed-c1" },
  binnedAt: "2026-12-14T14:58:00Z",
  goesAt: "2026-12-14T15:58:00Z",
  stopped: [],
  ideas: [],
};

const emit = (event: HiveEvent) => act(async () => listeners.forEach((l) => l(event)));

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
  openListeners.clear();
  vi.spyOn(api, "forYou").mockResolvedValue({ items: [] });
  vi.spyOn(api, "usage").mockRejectedValue(new Error("no usage"));
  vi.spyOn(api, "settings").mockRejectedValue(new Error("no settings"));
  vi.spyOn(api, "waitOptions").mockResolvedValue({ options: [] });
});
afterEach(() => vi.restoreAllMocks());

const project = (id = "p1", name = "flux") =>
  ({ id, name, path: `/r/${id}`, trustWarning: false, color: "blue", notify: true, notifyPhone: true, icon: null }) as ProjectSummary;
const card = (id: string, title: string, extra: Partial<CardSummary> = {}) =>
  ({ id, projectId: "p1", title, lane: "ideas", state: "needs-you", moveError: null, waitsFor: null, ...extra }) as CardSummary;
const idea = (id: string, title: string, extra: Partial<ProjectIdea> = {}): ProjectIdea => ({
  card: card(id, title),
  text: `Text of ${title}`,
  fromChat: null,
  ...extra,
});
const result = (...ideas: ProjectIdea[]): ProjectIdeas => ({ project: project(), ideas });

function renderPage(path = "/projects/p1/ideas") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ProjectFilterProvider>
        <NewIdeaProvider>
          <Routes>
            <Route path="/projects/:projectId/ideas" element={<Ideas />} />
            <Route path="/cards/:id" element={<p>The card page</p>} />
          </Routes>
        </NewIdeaProvider>
      </ProjectFilterProvider>
    </MemoryRouter>,
  );
}

describe("Ideas, project mark", () => {
  const printer = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] } as ProjectSummary["icon"];

  it("draws the project's icon before its name, and the dot when it has none", async () => {
    vi.spyOn(api, "projectIdeas").mockResolvedValue({ project: { ...project(), icon: printer }, ideas: [] });
    const { unmount } = renderPage();
    const line = (await screen.findByText("flux")).closest("p")!;
    expect(line.querySelector("svg")).not.toBeNull();
    unmount();
    vi.spyOn(api, "projectIdeas").mockResolvedValue(result());
    renderPage();
    const plain = (await screen.findByText("flux")).closest("p")!;
    expect(plain.querySelector("svg")).toBeNull();
    expect(plain.querySelector("[data-project-color]")).not.toBeNull();
  });
});

describe("Ideas", () => {
  it("loads the route's project and shows its head with the count", async () => {
    const load = vi.spyOn(api, "projectIdeas").mockResolvedValue(result(idea("c1", "One"), idea("c2", "Two")));
    renderPage();
    expect(await screen.findByText("flux")).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith("p1");
    const heading = screen.getByRole("heading", { level: 1, name: /Ideas/ });
    expect(within(heading.parentElement!).getByText("2")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("leaves the count out, and says there are no ideas, at 0", async () => {
    vi.spyOn(api, "projectIdeas").mockResolvedValue(result());
    renderPage();
    expect(await screen.findByText("No ideas yet.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Ideas");
    expect(screen.getByRole("heading", { level: 1 }).parentElement!.textContent).toBe("Ideas");
  });

  it("shows only the head's frame before the first load", () => {
    vi.spyOn(api, "projectIdeas").mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Ideas" })).toBeInTheDocument();
    expect(screen.queryByText("flux")).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByText("No ideas yet.")).not.toBeInTheDocument();
  });

  it("shows a failed load's message in place of the list", async () => {
    vi.spyOn(api, "projectIdeas").mockRejectedValue(new Error("No such project."));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("No such project.");
    expect(screen.queryByText("No ideas yet.")).not.toBeInTheDocument();
  });

  it("after Start stays on the page, drops the idea and says where it went; the next Start replaces the line", async () => {
    const first = result(idea("c1", "One"), idea("c2", "Two"));
    const load = vi.spyOn(api, "projectIdeas").mockResolvedValue(first);
    vi.spyOn(api, "moveCard").mockImplementation(async (id) => card(id, id === "c1" ? "One" : "Two", { lane: "refine" }));
    renderPage();
    await screen.findByText("Text of One");
    load.mockResolvedValue(result(idea("c2", "Two")));
    await userEvent.click(within(screen.getAllByRole("listitem")[0]!).getByRole("button", { name: "Start" }));
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("“One” is in Refine now. Open the card");
    expect(within(status).getByRole("link", { name: "Open the card" })).toHaveAttribute("href", "/cards/c1");
    expect(screen.queryByText("Text of One")).not.toBeInTheDocument();
    load.mockResolvedValue(result());
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("No ideas yet.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("“Two” is in Refine now.");
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("has one idea open for Edit or Delete at a time", async () => {
    vi.spyOn(api, "projectIdeas").mockResolvedValue(result(idea("c1", "One"), idea("c2", "Two")));
    renderPage();
    await screen.findByText("Text of One");
    const items = () => screen.getAllByRole("listitem");
    await userEvent.click(within(items()[0]!).getByRole("button", { name: "Edit" }));
    expect(screen.getAllByLabelText("Idea")).toHaveLength(1);
    await userEvent.click(within(items()[1]!).getByRole("button", { name: "Delete" }));
    expect(screen.queryByLabelText("Idea")).not.toBeInTheDocument();
    expect(screen.getByText("Delete this idea? It goes to the bin for an hour, where you can restore it.")).toBeInTheDocument();
    await userEvent.click(within(items()[0]!).getByRole("button", { name: "Edit" }));
    expect(screen.queryByText("Delete this idea? It goes to the bin for an hour, where you can restore it.")).not.toBeInTheDocument();
    expect(screen.getAllByLabelText("Idea")).toHaveLength(1);
  });

  it("keeps text typed in an open editor across a refetch", async () => {
    const load = vi.spyOn(api, "projectIdeas").mockResolvedValue(result(idea("c1", "One")));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    await userEvent.type(screen.getByLabelText("Idea"), " more");
    load.mockResolvedValue(result(idea("c1", "One"), idea("c2", "Two")));
    await emit({ type: "card.updated", card: card("c2", "Two") });
    await screen.findByText("Text of Two");
    expect(screen.getByLabelText("Idea")).toHaveValue("Text of One more");
  });

  it("drops a deleted idea at once", async () => {
    const load = vi.spyOn(api, "projectIdeas").mockResolvedValue(result(idea("c1", "One")));
    vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: binEntry });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    load.mockReturnValue(new Promise(() => {}));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("No ideas yet.")).toBeInTheDocument();
  });

  describe("the Undo line", () => {
    const ideaEntry: BinEntry = { ...binEntry, card: { ...binEntry.card, id: "c1", title: "One", lane: "ideas", branch: null } };

    async function deleteOne() {
      vi.spyOn(api, "projectIdeas").mockResolvedValue(result(idea("c1", "One")));
      renderPage();
      await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      return await screen.findByRole("status");
    }

    it("reads the idea is in the bin, with Undo, Open the bin and ×", async () => {
      vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: ideaEntry });
      const line = await deleteOne();
      expect(line).toHaveTextContent(`“One” is in the bin until ${clockTime(ideaEntry.goesAt)}.`);
      expect(within(line).getByRole("button", { name: "Undo" })).toBeInTheDocument();
      expect(within(line).getByRole("link", { name: "Open the bin" })).toHaveAttribute("href", "/bin");
      await userEvent.click(within(line).getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("restores on Undo and closes, and shows a refusal inside the line", async () => {
      vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: ideaEntry });
      const restore = vi.spyOn(api, "restoreFromBin").mockRejectedValueOnce(new Error("Restore “B” first: this idea waits for it."));
      const line = await deleteOne();
      await userEvent.click(within(line).getByRole("button", { name: "Undo" }));
      expect(await within(line).findByRole("alert")).toHaveTextContent("Restore “B” first: this idea waits for it.");
      restore.mockResolvedValue({ restored: [] });
      await userEvent.click(within(line).getByRole("button", { name: "Undo" }));
      expect(restore).toHaveBeenLastCalledWith("c1");
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("closes on bin.updated once the bin no longer lists the idea", async () => {
      vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: ideaEntry });
      vi.spyOn(api, "bin").mockResolvedValue([]);
      await deleteOne();
      await emit({ type: "bin.updated", count: 0 });
      await vi.waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    });
  });

  describe("ideas that wait for another card", () => {
    const link = (id: string, title: string, lane: CardSummary["lane"]) => ({ id, title, lane });

    it("shows what each waits for, greys Start with the reason, and badges the one that is ready", async () => {
      vi.spyOn(api, "projectIdeas").mockResolvedValue(
        result(
          idea("c1", "One"),
          { ...idea("c2", "Two"), card: card("c2", "Two", { waitsFor: link("c1", "One", "ideas") }) },
          { ...idea("c3", "Three"), card: card("c3", "Three", { waitsFor: link("x", "Phase 1", "done") }) },
        ),
      );
      renderPage();
      await screen.findByText("Text of One");
      const [, two, three] = screen.getAllByRole("listitem");
      expect(within(two!).getByText(/^Waits for/)).toBeInTheDocument();
      expect(within(two!).getByRole("button", { name: "Start" })).toBeDisabled();
      expect(within(two!).getByText("Start waits until “One” is on main.")).toBeInTheDocument();
      expect(within(three!).getByText(/✓/)).toHaveTextContent("✓ Phase 1 is on main");
      expect(within(three!).getByText("● needs you")).toBeInTheDocument();
      expect(within(three!).getByRole("button", { name: "Start" })).toBeEnabled();
    });

    it("names the chain from the page's own ideas in Delete's question and sends its ids", async () => {
      vi.spyOn(api, "projectIdeas").mockResolvedValue(
        result(
          idea("c1", "One"),
          { ...idea("c2", "Two"), card: card("c2", "Two", { waitsFor: link("c1", "One", "ideas") }) },
          { ...idea("c3", "Three"), card: card("c3", "Three", { waitsFor: link("c2", "Two", "ideas") }) },
        ),
      );
      const del = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: binEntry });
      renderPage();
      await screen.findByText("Text of One");
      await userEvent.click(within(screen.getAllByRole("listitem")[0]!).getByRole("button", { name: "Delete" }));
      expect(screen.getByText(/These 2 ideas wait for it, and go to the bin with it:/)).toBeInTheDocument();
      expect(screen.getByText("Three (waits for Two)")).toBeInTheDocument();
      await userEvent.click(within(screen.getAllByRole("listitem")[0]!).getByRole("button", { name: "Delete" }));
      expect(del).toHaveBeenCalledWith("c1", ["c2", "c3"]);
    });

    it("Edit saves a picked card", async () => {
      vi.mocked(api.waitOptions).mockResolvedValue({ options: [{ id: "w9", title: "Phase 1", lane: "build", loop: false }] });
      vi.spyOn(api, "projectIdeas").mockResolvedValue(result(idea("c1", "One")));
      const update = vi.spyOn(api, "updateIdea").mockResolvedValue(card("c1", "One"));
      renderPage();
      await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
      await screen.findByRole("option", { name: "Phase 1" });
      await userEvent.selectOptions(screen.getByLabelText("Waits for"), "w9");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(update).toHaveBeenCalledWith("c1", { title: "One", text: "Text of One", waitsFor: "w9" });
    });
  });

  describe("Add an idea", () => {
    function withHeader() {
      return render(
        <MemoryRouter initialEntries={["/projects/p1/ideas"]}>
          <ProjectFilterProvider>
            <NewIdeaProvider>
              <Routes>
                <Route path="/projects/:projectId/ideas" element={<Ideas />} />
              </Routes>
            </NewIdeaProvider>
          </ProjectFilterProvider>
        </MemoryRouter>,
      );
    }

    it("opens New idea with this project chosen and the title filled", async () => {
      vi.spyOn(api, "projectIdeas").mockResolvedValue(result());
      vi.spyOn(api, "board").mockResolvedValue({ projects: [project(), project("p2", "hive")], cards: [], chats: [] });
      withHeader();
      await userEvent.type(await screen.findByLabelText("Add an idea to flux"), "Bigger font{Enter}");
      expect(await screen.findByLabelText("Project")).toHaveValue("p1");
      expect(screen.getByLabelText("Title")).toHaveValue("Bigger font");
    });

    it("does the same for a project the Projects filter hides", async () => {
      vi.spyOn(api, "projectIdeas").mockResolvedValue(result());
      vi.spyOn(api, "board").mockResolvedValue({ projects: [project(), project("p2", "hive")], cards: [], chats: [] });
      // The filter keeps only p2 shown, so p1 is hidden.
      localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p1"]));
      withHeader();
      await userEvent.type(await screen.findByLabelText("Add an idea to flux"), "Bigger font{Enter}");
      const select = await screen.findByLabelText("Project");
      expect(select).toHaveValue("p1");
      expect(screen.getByLabelText("Title")).toHaveValue("Bigger font");
    });
  });

  describe("live", () => {
    it("refetches on a card of this project in Ideas or already listed, not on another project's", async () => {
      const load = vi.spyOn(api, "projectIdeas").mockResolvedValue(result(idea("c1", "One")));
      renderPage();
      await screen.findByText("Text of One");
      expect(load).toHaveBeenCalledTimes(1);
      await emit({ type: "card.updated", card: card("x", "Other", { projectId: "p2" }) });
      await emit({ type: "card.updated", card: card("y", "Working", { lane: "build" }) });
      expect(load).toHaveBeenCalledTimes(1);
      await emit({ type: "card.updated", card: card("n", "New") });
      expect(load).toHaveBeenCalledTimes(2);
      await emit({ type: "card.updated", card: card("c1", "One", { lane: "refine" }) });
      expect(load).toHaveBeenCalledTimes(3);
    });

    it("refetches on this project's updated and deleted events only", async () => {
      const load = vi.spyOn(api, "projectIdeas").mockResolvedValue(result());
      renderPage();
      await screen.findByText("No ideas yet.");
      await emit({ type: "project.updated", project: project("p2", "hive") });
      await emit({ type: "project.deleted", projectId: "p2" });
      expect(load).toHaveBeenCalledTimes(1);
      await emit({ type: "project.updated", project: project() });
      expect(load).toHaveBeenCalledTimes(2);
      await emit({ type: "project.deleted", projectId: "p1" });
      expect(load).toHaveBeenCalledTimes(3);
    });

    it("refetches when a linked chat is deleted, and when the stream reopens", async () => {
      const load = vi
        .spyOn(api, "projectIdeas")
        .mockResolvedValue(result(idea("c1", "One", { fromChat: { id: "ch1", title: "Fonts" } })));
      renderPage();
      await screen.findByText("Text of One");
      await emit({ type: "projectChat.deleted", chatId: "other" });
      expect(load).toHaveBeenCalledTimes(1);
      await emit({ type: "projectChat.deleted", chatId: "ch1" });
      expect(load).toHaveBeenCalledTimes(2);
      await act(async () => openListeners.forEach((l) => l()));
      expect(load).toHaveBeenCalledTimes(3);
    });

    it("drops a deleted card from the list at once", async () => {
      const load = vi.spyOn(api, "projectIdeas").mockResolvedValue(result(idea("c1", "One")));
      renderPage();
      await screen.findByText("Text of One");
      load.mockReturnValue(new Promise(() => {}));
      await emit({ type: "card.deleted", cardId: "c1" });
      expect(screen.queryByText("Text of One")).not.toBeInTheDocument();
    });

    it("ignores a load that a newer one overtook", async () => {
      const resolvers: ((r: ProjectIdeas) => void)[] = [];
      vi.spyOn(api, "projectIdeas").mockImplementation(() => new Promise((resolve) => resolvers.push(resolve)));
      renderPage();
      await act(async () => openListeners.forEach((l) => l()));
      expect(resolvers).toHaveLength(2);
      await act(async () => resolvers[1]!(result(idea("c2", "Newer"))));
      await act(async () => resolvers[0]!(result(idea("c1", "Older"))));
      expect(screen.getByText("Text of Newer")).toBeInTheDocument();
      expect(screen.queryByText("Text of Older")).not.toBeInTheDocument();
    });
  });
});
