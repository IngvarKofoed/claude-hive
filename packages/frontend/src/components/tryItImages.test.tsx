import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { joinImages, type CardDetail, type PendingItem } from "@hive/shared";
import { api } from "../api/client";
import { cardDetail } from "./cardFixtures";
import { drop, imageId, paste, picture, stubImages } from "./imageTestUtils";
import { laneActionsFor, type LaneActionCalls } from "./laneActions";
import { PendingCard } from "./PendingCard";
import { TryItFeedback } from "./TryItFeedback";
import { trayHolds, useImageTray } from "./useImageTray";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Holds the box's words and images and builds the calls as Card.tsx's TryItView does. */
function Harness({ detail }: { detail: CardDetail }) {
  const [text, setText] = useState("");
  const tray = useImageTray();
  const actions = laneActionsFor(detail, { hasFeedback: text.trim() !== "" || trayHolds(tray), imagesBusy: tray.busy });
  const calls: LaneActionCalls = {
    "send-back": async () => {
      await api.feedback(detail.id, joinImages(text, tray.ids, tray.files));
      setText("");
      tray.clear();
    },
  };
  return <TryItFeedback detail={detail} text={text} setText={setText} tray={tray} actions={actions} calls={calls} onMoved={() => {}} />;
}

const tryit = (over: Partial<CardDetail> = {}) => cardDetail({ lane: "tryit", branch: "hive/c1", ...over });
const box = () => screen.getByLabelText("What you found");
const sendBack = () => screen.getByRole("button", { name: "Send back" });

describe("Try it's Send back with images", () => {
  it("is enabled with images alone and sends them as marker lines", async () => {
    stubImages();
    const feedback = vi.spyOn(api, "feedback").mockResolvedValue({} as never);
    render(<Harness detail={tryit()} />);
    expect(screen.getByRole("button", { name: "Accept & land on main" })).toBeEnabled();
    paste(box(), [picture()]);
    await waitFor(() => expect(sendBack()).toBeEnabled());
    // With feedback in the box, Accept & land on main greys.
    expect(screen.getByRole("button", { name: "Accept & land on main" })).toBeDisabled();
    await userEvent.click(sendBack());
    expect(feedback).toHaveBeenCalledWith("c1", joinImages("", [imageId(1)]));
    await waitFor(() => expect(screen.queryByRole("img")).toBeNull());
  });

  it("is enabled with a file alone, greys Accept & land on main, and sends its marker", async () => {
    stubImages();
    const file = { id: imageId(8), bytes: 1, name: "app.log" };
    vi.spyOn(api, "uploadFile").mockResolvedValue(file);
    const feedback = vi.spyOn(api, "feedback").mockResolvedValue({} as never);
    render(<Harness detail={tryit()} />);
    drop(box(), [new File(["x"], "app.log", { type: "text/plain" })]);
    await waitFor(() => expect(sendBack()).toBeEnabled());
    expect(screen.getByRole("button", { name: "Accept & land on main" })).toBeDisabled();
    await userEvent.click(sendBack());
    expect(feedback).toHaveBeenCalledWith("c1", joinImages("", [], [file]));
  });

  it("greys while an image uploads, with the reason, and Enter does nothing", async () => {
    const held = stubImages({ hold: true });
    const feedback = vi.spyOn(api, "feedback").mockResolvedValue({} as never);
    render(<Harness detail={tryit()} />);
    await userEvent.type(box(), "It crashes");
    drop(box(), [picture()]);
    await waitFor(() => expect(held.upload).toHaveBeenCalled());
    expect(sendBack()).toBeDisabled();
    expect(screen.getByText("Wait for the attachments to finish.")).toBeInTheDocument();
    await userEvent.type(box(), "{Enter}");
    expect(feedback).not.toHaveBeenCalled();
    held.release();
    await waitFor(() => expect(sendBack()).toBeEnabled());
  });

  it("Edit after a failed pick refills the box and the tray from the stored words", async () => {
    stubImages();
    vi.spyOn(api, "editSendBack").mockResolvedValue({} as never);
    render(<Harness detail={tryit({ sendBack: { text: joinImages("Not per printer", [imageId(8)]) } })} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(box()).toHaveValue("Not per printer"));
    expect(screen.getByRole("img", { name: "Image to send" })).toHaveAttribute("src", `/api/images/${imageId(8)}`);
  });
});

describe("a question's own words with images", () => {
  const question: PendingItem = {
    id: "q1",
    kind: "question",
    questions: [{ question: "Which one?", header: "Pick", multiSelect: false, options: [{ label: "A", description: "" }, { label: "B", description: "" }] }],
  };

  it("sends joinImages(words, ids) as that answer, and an option sends none", async () => {
    stubImages();
    const answer = vi.fn().mockResolvedValue(undefined);
    render(<PendingCard item={question} onError={() => {}} answer={answer} />);
    const own = screen.getByLabelText("Your own words for: Which one?");
    await userEvent.type(own, "This one");
    drop(own, [picture()]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(answer).toHaveBeenCalledWith("q1", { answers: { "Which one?": joinImages("This one", [imageId(1)]) } });
  });

  it("an option picked after images drops them, and sends the bare label", async () => {
    stubImages();
    const answer = vi.fn().mockResolvedValue(undefined);
    render(<PendingCard item={question} onError={() => {}} answer={answer} />);
    drop(screen.getByLabelText("Your own words for: Which one?"), [picture()]);
    // Once the upload is done, so the field has reported the image's marker before the pick.
    await waitFor(() => expect(screen.getByRole("img").closest("li")).toHaveAttribute("data-state", "ready"));
    await userEvent.click(screen.getByRole("button", { name: "B" }));
    expect(screen.queryByRole("img")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(answer).toHaveBeenCalledWith("q1", { answers: { "Which one?": "B" } });
  });
});
