// A message's markers turned into the images themselves, as the runner hands it to Claude Code
// (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, To the session). Only the runner does this: every stored
// message keeps its `[[image:<id>]]` lines, so Retry, follow-ups and a message held for the limit keep their images.
import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { MARKER } from "@hive/shared";

/** How many images one message carries at most: the newest. */
export const MESSAGE_IMAGES_MAX = 20;
/** How many bytes of images one message carries at most: 16 MiB in base64, under the API's ~32 MB per request. */
export const MESSAGE_IMAGE_BYTES_MAX = 12 * 1024 * 1024;

export const IMAGE_GONE = "(an image that's no longer in the hive)";
export const IMAGE_LEFT_OUT = "(an earlier image, left out)";

/** Reads a stored image: its type and bytes, or null when it's gone. ImageStore.read. */
export type ImageReader = (id: string) => { mediaType: string; bytes: Buffer } | null;

export type UserContent = SDKUserMessage["message"]["content"];
type Block = Exclude<UserContent, string>[number];
type MediaType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

type Part = { text: string } | { image: { mediaType: string; bytes: Buffer } };

/**
 * The content of a user message: the text itself when it holds no marker (or nothing a marker names is left to send);
 * otherwise text and image blocks in the text's order. A message keeps its last images while they fit the caps, which
 * in a chat transcript means the newest; every image before them, and every one that's gone, becomes a line.
 */
export function toUserContent(text: string, read: ImageReader): UserContent {
  const matches = [...text.matchAll(MARKER)];
  if (matches.length === 0) return text;

  // The images, last first, kept until one doesn't fit: that one and every one before it are left out.
  const images = matches.map((m) => read(m[1]!));
  const kept = new Set<number>();
  let count = 0;
  let bytes = 0;
  for (let i = images.length - 1; i >= 0; i--) {
    const image = images[i];
    if (!image) continue;
    if (count + 1 > MESSAGE_IMAGES_MAX || bytes + image.bytes.length > MESSAGE_IMAGE_BYTES_MAX) break;
    kept.add(i);
    count++;
    bytes += image.bytes.length;
  }

  const parts: Part[] = [];
  let from = 0;
  matches.forEach((m, i) => {
    parts.push({ text: text.slice(from, m.index) });
    const image = images[i];
    if (!image) parts.push({ text: IMAGE_GONE });
    else if (!kept.has(i)) parts.push({ text: IMAGE_LEFT_OUT });
    else parts.push({ image });
    from = m.index! + m[0].length;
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
    blocks.push({
      type: "image",
      source: { type: "base64", media_type: part.image.mediaType as MediaType, data: part.image.bytes.toString("base64") },
    });
  }
  flush();

  if (!blocks.some((b) => b.type === "image")) {
    return blocks.map((b) => (b.type === "text" ? b.text : "")).join("\n");
  }
  return blocks;
}
