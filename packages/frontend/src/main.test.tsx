import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
import type { ProjectSummary } from "@hive/shared";

const flux: ProjectSummary = { id: "p1", name: "flux", path: "/r", trustWarning: false, color: "blue", notify: true, notifyPhone: true };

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

function mountAt(path: string, projects: ProjectSummary[] = [flux]) {
  vi.spyOn(api, "forYou").mockResolvedValue({ items: [] });
  vi.spyOn(api, "board").mockResolvedValue({ projects, cards: [], chats: [] });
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
      project: { id: "p1", name: "flux", path: "/r", trustWarning: false, color: "blue", notify: true, notifyPhone: true },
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
