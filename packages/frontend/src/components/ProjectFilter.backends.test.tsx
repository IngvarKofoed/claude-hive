import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, ProjectSummary } from "@hive/shared";
import { api } from "../api/client";
import { AddProjectProvider } from "./addProjectContext";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { NewIdeaProvider } from "./newIdeaContext";
import { ProjectFilter } from "./ProjectFilter";
import { ProjectFilterProvider } from "./projectFilterContext";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notifyOff: [],
  icon: null,
  color: "blue",
});
const boardOf = (...projects: ProjectSummary[]): BoardResponse => ({ projects, cards: [], chats: [] });

function show() {
  return render(
    <MemoryRouter>
      <NewIdeaProvider>
        <AddProjectProvider>
          <ProjectFilterProvider>
            <ProjectFilter />
          </ProjectFilterProvider>
        </AddProjectProvider>
      </NewIdeaProvider>
    </MemoryRouter>,
  );
}

describe("the Projects selector with two backends", () => {
  it("lists each machine's projects under its heading, in the machine's order, with Add project… last", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux"), project("m2", "hive")));
    fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe"), project("s2", "kiln")));
    show();
    const button = await screen.findByRole("button", { name: /Projects:/ });
    await waitFor(() => expect(button).toHaveAccessibleName("Projects: All projects"));
    await userEvent.click(button);
    const panel = document.getElementById(button.getAttribute("aria-controls")!)!;
    const rows = Array.from(panel.querySelectorAll("label, p, button")).map((el) => el.textContent!.replace(/\s+/g, " ").trim());
    expect(rows.map((text) => text.replace(/ ?\d+ · \d+.*$/, ""))).toEqual([
      "All projects",
      "mac",
      "flux",
      "hive",
      "studio",
      "lathe",
      "kiln",
      "+Add project…",
    ]);
    expect(within(panel).getByRole("button", { name: "Add project…" })).toBeInTheDocument();
  });

  it("heads a machine by its name, also on the line that says it hasn't answered", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
    fx.api(STUDIO).board.mockRejectedValue(new TypeError("Failed to fetch"));
    show();
    const button = await screen.findByRole("button", { name: /Projects/ });
    await waitFor(() => expect(button).toHaveAccessibleName("Projects: All projects"));
    await userEvent.click(button);
    expect(screen.getByText("Studio Mac")).toBeInTheDocument();
    expect(await screen.findByText("Can't reach Studio Mac yet. Its projects show once it answers.")).toBeInTheDocument();
  });

  it("shows a machine that hasn't answered as its heading and one line", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
    fx.api(STUDIO).board.mockRejectedValue(new TypeError("Failed to fetch"));
    show();
    const button = await screen.findByRole("button", { name: /Projects/ });
    await waitFor(() => expect(button).toHaveAccessibleName("Projects: All projects"));
    await userEvent.click(button);
    expect(screen.getByText("studio")).toBeInTheDocument();
    expect(await screen.findByText("Can't reach studio yet. Its projects show once it answers.")).toBeInTheDocument();
  });

  it("keeps one list of hidden ids across machines", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
    fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe")));
    show();
    const button = await screen.findByRole("button", { name: /Projects/ });
    await waitFor(() => expect(button).toHaveAccessibleName("Projects: All projects"));
    await userEvent.click(button);
    await userEvent.click(screen.getByRole("checkbox", { name: /lathe/ }));
    expect(JSON.parse(localStorage.getItem("hive.projectFilter")!)).toEqual(["m1"]);
    expect(button).toHaveAccessibleName("Projects: lathe");
  });
});
