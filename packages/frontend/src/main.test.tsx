import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

let captured: ReactElement | null = null;
let registered = -1;
vi.mock("react-dom/client", () => ({
  createRoot: () => ({
    render: (el: ReactElement) => {
      captured = el;
    },
  }),
}));
vi.mock("./api/events", () => ({
  useHiveEvents: () => {},
  useStreamOpen: () => {},
  subscribe: () => () => {},
  onStreamOpen: () => () => {},
}));

vi.mock("./components/pageWorker", () => ({ registerPageWorker: vi.fn() }));

import { api } from "./api/client";
import { registerPageWorker } from "./components/pageWorker";
import type { ProjectSummary } from "@hive/shared";

const flux: ProjectSummary = { id: "p1", name: "flux", path: "/r", trustWarning: false, color: "blue", notifyOff: [], icon: null };

beforeAll(async () => {
  const root = document.createElement("div");
  root.id = "root";
  document.body.appendChild(root);
  await import("./main");
  registered = vi.mocked(registerPageWorker).mock.calls.length;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mountAt(path: string, projects: ProjectSummary[] = [flux]) {
  vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
  vi.spyOn(api, "board").mockResolvedValue({ projects, cards: [], chats: [] });
  vi.spyOn(api, "usage").mockRejectedValue(new Error("no usage"));
  vi.spyOn(api, "settings").mockRejectedValue(new Error("no settings"));
  window.history.replaceState(null, "", path);
  return render(captured!);
}

describe("the page's worker", () => {
  it("is registered once, when the page loads", () => {
    expect(registered).toBe(1);
  });
});

describe("routes", () => {
  it("/ shows Home, with its header link current", async () => {
    mountAt("/");
    await waitFor(() => expect(api.forYou).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBe("page");
    expect(document.querySelector("main > div:last-child")!.children).toHaveLength(0);
    expect(screen.queryByText(/Nothing is waiting/)).toBeNull();
  });

  it("/ with no projects links to Add project…, which opens the dialog under the header's Projects selector", async () => {
    vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
    mountAt("/", []);
    const line = await screen.findByText(/^No projects yet\./);
    await userEvent.click(within(line).getByRole("button", { name: "Add project…" }));
    const dialog = screen.getByRole("form", { name: "Add project" });
    expect(screen.getByRole("button", { name: "Projects" })).toHaveAttribute("aria-controls", dialog.id);
    // New idea closes it: the two providers are wired together.
    await userEvent.click(screen.getByRole("button", { name: "New idea" }));
    expect(screen.queryByRole("form", { name: "Add project" })).toBeNull();
  });

  it("/board shows the Board", async () => {
    mountAt("/board");
    expect(await screen.findByRole("heading", { level: 1, name: "Board" })).toBeTruthy();
  });

  it("/projects/:id/ideas shows the Ideas page", async () => {
    vi.spyOn(api, "projectIdeas").mockResolvedValue({
      project: { id: "p1", name: "flux", path: "/r", trustWarning: false, color: "blue", notifyOff: [], icon: null },
      ideas: [],
    });
    mountAt("/projects/p1/ideas");
    expect(await screen.findByRole("heading", { level: 1, name: "Ideas" })).toBeTruthy();
    expect(await screen.findByText("No ideas yet.")).toBeTruthy();
  });

  // docs/specs/2026-12-19-several-backends-in-one-page.md, Addresses: the test page is plain http, with no labels.
  it("/on/<machine>/projects/:id/ideas becomes the unnamed address on a page with no labels, and shows the Ideas page", async () => {
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
    vi.spyOn(api, "projectIdeas").mockResolvedValue({ project: flux, ideas: [] });
    mountAt("/on/mac/projects/p1/ideas");
    expect(await screen.findByRole("heading", { level: 1, name: "Ideas" })).toBeTruthy();
    expect(window.location.pathname).toBe("/projects/p1/ideas");
  });

  it("/for-you is replaced by /, so Back can't return to it", async () => {
    const length = window.history.length;
    mountAt("/for-you");
    await waitFor(() => expect(api.forYou).toHaveBeenCalled());
    await act(async () => {});
    expect(document.querySelector("main > div:last-child")!.children).toHaveLength(0);
    expect(screen.queryByText(/Nothing is waiting/)).toBeNull();
    expect(window.location.pathname).toBe("/");
    expect(window.history.length).toBe(length);
  });
});

// docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md, The visible screen: one writer, at the root, for
// every page.
describe("the visible screen", () => {
  const original = Object.getOwnPropertyDescriptor(window, "visualViewport");
  afterEach(() => {
    if (original) Object.defineProperty(window, "visualViewport", original);
    else delete (window as { visualViewport?: unknown }).visualViewport;
  });

  function stubViewport() {
    const viewport = new EventTarget() as EventTarget & { height: number; offsetTop: number };
    viewport.height = 508;
    viewport.offsetTop = 0;
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
  }

  /** Every element but <html> that writes --viewport-height inline: a shell with a writer of its own. */
  const ownWriters = () =>
    [...document.querySelectorAll<HTMLElement>("[style]")].filter(
      (element) => element !== document.documentElement && element.style.getPropertyValue("--viewport-height") !== "",
    );

  it.each([
    ["Home", "/"],
    ["the Board", "/board"],
    ["a card", "/cards/k1"],
    ["a project chat", "/projects/p1/chat/c1"],
  ])("is written on <html> on %s, and no shell writes its own", async (_name, path) => {
    stubViewport();
    vi.spyOn(api, "card").mockRejectedValue(new Error("no card"));
    vi.spyOn(api, "projectChats").mockResolvedValue({ projectName: "flux", chats: [] });
    vi.spyOn(api, "projectChat").mockRejectedValue(new Error("no chat"));
    mountAt(path);
    await act(async () => {});
    expect(document.documentElement.style.getPropertyValue("--viewport-height")).toBe("508px");
    expect(document.documentElement.style.getPropertyValue("--viewport-top")).toBe("0px");
    expect(ownWriters()).toEqual([]);
    cleanup();
    expect(document.documentElement.style.getPropertyValue("--viewport-height")).toBe("");
  });
});
