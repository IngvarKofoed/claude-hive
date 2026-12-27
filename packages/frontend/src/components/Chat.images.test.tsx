import { useRef, useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joinImages } from "@hive/shared";
import { api } from "../api/client";
import { CardDockProvider } from "./cardDock";
import { cardDetail } from "./cardFixtures";
import { Chat } from "./Chat";
import { forgetSent, usePutBack } from "./escToStop";
import { document_, drop, imageId, paste, picture, stubImages } from "./imageTestUtils";
import { ImageTray } from "./ImageTray";
import { useImageTray } from "./useImageTray";
import { mockMedia } from "../test-setup";
import { PHONE_QUERY, TOUCH_QUERY } from "./phone";
import { TextBox } from "./ui/TextBox";

const detail = cardDetail({ lane: "refine" });
const reply = () => screen.getByLabelText("Your reply");
const send = () => screen.getByRole("button", { name: "Send" });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  forgetSent();
});

describe("Chat's reply box and images", () => {
  beforeEach(() => {
    vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
  });

  it("shows a pasted image as a thumbnail, enables Send with no words and posts the marker text", async () => {
    stubImages();
    render(<Chat detail={detail} streaming="" activity={null} framed />);
    expect(send()).toBeDisabled();
    paste(reply(), [picture()]);
    expect(await screen.findByRole("img", { name: "Image to send" })).toBeInTheDocument();
    await waitFor(() => expect(send()).toBeEnabled());
    await userEvent.click(send());
    expect(api.sendMessage).toHaveBeenCalledWith("c1", { text: joinImages("", [imageId(1)]) });
    // A successful send empties the box and its tray.
    await waitFor(() => expect(screen.queryByRole("img")).toBeNull());
  });

  it("sends words and images together, words first", async () => {
    stubImages();
    render(<Chat detail={detail} streaming="" activity={null} framed />);
    await userEvent.type(reply(), "Look at this");
    drop(reply(), [picture()]);
    await waitFor(() => expect(send()).toBeEnabled());
    await userEvent.click(send());
    expect(api.sendMessage).toHaveBeenCalledWith("c1", { text: joinImages("Look at this", [imageId(1)]) });
  });

  it("greys Send with the reason while an image uploads, and Enter sends nothing", async () => {
    const held = stubImages({ hold: true });
    render(<Chat detail={detail} streaming="" activity={null} framed />);
    await userEvent.type(reply(), "Look");
    drop(reply(), [picture()]);
    await waitFor(() => expect(held.upload).toHaveBeenCalled());
    expect(send()).toBeDisabled();
    expect(screen.getByText("Wait for the attachments to finish.")).toBeInTheDocument();
    await userEvent.type(reply(), "{Enter}");
    expect(api.sendMessage).not.toHaveBeenCalled();
    held.release();
    await waitFor(() => expect(send()).toBeEnabled());
    expect(screen.queryByText("Wait for the attachments to finish.")).toBeNull();
  });

  it("keeps the box and its tray when the server refuses the send", async () => {
    stubImages();
    vi.spyOn(api, "sendMessage").mockRejectedValue(new Error("An image in it is gone. Paste it again."));
    render(<Chat detail={detail} streaming="" activity={null} framed />);
    await userEvent.type(reply(), "Hi");
    paste(reply(), [picture()]);
    await waitFor(() => expect(send()).toBeEnabled());
    await userEvent.click(send());
    expect(await screen.findByText("An image in it is gone. Paste it again.")).toBeInTheDocument();
    expect(reply()).toHaveValue("Hi");
    expect(screen.getByRole("img")).toBeInTheDocument();
  });

  it("attaches a dropped PDF as a file chip, and Send posts its file marker", async () => {
    stubImages();
    const file = { id: imageId(7), bytes: 1, name: "notes.pdf" };
    vi.spyOn(api, "uploadFile").mockResolvedValue(file);
    render(<Chat detail={detail} streaming="" activity={null} framed />);
    await userEvent.type(reply(), "Read this");
    drop(reply(), [document_("notes.pdf")]);
    expect(await screen.findByText("notes.pdf")).toBeInTheDocument();
    await waitFor(() => expect(send()).toBeEnabled());
    await userEvent.click(send());
    expect(api.uploadFile).toHaveBeenCalledWith("notes.pdf", expect.any(String));
    expect(api.sendMessage).toHaveBeenCalledWith("c1", { text: joinImages("Read this", [], [file]) });
  });

  it("in the phone's dock, the photo button starts the row and its picks fill the tray, and Send posts them", async () => {
    stubImages();
    mockMedia({ [PHONE_QUERY]: true, [TOUCH_QUERY]: true });
    const slot = document.createElement("div");
    document.body.appendChild(slot);
    render(
      <CardDockProvider value={{ slot, scroller: null }}>
        <Chat detail={detail} streaming="" activity={null} docked />
      </CardDockProvider>,
    );
    const button = await screen.findByRole("button", { name: "Add a photo or file" });
    expect(button.nextElementSibling?.tagName).not.toBe("TEXTAREA"); // the hidden file input follows the button
    await userEvent.upload(screen.getByTestId("photo-input"), picture("a.jpg", "image/jpeg"));
    await waitFor(() => expect(send()).toBeEnabled());
    await userEvent.click(send());
    expect(api.sendMessage).toHaveBeenCalledWith("c1", { text: joinImages("", [imageId(1)]) });
    slot.remove();
  });
});

function PutBack({ text }: { text: string }) {
  const [words, setWords] = useState("");
  const tray = useImageTray();
  const ref = useRef<HTMLTextAreaElement>(null);
  const putBack = usePutBack(ref, setWords, tray);
  return (
    <div {...tray.handlers}>
      <TextBox ref={ref} aria-label="Box" value={words} onChange={(e) => setWords(e.target.value)} onSend={() => {}} canSend={false} />
      <ImageTray tray={tray} />
      <p data-testid="ids">{tray.ids.join(",")}</p>
      <button onClick={() => putBack(text)}>Put back</button>
    </div>
  );
}

describe("Esc's put-back with images", () => {
  it("refills the box with the words and the tray with the images", () => {
    stubImages();
    render(<PutBack text={joinImages("Fix the font", [imageId(3), imageId(4)])} />);
    fireEvent.click(screen.getByRole("button", { name: "Put back" }));
    expect(screen.getByLabelText("Box")).toHaveValue("Fix the font");
    expect(screen.getByTestId("ids")).toHaveTextContent(`${imageId(3)},${imageId(4)}`);
    expect(screen.getAllByRole("img", { name: "Image to send" })).toHaveLength(2);
  });

  it("leaves the box alone when a file is already attached", async () => {
    stubImages();
    vi.spyOn(api, "uploadFile").mockResolvedValue({ id: imageId(9), bytes: 1, name: "app.log" });
    render(<PutBack text={joinImages("Old words", [imageId(3)])} />);
    drop(screen.getByLabelText("Box"), [new File(["x"], "app.log", { type: "text/plain" })]);
    expect(await screen.findByText("app.log")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Put back" }));
    expect(screen.getByLabelText("Box")).toHaveValue("");
    expect(screen.getByTestId("ids")).toHaveTextContent("");
    expect(screen.getByText("app.log")).toBeInTheDocument();
  });

  it("puts back images alone", () => {
    stubImages();
    render(<PutBack text={joinImages("", [imageId(3)])} />);
    fireEvent.click(screen.getByRole("button", { name: "Put back" }));
    expect(screen.getByLabelText("Box")).toHaveValue("");
    expect(screen.getByTestId("ids")).toHaveTextContent(imageId(3));
  });
});
