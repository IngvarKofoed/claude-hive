import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { ProjectChatDetail } from "@hive/shared";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { BackendScope } from "../components/backendScope";
import { ProjectChat } from "./ProjectChat";

vi.mock("../components/Header", () => ({ Header: () => null }));

const chat = {
  id: "c1", projectId: "p1", title: "How does it work", state: "idle", updatedAt: "2026-12-19T10:00:00Z",
  projectName: "flux",
  chat: [{ kind: "message", id: "m1", at: "t", from: "you", text: "Hello" }],
  pending: null, turnRunning: false, draft: null,
} as unknown as ProjectChatDetail;

// docs/specs/2026-12-19-several-backends-in-one-page.md, The backend scope: a project chat of an unreachable backend.
describe("a project chat of a backend that can't be reached", () => {
  it("greys Send with the reason and keeps the reply box editable", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.api(STUDIO).projectChats.mockResolvedValue({ projectName: "flux", chats: [chat] });
    fx.api(STUDIO).projectChat.mockResolvedValue(chat);
    render(
      <MemoryRouter initialEntries={["/projects/p1/chat/c1"]}>
        <BackendScope backend={STUDIO}>
          <Routes>
            <Route path="/projects/:projectId/chat/:chatId" element={<ProjectChat />} />
          </Routes>
        </BackendScope>
      </MemoryRouter>,
    );
    const box = await screen.findByLabelText("Your message");
    await userEvent.type(box, "hi");
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    fx.setReach(STUDIO, "unreachable");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toHaveAttribute("title", "Can't reach studio.");
    await userEvent.type(box, " more");
    expect(box).toHaveValue("hi more");
  });
});
