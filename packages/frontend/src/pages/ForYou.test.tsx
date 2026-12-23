import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, CardSummary, ForYouItem, HiveEvent, ProjectSummary } from "@hive/shared";

// Subscribes in an effect, as the real hook does, so a test can send every mounted listener an event.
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
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { AddProjectProvider } from "../components/addProjectContext";
import { ForYouProvider } from "../components/forYou";
import { NewIdeaProvider } from "../components/newIdeaContext";
import { ProjectFilterProvider } from "../components/projectFilterContext";
import { ForYouEntry } from "../components/ForYouEntry";
import { ThemeProvider } from "../components/theme";
import { cameFromForYou } from "../components/fromForYou";
import { PHONE_QUERY } from "../components/phone";
import { mockMedia } from "../test-setup";
import { ForYou } from "./ForYou";

const base = (id: string, kind: ForYouItem["kind"], lane: ForYouItem["card"]["lane"], text: string): ForYouItem => ({
  card: { id, projectId: "p", title: `Title ${id}`, lane, state: "needs-you", moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null },
  projectName: "flux",
  projectColor: "blue",
  projectIcon: null,
  since: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  kind,
  text,
  pending: null,
  actions: [],
  app: null,
  mockup: null,
  whatYouGet: null,
  idea: null,
});

