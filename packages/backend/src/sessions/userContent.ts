// A message's markers turned into the images themselves, as the runner hands it to Claude Code
// (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, To the session). Only the runner does this: every stored
// message keeps its `[[image:<id>]]` lines, so Retry, follow-ups and a message held for the limit keep their images.
// File markers, `[[file:<id>|<bytes>|<name>]]`, become a line naming the file's path, and a small PDF or text file also
// its content (docs/specs/2026-12-27-attach-files-that-aren-t-images.md, To the session). Each image also gets a line
// naming its stored file, the unshrunk original when there is one, so a session can copy it
// (docs/specs/2026-12-30-pasted-images-reach-sessions-as-files-th.md, To the session).
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { FILE_MARKER, MARKER } from "@hive/shared";

/** How many images one message carries at most: the newest. */
export const MESSAGE_IMAGES_MAX = 20;
/** How many bytes of images one message carries at most: 16 MiB in base64, under the API's ~32 MB per request. */
export const MESSAGE_IMAGE_BYTES_MAX = 12 * 1024 * 1024;

export const IMAGE_GONE = "(an image that's no longer in the hive)";
export const IMAGE_LEFT_OUT = "(an earlier image, left out)";

/** The biggest PDF a message carries as a document; a bigger one goes as its path. */
export const PDF_INLINE_MAX = 4 * 1024 * 1024;
/** The biggest text file a message carries as content. */
export const TEXT_INLINE_MAX = 100 * 1024;
/** How many bytes of text files one message carries as content at most, the newest first. */
export const MESSAGE_TEXT_BYTES_MAX = 300 * 1024;

/** Reads a stored image: its type and bytes, or null when it's gone. ImageStore.read. */
export type ImageReader = (id: string) => { mediaType: string; bytes: Buffer } | null;

/** An attached file as the runner needs it: ImageStore.readFile's answer. */
export interface ReadFileResult {
  name: string;
  mediaType: string;
  bytes: number;
  path: string;
  inline: boolean;
}

/** Reads a stored file, or null when it's gone. ImageStore.readFile. */
export type FileReader = (id: string) => ReadFileResult | null;

/** An image's file for its path line: ImageStore.readPath's answer. */
export interface ImagePathResult {
  path: string;
  mediaType: string;
  bytes: number;
  /** The path is the unshrunk original; the session sees the shrunk picture. */
  original: boolean;
  /** The picture is a shrunk copy, and no original was kept. */
  shrunk: boolean;
}

/** Finds an image's file, or null when it has none to name. ImageStore.readPath. */
export type ImagePathReader = (id: string) => ImagePathResult | null;

/** What the runner reads a message's markers with: images alone, or images, files and images' paths. */
export type AttachmentReader = ImageReader | { image: ImageReader; file?: FileReader; imagePath?: ImagePathReader };

/** An image's path line: where its file is, and whether it's the original or a shrunk copy. */
export function imagePathLine(found: ImagePathResult): string {
  const size = fileSize(found.bytes);
  const note = found.original
    ? `${size}, the original; you see it shrunk`
    : found.shrunk
      ? `${size}, shrunk from the pasted image; the original wasn't kept`
      : size;
  return `Attached image: ${basename(found.path)} (${note}), at ${found.path}`;
}

/** A file's line when it's no longer in the hive. */
export function fileGone(name: string): string {
  return `(a file that's no longer in the hive: ${name})`;
}

/** "312 bytes", "48 KB", "1.2 MB". */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type UserContent = SDKUserMessage["message"]["content"];
type Block = Exclude<UserContent, string>[number];
type MediaType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

type Part = { text: string } | { image: { mediaType: string; bytes: Buffer } } | { pdf: { name: string; bytes: Buffer } };

type Found =
  | { kind: "image"; index: number; length: number; id: string }
  | { kind: "file"; index: number; length: number; id: string; name: string };

/** How a file goes: as a document, as text, or only as its path (with why). */
type FilePlan =
  | { as: "gone" }
  | { as: "pdf"; file: ReadFileResult; bytes: Buffer }
  | { as: "text"; file: ReadFileResult; text: string }
  | { as: "path"; file: ReadFileResult; tooBig: boolean };

/**
 * The content of a user message: the text itself when it holds no marker (or nothing a marker names is left to send);
 * otherwise text and image blocks in the text's order. A message keeps its last images while they fit the caps, which
 * in a chat transcript means the newest; every image before them, and every one that's gone, becomes a line.
 */
