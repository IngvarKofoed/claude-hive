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

// docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md: the status bar and the keyboard. jsdom has no layout
// and no env(), so the CSS they come from is pinned as text.
const sheetOf = (path: string) => stylesheets.find(([p]) => p === path)![1];
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

/** The inside of every `@media (max-width: 40rem)` block, joined. */
function phoneBlock(source: string): string {
  const text = withoutComments(source);
  const parts: string[] = [];
  let at = text.indexOf("@media (max-width: 40rem)");
  while (at !== -1) {
    const open = text.indexOf("{", at);
    let depth = 1;
    let i = open + 1;
    for (; i < text.length && depth > 0; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}") depth--;
    }
    parts.push(text.slice(open + 1, i - 1));
    at = text.indexOf("@media (max-width: 40rem)", i);
  }
  return parts.join("\n");
}

/** The rules outside every @media and @keyframes block. */
function topLevel(source: string): string {
  const text = withoutComments(source);
  let out = "";
  let depth = 0;
  let skipFrom = -1;
  let skipping = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "@" && depth === 0) {
      skipping = true;
      skipFrom = depth;
    }
    if (c === "{") depth++;
    if (!skipping) out += c;
    if (c === "}") {
      depth--;
      if (skipping && depth === skipFrom) skipping = false;
    }
  }
  return out;
}

/** A declaration's value in the rules whose selector is exactly `selector`, the last one winning. */
function declared(block: string, selector: string, property: string): string | undefined {
  const bodies = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.trim() === selector).map((m) => m[2]!);
  const found = bodies.flatMap((body) =>
    [...body.matchAll(/(--[\w-]+|[\w-]+)\s*:\s*([^;]+)/g)].filter((m) => m[1] === property).map((m) => m[2]!.trim()),
  );
  return found.at(-1);
}

describe("the phone's header under the status bar", () => {
  const header = sheetOf("../components/Header.module.css");

  it("pads its top by the status bar's inset, inside the phone query only", () => {
    expect(declared(phoneBlock(header), ".header", "padding")).toBe(
      "calc(env(safe-area-inset-top) + var(--space-1)) var(--space-3) var(--space-1) var(--phone-gutter)",
    );
    expect(topLevel(header)).not.toContain("safe-area-inset-top");
  });

  it("sets nothing that would pin the strip inside it to the header instead of the window", () => {
    for (const property of ["transform", "filter", "backdrop-filter", "contain", "will-change"]) {
      expect([property, header.includes(`${property}:`)]).toEqual([property, false]);
    }
  });
});

describe("the strip behind the status bar", () => {
  const strip = sheetOf("../components/StatusBarStrip.module.css");
  const top = topLevel(strip);

  it("is a fixed strip as tall as the inset, in the header's color and line, over the sticky layers, taking no clicks", () => {
    expect(declared(top, ".strip", "position")).toBe("fixed");
    expect(declared(top, ".strip", "top")).toBe("0");
    expect(declared(top, ".strip", "left")).toBe("0");
    expect(declared(top, ".strip", "right")).toBe("0");
    expect(declared(top, ".strip", "height")).toBe("env(safe-area-inset-top)");
    expect(declared(top, ".strip", "background")).toBe("var(--color-surface)");
    expect(declared(top, ".strip", "border-bottom")).toBe("var(--border-width) solid var(--color-border)");
    expect(declared(top, ".strip", "pointer-events")).toBe("none");
    // Card.module.css's sticky layers go up to 3, the band's is 2, and the popovers' 10.
    const z = Number(declared(top, ".strip", "z-index"));
    expect(z).toBeGreaterThan(3);
    expect(z).toBeLessThan(10);
  });

  it("measures the inset with a zero-width, hidden probe, never a fixed full-width element", () => {
    expect(declared(top, ".probe", "position")).toBe("absolute");
    expect(declared(top, ".probe", "width")).toBe("0");
    expect(declared(top, ".probe", "height")).toBe("env(safe-area-inset-top)");
    expect(declared(top, ".probe", "visibility")).toBe("hidden");
    expect(declared(top, ".probe", "background")).toBeUndefined();
  });
});

