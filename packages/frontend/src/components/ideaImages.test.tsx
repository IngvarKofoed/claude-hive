import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  joinImages, type BoardResponse, type CardDetail, type CardSummary, type IdeaDraft, type ProjectIdea, type ProjectSummary,
  type WaitLink,
} from "@hive/shared";

vi.mock("../api/events", () => ({ useHiveEvents: () => {}, useStreamOpen: () => {}, subscribe: () => () => {}, onStreamOpen: () => () => {} }));

import { api } from "../api/client";
import { drop, imageId, paste, picture, stubImages } from "./imageTestUtils";
import { IdeaDraftForm } from "./IdeaDraftForm";
import { IdeaItem, type IdeaMode } from "./IdeaItem";
import { IdeaPanel } from "./IdeaPanel";
import { NewIdea } from "./NewIdea";
import { NewIdeaProvider } from "./newIdeaContext";
import { PhaseListForm } from "./PhaseListForm";

beforeEach(() => {
  vi.spyOn(api, "waitOptions").mockResolvedValue({ options: [] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const stored = joinImages("Make it bigger.", [imageId(5), imageId(6)]);

describe("New idea", () => {
  it("accepts an idea of images alone and posts joinImages(words, ids)", async () => {
    stubImages();
    const project = { id: "p1", name: "flux", path: "/r/p1", color: "blue" } as ProjectSummary;
    vi.spyOn(api, "board").mockResolvedValue({ projects: [project], cards: [], chats: [] } as BoardResponse);
    const newCard = vi.spyOn(api, "newCard").mockResolvedValue({ id: "c9", lane: "ideas" } as CardSummary);
    render(
      <NewIdeaProvider>
        <NewIdea />
      </NewIdeaProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "New idea" }));
    await userEvent.type(await screen.findByLabelText("Title"), "A sketch");
    const add = screen.getByRole("button", { name: "Add" });
    expect(add).toBeDisabled();
    paste(screen.getByLabelText("Idea"), [picture()]);
    await waitFor(() => expect(add).toBeEnabled());
    await userEvent.click(add);
    expect(newCard).toHaveBeenCalledWith({ projectId: "p1", title: "A sketch", text: joinImages("", [imageId(1)]) });
  });
});

describe("IdeaItem's Edit", () => {
  const project = { id: "p1", name: "flux", path: "/r/p1", color: "blue" } as ProjectSummary;
  const idea: ProjectIdea = {
    card: { id: "c1", projectId: "p1", title: "Bigger font", lane: "ideas", moveError: null, waitsFor: null } as CardSummary,
    text: stored,
    fromChat: null,
  };
  function Harness() {
    const [mode, setMode] = useState<IdeaMode>("view");
    return (
      <MemoryRouter>
        <ul>
          <IdeaItem idea={idea} project={project} mode={mode} onMode={setMode} onStarted={() => {}} onDeleted={() => {}} />
        </ul>
      </MemoryRouter>
    );
  }

  it("fills the tray from the stored markers, shows only the words in the box, and saves them joined", async () => {
    stubImages();
    const update = vi.spyOn(api, "updateIdea").mockResolvedValue(undefined as never);
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByLabelText("Idea")).toHaveValue("Make it bigger.");
    expect(screen.getAllByRole("img", { name: "Image to send" })).toHaveLength(2);
    // Drop the first image and change the words.
    await userEvent.click(screen.getAllByRole("button", { name: "Remove image" })[0]!);
    await userEvent.type(screen.getByLabelText("Idea"), " Much.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(update).toHaveBeenCalledWith("c1", { title: "Bigger font", text: joinImages("Make it bigger. Much.", [imageId(6)]), waitsFor: null });
  });
});

describe("IdeaPanel", () => {
  const detail = { id: "c1", projectId: "p1", ideaTitle: "Bigger font", ideaText: stored, waitsFor: null } as unknown as CardDetail;
  function Harness() {
    const [text, setText] = useState(detail.ideaText);
    const [waitsFor, setWaitsFor] = useState<WaitLink | null>(null);
    return (
      <>
        <IdeaPanel
          detail={detail} title="Bigger font" text={text} onTitle={() => {}} onText={setText}
          waitsFor={waitsFor} onWaitsFor={setWaitsFor} onChanged={() => {}}
        />
        <p data-testid="text">{text}</p>
      </>
    );
  }

  it("fills the tray from the idea's markers, with the words alone in the box", async () => {
    stubImages();
    render(<Harness />);
    expect(screen.getByLabelText("Idea")).toHaveValue("Make it bigger.");
    await waitFor(() => expect(screen.getAllByRole("img", { name: "Image to send" })).toHaveLength(2));
    await userEvent.click(screen.getAllByRole("button", { name: "Remove image" })[1]!);
    await waitFor(() => expect(screen.getByTestId("text").textContent).toBe(joinImages("Make it bigger.", [imageId(5)])));
  });
});

describe("the draft forms", () => {
  const ready: IdeaDraft = { status: "ready", kind: "idea", title: "Font", text: "Adjustable.", reason: "", phases: [] };

  it("Make it an idea says how many of the chat's images go with the copy, and posts the images with the text", async () => {
    stubImages();
    const newCard = vi.spyOn(api, "newCard").mockResolvedValue({ id: "c2" } as CardSummary);
    render(<IdeaDraftForm projectId="p1" chatId="ch1" draft={ready} onChanged={() => {}} chatImages={2} />);
    expect(screen.getByText("The chat goes with the idea as a copy, and its 2 images with it.")).toBeInTheDocument();
    drop(screen.getByLabelText("Idea"), [picture()]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(newCard).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: joinImages("Adjustable.", [imageId(1)]), chatId: "ch1" });
  });

  it("says nothing about the chat's images when it holds none, and names a single one", () => {
    stubImages();
    const { rerender } = render(<IdeaDraftForm projectId="p1" chatId="ch1" draft={ready} onChanged={() => {}} />);
    expect(screen.queryByText(/goes with the idea as a copy/)).toBeNull();
    rerender(<IdeaDraftForm projectId="p1" chatId="ch1" draft={ready} onChanged={() => {}} chatImages={1} />);
    expect(screen.getByText("The chat goes with the idea as a copy, and its image with it.")).toBeInTheDocument();
  });

  it("a failed Add & start shows the idea's images in the locked tray, and its words alone in the box", async () => {
    stubImages();
    const failed: IdeaDraft = {
      status: "start-failed", kind: "idea", title: "Font", text: stored, reason: "Setup failed", cardId: "c9", phases: [],
    };
    const { rerender } = render(<IdeaDraftForm projectId="p1" chatId="ch1" draft={ready} onChanged={() => {}} />);
    rerender(<IdeaDraftForm projectId="p1" chatId="ch1" draft={failed} onChanged={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Added to Ideas, but it didn't start: Setup failed");
    expect(screen.getByLabelText("Idea")).toHaveValue("Make it bigger.");
    await waitFor(() => expect(screen.getAllByRole("img", { name: "Image to send" })).toHaveLength(2));
    expect(screen.getAllByRole("img", { name: "Image to send" }).map((img) => img.getAttribute("src")))
      .toEqual([`/api/images/${imageId(5)}`, `/api/images/${imageId(6)}`]);
    for (const remove of screen.getAllByRole("button", { name: "Remove image" })) expect(remove).toBeDisabled();
  });

  it("Make it phases says it for each idea, and each phase has its own tray", async () => {
    stubImages();
    const phases: IdeaDraft = {
      status: "ready", kind: "phases", title: "", text: "", reason: "",
      phases: [{ title: "One", text: "First." }, { title: "Two", text: "Second." }],
    };
    const addPhases = vi.spyOn(api, "addPhases").mockResolvedValue(undefined as never);
    render(<PhaseListForm projectId="p1" chatId="ch1" draft={phases} onChanged={() => {}} chatImages={2} />);
    expect(screen.getByText("The chat goes with each idea as a copy, and its 2 images with it.")).toBeInTheDocument();
    drop(screen.getByLabelText("Idea of phase 2"), [picture()]);
    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(addPhases).toHaveBeenCalledWith("ch1", {
      phases: [{ title: "One", text: "First." }, { title: "Two", text: joinImages("Second.", [imageId(1)]) }],
    });
  });
});