export function toUserContent(text: string, read: AttachmentReader): UserContent {
  const readImage = typeof read === "function" ? read : read.image;
  const readFile = typeof read === "function" ? undefined : read.file;
  const readPath = typeof read === "function" ? undefined : read.imagePath;
  const found: Found[] = [
    ...[...text.matchAll(MARKER)].map((m): Found => ({ kind: "image", index: m.index!, length: m[0].length, id: m[1]! })),
    ...(readFile ? [...text.matchAll(FILE_MARKER)] : []).flatMap((m): Found[] => {
      let name: string;
      try {
        name = decodeURIComponent(m[3]!);
      } catch {
        return [];
      }
      return [{ kind: "file", index: m.index!, length: m[0].length, id: m[1]!, name }];
    }),
  ].sort((a, b) => a.index - b.index);
  if (found.length === 0) return text;

  // The images, last first, kept until one doesn't fit: that one and every one before it are left out.
  const images = found.map((f) => (f.kind === "image" ? readImage(f.id) : null));
  const kept = new Set<number>();
  let count = 0;
  let bytes = 0;
  for (let i = found.length - 1; i >= 0; i--) {
    const image = images[i];
    if (found[i]!.kind !== "image" || !image) continue;
    if (count + 1 > MESSAGE_IMAGES_MAX || bytes + image.bytes.length > MESSAGE_IMAGE_BYTES_MAX) break;
    kept.add(i);
    count++;
    bytes += image.bytes.length;
  }

  // Then the files, last first: a checked PDF takes what the images left of the budget, a text file the text budget;
  // one that doesn't fit is given as its path and the loop goes on.
  const plans = new Map<number, FilePlan>();
  let textBytes = 0;
  for (let i = found.length - 1; i >= 0; i--) {
    const f = found[i]!;
    if (f.kind !== "file") continue;
    const file = readFile!(f.id);
    if (!file) {
      plans.set(i, { as: "gone" });
      continue;
    }
    let plan: FilePlan = { as: "path", file, tooBig: false };
    if (file.mediaType === "application/pdf" && file.inline) {
      if (file.bytes <= PDF_INLINE_MAX && bytes + file.bytes <= MESSAGE_IMAGE_BYTES_MAX) {
        const content = readOrNull(file.path);
        if (content) {
          plan = { as: "pdf", file, bytes: content };
          bytes += content.length;
        }
      } else plan = { as: "path", file, tooBig: true };
    } else if (file.mediaType === "text/plain") {
      if (file.bytes <= TEXT_INLINE_MAX && textBytes + file.bytes <= MESSAGE_TEXT_BYTES_MAX) {
        const content = readOrNull(file.path);
        if (content) {
          plan = { as: "text", file, text: content.toString("utf8") };
          textBytes += content.length;
        }
      } else plan = { as: "path", file, tooBig: true };
    }
    plans.set(i, plan);
  }

  const parts: Part[] = [];
  let from = 0;
  found.forEach((f, i) => {
    parts.push({ text: text.slice(from, f.index) });
    if (f.kind === "image") {
      const image = images[i];
      if (!image) parts.push({ text: IMAGE_GONE });
      else {
        // The line costs nothing against the budgets, so a left-out image keeps it too.
        const path = readPath?.(f.id);
        if (path) parts.push({ text: imagePathLine(path) });
        parts.push(kept.has(i) ? { image } : { text: IMAGE_LEFT_OUT });
      }
    } else {
      const plan = plans.get(i)!;
      if (plan.as === "gone") parts.push({ text: fileGone(f.name) });
      else {
        const line = `Attached file: ${plan.file.name} (${fileSize(plan.file.bytes)}), at ${plan.file.path}`;
        if (plan.as === "path") {
          parts.push({ text: plan.tooBig ? `${line}, too big to include, open it at that path` : `${line}, open it at that path` });
        } else {
          parts.push({ text: line });
          if (plan.as === "pdf") parts.push({ pdf: { name: plan.file.name, bytes: plan.bytes } });
          else parts.push({ text: `<file name="${plan.file.name.replace(/"/g, "&quot;")}">\n${plan.text}\n</file>` });
        }
      }
    }
    from = f.index + f.length;
  });
  parts.push({ text: text.slice(from) });

  // Neighbouring text joins into one block, trimmed of the blank lines the marker lines leave; the API refuses an
  // empty text block.
  const blocks: Block[] = [];
  let words: string[] = [];
  const flush = () => {
    const joined = words.map((w) => w.trim()).filter(Boolean).join("\n");
    if (joined) blocks.push({ type: "text", text: joined });
    words = [];
  };
  for (const part of parts) {
    if ("text" in part) {
      words.push(part.text);
      continue;
    }
    flush();
    if ("pdf" in part) {
      blocks.push({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: part.pdf.bytes.toString("base64") },
        title: part.pdf.name,
      });
      continue;
    }
    blocks.push({
      type: "image",
      source: { type: "base64", media_type: part.image.mediaType as MediaType, data: part.image.bytes.toString("base64") },
    });
  }
  flush();

  if (!blocks.some((b) => b.type === "image" || b.type === "document")) {
    return blocks.map((b) => (b.type === "text" ? b.text : "")).join("\n");
  }
  return blocks;
}

function readOrNull(path: string): Buffer | null {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
}
