import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { joinImages } from "@hive/shared";
import {
  fileGone, IMAGE_GONE, IMAGE_LEFT_OUT, MESSAGE_IMAGE_BYTES_MAX, MESSAGE_IMAGES_MAX, PDF_INLINE_MAX, toUserContent,
  type ImagePathResult, type ImageReader, type ReadFileResult,
} from "./userContent";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const png = (size = 8) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(size - 4, 1)]);
const reader = (images: Record<string, Buffer>): ImageReader => (i) =>
  images[i] ? { mediaType: "image/png", bytes: images[i]! } : null;
const blocks = (content: unknown) => (content as { type: string; text?: string }[]);
const kinds = (content: unknown) => blocks(content).map((b) => (b.type === "text" ? b.text : "IMG"));

describe("toUserContent", () => {
  it("gives a text with no markers as the string itself", () => {
    expect(toUserContent("Plain words\n\nmore", reader({}))).toBe("Plain words\n\nmore");
  });

  it("gives text and image blocks in the text's order", () => {
    const content = toUserContent(`Before\n\n[[image:${id(1)}]]\n\nBetween\n[[image:${id(2)}]]\nAfter`, reader({
      [id(1)]: png(), [id(2)]: png(),
    }));
    expect(kinds(content)).toEqual(["Before", "IMG", "Between", "IMG", "After"]);
    expect(blocks(content)[1]).toEqual({
      type: "image", source: { type: "base64", media_type: "image/png", data: png().toString("base64") },
    });
  });

  it("gives an image alone as one image block, with no empty text", () => {
    expect(kinds(toUserContent(joinImages("", [id(1)]), reader({ [id(1)]: png() })))).toEqual(["IMG"]);
  });

  it("says when an image is no longer in the hive", () => {
    const content = toUserContent(joinImages("Look", [id(1), id(2)]), reader({ [id(2)]: png() }));
    expect(kinds(content)).toEqual([`Look\n${IMAGE_GONE}`, "IMG"]);
    // With nothing left to send, the message is words again.
    expect(toUserContent(joinImages("Look", [id(9)]), reader({}))).toBe(`Look\n${IMAGE_GONE}`);
  });

  it("keeps the last 20 of 21 images and says the earlier one was left out", () => {
    const ids = Array.from({ length: MESSAGE_IMAGES_MAX + 1 }, (_, i) => id(i + 1));
    const content = toUserContent(joinImages("Many", ids), reader(Object.fromEntries(ids.map((i) => [i, png()]))));
    expect(kinds(content)).toEqual([`Many\n${IMAGE_LEFT_OUT}`, ...Array(MESSAGE_IMAGES_MAX).fill("IMG")]);
  });

  it("drops the oldest first when the images pass 12 MiB", () => {
    const big = png(4 * 1024 * 1024);
    const ids = [id(1), id(2), id(3), id(4)];
    const content = toUserContent(joinImages("", ids), reader(Object.fromEntries(ids.map((i) => [i, big]))));
    // Three of 4 MiB fit in 12 MiB; the first is left out.
    expect(3 * big.length).toBeLessThanOrEqual(MESSAGE_IMAGE_BYTES_MAX);
    expect(kinds(content)).toEqual([IMAGE_LEFT_OUT, "IMG", "IMG", "IMG"]);
  });
});

