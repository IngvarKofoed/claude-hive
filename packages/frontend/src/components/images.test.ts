import { afterEach, describe, expect, it, vi } from "vitest";
import { FILE_MAX_BYTES, IMAGE_MAX_EDGE } from "@hive/shared";
import { imageFromUrl, prepareImage } from "./images";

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

describe("prepareImage's source bytes", () => {
  function stubBitmap(width: number, height: number) {
    vi.stubGlobal("createImageBitmap", async () => ({ width, height, close() {} }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, drawImage() {} } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(((cb: (blob: Blob | null) => void, type?: string) =>
      cb(new Blob(["redrawn"], { type }))) as never);
  }
  const sized = (file: File, size: number) => Object.defineProperty(file, "size", { value: size });

  it("gives only data for an image kept as it is", async () => {
    stubBitmap(10, 10);
    const prepared = await prepareImage(new File(["hello"], "a.png", { type: "image/png" }));
    expect(prepared).toEqual({ data: btoa("hello") });
    expect(Object.keys(prepared)).toEqual(["data"]);
  });

  it("gives the source's base64 as original for a redrawn PNG under the file limit", async () => {
    stubBitmap(4000, 1000);
    const prepared = await prepareImage(new File(["source"], "a.png", { type: "image/png" }));
    expect(prepared).toEqual({ data: btoa("redrawn"), original: btoa("source") });
    expect(prepared.shrunk).toBeUndefined();
  });

  it("says shrunk, with no original, for a PNG over the file limit", async () => {
    stubBitmap(4000, 1000);
    const file = sized(new File(["source"], "a.png", { type: "image/png" }), FILE_MAX_BYTES + 1);
    const prepared = await prepareImage(file);
    expect(prepared).toEqual({ data: btoa("redrawn"), shrunk: true });
    expect("original" in prepared).toBe(false);
  });

  it("says shrunk for a HEIC or TIFF, whatever its size", async () => {
    stubBitmap(10, 10);
    for (const type of ["image/heic", "image/tiff"]) {
      const prepared = await prepareImage(new File(["source"], "a.img", { type }));
      expect(prepared).toEqual({ data: btoa("redrawn"), shrunk: true });
    }
  });
});
