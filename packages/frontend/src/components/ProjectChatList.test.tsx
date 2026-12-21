import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { ProjectChatSummary } from "@hive/shared";
import { ProjectChatList } from "./ProjectChatList";

const chat = (scratchFiles: number): ProjectChatSummary => ({
  id: "ch1", projectId: "p1", title: "Layout", state: "idle", updatedAt: new Date().toISOString(), scratchFiles,
});

async function ask(scratchFiles: number) {
  render(
    <MemoryRouter>
      <ProjectChatList projectId="p1" chats={[chat(scratchFiles)]} currentId="ch1" onNew={() => {}} onDeleted={() => {}} />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Delete Layout" }));
  return screen.getByRole("group", { name: "Delete this chat" });
}

describe("ProjectChatList's Delete question", () => {
  it("names a single file", async () => {
    expect(await ask(1)).toHaveTextContent("Delete this chat? Ideas made from it keep their copy. Its 1 file is deleted too.");
  });

  it("names several files", async () => {
    expect(await ask(4)).toHaveTextContent("Its 4 files are deleted too.");
  });

  it("says nothing of files when there are none", async () => {
    const question = await ask(0);
    expect(question).toHaveTextContent("Delete this chat? Ideas made from it keep their copy.");
    expect(question).not.toHaveTextContent("deleted too");
  });
});
