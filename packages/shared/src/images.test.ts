import { describe, expect, it } from "vitest";
import { hasImages, imageMarker, imagesAsWords, isImageId, joinImages, splitImages } from "./images";

const A = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
const B = "9f8e7d6c-5b4a-4c3d-9e2f-1a0b9c8d7e6f";

describe("joinImages and splitImages", () => {
  it("round-trips words and images", () => {
    const text = joinImages("The button is cut off.", [A, B]);
    expect(text).toBe(`The button is cut off.\n\n[[image:${A}]]\n[[image:${B}]]`);
    expect(splitImages(text)).toEqual({ words: "The button is cut off.", ids: [A, B] });
  });

  it("gives the markers alone with no words", () => {
    const text = joinImages("  ", [A]);
    expect(text).toBe(`[[image:${A}]]`);
    expect(splitImages(text)).toEqual({ words: "", ids: [A] });
  });

  it("gives the words alone with no images", () => {
    expect(joinImages("Just words", [])).toBe("Just words");
    expect(splitImages("Just words\n")).toEqual({ words: "Just words", ids: [] });
  });

  it("finds markers in the middle of a text, in order", () => {
    const text = `Before\n\n[[image:${B}]]\n\nBetween\n[[image:${A}]]\nAfter`;
    expect(splitImages(text)).toEqual({ words: "Before\n\nBetween\n\nAfter", ids: [B, A] });
  });

  it("leaves a malformed marker as words", () => {
    const text = "See [[image:not-a-uuid]] and [[image:]]";
    expect(splitImages(text)).toEqual({ words: text, ids: [] });
    expect(hasImages(text)).toBe(false);
  });
});

describe("imagesAsWords", () => {
  it("turns each marker into (image)", () => {
    expect(imagesAsWords(joinImages("Look", [A, B]))).toBe("Look\n\n(image)\n(image)");
    expect(imagesAsWords("no markers")).toBe("no markers");
  });
});

describe("hasImages and isImageId", () => {
  it("tells a marker from words", () => {
    expect(hasImages(imageMarker(A))).toBe(true);
    expect(hasImages(imageMarker(A))).toBe(true);
    expect(hasImages("plain")).toBe(false);
    expect(isImageId(A)).toBe(true);
    expect(isImageId("../etc/passwd")).toBe(false);
  });
});
