import { describe, expect, it } from "vitest";
import { IMAGE_MAX_EDGE } from "@hive/shared";
import { svgToPng } from "./svgToPng";

/** A PNG's width and height, from its IHDR chunk. */
const size = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

describe("svgToPng", () => {
  it("draws an SVG with text as a PNG of its own size", async () => {
    const png = await svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><text x="10" y="50" font-family="Helvetica" font-size="30">Hive</text></svg>`);
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(size(png)).toEqual({ width: 200, height: 80 });
  });

  it("draws the text in Inter: a text-only SVG isn't blank", async () => {
    const text = await svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><text x="10" y="50" font-size="40">Hive</text></svg>`);
    const blank = await svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"></svg>`);
    expect(text.length).toBeGreaterThan(blank.length + 200);
  });

  it("fits a large drawing to the longest side", async () => {
    const png = await svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="8000" height="2000"><rect width="8000" height="2000" fill="red"/></svg>`);
    expect(size(png)).toEqual({ width: IMAGE_MAX_EDGE, height: IMAGE_MAX_EDGE / 4 });
  });

  it("throws a reason for an SVG it can't draw", async () => {
    await expect(svgToPng("<svg><not closed")).rejects.toThrow(/^the SVG can't be drawn: /);
    await expect(svgToPng("hello")).rejects.toThrow(/^the SVG can't be drawn: /);
  });
});
