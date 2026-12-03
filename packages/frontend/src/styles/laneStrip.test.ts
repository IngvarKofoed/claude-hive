// @vitest-environment node
// Hands-off lanes in their own color on the lane strip (docs/specs/2026-12-01-hands-off-lanes-in-their-own-color-on-th.md).
// Dark theme's hands-off lanes in orange (docs/specs/2026-12-03-orange-hands-off-lanes-on-the-dark-lane.md).
// jsdom has no cascade, so this pins what data-hands-off paints: the tokens in both themes and the rules that use them.
// Which segments carry the attribute is pinned in components/LaneSteps.test.tsx. Files are read through Vite's glob,
// as styles/combBackdrop.test.ts reads them.
import { describe, expect, it } from "vitest";

const stylesheets = import.meta.glob<string>("../**/*.css", { query: "?raw", import: "default", eager: true });
const tokens = stylesheets["./tokens.css"]!;
const laneSteps = stylesheets["../components/LaneSteps.module.css"]!;

const LIGHT = ":root";
const DARK = ':root[data-theme="dark"]';

const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

/** The body of every rule whose selector is exactly `selector`, joined: later declarations come last. */
function rules(source: string, selector: string): string {
  return [...withoutComments(source).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1]!.trim() === selector)
    .map((m) => m[2]!)
    .join(";");
}

/** A declaration's value in the rules for `selector`, the last one winning, or undefined. */
function value(source: string, selector: string, property: string): string | undefined {
  const found = [...rules(source, selector).matchAll(/([\w-]+)\s*:\s*([^;]+)/g)].filter((m) => m[1] === property);
  return found.at(-1)?.[2]!.trim();
}

/** Where a rule with exactly this selector starts in the stylesheet, comments removed. */
const position = (source: string, selector: string) => {
  const found = [...withoutComments(source).matchAll(/([^{}]+)\{/g)].find((m) => m[1]!.trim() === selector);
  return found?.index ?? -1;
};

const PLAIN_PAST = '.segment[data-status="past"]';
const PLAIN_CURRENT = '.segment[data-status="current"]';
const HO = ".segment[data-hands-off]";
const HO_PAST = '.segment[data-hands-off][data-status="past"]';
const HO_CURRENT = '.segment[data-hands-off][data-status="current"]';

describe("the lane strip's tokens", () => {
  it("give the hands-off lanes blue in Light and orange in Dark", () => {
    expect(value(tokens, LIGHT, "--color-lane-hands-off-future")).toBe("#d0ddf6");
    expect(value(tokens, LIGHT, "--color-lane-hands-off-past")).toBe("#5f84cf");
    expect(value(tokens, LIGHT, "--color-lane-hands-off-current")).toBe("#1849a9");
    expect(value(tokens, DARK, "--color-lane-hands-off-future")).toBe("#573720");
    expect(value(tokens, DARK, "--color-lane-hands-off-past")).toBe("#c2410c");
    expect(value(tokens, DARK, "--color-lane-hands-off-current")).toBe("#f0883e");
  });

  it("leave today's lane greys as they were", () => {
    expect(value(tokens, LIGHT, "--color-lane-past")).toBe("#6b6a63");
    expect(value(tokens, LIGHT, "--color-lane-current")).toBe("#1b1b18");
    expect(value(tokens, LIGHT, "--color-lane-future")).toBe("#e4e3de");
    expect(value(tokens, DARK, "--color-lane-past")).toBe("#7a7a7a");
    expect(value(tokens, DARK, "--color-lane-current")).toBe("#d4d4d4");
    expect(value(tokens, DARK, "--color-lane-future")).toBe("#333333");
  });
});

describe("the compact strip's segments", () => {
  it("paint a hands-off lane from the hands-off tokens", () => {
    expect(value(laneSteps, HO, "background")).toBe("var(--color-lane-hands-off-future)");
    expect(value(laneSteps, HO_PAST, "background")).toBe("var(--color-lane-hands-off-past)");
    expect(value(laneSteps, HO_CURRENT, "background")).toBe("var(--color-lane-hands-off-current)");
  });

  it("put the hands-off rules after the plain status rules, which they tie with in specificity", () => {
    for (const plain of [PLAIN_PAST, PLAIN_CURRENT]) {
      expect(position(laneSteps, plain)).toBeGreaterThan(-1);
      for (const ho of [HO, HO_PAST, HO_CURRENT]) {
        expect(position(laneSteps, ho)).toBeGreaterThan(position(laneSteps, plain));
      }
    }
  });

  it("keep the current segment tall: the hands-off rule sets no height", () => {
    expect(value(laneSteps, HO_CURRENT, "height")).toBeUndefined();
    expect(value(laneSteps, PLAIN_CURRENT, "height")).toBe("var(--lane-strip-height-current)");
  });

  it("leave the card band's named pills alone", () => {
    const pills = [...withoutComments(laneSteps).matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim()).filter((s) => s.startsWith(".step"));
    expect(pills.length).toBeGreaterThan(0);
    for (const selector of pills) expect(selector).not.toContain("data-hands-off");
  });
});
