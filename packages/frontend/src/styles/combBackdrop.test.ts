// @vitest-environment node
// Home's comb as a quiet backdrop (docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md). jsdom has no layout and
// no cascade, so this pins the CSS it comes from: the comb's faint greys in both themes, the fixed box under Home's
// content with nothing between it and the body that would pin it to an element, and Home's header clearing over it.
// Files are read through Vite's glob, as styles/rules.test.ts and styles/pageWidth.test.ts read them.
import { describe, expect, it } from "vitest";

const stylesheets = import.meta.glob<string>("../**/*.css", { query: "?raw", import: "default", eager: true });
const tokens = stylesheets["./tokens.css"]!;
const global = stylesheets["./global.css"]!;
const home = stylesheets["../pages/ForYou.module.css"]!;
const comb = stylesheets["../components/Comb.module.css"]!;
const header = stylesheets["../components/Header.module.css"]!;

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

/** The inside of every `@media (max-width: 40rem)` block, joined, and everything outside them: what a wider window gets. */
function split(source: string): { phone: string; wide: string } {
  const text = withoutComments(source);
  const inside: string[] = [];
  let outside = "";
  let from = 0;
  let start = text.indexOf("@media (max-width: 40rem)");
  while (start !== -1) {
    const open = text.indexOf("{", start);
    let depth = 0;
    let end = open;
    for (; end < text.length; end++) {
      if (text[end] === "{") depth++;
      else if (text[end] === "}" && --depth === 0) break;
    }
    outside += text.slice(from, start);
    inside.push(text.slice(open + 1, end));
    from = end + 1;
    start = text.indexOf("@media (max-width: 40rem)", from);
  }
  return { phone: inside.join("\n"), wide: outside + text.slice(from) };
}