function show() {
  return render(
    <ThemeProvider>
      <MemoryRouter>
        <ForYouProvider>
          <ForYou />
        </ForYouProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

// The In progress column loads the board: an empty one, unless a test says otherwise, so nothing reaches fetch.
beforeEach(() => {
  vi.spyOn(api, "board").mockResolvedValue({ projects: [], cards: [], chats: [] });
});

afterEach(() => vi.restoreAllMocks());

describe("ForYou page", () => {
  it("renders tag, project and title, text and link label per kind", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], 
      items: [
        base("a", "try-it", "tryit", "Test it by hand"),
        base("b", "sign-off", "spec", "Sign the spec off"),
        base("c", "stuck", "build", "It stopped"),
      ],
    });
    show();
    expect(await screen.findByText("Test it by hand")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.queryByText(/holding up a card/)).toBeNull();
    expect(screen.getByText("Spec · sign off")).toBeTruthy();
    expect(screen.getByText("Build · stuck")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Title a" }).parentElement?.textContent).toBe("flux · Title a");
    expect(screen.getAllByText("2 h ago").length).toBe(3);
    // A Try it entry's card link reads Open the card, as a stuck one's does: its app has a link of its own.
    expect(screen.queryByRole("link", { name: "Try it" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open the chat" }).getAttribute("href")).toBe("/cards/b");
    expect(screen.getAllByRole("link", { name: "Open the card" }).map((l) => l.getAttribute("href"))).toEqual([
      "/cards/a", "/cards/c",
    ]);
  });

  it("starts the list with the first entry, and with nothing waiting is empty", async () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [base("a", "stuck", "build", "It stopped")] });
    const { container, unmount } = show();
    const entry = await screen.findByRole("link", { name: "Title a" });
    const list = container.querySelector("main > div:last-child")!;
    expect(list.firstElementChild!.contains(entry)).toBe(true);
    // The phone's `.list:empty` rule (styles/phoneHome.test.ts) hides the list only while it holds no node at all.
    expect(list.matches(":empty")).toBe(false);
    unmount();
    spy.mockResolvedValue({ chats: [], items: [] });
    const second = show();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    await act(async () => {});
    const empty = second.container.querySelector("main > div:last-child")!;
    expect(empty.children).toHaveLength(0);
    expect(empty.textContent).toBe("");
    expect(empty.childNodes).toHaveLength(0);
    expect(empty.matches(":empty")).toBe(true);
    expect(second.container.querySelector("[data-moving]")).not.toBeNull();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("opens the card from an entry's link with the state that says it came from For you", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], 
      items: [
        base("a", "try-it", "tryit", "Test it by hand"),
        base("b", "sign-off", "spec", "Sign the spec off"),
        base("c", "stuck", "build", "It stopped"),
      ],
    });
    function CardProbe() {
      const location = useLocation();
      return (
        <p>
          at {location.pathname} from for you: {String(cameFromForYou(location.state))}
        </p>
      );
    }
    for (const [name, id] of [
      ["Open the card", "a"],
      ["Open the chat", "b"],
      ["Open the card", "c"],
    ] as const) {
      const { unmount } = render(
        <ThemeProvider>
          <MemoryRouter initialEntries={["/"]}>
            <ForYouProvider>
              <Routes>
                <Route path="/" element={<ForYou />} />
                <Route path="/cards/:id" element={<CardProbe />} />
              </Routes>
            </ForYouProvider>
          </MemoryRouter>
        </ThemeProvider>,
      );
      // Two entries' card links read Open the card: the href tells them apart.
      const links = await screen.findAllByRole("link", { name });
      fireEvent.click(links.find((l) => l.getAttribute("href") === `/cards/${id}`)!);
      expect(await screen.findByText(`at /cards/${id} from for you: true`)).toBeTruthy();
      unmount();
    }
  });

  describe("title link", () => {
    function CardProbe() {
      const location = useLocation();
      return (
        <p>
          at {location.pathname} from for you: {String(cameFromForYou(location.state))}
        </p>
      );
    }
    function Where() {
      return <p>now at {useLocation().pathname}</p>;
    }
    function page() {
      return render(
        <ThemeProvider>
          <MemoryRouter initialEntries={["/"]}>
            <ForYouProvider>
              <Where />
              <Routes>
                <Route path="/" element={<ForYou />} />
                <Route path="/cards/:id" element={<CardProbe />} />
              </Routes>
            </ForYouProvider>
          </MemoryRouter>
        </ThemeProvider>,
      );
    }
    const withAction = () => {
      const a = base("a", "stuck", "build", "It stopped");
      a.actions = [{ id: "retry", label: "Retry", primary: true, enabled: true, reason: null }];
      return a;
    };

    it("opens the card, remembering For you, from an entry that has lane actions", async () => {
      vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [withAction()] });
      page();
      fireEvent.click(await screen.findByRole("link", { name: "Title a" }));
      expect(await screen.findByText("at /cards/a from for you: true")).toBeTruthy();
    });

    it("leaves a Cmd-click and a middle click to the browser", async () => {
      vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [withAction()] });
      page();
      const link = await screen.findByRole("link", { name: "Title a" });
      const prevented: boolean[] = [];
      // Bubbles up after React Router has seen the click; then stop jsdom's own navigation.
      const listener = (event: Event) => {
        prevented.push(event.defaultPrevented);
        event.preventDefault();
      };
      window.addEventListener("click", listener);
      try {
        fireEvent.click(link, { metaKey: true });
        fireEvent.click(link, { button: 1 });
      } finally {
        window.removeEventListener("click", listener);
      }
      expect(prevented).toEqual([false, false]);
      expect(screen.getByText("now at /")).toBeTruthy();
    });

    it("opens nothing from the tag, the text line or a question's option", async () => {
      const q = base("q", "question", "build", "Which?");
      q.pending = {
        id: "i1",
        kind: "question",
        questions: [{ question: "Up or down?", header: "Size", multiSelect: false, options: [{ label: "Up", description: "" }] }],
      };
      vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [withAction(), q] });
      page();
      fireEvent.click(await screen.findByText("Build · stuck"));
      fireEvent.click(screen.getByText("It stopped"));
      fireEvent.click(screen.getByRole("button", { name: "Up" }));
      expect(screen.getByText("now at /")).toBeTruthy();
    });
  });

  it("renders PendingCard for a question entry", async () => {
    const q = base("q", "question", "build", "Which font size?");
    q.pending = {
      id: "i1",
      kind: "question",
      questions: [
        { question: "Up or down?", header: "Size", multiSelect: false, options: [{ label: "Up", description: "" }] },
      ],
    };
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [q] });
    show();
    expect(await screen.findByText("Up or down?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
    expect(screen.getByText("Build · question")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the card" })).toBeTruthy();
  });

  it("drops a failed answer's error once the card asks something else", async () => {
    const question = (id: string): ForYouItem => ({
      ...base("q", "question", "build", "?"),
      pending: {
        id,
        kind: "question",
        questions: [{ question: `Q ${id}`, header: "H", multiSelect: false, options: [{ label: "Up", description: "" }] }],
      },
    });
    vi.spyOn(api, "answer").mockRejectedValue(new Error("That has already been answered."));
    const entry = (item: ForYouItem) => (
      <MemoryRouter>
        <ForYouEntry item={item} nowMs={Date.now()} />
      </MemoryRouter>
    );
    const view = render(entry(question("i1")));
    fireEvent.click(screen.getByRole("button", { name: "Up" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("That has already been answered.")).toBeTruthy();

    // The same entry (keyed by card) now carries the card's next question.
    view.rerender(entry(question("i2")));
    expect(screen.getByText("Q i2")).toBeTruthy();
    expect(screen.queryByText("That has already been answered.")).toBeNull();
  });

  it("renders actions before a secondary link, greys a disabled one with its reason, and none on question or Try it", async () => {
    const spec = base("s", "sign-off", "spec", "Sign the spec off");
    spec.actions = [
      { id: "review", label: "Review", primary: true, enabled: true, reason: null },
      { id: "signoff", label: "Sign off", primary: false, enabled: false, reason: "Run the review first" },
    ];
    const q = base("q", "question", "build", "Which?");
    q.pending = {
      id: "i1",
      kind: "question",
      questions: [{ question: "Up or down?", header: "Size", multiSelect: false, options: [{ label: "Up", description: "" }] }],
    };
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [spec, q, base("t", "try-it", "tryit", "Try")] });
    show();
    expect(await screen.findByText("Sign the spec off")).toBeTruthy();
    const review = screen.getByRole("button", { name: "Review" });
    const link = screen.getByRole("link", { name: "Open the chat" });
    expect(review.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.hasAttribute("data-secondary")).toBe(true);
    expect(review.getAttribute("data-variant")).toBe("primary");
    const signoff = screen.getByRole("button", { name: "Sign off" }) as HTMLButtonElement;
    expect(signoff.disabled).toBe(true);
    expect(signoff.title).toBe("Run the review first");
    expect(screen.getByText("Sign off: Run the review first")).toBeTruthy();
    // The question entry has only its form's buttons, and the Try it entry none.
    expect(Array.from(document.querySelectorAll("article button")).map((b) => b.textContent)).toEqual(["Review", "Sign off", "Up", "Send", "Chat about this"]);
  });

  it("presses Review & sign off with a sign-off request, and greys it with Review's reason", async () => {
    const spec = base("s", "sign-off", "spec", "Sign the spec off");
    spec.actions = [
      { id: "review", label: "Review", primary: true, enabled: true, reason: null },
      { id: "review-signoff", label: "Review & sign off", primary: false, enabled: true, reason: null },
    ];
    const grey = base("g", "sign-off", "spec", "Already done");
    grey.actions = [{ id: "review-signoff", label: "Review & sign off", primary: false, enabled: false, reason: "Already reviewed" }];
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [spec, grey] });
    const review = vi.spyOn(api, "review").mockResolvedValue({ ok: true });
    show();
    const buttons = await screen.findAllByRole("button", { name: "Review & sign off" });
    expect((buttons[1] as HTMLButtonElement).disabled).toBe(true);
    expect((buttons[1] as HTMLButtonElement).title).toBe("Already reviewed");
    expect(screen.getByText("Review & sign off: Already reviewed")).toBeTruthy();
    fireEvent.click(buttons[0]!);
    expect(review).toHaveBeenCalledWith("s", { signoff: true });
  });

  it("presses an action: disables the entry's buttons while it runs, reloads, and drops the entry", async () => {
    const spec = base("s", "your-turn", "refine", "Say Good");
    spec.actions = [
      { id: "good", label: "Good · on to Mockup", primary: true, enabled: true, reason: null },
      { id: "back-to-spec", label: "Back to Spec", primary: false, enabled: true, reason: null },
    ];
    const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [spec] });
    let finish!: () => void;
    const good = vi.spyOn(api, "good").mockImplementation(() => new Promise((r) => (finish = () => r({} as never))));
    const { container } = show();
    const list = container.querySelector("main > div:last-child")!;
    fireEvent.click(await screen.findByRole("button", { name: "Good · on to Mockup" }));
    expect(good).toHaveBeenCalledWith("s", { skipMockup: false });
    expect((screen.getByRole("button", { name: "Good · on to Mockup" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Back to Spec" }) as HTMLButtonElement).disabled).toBe(true);
    forYou.mockResolvedValue({ chats: [], items: [] });
    finish();
    await waitFor(() => expect(forYou).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(list.children).toHaveLength(0));
    expect(screen.queryByRole("link", { name: "Title s" })).toBeNull();
  });

  it("calls the matching api for Back to Spec, and shows a refusal in the entry", async () => {
    const spec = base("s", "stuck", "plan", "Blocked");
    spec.actions = [{ id: "back-to-spec", label: "Back to Spec", primary: false, enabled: true, reason: null }];
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [spec] });
    const back = vi.spyOn(api, "backToSpec").mockRejectedValue(new Error("The card moved on."));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Back to Spec" }));
    expect(back).toHaveBeenCalledWith("s");
    expect(await screen.findByText("The card moved on.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Back to Spec" }) as HTMLButtonElement).disabled).toBe(false);
  });

  describe("In progress column", () => {
    const summary = (id: string, projectId: string, lane: CardSummary["lane"], state: CardSummary["state"]): CardSummary => ({
      id,
      projectId,
      title: `Title ${id}`,
      lane,
      state,
      moveError: null,
      queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
    });
    const board: BoardResponse = {
      projects: [
        { id: "p", name: "flux", path: "/r/flux", trustWarning: false, notifyOff: [], icon: null, color: "blue" },
        { id: "q", name: "hive", path: "/r/hive", trustWarning: false, notifyOff: [], icon: null, color: "green" },
      ],
      cards: [summary("a", "p", "build", "needs-you"), summary("w", "q", "plan", "working")],
      chats: [],
    };

    it("shows a card that waits for you both as a mini tile and as its entry, the column first", async () => {
      vi.spyOn(api, "board").mockResolvedValue(board);
      vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [base("a", "stuck", "build", "It stopped")] });
      show();
      const tile = await screen.findByRole("link", { name: "Title a, Build, needs you" });
      const entryTitle = screen.getByRole("link", { name: "Title a" });
      expect(screen.getByRole("link", { name: "Title w, Plan, working" })).toBeTruthy();
      expect(tile.compareDocumentPosition(entryTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const column = screen.getByRole("complementary", { name: "In progress" });
      expect(column.compareDocumentPosition(entryTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("shows a project.updated icon on the heading and the mini tiles without a refetch", async () => {
      const board2 = vi.spyOn(api, "board").mockResolvedValue(board);
      vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
      show();
      const column = await screen.findByRole("complementary", { name: "In progress" });
      await screen.findByRole("link", { name: "Title a, Build, needs you" });
      expect(column.querySelector("[data-project-color] svg")).toBeNull();
      act(() => {
        for (const listener of listeners) {
          listener({ type: "project.updated", project: { ...board.projects[0]!, icon: { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] } as ProjectSummary["icon"] } });
        }
      });
      const tile = screen.getByRole("link", { name: "Title a, Build, needs you" });
      expect(tile.querySelector("svg")).not.toBeNull();
      expect(within(column).getByRole("heading", { name: "flux" }).querySelector("svg")).not.toBeNull();
      // Another project's tile keeps its stripe alone.
      expect(screen.getByRole("link", { name: "Title w, Plan, working" }).querySelector("svg")).toBeNull();
      expect(board2).toHaveBeenCalledTimes(1);
    });

    it("opens a card from its mini tile's meta row, remembering For you", async () => {
      vi.spyOn(api, "board").mockResolvedValue(board);
      vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
      function CardProbe() {
        const location = useLocation();
        return (
          <p>
            at {location.pathname} from for you: {String(cameFromForYou(location.state))}
          </p>
        );
      }
      render(
        <ThemeProvider>
          <MemoryRouter initialEntries={["/"]}>
            <ForYouProvider>
              <Routes>
                <Route path="/" element={<ForYou />} />
                <Route path="/cards/:id" element={<CardProbe />} />
              </Routes>
            </ForYouProvider>
          </MemoryRouter>
        </ThemeProvider>,
      );
      const tile = await screen.findByRole("link", { name: "Title w, Plan, working" });
      fireEvent.click(within(tile).getByText("▶ working"));
      expect(await screen.findByText("at /cards/w from for you: true")).toBeTruthy();
    });
  });

  it("leaves the list with no node while Home loads, so the phone's .list:empty rule holds", () => {
    vi.spyOn(api, "forYou").mockReturnValue(new Promise(() => {}));
    const { container } = show();
    const list = container.querySelector("main > div:last-child")!;
    expect(list.childNodes).toHaveLength(0);
    expect(list.matches(":empty")).toBe(true);
  });

  it("lists a failed load's error line first, so the list is not empty", async () => {
    const forYou = vi.spyOn(api, "forYou").mockRejectedValue(new Error("Backend down"));
    const { container } = show();
    await waitFor(() => expect(forYou).toHaveBeenCalled());
    const alert = await screen.findByRole("alert");
    const list = container.querySelector("main > div:last-child")!;
    expect(list.matches(":empty")).toBe(false);
    expect(list.firstElementChild).toBe(alert);
  });

  it("with nothing waiting, the list says nothing, with the comb behind it", async () => {
    const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    const { container } = show();
    await waitFor(() => expect(forYou).toHaveBeenCalled());
    await act(async () => {});
    const list = container.querySelector("main > div:last-child")!;
    expect(list.children).toHaveLength(0);
    expect(list.textContent).toBe("");
    expect(screen.queryByText(/Nothing is waiting/)).toBeNull();
    expect(container.querySelector("[data-moving]")).not.toBeNull();
  });
});

describe("ForYou page with no projects", () => {
  const flux: ProjectSummary = { id: "p1", name: "flux", path: "/tmp/flux", trustWarning: false, notifyOff: [], icon: null, color: "blue" };
  const NO_PROJECTS = "No projects yet. Add a git repository with Add project… to start.";
  /** Home's list, which says nothing while nothing waits and there are projects. */
  const list = (container: HTMLElement) => container.querySelector("main > div:last-child")!;

  function showAll() {
    return render(
      <ThemeProvider>
        <MemoryRouter>
          <ProjectFilterProvider>
            <ForYouProvider>
              <NewIdeaProvider>
                <AddProjectProvider>
                  <ForYou />
                </AddProjectProvider>
              </NewIdeaProvider>
            </ForYouProvider>
          </ProjectFilterProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
  }

  beforeEach(() => {
    listeners.clear();
    localStorage.clear();
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
  });

  it("says how to add one, with a link that opens the Add project dialog, and the selector holds only Add project…", async () => {
    showAll();
    const line = await screen.findByText(/^No projects yet\./);
    expect(line).toHaveTextContent(NO_PROJECTS);
    expect(screen.queryByText(/Nothing is waiting/)).toBeNull();
    const noProjectsList = document.querySelector("main > div:last-child")!;
    expect(noProjectsList.matches(":empty")).toBe(false);
    expect(noProjectsList.firstElementChild!.textContent).toContain("No projects yet.");

    const selector = screen.getByRole("button", { name: "Projects" });
    await userEvent.click(selector);
    const panel = document.getElementById(selector.getAttribute("aria-controls")!)!;
    expect(within(panel).getAllByRole("button").map((b) => b.textContent)).toEqual(["+Add project…"]);
    await userEvent.click(selector);

    await userEvent.click(within(line).getByRole("button", { name: "Add project…" }));
    const dialog = screen.getByRole("form", { name: "Add project" });
    expect(within(dialog).getByLabelText("Project path")).toHaveFocus();
  });

  it("says nothing once a project is added, with the selector on All projects and its heading in the column", async () => {
    const post = vi.spyOn(api, "addProject").mockResolvedValue({ projects: [flux], cards: [], chats: [] });
    const { container } = showAll();
    const line = await screen.findByText(/^No projects yet\./);
    await userEvent.click(within(line).getByRole("button", { name: "Add project…" }));
    await userEvent.type(screen.getByLabelText("Project path"), "/tmp/flux");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(post).toHaveBeenCalledWith({ path: "/tmp/flux", create: false });
    await waitFor(() => expect(screen.queryByRole("form", { name: "Add project" })).toBeNull());

    act(() => {
      for (const listener of listeners) listener({ type: "project.updated", project: flux });
    });
    expect(screen.queryByText(/^No projects yet/)).toBeNull();
    expect(list(container).children).toHaveLength(0);
    expect(list(container).textContent).toBe("");
    const selector = screen.getByRole("button", { name: "Projects: All projects" });
    expect(selector).toHaveTextContent("All projects");
    const column = screen.getByRole("complementary", { name: "In progress" });
    expect(within(column).getByRole("region", { name: "flux" })).toBeInTheDocument();
    await userEvent.click(selector);
    const panel = document.getElementById(selector.getAttribute("aria-controls")!)!;
    expect(within(panel).getByText("flux")).toBeInTheDocument();
  });

  it("says nothing before the project list has loaded", async () => {
    vi.spyOn(api, "board").mockImplementation(() => new Promise(() => {}));
    const forYou = vi.mocked(api.forYou);
    const { container } = showAll();
    await waitFor(() => expect(forYou).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByText(/^No projects yet/)).toBeNull();
    expect(list(container).children).toHaveLength(0);
  });
});

// The phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout: Home).
describe("ForYou page on a phone", () => {
  const sheets = import.meta.glob<string>("./ForYou.module.css", { query: "?raw", import: "default", eager: true });
  const board: BoardResponse = {
    projects: [
      { id: "p", name: "flux", path: "/r/flux", trustWarning: false, notifyOff: [], icon: null, color: "blue" },
      { id: "q", name: "hive", path: "/r/hive", trustWarning: false, notifyOff: [], icon: null, color: "green" },
    ],
    cards: [
      { id: "w", projectId: "q", title: "Title w", lane: "plan", state: "working", moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null },
    ],
    chats: [],
  };

  beforeEach(() => {
    mockMedia({ [PHONE_QUERY]: true });
  });

  it("shows In progress with each project's Chat, Ideas and tiles, and no grip to move a project", async () => {
    vi.spyOn(api, "board").mockResolvedValue(board);
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [base("a", "stuck", "build", "It stopped")] });
    show();
    const column = await screen.findByRole("complementary", { name: "In progress" });
    expect(await within(column).findByRole("link", { name: "Title w, Plan, working" })).toBeTruthy();
    expect(within(column).getAllByRole("link", { name: "Chat" })).toHaveLength(2);
    expect(within(column).getAllByRole("link", { name: /^Ideas/ })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Move / })).toBeNull();
  });

  it("puts the list before the column in a single track, so In progress comes under the entries", () => {
    const source = Object.values(sheets)[0]!;
    const phone = source.slice(source.indexOf("@media (max-width: 40rem)"));
    expect(phone).toContain("grid-template-columns: minmax(0, 1fr)");
    expect(phone).toMatch(/\.list \{[^}]*order: -1/);
  });

  it("answers a question in its entry", async () => {
    vi.spyOn(api, "board").mockResolvedValue(board);
    const item: ForYouItem = {
      ...base("q", "question", "build", "?"),
      pending: {
        id: "i1",
        kind: "question",
        questions: [{ question: "Round up or down?", header: "H", multiSelect: false, options: [{ label: "Up", description: "" }, { label: "Down", description: "" }] }],
      },
    };
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [item] });
    const answer = vi.spyOn(api, "answer").mockResolvedValue(undefined as never);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Up" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(answer).toHaveBeenCalled());
  });
});

