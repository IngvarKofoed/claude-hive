// Getting an image ready for the hive (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, In the boxes): kept as
// it is when it's one of the four types within the limits, otherwise redrawn on a canvas, which turns an iPhone's HEIC
// into JPEG. The server never resizes.
import { FILE_MAX_BYTES, IMAGE_MAX_BYTES, IMAGE_MAX_EDGE } from "@hive/shared";
import type { Api } from "../api/client";

const KEPT_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const JPEG_QUALITY = 0.85;

/** The file's bytes as base64, with no `data:` prefix. */
function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : "";
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.readAsDataURL(blob);
  });
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** The bitmap drawn on a canvas `scale` times its size; JPEG has no transparency, so it gets a white ground. */
function draw(bitmap: ImageBitmap, scale: number, ground: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not read the image.");
  if (ground) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** What the page uploads for an image: the sent bytes, the source file's own when they were redrawn, or that they were shrunk. */
export type PreparedImage = { data: string; original?: string; shrunk?: true };

/**
 * A file the page may send, as base64. Refuses a file that isn't an image. Keeps the file's own bytes when it is PNG,
 * JPEG, GIF or WebP, at most `IMAGE_MAX_EDGE` px on its long edge and `IMAGE_MAX_BYTES`; otherwise redraws it to at
 * most that edge, as PNG for a PNG or GIF source while that fits the byte limit, else as JPEG at 0.85 (smaller still
 * when even that is too big).
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!file.type.startsWith("image/")) throw new Error(`${file.name || "That file"} isn't an image.`);
  if (typeof createImageBitmap !== "function") throw new Error("This browser can't read images.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`Could not read ${file.name || "the image"}.`);
  }
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    if (KEPT_TYPES.has(file.type) && longest <= IMAGE_MAX_EDGE && file.size <= IMAGE_MAX_BYTES) return { data: await toBase64(file) };
    const source: Pick<PreparedImage, "original" | "shrunk"> =
      KEPT_TYPES.has(file.type) && file.size <= FILE_MAX_BYTES ? { original: await toBase64(file) } : { shrunk: true };
    let scale = Math.min(1, IMAGE_MAX_EDGE / longest);
    if (file.type === "image/png" || file.type === "image/gif") {
      const png = await canvasBlob(draw(bitmap, scale, false), "image/png");
      if (png && png.size <= IMAGE_MAX_BYTES) return { data: await toBase64(png), ...source };
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const jpeg = await canvasBlob(draw(bitmap, scale, true), "image/jpeg", JPEG_QUALITY);
      if (jpeg && jpeg.size <= IMAGE_MAX_BYTES) return { data: await toBase64(jpeg), ...source };
      scale *= 0.75;
    }
    throw new Error(`${file.name || "The image"} is too big to send.`);
  } finally {
    bitmap.close?.();
  }
}

/** Prepares the file and uploads it as a pending image; resolves to its id. The server's refusal is the error. */
export async function uploadImageFile(file: File, api: Pick<Api, "uploadImage">): Promise<string> {
  const { data, original, shrunk } = await prepareImage(file);
  const { id } = await api.uploadImage(data, original, shrunk);
  return id;
}

const TYPE_OF_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};

/** A file's name from its URL, query and decoded: the last path segment. */
function nameOf(url: string): string {
  const last = (url.split("?")[0] ?? "").split("/").pop() ?? "";
  try {
    return decodeURIComponent(last) || "image";
  } catch {
    return last || "image";
  }
}

/** The SVG drawn on a canvas, at most IMAGE_MAX_EDGE on its long side, as a PNG. */
async function svgToPng(svg: Blob, name: string): Promise<File> {
  const href = URL.createObjectURL(svg);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(`Could not read ${name}.`));
      image.src = href;
    });
    // An SVG with no size of its own reports 0: draw it at a size that shows it.
    const width = image.naturalWidth || 512;
    const height = image.naturalHeight || 512;
    const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error(`Could not read ${name}.`);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await canvasBlob(canvas, "image/png");
    if (!png) throw new Error(`Could not read ${name}.`);
    return new File([png], name.replace(/\.svg$/i, "") + ".png", { type: "image/png" });
  } finally {
    URL.revokeObjectURL(href);
  }
}

/**
 * A picture from a chat's scratch folder as a file the tray takes (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md,
 * Into an idea): fetched from `url`; an SVG is drawn on a canvas, at most IMAGE_MAX_EDGE on its long side, and comes
 * back as a PNG named after it, and a raster file comes back as it is, for the tray's own downscaling.
 */
export async function imageFromUrl(url: string): Promise<File> {
  const name = nameOf(url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not fetch ${name}.`);
  const blob = await response.blob();
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  const type = blob.type.startsWith("image/") ? blob.type : (TYPE_OF_EXTENSION[extension] ?? blob.type);
  if (type === "image/svg+xml" || extension === "svg") return svgToPng(new Blob([blob], { type: "image/svg+xml" }), name);
  return new File([blob], name, { type });
}