/** #rrggbb as a relative luminance, 0 to 1. */
function luminance(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`not a #rrggbb color: ${hex}`);
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((c) => {
    const s = parseInt(c, 16) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

describe("the comb's colors", () => {
  it("are the spec's faint greys, in Light and in Dark", () => {
    expect(value(tokens, LIGHT, "--color-comb-cell")).toBe("#efeee9");
    expect(value(tokens, LIGHT, "--color-comb-new")).toBe("#d4d3cc");
    expect(value(tokens, LIGHT, "--color-comb-old")).toBe("#e6e5df");
    expect(value(tokens, DARK, "--color-comb-cell")).toBe("#1d1d1d");
    expect(value(tokens, DARK, "--color-comb-new")).toBe("#353535");
    expect(value(tokens, DARK, "--color-comb-old")).toBe("#262626");
    expect(value(tokens, LIGHT, "--color-comb-accent-new")).toBe("#f0c6a6");
    expect(value(tokens, LIGHT, "--color-comb-accent-old")).toBe("#eddccd");
    expect(value(tokens, DARK, "--color-comb-accent-new")).toBe("#573720");
    expect(value(tokens, DARK, "--color-comb-accent-old")).toBe("#33281f");
  });

  it("give a newborn cell no more strength than today's oldest", () => {
    // Today's oldest: #cfcdc5 in Light, #3a3a3a in Dark.
    expect(luminance(value(tokens, LIGHT, "--color-comb-new")!)).toBeGreaterThan(luminance("#cfcdc5"));
    expect(luminance(value(tokens, DARK, "--color-comb-new")!)).toBeLessThan(luminance("#3a3a3a"));
  });

  it("fade a cell toward the empty comb as it ages, in both themes", () => {
    for (const theme of [LIGHT, DARK]) {
      const [fresh, old, cell] = ["new", "old", "cell"].map((k) => luminance(value(tokens, theme, `--color-comb-${k}`)!));
      expect(Math.min(fresh!, cell!), theme).toBeLessThan(old!);
      expect(Math.max(fresh!, cell!), theme).toBeGreaterThan(old!);
    }
  });

  it("fade an orange cell the same way: accent-new, then accent-old, then the empty comb", () => {
    for (const theme of [LIGHT, DARK]) {
      const [fresh, old] = ["new", "old"].map((k) => luminance(value(tokens, theme, `--color-comb-accent-${k}`)!));
      const cell = luminance(value(tokens, theme, "--color-comb-cell")!);
      expect(Math.min(fresh!, cell), theme).toBeLessThan(old!);
      expect(Math.max(fresh!, cell), theme).toBeGreaterThan(old!);
    }
  });

  it("has no minimum height any more", () => {
    for (const source of Object.values(stylesheets)) expect(source).not.toContain("--comb-min-height");
  });
});

describe("Home's header over the comb", () => {
  // A wider window's rules: the phone's are below (docs/specs/2026-12-07-pin-the-iphone-header-to-the-top-as-cat.md).
  const { wide } = split(header);

  it("has no fill and no bottom line while clear", () => {
    expect(value(wide, '.header[data-clear="true"]', "background-color")).toBe("transparent");
    expect(value(wide, '.header[data-clear="true"]', "border-bottom-color")).toBe("transparent");
  });

  it("fills back in, and clears, over --comb-leave, only where Home gives it the prop", () => {
    const transition = value(wide, ".header[data-clear]", "transition") ?? "";
    expect(transition).toMatch(/background-color var\(--comb-leave\)/);
    expect(transition).toMatch(/border-color var\(--comb-leave\)/);
    expect(value(wide, ".header", "transition")).toBeUndefined();
  });
});

// docs/specs/2026-12-07-pin-the-iphone-header-to-the-top-as-cat.md: on the phone the pinned header can't be see-through,
// so on empty Home it's solid in the page's own color, its line still off, and the comb starts below it.
describe("Home's header over the comb on the phone", () => {
  const { phone } = split(header);

  it("fills with the page's color while clear, and sets no line of its own, so the wide window's transparent one holds", () => {
    expect(value(phone, '.header[data-clear="true"]', "background-color")).toBe("var(--color-page)");
    expect(value(phone, '.header[data-clear="true"]', "background")).toBeUndefined();
    expect(value(phone, '.header[data-clear="true"]', "border-bottom-color")).toBeUndefined();
    expect(value(phone, '.header[data-clear="true"]', "border-bottom")).toBeUndefined();
    expect(value(phone, '.header[data-clear="true"]', "border-color")).toBeUndefined();
  });

  it("keeps the wide window's fill-in over --comb-leave", () => {
    for (const selector of [".header", ".header[data-clear]", '.header[data-clear="true"]']) {
      expect(value(phone, selector, "transition"), selector).toBeUndefined();
    }
  });

  it("starts the comb's box at the header's measured height", () => {
    expect(value(split(home).phone, ".combBox", "top")).toBe("var(--header-height, 0px)");
  });
});

describe("the comb's place on Home", () => {
  it("is a box fixed to the window, under Home's content, taking no clicks", () => {
    const { wide } = split(home);
    expect(value(wide, ".combBox", "position")).toBe("fixed");
    expect(value(wide, ".combBox", "inset")).toBe("0");
    expect(value(wide, ".combBox", "z-index")).toBe("-1");
    expect(value(wide, ".combBox", "pointer-events")).toBe("none");
    expect(value(wide, ".combBox", "top")).toBeUndefined();
  });

  it("changes only its top on the phone", () => {
    const { phone } = split(home);
    for (const property of ["position", "inset", "z-index", "pointer-events", "bottom", "left", "right"]) {
      expect(value(phone, ".combBox", property), property).toBeUndefined();
    }
  });

  it("fades the box out over --comb-leave while it leaves", () => {
    expect(value(home, ".combBox[data-leaving]", "opacity")).toBe("0");
    expect(value(home, ".combBox[data-leaving]", "transition")).toBe("opacity var(--comb-leave)");
  });

  it("paints it under Home's content, with the page reaching the window's bottom", () => {
    expect(value(home, ".page", "isolation")).toBe("isolate");
    expect(value(home, ".page", "min-height")).toBe("100dvh");
    expect(value(home, ".main", "flex")).toBe("1");
  });

  it("lets nothing between the box and the body pin it to an element", () => {
    for (const [source, selector] of [
      [home, ".page"],
      [global, "body"],
      [global, "html"],
      [global, "#root"],
    ] as const) {
      for (const property of ["transform", "filter", "backdrop-filter", "contain", "will-change"]) {
        expect(value(source, selector, property), `${selector} ${property}`).toBeUndefined();
      }
    }
  });

  it("has nothing left of the slot in the list", () => {
    expect(home).not.toContain(".combSlot");
    expect(home).not.toContain(".lineCopy");
    expect(home).not.toContain("data-comb");
  });

  it("keeps the edge fade on the comb's own box, with no cursor, flex or minimum height", () => {
    const own = rules(comb, ".comb");
    expect(value(comb, ".comb", "position")).toBe("absolute");
    expect(value(comb, ".comb", "inset")).toBe("0");
    expect(value(comb, ".comb", "mask-composite")).toBe("intersect");
    const masks = (value(comb, ".comb", "mask-image") ?? "").match(/linear-gradient\(/g) ?? [];
    expect(masks).toHaveLength(2);
    expect(own.match(/var\(--comb-fade\)/g)?.length).toBe(4);
    expect(withoutComments(comb)).not.toMatch(/cursor\s*:/);
    expect(own).not.toMatch(/(^|[;\s])flex\s*:/);
    expect(own).not.toMatch(/min-height\s*:/);
  });
});