describe("the pause switch on Home", () => {
  it("reloads on card.updated and shows the entry's switch on", async () => {
    const spec = base("s", "sign-off", "spec", "Sign the spec off");
    spec.actions = [{ id: "signoff", label: "Sign off", primary: true, enabled: true, reason: null }];
    const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [spec] });
    show();
    const sw = await screen.findByRole("switch", { name: "Pause before the planner" });
    expect(sw).not.toBeChecked();
    expect(screen.queryByText(/Sign off & pause/)).toBeNull();
    const on = { ...spec, card: { ...spec.card, pauseBeforePlanner: true } };
    forYou.mockResolvedValue({ chats: [], items: [on] });
    for (const listener of listeners) listener({ type: "card.updated", card: on.card } as HiveEvent);
    await waitFor(() => expect(screen.getByRole("switch", { name: "Pause before the planner" })).toBeChecked());
  });
});

// docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md: the page's own machine is down like any other.
describe("ForYou page with the page's own backend down", () => {
  const studioBoard = {
    projects: [{ id: "s1", name: "lathe", path: "/r/s1", trustWarning: false, notifyOff: [], icon: null, color: "blue" }],
    cards: [],
    chats: [],
  } as BoardResponse;

  it("lists the other machine's entries, with no alert line", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "forYou").mockReturnValue(new Promise(() => {}));
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [base("s", "stuck", "build", "Studio is stuck")] });
    fx.api(STUDIO).board.mockResolvedValue(studioBoard);
    fx.setReach(MAC, "unreachable");
    show();
    expect(await screen.findByText("Studio is stuck")).toBeTruthy();
    // No alert at all: the machine that's down is a chip in the header's bar, not a load error.
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("still shows the alert line when it answers with an error", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "forYou").mockRejectedValue(new HttpError("Server broke", 500));
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [] });
    fx.api(STUDIO).board.mockResolvedValue(studioBoard);
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Server broke");
  });
});
