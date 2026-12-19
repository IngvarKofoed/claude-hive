// Getting an image ready for the hive (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, In the boxes): kept as
// it is when it's one of the four types within the limits, otherwise redrawn on a canvas, which turns an iPhone's HEIC
// into JPEG. The server never resizes.
import { IMAGE_MAX_BYTES, IMAGE_MAX_EDGE } from "@hive/shared";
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

/**
 * A file the page may send, as base64. Refuses a file that isn't an image. Keeps the file's own bytes when it is PNG,
 * JPEG, GIF or WebP, at most `IMAGE_MAX_EDGE` px on its long edge and `IMAGE_MAX_BYTES`; otherwise redraws it to at
 * most that edge, as PNG for a PNG or GIF source while that fits the byte limit, else as JPEG at 0.85 (smaller still
 * when even that is too big).
 */
export async function prepareImage(file: File): Promise<string> {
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
    if (KEPT_TYPES.has(file.type) && longest <= IMAGE_MAX_EDGE && file.size <= IMAGE_MAX_BYTES) return await toBase64(file);
    let scale = Math.min(1, IMAGE_MAX_EDGE / longest);
    if (file.type === "image/png" || file.type === "image/gif") {
      const png = await canvasBlob(draw(bitmap, scale, false), "image/png");
      if (png && png.size <= IMAGE_MAX_BYTES) return await toBase64(png);
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const jpeg = await canvasBlob(draw(bitmap, scale, true), "image/jpeg", JPEG_QUALITY);
      if (jpeg && jpeg.size <= IMAGE_MAX_BYTES) return await toBase64(jpeg);
      scale *= 0.75;
    }
    throw new Error(`${file.name || "The image"} is too big to send.`);
  } finally {
    bitmap.close?.();
  }
}

/** Prepares the file and uploads it as a pending image; resolves to its id. The server's refusal is the error. */
export async function uploadImageFile(file: File, api: Pick<Api, "uploadImage">): Promise<string> {
  const data = await prepareImage(file);
  const { id } = await api.uploadImage(data);
  return id;
}
