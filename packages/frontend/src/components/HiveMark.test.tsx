// The hive's icon in the header (docs/specs/2026-11-30-hive-icon-in-the-header-as-favicon-and-i.md, The mark, Header).
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HiveMark } from "./HiveMark";

const LIGHT = ":root";
const DARK = ':root[data-theme="dark"]';
const tokens = import.meta.glob<string>("../styles/tokens.css", { query: "?raw", import: "default", eager: true })[
  "../styles/tokens.css"
]!;

/** The value each block with exactly this selector gives a custom property, in file order. */
function tokenValues(source: string, selector: string, name: string): string[] {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1]!.trim() === selector)
    .flatMap((m) => [...m[2]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)])
    .filter((d) => d[1] === name)
    .map((d) => d[2]!.trim());
}

describe("HiveMark", () => {
  it("draws the three cells, the top one in the accent, hidden from screen readers (Verify 1, the shape)", () => {
    const { container } = render(<HiveMark />);
    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(1);
    const svg = svgs[0]!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 32 32");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("focusable")).toBe("false");

    const polygons = [...svg.querySelectorAll("polygon")];
    expect(polygons.map((p) => p.getAttribute("points"))).toEqual([
      "16.00,2.63 22.06,6.13 22.06,13.13 16.00,16.63 9.94,13.13 9.94,6.13",
      "8.64,15.38 14.70,18.88 14.70,25.88 8.64,29.38 2.58,25.88 2.58,18.88",
      "23.36,15.38 29.42,18.88 29.42,25.88 23.36,29.38 17.30,25.88 17.30,18.88",
    ]);
    const [top, left, right] = polygons;
    expect(top!.getAttribute("class")).toMatch(/accent/);
    expect(left!.getAttribute("class")).toMatch(/cell/);
    expect(right!.getAttribute("class")).toMatch(/cell/);
    for (const polygon of polygons) {
      expect(polygon.getAttribute("stroke-width")).toBe("1.5");
      expect(polygon.getAttribute("stroke-linejoin")).toBe("round");
      expect(polygon.getAttribute("style")).toBeNull();
    }
  });

  it("takes its colors from the logo tokens: the text color and the accent in Light, a lighter orange in Dark (Verify 1)", () => {
    expect(tokenValues(tokens, LIGHT, "--color-logo")).toEqual(["var(--color-text)"]);
    expect(tokenValues(tokens, LIGHT, "--color-logo-accent")).toEqual(["var(--color-accent)"]);
    expect(tokenValues(tokens, LIGHT, "--logo-size")).toEqual(["24px"]);
    expect(tokenValues(tokens, DARK, "--color-logo-accent")).toEqual(["#f0883e"]);
    // The mark follows --color-text, which the dark block already redefines.
    expect(tokenValues(tokens, DARK, "--color-logo")).toEqual([]);
  });
});
