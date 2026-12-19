import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { CardSummary, ProjectIdea, ProjectSummary } from "@hive/shared";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { BackendScope } from "../components/backendScope";
import { Ideas } from "./Ideas";

vi.mock("../components/Header", () => ({ Header: () => null }));
vi.mock("../components/AddIdea", () => ({ AddIdea: () => null }));

const project = { id: "p1", name: "flux", path: "/r/p1", trustWarning: false, color: "blue", notify: true, notifyPhone: true, icon: null } as ProjectSummary;
const idea: ProjectIdea = {
  card: { id: "c1", projectId: "p1", title: "One", lane: "ideas", state: "needs-you", moveError: null, waitsFor: null } as CardSummary,
  text: "Text of One",
  fromChat: null,
};

// docs/specs/2026-12-19-several-backends-in-one-page.md, The backend scope: the Ideas page of an unreachable backend.
describe("the Ideas page of a backend that can't be reached", () => {
  it("greys Start, Edit and Delete with the reason, and still lists the ideas", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.api(STUDIO).projectIdeas.mockResolvedValue({ project, ideas: [idea] });
    render(
      <MemoryRouter initialEntries={["/projects/p1/ideas"]}>
        <BackendScope backend={STUDIO}>
          <Routes>
            <Route path="/projects/:projectId/ideas" element={<Ideas />} />
          </Routes>
        </BackendScope>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Text of One")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
    expect(screen.getByRole("link", { name: "One" })).toHaveAttribute("href", "/on/studio/cards/c1");
    fx.setReach(STUDIO, "unreachable");
    for (const name of ["Start", "Edit", "Delete"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute("title", "Can't reach studio.");
    }
    expect(screen.getByText("Can't reach studio.", { selector: "p" })).toBeInTheDocument();
  });
});