describe("toUserContent with files", () => {
  const dir = mkdtempSync(join(tmpdir(), "hive-uc-"));
  type Spec = { name: string; mediaType: string; content: Buffer; inline?: boolean };
  const store = (files: Record<string, Spec>) => {
    const out: Record<string, ReadFileResult> = {};
    for (const [fid, f] of Object.entries(files)) {
      mkdirSync(join(dir, fid), { recursive: true });
      const path = join(dir, fid, f.name);
      writeFileSync(path, f.content);
      out[fid] = { name: f.name, mediaType: f.mediaType, bytes: f.content.length, path, inline: f.inline ?? false };
    }
    return out;
  };
  const readers = (images: Record<string, Buffer>, files: Record<string, ReadFileResult>) => ({
    image: reader(images),
    file: (i: string) => files[i] ?? null,
  });
  const ref = (fid: string, files: Record<string, ReadFileResult>) => ({ id: fid, bytes: files[fid]!.bytes, name: files[fid]!.name });
  const shape = (content: unknown) =>
    blocks(content).map((b) => (b.type === "text" ? b.text : b.type === "image" ? "IMG" : `DOC:${(b as { title?: string }).title}`));

  it("keeps the order: image, PDF as a document, a log as text, a zip as its path", () => {
    const files = store({
      [id(11)]: { name: "two pages.pdf", mediaType: "application/pdf", content: Buffer.from("%PDF-1.4 x"), inline: true },
      [id(12)]: { name: "app.log", mediaType: "text/plain", content: Buffer.from("ERROR boom") },
      [id(13)]: { name: "data.zip", mediaType: "application/octet-stream", content: Buffer.from([0x50, 0x4b, 3, 4]) },
    });
    const text = joinImages("Look", [id(1)], [id(11), id(12), id(13)].map((f) => ref(f, files)));
    const content = toUserContent(text, readers({ [id(1)]: png() }, files));
    const s = shape(content);
    expect(s[0]).toBe("Look");
    expect(s[1]).toBe("IMG");
    expect(s[2]).toBe(`Attached file: two pages.pdf (10 bytes), at ${files[id(11)]!.path}`);
    expect(s[3]).toBe("DOC:two pages.pdf");
    expect(s[4]).toContain(`Attached file: app.log (10 bytes), at ${files[id(12)]!.path}`);
    expect(s[4]).toContain('<file name="app.log">\nERROR boom\n</file>');
    expect(s[4]).toContain(`Attached file: data.zip (4 bytes), at ${files[id(13)]!.path}, open it at that path`);
    const doc = blocks(content)[3] as unknown as { source: { media_type: string; data: string } };
    expect(doc.source.media_type).toBe("application/pdf");
    expect(Buffer.from(doc.source.data, "base64").toString()).toBe("%PDF-1.4 x");
  });

  it("gives a PDF over 4 MiB, or one that failed the check, as its path", () => {
    const files = store({
      [id(21)]: { name: "big.pdf", mediaType: "application/pdf", content: Buffer.alloc(PDF_INLINE_MAX + 1, 0x25), inline: true },
      [id(22)]: { name: "locked.pdf", mediaType: "application/pdf", content: Buffer.from("%PDF-1.4"), inline: false },
    });
    const content = toUserContent(joinImages("", [], [ref(id(21), files), ref(id(22), files)]), readers({}, files));
    expect(typeof content).toBe("string");
    expect(content).toContain(`big.pdf (4.0 MB), at ${files[id(21)]!.path}, too big to include, open it at that path`);
    expect(content).toContain(`locked.pdf (8 bytes), at ${files[id(22)]!.path}, open it at that path`);
  });

  it("falls back to the path for a PDF that overflows what images left, while a later smaller one still inlines", () => {
    const big = png(4 * 1024 * 1024);
    const files = store({
      [id(31)]: { name: "a.pdf", mediaType: "application/pdf", content: Buffer.alloc(3 * 1024 * 1024 + 10, 0x25), inline: true },
      [id(32)]: { name: "b.pdf", mediaType: "application/pdf", content: Buffer.alloc(1024, 0x25), inline: true },
    });
    // Two 4 MiB images leave 4 MiB: both PDFs fit. With 10 MiB of images, b fits and a doesn't, and is skipped.
    const text = joinImages("", [id(1), id(2)], [ref(id(31), files), ref(id(32), files)]);
    const content = toUserContent(text, readers({ [id(1)]: big, [id(2)]: big }, files));
    expect(shape(content)).toEqual(["IMG", "IMG", `Attached file: a.pdf (3.0 MB), at ${files[id(31)]!.path}`, "DOC:a.pdf",
      `Attached file: b.pdf (1 KB), at ${files[id(32)]!.path}`, "DOC:b.pdf"]);
    const tight = toUserContent(joinImages("", [id(1), id(2)], [ref(id(31), files), ref(id(32), files)]),
      readers({ [id(1)]: png(4 * 1024 * 1024 + 2 * 1024 * 1024), [id(2)]: big }, files));
    expect(shape(tight)).toEqual(["IMG", "IMG",
      `Attached file: a.pdf (3.0 MB), at ${files[id(31)]!.path}, too big to include, open it at that path\n` +
      `Attached file: b.pdf (1 KB), at ${files[id(32)]!.path}`, "DOC:b.pdf"]);
  });

  it("fills the 300 KB text budget newest first: three of four 100 KB texts inline, the oldest as its path", () => {
    const body = Buffer.alloc(100 * 1024, 0x61);
    const files = store(Object.fromEntries([41, 42, 43, 44].map((n) => [id(n), { name: `t${n}.txt`, mediaType: "text/plain", content: body }])));
    const content = toUserContent(joinImages("", [], [41, 42, 43, 44].map((n) => ref(id(n), files))), readers({}, files)) as string;
    expect(typeof content).toBe("string");
    expect(content).toContain(`t41.txt (100 KB), at ${files[id(41)]!.path}, too big to include, open it at that path`);
    expect(content).not.toContain('<file name="t41.txt">');
    for (const n of [42, 43, 44]) expect(content).toContain(`<file name="t${n}.txt">`);
  });

  it("names a gone file by the marker's name", () => {
    const content = toUserContent(joinImages("See", [], [{ id: id(51), bytes: 3, name: "old report.pdf" }]), readers({}, {}));
    expect(content).toBe(`See\n${fileGone("old report.pdf")}`);
  });

  it("leaves file markers as words for a reader that knows only images", () => {
    const text = joinImages("See", [], [{ id: id(51), bytes: 3, name: "x.pdf" }]);
    expect(toUserContent(text, reader({}))).toBe(text);
  });
});

