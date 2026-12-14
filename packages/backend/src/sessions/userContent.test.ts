import { describe, expect, it } from "vitest";
import { joinImages } from "@hive/shared";
import {
  IMAGE_GONE, IMAGE_LEFT_OUT, MESSAGE_IMAGE_BYTES_MAX, MESSAGE_IMAGES_MAX, toUserContent, type ImageReader,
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
