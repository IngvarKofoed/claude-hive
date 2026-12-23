import { act, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, ForYouChat, ForYouItem, ForYouResponse, HiveEvent } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
// Everything but the own backend's subscription is the real module, so a second backend's stream can be driven.
vi.mock("../api/events", async (importOriginal) => {
  const real = await importOriginal<typeof import("../api/events")>();
  return {
    ...real,
    useHiveEvents: (handler: (event: HiveEvent) => void) => {
      listeners.add(handler);
    },
    useStreamOpen: () => {},
    subscribe: (listener: (event: HiveEvent) => void, backend?: Parameters<typeof real.subscribe>[1]) => {
      listeners.add(listener);
      const off = real.subscribe(listener, backend);
      return () => {
        listeners.delete(listener);
        off();
      };
    },
    onStreamOpen: real.onStreamOpen,
  };
});

import { api, HttpError } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { ForYouProvider, useForYou } from "./forYou";
import { Header } from "./Header";
import { PROJECT_FILTER_KEY, ProjectFilterProvider } from "./projectFilterContext";

const item = (id: string, projectId = "p"): ForYouItem => ({
  card: { id, projectId, title: `T${id}`, lane: "tryit", state: "needs-you", moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null },
  projectName: "proj",
  projectColor: "blue",
  projectIcon: null,
  since: "2026-11-27T10:00:00Z",
  kind: "try-it",
  text: "Try it out",
  pending: null,
  actions: [],
  app: null,
  mockup: null,
  whatYouGet: null,
  idea: null,
});

