import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectSummary } from "@hive/shared";

vi.mock("../components/Header", () => ({ Header: () => null }));

import { api } from "../api/client";
import { AddProjectProvider } from "../components/addProjectContext";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { NewIdeaProvider } from "../components/newIdeaContext";
import { Projects } from "./Projects";

const project = (id: string, name: string, color: ProjectSummary["color"] = "blue"): ProjectSummary => ({
  id,
  name,
  path: `~/work/${name}`,
  trustWarning: false,
  notify: true,
  notifyPhone: true,
  icon: null,
  color,
});
const flux = project("p1", "flux");
const sindri = project("s1", "sindri");

afterEach(() => vi.restoreAllMocks());

function setup() {
  const fx = installBackends([MAC, STUDIO]);
  const rulebook = { path: "docs/hive/rulebook.md", blob: null, groups: [], unread: 0, changed: null };
  vi.spyOn(api, "rulebook").mockResolvedValue(rulebook);
  vi.spyOn(api, "roles").mockResolvedValue({ roles: [] });
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
  fx.api(STUDIO).rulebook.mockResolvedValue(rulebook);
  fx.api(STUDIO).roles.mockResolvedValue({ roles: [] });
  fx.api(STUDIO).listProjects.mockResolvedValue({ projects: [sindri] });
  render(
    <MemoryRouter>
      <NewIdeaProvider>
        <AddProjectProvider>
          <Projects />
        </AddProjectProvider>
      </NewIdeaProvider>
    </MemoryRouter>,
  );
  return fx;
}

describe("Projects page with several backends", () => {
  it("puts each machine's panels under its heading, the page's own first", async () => {
    setup();
    const mac = await screen.findByRole("region", { name: "mac" });
    const studio = await screen.findByRole("region", { name: "studio" });
    expect(within(mac).getByRole("region", { name: "flux" })).toBeInTheDocument();
    expect(within(studio).getByRole("region", { name: "sindri" })).toBeInTheDocument();
    expect(within(mac).queryByRole("region", { name: "sindri" })).toBeNull();
    expect(mac.compareDocumentPosition(studio) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("sends a color change on studio's panel to studio's API", async () => {
    const fx = setup();
    const update = fx.api(STUDIO).updateProject.mockResolvedValue({ ...sindri, color: "green" });
    const own = vi.spyOn(api, "updateProject");
    const panel = await screen.findByRole("region", { name: "sindri" });
    await userEvent.click(within(panel).getByRole("radio", { name: "Green" }));
    expect(update).toHaveBeenCalledWith("s1", "green");
    expect(own).not.toHaveBeenCalled();
  });

  it("removes through studio's API too, counting the cards there", async () => {
    const fx = setup();
    const count = fx.api(STUDIO).projectRemoval.mockResolvedValue({ cards: 0, unlanded: 0, chats: 0 });
    const remove = fx.api(STUDIO).removeProject.mockResolvedValue({ left: [] } as never);
    const panel = await screen.findByRole("region", { name: "sindri" });
    await userEvent.click(within(panel).getByRole("button", { name: "Remove project" }));
    await screen.findByText(/^Remove sindri\?/);
    await userEvent.click(within(panel).getByRole("button", { name: "Remove" }));
    expect(count).toHaveBeenCalledWith("s1");
    expect(remove).toHaveBeenCalledWith("s1");
    await waitFor(() => expect(screen.queryByRole("region", { name: "sindri" })).toBeNull());
  });

  it("says a backend that hasn't answered can't be reached yet, and still shows the others", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "rulebook").mockResolvedValue({ path: "p", blob: null, groups: [], unread: 0, changed: null });
    vi.spyOn(api, "roles").mockResolvedValue({ roles: [] });
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
    fx.api(STUDIO).listProjects.mockRejectedValue(new TypeError("Failed to fetch"));
    render(
      <MemoryRouter>
        <NewIdeaProvider>
          <AddProjectProvider>
            <Projects />
          </AddProjectProvider>
        </NewIdeaProvider>
      </MemoryRouter>,
    );
    await screen.findByRole("region", { name: "flux" });
    expect(await screen.findByText("Can't reach studio yet. Its projects show once it answers.")).toBeInTheDocument();
  });
});
