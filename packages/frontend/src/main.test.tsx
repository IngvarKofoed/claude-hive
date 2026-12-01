import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

let captured: ReactElement | null = null;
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

import { api } from "./api/client";

beforeAll(async () => {
  const root = document.createElement("div");
  root.id = "root";
  document.body.appendChild(root);
  await import("./main");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mountAt(path: string) {
  vi.spyOn(api, "forYou").mockResolvedValue({ items: [] });
  vi.spyOn(api, "board").mockResolvedValue({ projects: [], cards: [], chats: [] });
  vi.spyOn(api, "usage").mockRejectedValue(new Error("no usage"));
  vi.spyOn(api, "settings").mockRejectedValue(new Error("no settings"));
  window.history.replaceState(null, "", path);
  return render(captured!);
}

describe("routes", () => {
  it("/ shows Home, with its header link current", async () => {
    mountAt("/");
    await waitFor(() => expect(api.forYou).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBe("page");
    expect(document.querySelector("main > div:last-child")!.children).toHaveLength(0);
    expect(screen.queryByText(/Nothing is waiting/)).toBeNull();
  });

  it("/board shows the Board", async () => {
    mountAt("/board");
    expect(await screen.findByRole("heading", { level: 1, name: "Board" })).toBeTruthy();
  });

  it("/projects/:id/ideas shows the Ideas page", async () => {
    vi.spyOn(api, "projectIdeas").mockResolvedValue({
      project: { id: "p1", name: "flux", path: "/r", trustWarning: false, color: "blue", notify: true },
      ideas: [],
    });
    mountAt("/projects/p1/ideas");
    expect(await screen.findByRole("heading", { level: 1, name: "Ideas" })).toBeTruthy();
    expect(await screen.findByText("No ideas yet.")).toBeTruthy();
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