beforeEach(() => {
  listeners.clear();
  localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

function Probe() {
  const { items } = useForYou();
  return <p>count {items.length}</p>;
}

describe("ForYouProvider", () => {
  it("refetches on card.updated and ignores an older response that arrives late", async () => {
    const resolvers: ((r: ForYouResponse) => void)[] = [];
    const spy = vi.spyOn(api, "forYou").mockImplementation(() => new Promise((r) => resolvers.push(r)));
    render(
      <ForYouProvider>
        <Probe />
      </ForYouProvider>,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    act(() => {
      listeners.forEach((l) => l({ type: "card.updated", card: item("a").card }));
    });
    expect(spy).toHaveBeenCalledTimes(2);
    await act(async () => resolvers[1]!({ chats: [], items: [item("a"), item("b")] }));
    await act(async () => resolvers[0]!({ chats: [], items: [] }));
    expect(screen.getByText("count 2")).toBeTruthy();
  });

  it("refetches on an error line, which may come with no card.updated, but not on an ordinary message", () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    render(
      <ForYouProvider>
        <Probe />
      </ForYouProvider>,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    act(() => {
      listeners.forEach((l) =>
        l({ type: "chat.message", cardId: "a", item: { kind: "message", id: "m", at: "", from: "hive", text: "Hi" } }),
      );
    });
    expect(spy).toHaveBeenCalledTimes(1);
    act(() => {
      listeners.forEach((l) =>
        l({ type: "chat.message", cardId: "a", item: { kind: "error", id: "e", at: "", message: "Failed.", actions: [] } }),
      );
    });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("reloads on setup.updated", () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    render(
      <ForYouProvider>
        <Probe />
      </ForYouProvider>,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    const setup = {
      status: "running" as const, reason: null, copied: [], leftOut: [], installed: "", start: [], test: "", shared: [], notes: "", data: null,
    };
    act(() => {
      listeners.forEach((l) => l({ type: "setup.updated", cardId: "a", setup, port: 5200 }));
    });
    expect(spy.mock.calls.length).toBeGreaterThan(1);
  });

  it("reloads on mockup.updated, so a Mockup entry links to the designer's newest mockup", () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    render(
      <ForYouProvider>
        <Probe />
      </ForYouProvider>,
    );
    const calls = spy.mock.calls.length;
    const mockup = {
      folder: "docs/mockups/x", current: { kind: "pages" as const, page: "docs/mockups/x/b.html" }, kept: null, files: ["b.html"],
    };
    act(() => {
      listeners.forEach((l) => l({ type: "mockup.updated", cardId: "a", mockup }));
    });
    expect(spy.mock.calls.length).toBeGreaterThan(calls);
  });

  // docs/specs/2026-12-01-what-you-get-on-home-s-refine-and-spec-e.md, Keeping it live: an edit to the spec file
  // reaches the spec watcher, which sends spec.updated, so a Spec entry's What you get follows it.
  it("reloads on spec.updated, so a Spec entry's What you get follows the file without a page reload", () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    render(
      <ForYouProvider>
        <Probe />
      </ForYouProvider>,
    );
    const calls = spy.mock.calls.length;
    const spec = {
      path: "docs/specs/x.md", text: "## Outcome\n\n**What you get:**\n\n- New words.\n", review: "none" as const,
      signoffAfterReview: false, signoffAfterAnswers: false,
    };
    act(() => {
      listeners.forEach((l) => l({ type: "spec.updated", cardId: "a", spec }));
    });
    expect(spy.mock.calls.length).toBeGreaterThan(calls);
  });

  it("reloads on app.updated when a process's state or appStopped changes, never on output alone", () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    render(
      <ForYouProvider>
        <Probe />
      </ForYouProvider>,
    );
    const proc = (state: "starting" | "running" | "stopped", output: string[] = []) => ({
      what: "frontend", port: 5201, url: "http://localhost:5201", state, reason: null, output, devicePort: null, deviceReason: null,
    });
    const send = (apps: ReturnType<typeof proc>[], appStopped = false) =>
      act(() => {
        listeners.forEach((l) => l({ type: "app.updated", cardId: "a", apps, appStopped }));
      });
    // The mocked event hook keeps every render's handler, so a reload is counted as "more calls than before".
    let calls = spy.mock.calls.length;
    const reloaded = () => {
      const more = spy.mock.calls.length > calls;
      calls = spy.mock.calls.length;
      return more;
    };
    send([proc("running")]);
    expect(reloaded()).toBe(true);
    send([proc("running", ["ready in 300 ms"])]);
    send([proc("running", ["ready in 300 ms", "GET /"])]);
    expect(reloaded()).toBe(false);
    send([proc("stopped", ["GET /"])]);
    expect(reloaded()).toBe(true);
    send([proc("stopped")], true);
    expect(reloaded()).toBe(true);
    send([proc("stopped", ["bye"])], true);
    expect(reloaded()).toBe(false);
  });

  it("is empty and quiet outside a provider", () => {
    render(<Probe />);
    expect(screen.getByText("count 0")).toBeTruthy();
  });

  it("reload() refetches, and does nothing outside a provider", async () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    function Reloader() {
      const { reload } = useForYou();
      return <button onClick={() => void reload()}>again</button>;
    }
    const { unmount } = render(
      <ForYouProvider>
        <Reloader />
      </ForYouProvider>,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    act(() => screen.getByRole("button", { name: "again" }).click());
    expect(spy).toHaveBeenCalledTimes(2);
    unmount();
    render(<Reloader />);
    act(() => screen.getByRole("button", { name: "again" }).click());
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("reload() overtaken by an event's load resolves only once the newer response is applied", async () => {
    const resolvers: ((r: ForYouResponse) => void)[] = [];
    vi.spyOn(api, "forYou").mockImplementation(() => new Promise((r) => resolvers.push(r)));
    let reload: () => Promise<void> = async () => {};
    function Grab() {
      reload = useForYou().reload;
      return null;
    }
    render(
      <ForYouProvider>
        <Probe />
        <Grab />
      </ForYouProvider>,
    );
    await act(async () => resolvers[0]!({ chats: [], items: [] }));
    let settled = false;
    act(() => {
      void reload().then(() => {
        settled = true;
      });
    });
    // The action's own event starts a newer load before the reload's response arrives.
    act(() => {
      listeners.forEach((l) => l({ type: "card.updated", card: item("a").card }));
    });
    // The mocked event hook keeps every render's handler, so one event may start more than one load: the last is newest.
    expect(resolvers.length).toBeGreaterThanOrEqual(3);
    const newest = resolvers.at(-1)!;
    // The reload's own response, and any other overtaken one, is superseded: it isn't shown, and the reload hasn't settled.
    for (const resolve of resolvers.slice(1, -1)) await act(async () => resolve({ chats: [], items: [item("stale")] }));
    expect(settled).toBe(false);
    expect(screen.getByText("count 0")).toBeTruthy();
    await act(async () => newest({ chats: [], items: [item("a"), item("b")] }));
    expect(settled).toBe(true);
    expect(screen.getByText("count 2")).toBeTruthy();
  });

  it("reload() overtaken by a load that fails still resolves, with the error set", async () => {
    const calls: { resolve: (r: ForYouResponse) => void; reject: (e: Error) => void }[] = [];
    vi.spyOn(api, "forYou").mockImplementation(
      () => new Promise((resolve, reject) => calls.push({ resolve, reject })),
    );
    let value: ReturnType<typeof useForYou> | null = null;
    function Grab() {
      value = useForYou();
      return null;
    }
    render(
      <ForYouProvider>
        <Grab />
      </ForYouProvider>,
    );
    let settled = false;
    act(() => {
      void value!.reload().then(() => {
        settled = true;
      });
    });
    act(() => {
      listeners.forEach((l) => l({ type: "pending.updated", cardId: "a", pending: null }));
    });
    for (const call of calls.slice(1, -1)) await act(async () => call.reject(new Error("first")));
    expect(settled).toBe(false);
    await act(async () => calls.at(-1)!.reject(new Error("Down.")));
    expect(settled).toBe(true);
    expect(value!.error).toBe("Down.");
    await act(async () => calls[0]!.resolve({ chats: [], items: [] }));
  });

  it("reload() outside a provider resolves and fetches nothing", async () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    let reload: () => Promise<void> = () => Promise.reject(new Error("not grabbed"));
    function Grab() {
      reload = useForYou().reload;
      return null;
    }
    render(<Grab />);
    await expect(reload()).resolves.toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("Header Home link", () => {
  it("shows the count in the name, and hides the pill at zero", async () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [item("a"), item("b")] });
    const { unmount } = render(
      <MemoryRouter>
        <ForYouProvider>
          <Header />
        </ForYouProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("link", { name: "Home, 2 waiting" })).toBeTruthy();
    unmount();
    spy.mockResolvedValue({ chats: [], items: [] });
    render(
      <MemoryRouter>
        <ForYouProvider>
          <Header />
        </ForYouProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("link", { name: "Home" })).toBeTruthy();
  });
});

describe("Header nav", () => {
  it("lists Home then Board, marks the current one, and links the name to /", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    for (const [path, current] of [["/", "Home"], ["/board", "Board"]] as const) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[path]}>
          <ForYouProvider>
            <Header />
          </ForYouProvider>
        </MemoryRouter>,
      );
      const nav = screen.getByRole("navigation", { name: "Main" });
      const links = within(nav).getAllByRole("link");
      expect(links.map((l) => l.textContent)).toEqual(["Home", "Board"]);
      expect(links.map((l) => l.getAttribute("href"))).toEqual(["/", "/board"]);
      expect(links.filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent)).toEqual([current]);
      expect(screen.getByRole("link", { name: "Claude Hive" }).getAttribute("href")).toBe("/");
      unmount();
    }
  });
});

