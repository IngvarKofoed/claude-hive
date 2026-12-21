import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectChatDetail } from "@hive/shared";
import { api } from "../api/client";
import { mockMedia } from "../test-setup";
import { forgetSent } from "./escToStop";
import { PHONE_QUERY } from "./phone";
import { ProjectChatPane } from "./ProjectChatPane";

afterEach(() => {
  vi.restoreAllMocks();
  forgetSent();
});

const detail = {
  id: "ch1", projectId: "p1", title: "T", state: "idle", updatedAt: "t", scratchFiles: 1, projectName: "flux",
  chat: [{ kind: "message", id: "m1", at: "t", from: "project-chat", text: "Made it.", files: ["a.txt"], filesGone: [] }],
  pending: null, turnRunning: false, draft: null,
} as ProjectChatDetail;

function pane() {
  render(
    <MemoryRouter>
      <ProjectChatPane
        projectId="p1" chatId="ch1" live={{ detail, streaming: "", activity: null }} onCreated={() => {}} onChanged={() => {}}
      />
    </MemoryRouter>,
  );
}

describe("ProjectChatPane's files", () => {
  it("opens the Files sheet from a Files button on the phone", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "chatFiles").mockResolvedValue({ files: [{ path: "a.txt", bytes: 2048, modifiedAt: "t", image: false }], more: 0, stopped: false });
    pane();
    await userEvent.click(screen.getByRole("button", { name: "Files" }));
    const sheet = await screen.findByRole("dialog", { name: "Files" });
    expect(await within(sheet).findByText("2.0 KB")).toBeInTheDocument();
    expect(within(sheet).getByRole("link", { name: "a.txt" })).toHaveAttribute("href", "/api/chats/ch1/files/a.txt");
  });

  it("shows the reply's files under its text, and no Files button above the phone", () => {
    mockMedia({ [PHONE_QUERY]: false });
    pane();
    expect(screen.getByRole("link", { name: "a.txt" })).toHaveAttribute("href", "/api/chats/ch1/files/a.txt");
    expect(screen.queryByRole("button", { name: "Files" })).toBeNull();
  });
});
