import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { joinImages, type ProjectChatSummary } from "@hive/shared";
import { api } from "../api/client";
import { forgetSent } from "./escToStop";
import { drop, imageId, picture, stubImages } from "./imageTestUtils";
import { ProjectChatPane } from "./ProjectChatPane";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  forgetSent();
});

describe("ProjectChatPane with images", () => {
  it("sends a new chat's first message as images alone, and greys Send while one uploads", async () => {
    const held = stubImages({ hold: true });
    const made = { id: "ch1", projectId: "p1", title: "x" } as ProjectChatSummary;
    const create = vi.spyOn(api, "newProjectChat").mockResolvedValue(made);
    const onCreated = vi.fn();
    render(
      <MemoryRouter>
        <ProjectChatPane projectId="p1" chatId={undefined} live={null} onCreated={onCreated} onChanged={() => {}} />
      </MemoryRouter>,
    );
    const send = screen.getByRole("button", { name: "Send" });
    expect(send).toBeDisabled();
    drop(screen.getByLabelText("Your message"), [picture()]);
    await waitFor(() => expect(held.upload).toHaveBeenCalled());
    expect(send).toBeDisabled();
    expect(screen.getByText("Wait for the attachments to finish.")).toBeInTheDocument();
    held.release();
    await waitFor(() => expect(send).toBeEnabled());
    await userEvent.click(send);
    expect(create).toHaveBeenCalledWith("p1", { text: joinImages("", [imageId(1)]) });
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(made));
  });
});
