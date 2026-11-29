import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, HiveEvent, ProjectSummary } from "@hive/shared";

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
    subscribe: () => () => {},
    onStreamOpen: () => () => {},
  };
});

import { api } from "../api/client";
import { ProjectFilter } from "./ProjectFilter";
import { ProjectFilterProvider } from "./projectFilterContext";

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notify: true,
  color: "blue",
});
const boardOf = (...projects: ProjectSummary[]): BoardResponse => ({ projects, cards: [], chats: [] });
const three = [project("A", "A"), project("B", "B"), project("C", "C")];

async function show(projects: ProjectSummary[] = three) {
  const spy = vi.spyOn(api, "board").mockResolvedValue(boardOf(...projects));
  const view = render(
    <MemoryRouter>
      <ProjectFilterProvider>
        <ProjectFilter />
        <button>outside</button>
      </ProjectFilterProvider>
    </MemoryRouter>,
  );
  await vi.waitFor(() => expect(spy).toHaveBeenCalled());
  return view;
}

const button = (name = /^Projects:/) => screen.getByRole("button", { name });
const box = (name: string) => screen.getByRole("checkbox", { name });

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("ProjectFilter", () => {
  it("isn't there with one project", async () => {
    await show([project("A", "A")]);
    // Give the board's answer time to land.
    await screen.findByRole("button", { name: "outside" });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("button", { name: /^Projects:/ })).toBeNull();
  });

  it("is a closed button named for what's shown, with three projects", async () => {
    await show();
    const projects = await screen.findByRole("button", { name: "Projects: All projects" });
    expect(projects).toHaveAttribute("aria-expanded", "false");
    expect(projects).not.toHaveAttribute("data-filtered");
  });

  it("opens to All projects ticked and empty project boxes, in board order", async () => {
    await show();
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    expect(button()).toHaveAttribute("aria-expanded", "true");
    const group = screen.getByRole("group", { name: "Show projects" });
    expect(button()).toHaveAttribute("aria-controls", group.id);
    const boxes = within(group).getAllByRole("checkbox");
    expect(boxes.map((b) => b.closest("label")!.textContent)).toEqual(["All projects", "A", "B", "C"]);
    expect(box("All projects")).toBeChecked();
    for (const name of ["A", "B", "C"]) expect(box(name)).not.toBeChecked();
  });

  it("ticks a project, staying open, and names the button after it", async () => {
    await show();
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    await userEvent.click(box("A"));
    expect(screen.getByRole("group", { name: "Show projects" })).toBeInTheDocument();
    expect(box("A")).toBeChecked();
    expect(box("B")).not.toBeChecked();
    expect(box("C")).not.toBeChecked();
    expect(box("All projects")).not.toBeChecked();
    expect(button()).toHaveAccessibleName("Projects: A");
    expect(button()).toHaveAttribute("data-filtered", "true");
  });

  it("changes nothing when All projects is clicked while ticked, and clears a filter when it isn't", async () => {
    await show();
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    await userEvent.click(box("All projects"));
    expect(box("All projects")).toBeChecked();
    expect(button()).toHaveAccessibleName("Projects: All projects");
    await userEvent.click(box("B"));
    expect(button()).toHaveAccessibleName("Projects: B");
    await userEvent.click(box("All projects"));
    expect(box("All projects")).toBeChecked();
    expect(box("B")).not.toBeChecked();
    expect(button()).toHaveAccessibleName("Projects: All projects");
    expect(button()).not.toHaveAttribute("data-filtered");
  });

  it("closes on Escape, with focus back on the button, and keeps the Escape to itself", async () => {
    const seen: string[] = [];
    const onKey = (event: KeyboardEvent) => seen.push(event.key);
    window.addEventListener("keydown", onKey);
    try {
      await show();
      await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
      box("B").focus();
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("group", { name: "Show projects" })).toBeNull();
      expect(button()).toHaveFocus();
      expect(button()).toHaveAttribute("aria-expanded", "false");
      expect(seen).not.toContain("Escape");
    } finally {
      window.removeEventListener("keydown", onKey);
    }
  });

  it("closes on a mousedown outside", async () => {
    await show();
    await userEvent.click(await screen.findByRole("button", { name: "Projects: All projects" }));
    await userEvent.click(screen.getByRole("button", { name: "outside" }));
    expect(screen.queryByRole("group", { name: "Show projects" })).toBeNull();
  });

  it("puts a long name in the button's title", async () => {
    const long = "a-very-long-project-name-that-will-not-fit-in-the-header";
    localStorage.setItem("hive.projectFilter", JSON.stringify(["B"]));
    await show([project("A", long), project("B", "B")]);
    const projects = await screen.findByRole("button", { name: `Projects: ${long}` });
    expect(projects).toHaveAttribute("title", long);
  });
});
