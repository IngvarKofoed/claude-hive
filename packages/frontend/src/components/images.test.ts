import { afterEach, describe, expect, it, vi } from "vitest";
import { IMAGE_MAX_EDGE } from "@hive/shared";
import { imageFromUrl } from "./images";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubFetch(body: string, type: string, ok = true) {
  const fetchMock = vi.fn().mockResolvedValue({ ok, blob: () => Promise.resolve(new Blob([body], { type })) });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** An Image that loads at once, `width` by `height`; the canvas, faked, records what it was given. */
function stubCanvas(width: number, height: number) {
  class FakeImage {
    naturalWidth = width;
    naturalHeight = height;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
      sources.push(value);
      queueMicrotask(() => this.onload?.());
    }
  }
  const sources: string[] = [];
  vi.stubGlobal("Image", FakeImage);
  URL.createObjectURL = vi.fn(() => "blob:svg-1");
  URL.revokeObjectURL = vi.fn();
  const draws: Array<[number, number]> = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: (_image: unknown, _x: number, _y: number, w: number, h: number) => draws.push([w, h]),
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(((cb: (blob: Blob | null) => void, type?: string) =>
    cb(new Blob(["png"], { type }))) as never);
  return { sources, draws };
}

describe("imageFromUrl", () => {
  it("turns an SVG into a PNG file, drawn from a blob URL of the fetched bytes", async () => {
    const fetchMock = stubFetch("<svg/>", "image/svg+xml");
    const canvas = stubCanvas(200, 100);
    const file = await imageFromUrl("/api/chats/ch1/files/pics/cell%20one.svg");
    expect(fetchMock).toHaveBeenCalledWith("/api/chats/ch1/files/pics/cell%20one.svg");
    expect(file.type).toBe("image/png");
    expect(file.name).toBe("cell one.png");
    expect(canvas.sources).toEqual(["blob:svg-1"]);
    expect(canvas.draws).toEqual([[200, 100]]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:svg-1");
  });

  it("scales a big SVG to at most IMAGE_MAX_EDGE on its long side", async () => {
    stubFetch("<svg/>", "application/octet-stream");
    const canvas = stubCanvas(IMAGE_MAX_EDGE * 2, IMAGE_MAX_EDGE);
    await imageFromUrl("/api/chats/ch1/files/big.svg");
    expect(canvas.draws).toEqual([[IMAGE_MAX_EDGE, IMAGE_MAX_EDGE / 2]]);
  });

  it("hands a raster file back as it is, for the tray's own downscaling", async () => {
    stubFetch("png", "image/png");
    const file = await imageFromUrl("/api/chats/ch1/files/a.png");
    expect(file.name).toBe("a.png");
    expect(file.type).toBe("image/png");
  });

  it("refuses a file that can't be fetched", async () => {
    stubFetch("", "text/plain", false);
    await expect(imageFromUrl("/api/chats/ch1/files/a.png")).rejects.toThrow("Could not fetch a.png.");
  });
});
