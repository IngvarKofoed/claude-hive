import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { document_, drop, imageId, paste, picture, stubImages } from "./imageTestUtils";
import { ImageField } from "./ImageTray";
import { PhotoButton } from "./PhotoButton";
import { prepareImage } from "./images";
import { mockMedia } from "../test-setup";
import { TOUCH_QUERY } from "./phone";
import { useImageTray, WAIT_FOR_IMAGES } from "./useImageTray";
import { TextBox } from "./ui/TextBox";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Box() {
  const tray = useImageTray();
  return (
    <div>
      <ImageField tray={tray} label="Words" htmlFor="w">
        <TextBox id="w" onSend={() => {}} canSend={false} />
        <PhotoButton tray={tray} variant="form" />
      </ImageField>
      <p data-testid="ids">{tray.ids.join(",")}</p>
      <p data-testid="busy">{String(tray.busy)}</p>
      <p data-testid="files">{tray.files.map((f) => `${f.id}|${f.bytes}|${f.name}`).join(",")}</p>
      <button onClick={() => tray.set([imageId(7)])}>Refill</button>
      <button onClick={() => tray.set([], [{ id: imageId(8), bytes: 2048, name: "old.pdf" }])}>RefillFile</button>
      <button onClick={() => tray.clear()}>Clear</button>
    </div>
  );
}
const box = () => screen.getByLabelText("Words");