describe("image path lines", () => {
  const at = (n: number, extra: Partial<ImagePathResult> = {}): ImagePathResult => ({
    path: `/hive/images/${id(n)}.png`, mediaType: "image/png", bytes: 2048, original: false, shrunk: false, ...extra,
  });
  const withPaths = (images: Record<string, Buffer>, paths: Record<string, ImagePathResult>) => ({
    image: reader(images), imagePath: (i: string) => paths[i] ?? null,
  });

  it("puts a kept image's line before its picture", () => {
    const content = toUserContent(joinImages("Look", [id(1)]), withPaths({ [id(1)]: png() }, { [id(1)]: at(1) }));
    expect(kinds(content)).toEqual([`Look\nAttached image: ${id(1)}.png (2 KB), at /hive/images/${id(1)}.png`, "IMG"]);
  });

  it("says when the path is the original, and when the picture is a shrunk copy with no original", () => {
    const original = at(1, { path: `/hive/images/${id(1)}.original.jpg`, mediaType: "image/jpeg", bytes: 9 * 1024 * 1024, original: true });
    const shrunk = at(2, { shrunk: true });
    const content = toUserContent(joinImages("", [id(1), id(2)]), withPaths(
      { [id(1)]: png(), [id(2)]: png() }, { [id(1)]: original, [id(2)]: shrunk },
    ));
    expect(kinds(content)).toEqual([
      `Attached image: ${id(1)}.original.jpg (9.0 MB, the original; you see it shrunk), at /hive/images/${id(1)}.original.jpg`,
      "IMG",
      `Attached image: ${id(2)}.png (2 KB, shrunk from the pasted image; the original wasn't kept), at /hive/images/${id(2)}.png`,
      "IMG",
    ]);
  });

  it("gives a gone image no line, and an image with no path its picture alone", () => {
    const content = toUserContent(joinImages("", [id(1), id(2)]), withPaths({ [id(2)]: png() }, { [id(1)]: at(1) }));
    expect(kinds(content)).toEqual([IMAGE_GONE, "IMG"]);
  });

  it("keeps the line for an image left out of the 20-image budget", () => {
    const ids = Array.from({ length: MESSAGE_IMAGES_MAX + 1 }, (_, i) => id(i + 1));
    const content = toUserContent(joinImages("", ids), withPaths(
      Object.fromEntries(ids.map((i) => [i, png()])), Object.fromEntries(ids.map((i, n) => [i, at(n + 1)])),
    ));
    const k = kinds(content);
    // Neighbouring text joins: the left-out image's line and stand-in, then the first kept image's line.
    expect(k[0]).toBe([
      `Attached image: ${id(1)}.png (2 KB), at /hive/images/${id(1)}.png`, IMAGE_LEFT_OUT,
      `Attached image: ${id(2)}.png (2 KB), at /hive/images/${id(2)}.png`,
    ].join("\n"));
    expect(k).toHaveLength(2 * MESSAGE_IMAGES_MAX);
    expect(k.filter((x) => x === "IMG")).toHaveLength(MESSAGE_IMAGES_MAX);
    expect(k[2]).toBe(`Attached image: ${id(3)}.png (2 KB), at /hive/images/${id(3)}.png`);
  });

  it("a left-out image alone still makes a string", () => {
    const big = png(MESSAGE_IMAGE_BYTES_MAX + 1);
    const content = toUserContent(joinImages("", [id(1)]), withPaths({ [id(1)]: big }, { [id(1)]: at(1) }));
    expect(content).toBe(`Attached image: ${id(1)}.png (2 KB), at /hive/images/${id(1)}.png\n${IMAGE_LEFT_OUT}`);
  });

  it("without imagePath, gives no line as before", () => {
    expect(kinds(toUserContent(joinImages("", [id(1)]), { image: reader({ [id(1)]: png() }) }))).toEqual(["IMG"]);
  });
});
