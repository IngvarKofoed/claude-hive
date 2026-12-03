// @vitest-environment node
// The phone layout (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout): one breakpoint,
// written out the same way in every module, so a search finds every phone rule; the mockup's tokens, in light and in
// dark where they differ; and 16px text fields on the phone, so iOS doesn't zoom. Read through Vite's glob, as
// styles/rules.test.ts reads them.
import { describe, expect, it } from "vitest";
import { DARK, LIGHT, tokenNames } from "./rules.test";

const stylesheets = Object.entries(
  import.meta.glob<string>("../**/*.css", { query: "?raw", import: "default", eager: true }),
);
const tokens = stylesheets.find(([path]) => path === "./tokens.css")![1];
const global = stylesheets.find(([path]) => path === "./global.css")![1];

/** Every `@media …` line's query. */
const queries = (source: string) => [...source.matchAll(/@media\s+([^{]+)\{/g)].map((m) => m[1]!.trim());

/** A width under the desktop's 60rem breakpoint: a phone query, whatever way it's written. */
function narrowerThanDesktop(query: string): boolean {
  const m = /max-width:\s*([\d.]+)(rem|px|em)/.exec(query);
  if (!m) return false;
  const value = Number(m[1]);
  const rem = m[2] === "px" ? value / 16 : value;
  return rem < 60;
}

describe("the phone's media queries", () => {
  it("reads the stylesheets as text", () => {
    expect(stylesheets.length).toBeGreaterThan(50);
    expect(stylesheets.some(([, source]) => source.includes("(max-width: 40rem)"))).toBe(true);
  });

  it("are all written as (max-width: 40rem)", () => {
    const odd = stylesheets.flatMap(([path, source]) =>
      queries(source).filter((q) => narrowerThanDesktop(q) && q !== "(max-width: 40rem)").map((q) => `${path}: ${q}`),
    );
    expect(odd).toEqual([]);
  });
});

describe("the phone's tokens", () => {
  it("are in the light set, and the dark set redefines the shadows and the scrim", () => {
    const light = tokenNames(tokens, LIGHT);
    for (const name of [
      "--phone-gutter", "--shadow-dock", "--shadow-sheet", "--color-scrim", "--sheet-grabber-width", "--sheet-grabber-height",
      "--target-min", "--text-input-phone",
    ]) {
      expect([name, light.includes(name)]).toEqual([name, true]);
    }
    const dark = tokenNames(tokens, DARK);
    for (const name of ["--shadow-dock", "--shadow-sheet", "--color-scrim"]) expect([name, dark.includes(name)]).toEqual([name, true]);
    expect(tokens).toMatch(/--text-input-phone:\s*16px;/);
    expect(tokens).toMatch(/--target-min:\s*44px;/);
  });

  it("makes every text field 16px on the phone", () => {
    const start = global.indexOf("@media (max-width: 40rem)");
    expect(start).toBeGreaterThan(-1);
    const block = global.slice(start, global.indexOf("}\n}", start) + 3);
    expect(block).toContain("textarea");
    expect(block).toContain("select");
    expect(block).toMatch(/input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\)/);
    expect(block).toMatch(/font-size:\s*var\(--text-input-phone\)/);
  });
});