describe("a sheet on the visible screen", () => {
  const sheet = sheetOf("../components/ui/Sheet.module.css");
  const top = topLevel(sheet);

  it("puts its bottom edge on the visible screen's bottom edge, pulled up by its own height", () => {
    expect(declared(top, ".sheet", "top")).toBe("calc(var(--viewport-top, 0px) + var(--viewport-height, 100dvh))");
    expect(declared(top, ".sheet", "translate")).toBe("0 -100%");
    expect(declared(top, ".sheet", "inset")).toBe("auto 0");
    expect(declared(top, ".sheet", "margin")).toBe("0");
    // The slide still animates transform, which composes with translate.
    expect(withoutComments(sheet)).toMatch(/@keyframes sheet-up\s*\{\s*from\s*\{\s*transform:\s*translateY\(100%\);/);
  });

  it("keeps its top --top-gap below the status bar, --space-6 where the inset is 0", () => {
    expect(declared(top, ".sheet", "--top-gap")).toBe("max(env(safe-area-inset-top) + var(--space-3), var(--space-6))");
    expect(declared(top, ".sheet", "max-height")).toBe(
      "min(var(--sheet-max-height), calc(var(--viewport-height, 100dvh) - var(--top-gap)))",
    );
    expect(declared(top, ".sheet[data-full]", "height")).toBe("calc(var(--viewport-height, 100dvh) - var(--top-gap))");
    expect(declared(top, ".sheet[data-full]", "max-height")).toBe("none");
  });

  it("drops the home bar's inset from its bottom padding while a text field in it has focus", () => {
    expect(declared(top, ".inner", "padding")).toContain("env(safe-area-inset-bottom)");
    const focused = '.sheet:has(:is(input:not([type="checkbox"]):not([type="radio"]), textarea):focus) .inner';
    expect(declared(top, focused, "padding-bottom")).toBe("var(--space-6)");
  });

  it("sits outside any media query, as before", () => {
    expect(queries(sheet)).toEqual([]);
  });
});

describe("a form sheet's pinned buttons", () => {
  const forms = [
    ["../components/NewIdea.module.css", "var(--space-5)"],
    ["../components/IdeaDraftForm.module.css", "var(--space-4)"],
    ["../components/PhaseListForm.module.css", "var(--space-4)"],
  ] as const;

  it.each(forms)("%s: the fields' box lays out as if it weren't there above 40rem", (path) => {
    expect(declared(topLevel(sheetOf(path)), ".fields", "display")).toBe("contents");
  });

  it.each(forms)("%s: on the phone the fields' box scrolls above a button row that doesn't shrink", (path, gap) => {
    const phone = phoneBlock(sheetOf(path));
    expect(declared(phone, ".fields", "display")).toBe("flex");
    expect(declared(phone, ".fields", "flex-direction")).toBe("column");
    expect(declared(phone, ".fields", "flex")).toBe("0 1 auto");
    expect(declared(phone, ".fields", "min-height")).toBe("0");
    expect(declared(phone, ".fields", "overflow-y")).toBe("auto");
    expect(declared(phone, ".fields", "gap")).toBe(gap);
    expect(declared(phone, ".actions", "flex")).toBe("none");
  });

  it("fills the sheet's body with New idea's form, and keeps its note under the buttons", () => {
    const phone = phoneBlock(sheetOf("../components/NewIdea.module.css"));
    expect(declared(phone, ".sheetForm", "flex")).toBe("1");
    expect(declared(phone, ".sheetForm", "min-height")).toBe("0");
    expect(declared(phone, ".sheetForm > .note", "flex")).toBe("none");
  });

  it("keeps the Idea field and the phases at their height on the phone, so the box scrolls rather than squeezing them", () => {
    expect(declared(phoneBlock(sheetOf("../components/IdeaDraftForm.module.css")), ".grow", "flex")).toBe("none");
    expect(declared(phoneBlock(sheetOf("../components/PhaseListForm.module.css")), ".list", "flex")).toBe("none");
    // Above 40rem they still grow into the form's spare height.
    expect(declared(topLevel(sheetOf("../components/IdeaDraftForm.module.css")), ".grow", "flex")).toBe("1");
    expect(declared(topLevel(sheetOf("../components/PhaseListForm.module.css")), ".list", "flex")).toBe("1");
  });
});