describe("Home under the Projects filter", () => {
  const twoProjects: BoardResponse = {
    projects: [
      { id: "p1", name: "flux", path: "/r/p1", trustWarning: false, notifyOff: [], icon: null, color: "blue" },
      { id: "p2", name: "hive", path: "/r/p2", trustWarning: false, notifyOff: [], icon: null, color: "orange" },
    ],
    cards: [],
    chats: [],
  };

  function renderFiltered() {
    vi.spyOn(api, "board").mockResolvedValue(twoProjects);
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [item("a", "p1"), item("b", "p2"), item("c", "p2")] });
    return render(
      <MemoryRouter>
        <ProjectFilterProvider>
          <ForYouProvider>
            <Header />
            <Probe />
          </ForYouProvider>
        </ProjectFilterProvider>
      </MemoryRouter>,
    );
  }

  it("counts only the shown projects' items, in the list and on the header's link", async () => {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p2"]));
    renderFiltered();
    expect(await screen.findByRole("link", { name: "Home, 1 waiting" })).toBeTruthy();
    expect(screen.getByText("count 1")).toBeTruthy();
  });

  it("counts every item with no filter stored", async () => {
    renderFiltered();
    expect(await screen.findByRole("link", { name: "Home, 3 waiting" })).toBeTruthy();
    expect(screen.getByText("count 3")).toBeTruthy();
  });
});