describe("useImageTray", () => {
  beforeEach(() => {
    stubImages();
  });

  it("takes a pasted image: a thumbnail with its ready id, and the paste's default is prevented", async () => {
    render(<Box />);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [picture()], types: ["Files"], items: [] } });
    box().dispatchEvent(event);
    await waitFor(() => expect(screen.getByTestId("ids")).toHaveTextContent(imageId(1)));
    expect(event.defaultPrevented).toBe(true);
    expect(screen.getByRole("img", { name: "Image to send" })).toHaveAttribute("src", "blob:image-1");
    expect(api.uploadImage).toHaveBeenCalledTimes(1);
    expect(api.uploadImage).toHaveBeenCalledWith(btoa("x"), undefined, undefined);
  });

  it("pastes text only when the clipboard holds plain text and HTML beside the picture", async () => {
    render(<Box />);
    paste(box(), [picture()], ["Files", "text/plain", "text/html"]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("img")).toBeNull();
    expect(api.uploadImage).not.toHaveBeenCalled();
  });

  it("adds the image when the clipboard holds a file name or HTML alone beside it", async () => {
    render(<Box />);
    paste(box(), [picture()], ["Files", "text/plain"]);
    paste(box(), [picture("b.png")], ["Files", "text/html"]);
    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(2));
  });

  it("leaves a paste with no picture alone", () => {
    render(<Box />);
    paste(box(), [], ["text/plain"]);
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("rings the box and says so while files are dragged over it, and stops on leave", () => {
    const { container } = render(<Box />);
    fireEvent.dragOver(box(), { dataTransfer: { types: ["Files"], files: [] } });
    expect(screen.getByText("Drop to add it")).toBeInTheDocument();
    expect(container.querySelector("[data-dragging]")).not.toBeNull();
    fireEvent.dragLeave(box(), { relatedTarget: document.body });
    expect(screen.queryByText("Drop to add it")).toBeNull();
  });

  it("takes a dropped PDF as a file chip, uploaded with its name, listed in files", async () => {
    const up = vi.spyOn(api, "uploadFile").mockResolvedValue({ id: imageId(20), bytes: 1, name: "notes.pdf" });
    render(<Box />);
    drop(box(), [document_("notes.pdf")]);
    await waitFor(() => expect(screen.getByTestId("files")).toHaveTextContent(`${imageId(20)}|1|notes.pdf`));
    expect(up).toHaveBeenCalledWith("notes.pdf", btoa("x"));
    expect(screen.getByText("notes.pdf")).toBeInTheDocument();
    expect(screen.getByText("1 KB")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("refuses a file over 30 MB with its line and no upload", async () => {
    const up = vi.spyOn(api, "uploadFile").mockResolvedValue({ id: imageId(20), bytes: 1, name: "x" });
    render(<Box />);
    const big = new File(["x"], "big.mov", { type: "video/quicktime" });
    Object.defineProperty(big, "size", { value: 40 * 1024 * 1024 });
    drop(box(), [big]);
    expect(screen.getByRole("alert")).toHaveTextContent("big.mov is over 30 MB.");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(up).not.toHaveBeenCalled();
  });

  it("refuses the eleventh file with 'Ten files at most.'", async () => {
    const up = vi.spyOn(api, "uploadFile").mockImplementation(async (name) => ({ id: imageId(30), bytes: 1, name }));
    render(<Box />);
    drop(box(), Array.from({ length: 10 }, (_, i) => document_(`f${i}.pdf`)));
    await waitFor(() => expect(up).toHaveBeenCalledTimes(10));
    drop(box(), [document_("eleven.pdf")]);
    expect(screen.getByRole("alert")).toHaveTextContent("Ten files at most.");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(up).toHaveBeenCalledTimes(10);
  });

  it("refuses a dropped folder", async () => {
    const up = vi.spyOn(api, "uploadFile");
    render(<Box />);
    const items = [{ kind: "file", getAsFile: () => new File([], "dir"), webkitGetAsEntry: () => ({ isDirectory: true }) }];
    fireEvent.drop(box(), { dataTransfer: { files: [new File([], "dir")], items, types: ["Files"] } });
    expect(screen.getByRole("alert")).toHaveTextContent("Folders don't go in. Zip it first.");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(up).not.toHaveBeenCalled();
  });

  it("attaches an image the page can't decode as a file", async () => {
    vi.stubGlobal("createImageBitmap", async () => {
      throw new Error("no");
    });
    const up = vi.spyOn(api, "uploadFile").mockResolvedValue({ id: imageId(21), bytes: 1, name: "photo.heic" });
    render(<Box />);
    drop(box(), [picture("photo.heic", "image/heic")]);
    await waitFor(() => expect(screen.getByTestId("files")).toHaveTextContent("photo.heic"));
    expect(up).toHaveBeenCalledWith("photo.heic", btoa("x"));
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refills file chips from stored files as ready entries", async () => {
    render(<Box />);
    await userEvent.click(screen.getByRole("button", { name: "RefillFile" }));
    expect(screen.getByTestId("files")).toHaveTextContent(`${imageId(8)}|2048|old.pdf`);
    expect(screen.getByText("2 KB")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove old.pdf" }));
    expect(screen.getByTestId("files")).toBeEmptyDOMElement();
  });

  it("is busy while a file uploads, and Send waits with the reworded line", async () => {
    let release: (v: { id: string; bytes: number; name: string }) => void = () => {};
    vi.spyOn(api, "uploadFile").mockImplementation(() => new Promise((resolve) => (release = resolve)));
    render(<Box />);
    drop(box(), [document_("a.pdf")]);
    expect(screen.getByTestId("busy")).toHaveTextContent("true");
    await waitFor(() => expect(vi.mocked(api.uploadFile)).toHaveBeenCalled());
    await act(async () => release({ id: imageId(22), bytes: 1, name: "a.pdf" }));
    expect(screen.getByTestId("busy")).toHaveTextContent("false");
    expect(WAIT_FOR_IMAGES).toBe("Wait for the attachments to finish.");
  });

  it("takes a pasted non-image file", async () => {
    const up = vi.spyOn(api, "uploadFile").mockResolvedValue({ id: imageId(23), bytes: 1, name: "a.pdf" });
    render(<Box />);
    paste(box(), [document_("a.pdf")]);
    await waitFor(() => expect(up).toHaveBeenCalledTimes(1));
  });

  it("takes ten images and says 'Ten images at most.' to the eleventh", async () => {
    // Each file holds its own name, so the uploads this test made can be told from a call an earlier test's read still
    // had under way when it ended: the spy is shared.
    const named = (name: string) => new File([`ten-test:${name}`], name, { type: "image/png" });
    const ours = () =>
      vi.mocked(api.uploadImage).mock.calls.map(([data]) => atob(data)).filter((text) => text.startsWith("ten-test:"));
    render(<Box />);
    drop(box(), Array.from({ length: 10 }, (_, i) => named(`${i}.png`)));
    // Ten reads and uploads take a while on a loaded machine: more than waitFor's 1 s default.
    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(10), { timeout: 5000 });
    drop(box(), [named("eleven.png")]);
    expect(screen.getByRole("alert")).toHaveTextContent("Ten images at most.");
    expect(screen.getAllByRole("img")).toHaveLength(10);
    await waitFor(() => expect(ours()).toHaveLength(10), { timeout: 5000 });
    expect(ours()).not.toContain("ten-test:eleven.png");
  });

  it("dims an image while it uploads, reports busy, and clears the ✕'d image", async () => {
    vi.restoreAllMocks();
    const held = stubImages({ hold: true });
    render(<Box />);
    drop(box(), [picture()]);
    expect(screen.getByTestId("busy")).toHaveTextContent("true");
    expect(screen.getByRole("img").closest("li")).toHaveAttribute("data-state", "uploading");
    await waitFor(() => expect(held.upload).toHaveBeenCalled());
    await act(async () => held.release());
    expect(screen.getByTestId("busy")).toHaveTextContent("false");
    await userEvent.click(screen.getByRole("button", { name: "Remove image" }));
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByTestId("ids")).toBeEmptyDOMElement();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:image-1");
  });

  it("drops a failed upload and puts the server's reason in the line", async () => {
    vi.spyOn(api, "uploadImage").mockRejectedValue(new Error("Only PNG, JPEG, GIF and WebP images go in."));
    render(<Box />);
    drop(box(), [picture()]);
    expect(await screen.findByRole("alert")).toHaveTextContent("Only PNG, JPEG, GIF and WebP images go in.");
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("refills from stored ids as ready images shown from the hive, and clears", async () => {
    render(<Box />);
    await userEvent.click(screen.getByRole("button", { name: "Refill" }));
    expect(screen.getByTestId("ids")).toHaveTextContent(imageId(7));
    expect(screen.getByRole("img")).toHaveAttribute("src", `/api/images/${imageId(7)}`);
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("PhotoButton", () => {
  beforeEach(() => {
    stubImages();
  });

  it("is not drawn without touch", () => {
    mockMedia({ [TOUCH_QUERY]: false });
    render(<Box />);
    expect(screen.queryByRole("button", { name: "Add a photo or file" })).toBeNull();
    expect(screen.getByText("Paste or drop images or files")).toBeInTheDocument();
  });

  it("is drawn on touch, hides the paste hint, and its picked photos fill the tray", async () => {
    mockMedia({ [TOUCH_QUERY]: true });
    render(<Box />);
    expect(screen.getByRole("button", { name: "Add a photo or file" })).toBeInTheDocument();
    expect(screen.queryByText("Paste or drop images or files")).toBeNull();
    const input = screen.getByTestId("photo-input") as HTMLInputElement;
    expect(input).toHaveAttribute("type", "file");
    expect(input).not.toHaveAttribute("accept");
    expect(input).toHaveAttribute("multiple");
    await userEvent.upload(input, [picture("a.png"), picture("b.jpg", "image/jpeg")]);
    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(2));
    expect(input.value).toBe("");
  });
});

describe("prepareImage", () => {
  it("refuses a file that isn't an image", async () => {
    await expect(prepareImage(document_("notes.pdf"))).rejects.toThrow("notes.pdf isn't an image.");
  });

  it("keeps a small PNG's own bytes, as base64 with no data: prefix", async () => {
    stubImages();
    const file = new File(["hello"], "a.png", { type: "image/png" });
    await expect(prepareImage(file)).resolves.toEqual({ data: btoa("hello") });
  });

  it("redraws a HEIC on a canvas as JPEG", async () => {
    stubImages();
    const toBlob = vi.fn((cb: (blob: Blob | null) => void, type?: string) => cb(new Blob(["jpg"], { type })));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, drawImage() {}, fillStyle: "" } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(toBlob as never);
    const file = new File(["heic"], "a.heic", { type: "image/heic" });
    await expect(prepareImage(file)).resolves.toEqual({ data: btoa("jpg"), shrunk: true });
    expect(toBlob.mock.calls[0]?.[1]).toBe("image/jpeg");
  });

  it("scales an oversize PNG down to 2000 px and keeps it a PNG while it fits", async () => {
    stubImages();
    vi.stubGlobal("createImageBitmap", async () => ({ width: 4000, height: 1000, close() {} }));
    const sizes: Array<[number, number]> = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, drawImage() {} } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, cb: (blob: Blob | null) => void, type?: string) {
      sizes.push([this.width, this.height]);
      cb(new Blob(["png"], { type }));
    } as never);
    await expect(prepareImage(new File(["big"], "a.png", { type: "image/png" }))).resolves.toEqual({ data: btoa("png"), original: btoa("big") });
    expect(sizes[0]).toEqual([2000, 500]);
  });
});
