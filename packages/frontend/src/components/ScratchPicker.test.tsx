import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joinImages, type CardSummary, type IdeaDraft, type ScratchFilesResponse } from "@hive/shared";
import { api } from "../api/client";
import { mockMedia } from "../test-setup";
import { imageId, stubImages } from "./imageTestUtils";
import { IdeaDraftForm } from "./IdeaDraftForm";
import { PhaseListForm } from "./PhaseListForm";
import { PHONE_QUERY } from "./phone";

beforeEach(() => {
  vi.spyOn(api, "waitOptions").mockResolvedValue({ options: [] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const file = (path: string) => ({ path, bytes: 10, modifiedAt: "t", image: /\.(png|svg)$/.test(path) });
const listing = (...paths: string[]): ScratchFilesResponse => ({ files: paths.map(file), more: 0, stopped: false });

function stubFetch() {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: () => Promise.resolve(new Blob(["x"], { type: "image/png" })) });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const ready: IdeaDraft = { status: "ready", kind: "idea", title: "Font", text: "Adjustable.", reason: "", phases: [] };

describe("Chat's files in the idea form", () => {
  it("puts a ticked picture in the box's tray, and the idea is sent with its marker", async () => {
    stubImages();
    const fetchMock = stubFetch();
    vi.spyOn(api, "chatFiles").mockResolvedValue(listing("cell.png", "notes.md", "pics/b.png"));
    const newCard = vi.spyOn(api, "newCard").mockResolvedValue({ id: "c2" } as CardSummary);
    render(<IdeaDraftForm projectId="p1" chatId="ch1" draft={ready} onChanged={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Chat's files" }));
    const popover = screen.getByRole("dialog", { name: "Chat's files" });
    expect(popover).toHaveAttribute("data-takes-escape");
    // Pictures only.
    expect(await within(popover).findByRole("checkbox", { name: /cell\.png/ })).toBeInTheDocument();
    expect(within(popover).queryByText("notes.md")).toBeNull();
    const add = within(popover).getByRole("button", { name: "Add" });
    expect(add).toBeDisabled();
    await userEvent.click(within(popover).getByRole("checkbox", { name: /cell\.png/ }));
    await userEvent.click(add);
    expect(fetchMock).toHaveBeenCalledWith("/api/chats/ch1/files/cell.png");
    await waitFor(() => expect(screen.getAllByRole("img", { name: "Image to send" })).toHaveLength(1));
    expect(screen.queryByRole("dialog", { name: "Chat's files" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(newCard).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: joinImages("Adjustable.", [imageId(1)]), chatId: "ch1" });
  });

  it("says so when the folder has no pictures, and Esc closes the popover first", async () => {
    stubImages();
    vi.spyOn(api, "chatFiles").mockResolvedValue(listing("notes.md"));
    render(<IdeaDraftForm projectId="p1" chatId="ch1" draft={ready} onChanged={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Chat's files" }));
    expect(await screen.findByText("No pictures in this chat's folder yet.")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Chat's files" })).toBeNull();
  });

  it("opens as a sheet on the phone", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    stubImages();
    vi.spyOn(api, "chatFiles").mockResolvedValue(listing("cell.png"));
    render(<IdeaDraftForm projectId="p1" chatId="ch1" draft={ready} onChanged={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Chat's files" }));
    const sheet = await screen.findByRole("dialog", { name: "Chat's files" });
    expect(sheet.tagName).toBe("DIALOG");
    expect(await within(sheet).findByRole("checkbox", { name: /cell\.png/ })).toBeInTheDocument();
  });
});

describe("Chat's files in each phase's box", () => {
  it("adds to the box of the phase it was pressed in", async () => {
    stubImages();
    stubFetch();
    vi.spyOn(api, "chatFiles").mockResolvedValue(listing("cell.png"));
    const addPhases = vi.spyOn(api, "addPhases").mockResolvedValue(undefined as never);
    const phases: IdeaDraft = {
      status: "ready", kind: "phases", title: "", text: "", reason: "",
      phases: [{ title: "One", text: "First." }, { title: "Two", text: "Second." }],
    };
    render(<PhaseListForm projectId="p1" chatId="ch1" draft={phases} onChanged={() => {}} />);
    const buttons = screen.getAllByRole("button", { name: "Chat's files" });
    expect(buttons).toHaveLength(2);
    await userEvent.click(buttons[1]!);
    await userEvent.click(await screen.findByRole("checkbox", { name: /cell\.png/ }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Chat's files" })).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.getAllByRole("img", { name: "Image to send" })).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(addPhases).toHaveBeenCalledWith("ch1", {
      phases: [{ title: "One", text: "First." }, { title: "Two", text: joinImages("Second.", [imageId(1)]) }],
    });
  });
});