describe("ForYouProvider, projects", () => {
  it("refetches when a project is recolored or removed", () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    render(
      <ForYouProvider>
        <Probe />
      </ForYouProvider>,
    );
    act(() => {
      listeners.forEach((l) =>
        l({ type: "project.updated", project: { id: "p", name: "proj", path: "/p", trustWarning: false, notifyOff: [], icon: null, color: "pink" } }),
      );
    });
    expect(spy).toHaveBeenCalledTimes(2);
    act(() => {
      listeners.forEach((l) => l({ type: "project.deleted", projectId: "p" }));
    });
    expect(spy).toHaveBeenCalledTimes(3);
  });
});

// docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md, Rendering without the page's own backend.
describe("ForYouProvider with the page's own backend down", () => {
  function Words() {
    const { items, loaded, error } = useForYou();
    return (
      <p>
        {items.map((i) => i.card.id).join(",")} loaded {String(loaded)} error {error ?? "none"}
      </p>
    );
  }
  const show = () =>
    render(
      <ForYouProvider>
        <Words />
      </ForYouProvider>,
    );

  it("is loaded, with the other machine's entries and no error, while its own load hangs and it reads unreachable", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "forYou").mockReturnValue(new Promise(() => {}));
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [item("s1", "ps")] });
    show();
    expect(screen.getByText(/loaded false/)).toBeTruthy();
    fx.setReach(MAC, "unreachable");
    expect(await screen.findByText("s1 loaded true error none")).toBeTruthy();
  });

  it("shows no error for a network failure while its own machine reads unreachable", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "forYou").mockRejectedValue(new TypeError("Failed to fetch"));
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [item("s1", "ps")] });
    fx.setReach(MAC, "unreachable");
    show();
    expect(await screen.findByText("s1 loaded true error none")).toBeTruthy();
  });

  it("still shows an own backend's error when it answers", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "forYou").mockRejectedValue(new HttpError("Server broke", 500));
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [] });
    show();
    expect(await screen.findByText(/error Server broke/)).toBeTruthy();
  });

  it("still shows the error of a single backend", async () => {
    vi.spyOn(api, "forYou").mockRejectedValue(new TypeError("Failed to fetch"));
    show();
    expect(await screen.findByText(/loaded true error Failed to fetch/)).toBeTruthy();
  });

  it("adds its entries once its stream opens and its load answers, without a remount", async () => {
    const fx = installBackends([MAC, STUDIO]);
    const own = vi.spyOn(api, "forYou").mockRejectedValue(new TypeError("Failed to fetch"));
    fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [item("s1", "ps")] });
    fx.setReach(MAC, "unreachable");
    show();
    await screen.findByText("s1 loaded true error none");
    own.mockResolvedValue({ chats: [], items: [item("m1", "pm")] });
    fx.setReach(MAC, "ok");
    fx.open(MAC);
    await waitFor(() => expect(screen.getByText(/m1,s1|s1,m1/)).toBeTruthy());
    expect(screen.getByText(/error none/)).toBeTruthy();
  });
});

// docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md, Keeping Home live.
describe("ForYouProvider, waiting project chats", () => {
  const chat = (id: string, projectId = "p", since = "2026-11-27T10:00:00Z"): ForYouChat => ({
    chat: { id, projectId, title: `Chat ${id}` },
    projectName: "proj",
    projectColor: "blue",
    projectIcon: null,
    since,
    text: "Which part?",
    pending: { id: `q-${id}`, kind: "question", questions: [] },
  });
  const at = (id: string, since: string, projectId = "p"): ForYouItem => ({ ...item(id, projectId), since });

  function Entries() {
    const { entries, count, items, chats } = useForYou();
    return (
      <>
        <p>count {count}</p>
        <p>cards {items.length} chats {chats.length}</p>
        <ol>
          {entries.map((e) => (
            <li key={e.kind === "card" ? e.item.card.id : `chat:${e.chat.chat.id}`}>
              {e.kind === "card" ? e.item.card.id : `chat:${e.chat.chat.id}`}
            </li>
          ))}
        </ol>
      </>
    );
  }
  const order = () => screen.getAllByRole("listitem").map((li) => li.textContent);

  it("merges chats with the cards oldest first, ties cards first, and counts both", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({
      items: [at("a", "2026-11-27T09:00:00Z"), at("b", "2026-11-27T11:00:00Z")],
      chats: [chat("x", "p", "2026-11-27T08:00:00Z"), chat("y", "p", "2026-11-27T11:00:00Z")],
    });
    render(
      <MemoryRouter>
        <ForYouProvider>
          <Header />
          <Entries />
        </ForYouProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("count 4")).toBeTruthy();
    expect(screen.getByText("cards 2 chats 2")).toBeTruthy();
    expect(order()).toEqual(["chat:x", "a", "b", "chat:y"]);
    expect(screen.getByRole("link", { name: "Home, 4 waiting" })).toBeTruthy();
  });

  it("reads a backend that answers without chats as none", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ items: [item("a")] } as unknown as ForYouResponse);
    render(
      <ForYouProvider>
        <Entries />
      </ForYouProvider>,
    );
    expect(await screen.findByText("count 1")).toBeTruthy();
    expect(order()).toEqual(["a"]);
  });

  it("leaves out a hidden project's chat, and counts it again once it's shown", async () => {
    vi.spyOn(api, "board").mockResolvedValue({
      projects: [
        { id: "p1", name: "flux", path: "/r/p1", trustWarning: false, notifyOff: [], icon: null, color: "blue" },
        { id: "p2", name: "hive", path: "/r/p2", trustWarning: false, notifyOff: [], icon: null, color: "orange" },
      ],
      cards: [],
      chats: [],
    });
    vi.spyOn(api, "forYou").mockResolvedValue({ items: [item("a", "p1")], chats: [chat("x", "p2")] });
    // The filter stores the hidden projects.
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(["p2"]));
    const view = render(
      <ProjectFilterProvider>
        <ForYouProvider>
          <Entries />
        </ForYouProvider>
      </ProjectFilterProvider>,
    );
    expect(await screen.findByText("count 1")).toBeTruthy();
    expect(order()).toEqual(["a"]);
    view.unmount();
    localStorage.removeItem(PROJECT_FILTER_KEY);
    render(
      <ProjectFilterProvider>
        <ForYouProvider>
          <Entries />
        </ForYouProvider>
      </ProjectFilterProvider>,
    );
    expect(await screen.findByText("count 2")).toBeTruthy();
  });

  it("refetches on a chat's question, title and delete", () => {
    const spy = vi.spyOn(api, "forYou").mockResolvedValue({ items: [], chats: [] });
    render(
      <ForYouProvider>
        <Entries />
      </ForYouProvider>,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    const events: HiveEvent[] = [
      { type: "projectChat.pending", chatId: "x", pending: null },
      { type: "projectChat.updated", chat: {} as never },
      { type: "projectChat.deleted", chatId: "x" },
    ];
    for (const [i, event] of events.entries()) {
      act(() => listeners.forEach((l) => l(event)));
      expect(spy).toHaveBeenCalledTimes(i + 2);
    }
  });
});
