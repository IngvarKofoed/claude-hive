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

// docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md and
// docs/specs/2026-12-07-iphone-app-s-status-bar-like-cat-door-s.md: the status bar, the home bar and the keyboard. jsdom
// has no layout and no env(), so the CSS they come from is pinned as text.
const sheetOf = (path: string) => stylesheets.find(([p]) => p === path)![1];
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

/** The inside of every block of `at`, such as `@media (max-width: 40rem)`, joined. */
function mediaBlock(source: string, at: string): string {
  const text = withoutComments(source);
  const parts: string[] = [];
  let from = text.indexOf(at);
  while (from !== -1) {
    const open = text.indexOf("{", from);
    let depth = 1;
    let i = open + 1;
    for (; i < text.length && depth > 0; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}") depth--;
    }
    parts.push(text.slice(open + 1, i - 1));
    from = text.indexOf(at, i);
  }
  return parts.join("\n");
}

/** The inside of every `@media (max-width: 40rem)` block, joined. */
const phoneBlock = (source: string) => mediaBlock(source, "@media (max-width: 40rem)");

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

describe("the phone's header under iOS's band", () => {
  const header = sheetOf("../components/Header.module.css");

  it("pads its top as its bottom, with no status bar's inset", () => {
    expect(declared(phoneBlock(header), ".header", "padding")).toBe(
      "var(--space-1) var(--space-3) var(--space-1) var(--phone-gutter)",
    );
  });

  it("leaves the status bar's inset to iOS in every stylesheet, and the home bar's to global.css alone", () => {
    expect(stylesheets.filter(([, source]) => source.includes("safe-area-inset-top")).map(([path]) => path)).toEqual([]);
    expect(stylesheets.filter(([, source]) => source.includes("safe-area-inset-bottom")).map(([path]) => path)).toEqual([
      "./global.css",
    ]);
  });
});

describe("the home bar's inset", () => {
  it("is the safe area's inset in a browser", () => {
    expect(declared(topLevel(global), ":root", "--home-bar-inset")).toBe("env(safe-area-inset-bottom, 0px)");
  });

  it("is at least --home-bar-height in the installed app, whichever display mode WebKit answers", () => {
    const app = mediaBlock(global, "@media (display-mode: standalone), (display-mode: fullscreen)");
    expect(declared(app, ":root", "--home-bar-inset")).toBe("max(env(safe-area-inset-bottom, 0px), var(--home-bar-height))");
    expect(tokenNames(tokens, LIGHT)).toContain("--home-bar-height");
    expect(tokens).toMatch(/--home-bar-height:\s*34px;/);
  });
});

describe("the dock clear of the home bar", () => {
  const dock = topLevel(sheetOf("../components/ui/Dock.module.css"));

  it("pads its bottom by the home bar's inset", () => {
    expect(declared(dock, ".dock", "padding")).toBe(
      "var(--space-4) var(--phone-gutter) calc(var(--space-5) + var(--home-bar-inset))",
    );
  });

  it("drops it while its text box has focus, so it sits right on the keyboard", () => {
    expect(declared(dock, ".dock:has(textarea:focus)", "padding-bottom")).toBe("var(--space-5)");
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

  it("keeps its top --space-6 below the edge of iOS's band, where the visible screen starts", () => {
    expect(declared(top, ".sheet", "--top-gap")).toBe("var(--space-6)");
    expect(declared(top, ".sheet", "max-height")).toBe(
      "min(var(--sheet-max-height), calc(var(--viewport-height, 100dvh) - var(--top-gap)))",
    );
    expect(declared(top, ".sheet[data-full]", "height")).toBe("calc(var(--viewport-height, 100dvh) - var(--top-gap))");
    expect(declared(top, ".sheet[data-full]", "max-height")).toBe("none");
  });

  it("drops the home bar's inset from its bottom padding while a text field in it has focus", () => {
    expect(declared(top, ".inner", "padding")).toBe("var(--space-3) 0 calc(var(--space-6) + var(--home-bar-inset))");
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

// docs/specs/2026-12-07-pin-the-iphone-header-to-the-top-as-cat.md: on the phone the header is pinned at the top of
// every page with a solid fill, since iOS 26 and later take the top's color from an element pinned to the top edge;
// window scrolls stop below it. jsdom has no layout, so the CSS is pinned as text.
describe("the phone's header pinned at the top", () => {
  const header = sheetOf("../components/Header.module.css");

  it("sticks to the top on the phone, above the pages' sticky layers", () => {
    const phone = phoneBlock(header);
    expect(declared(phone, ".header", "position")).toBe("sticky");
    expect(declared(phone, ".header", "top")).toBe("0");
    expect(declared(phone, ".header", "z-index")).toBe("5");
  });

  it("keeps a solid fill, and wider windows' header in the flow as before", () => {
    const top = topLevel(header);
    expect(declared(top, ".header", "position")).toBe("relative");
    expect(declared(top, ".header", "background")).toBe("var(--color-surface)");
    expect(declared(top, ".header", "z-index")).toBeUndefined();
    expect(declared(phoneBlock(header), ".header", "background")).toBeUndefined();
  });

  it("sits between the pages' sticky layers (3 at most) and the popovers (10 and up)", () => {
    const others = stylesheets.flatMap(([path, source]) =>
      [...withoutComments(source).matchAll(/z-index\s*:\s*(-?\d+)/g)]
        .map((m) => Number(m[1]))
        .filter((z) => path !== "../components/Header.module.css" && z > 3 && z < 10)
        .map((z) => `${path}: ${z}`),
    );
    expect(others).toEqual([]);
    const header5 = [...withoutComments(header).matchAll(/z-index\s*:\s*(-?\d+)/g)].map((m) => Number(m[1]));
    expect(header5).toEqual([5]);
  });

  it("pads the window's scroll by the header's measured height on the phone, and only there", () => {
    expect(declared(phoneBlock(global), ":root", "scroll-padding-top")).toBe("var(--header-height, 0px)");
    expect(declared(topLevel(global), ":root", "scroll-padding-top")).toBeUndefined();
    expect(declared(topLevel(global), "html", "scroll-padding-top")).toBeUndefined();
  });
});

// docs/specs/2026-12-08-reply-box-stays-on-the-ios-keyboard.md: on the phone the card's lane view and a project chat are
// placed like the sheets, fixed at the visible screen's top and as tall as it, so they follow iOS's slide as the
// keyboard opens and the dock stays on it. jsdom has no layout, so the CSS is pinned as text; the header riding in the
// shell is the pinned-header block above.
describe("the phone's shells on the visible screen", () => {
  const shells = [
    ["../pages/CardFrame.module.css", '.page[data-page="lane"]'],
    ["../pages/ProjectChat.module.css", ".page"],
  ] as const;

  it.each(shells)("%s: %s is fixed at --viewport-top and --viewport-height tall on the phone", (path, selector) => {
    const phone = phoneBlock(sheetOf(path));
    expect(declared(phone, selector, "position")).toBe("fixed");
    expect(declared(phone, selector, "inset-inline")).toBe("0");
    expect(declared(phone, selector, "top")).toBe("var(--viewport-top, 0px)");
    expect(declared(phone, selector, "height")).toBe("var(--viewport-height, 100dvh)");
  });

  it.each(shells)("%s: %s has no fill of its own, so the header is still the first fill at the top", (path, selector) => {
    const phone = phoneBlock(sheetOf(path));
    expect(declared(phone, selector, "background")).toBeUndefined();
    expect(declared(phone, selector, "background-color")).toBeUndefined();
  });

  it.each(shells)("%s: %s stays in the flow above 40rem", (path, selector) => {
    const source = sheetOf(path);
    for (const block of [topLevel(source), mediaBlock(source, "@media (max-width: 60rem)")]) {
      expect(declared(block, selector, "position")).toBeUndefined();
      expect(declared(block, selector, "top")).toBeUndefined();
    }
  });

  it("leaves History, Sessions and Tokens scrolling the window", () => {
    const frame = sheetOf("../pages/CardFrame.module.css");
    const selector = '.page:not([data-page="lane"])';
    for (const block of [topLevel(frame), mediaBlock(frame, "@media (max-width: 60rem)"), phoneBlock(frame)]) {
      expect(declared(block, selector, "position")).toBeUndefined();
    }
    expect(declared(withoutComments(frame), selector, "position")).toBeUndefined();
  });
});

// docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md, The tabs bar: a revealed field stops below the
// stuck tabs, with a small gap. The bar's sticky top, -1 * --space-3, counts from inside the scroller's --space-3
// padding, so stuck it covers its whole height, --target-min plus --space-3 above and below (Card.module.css's .tabsBar).
describe("the lane view's scroll padding under the stuck tabs", () => {
  const frame = sheetOf("../pages/CardFrame.module.css");
  const selector = '.page[data-page="lane"] .main';

  it("pads the lane view's scroller by the stuck tabs bar on the phone, from the bar's own tokens", () => {
    expect(declared(phoneBlock(frame), selector, "scroll-padding-top")).toBe(
      "calc(var(--target-min) + 2 * var(--space-3) + var(--space-2))",
    );
    const bar = sheetOf("../pages/Card.module.css");
    expect(declared(topLevel(bar), ".tabsBar", "top")).toBe("calc(-1 * var(--space-3))");
    expect(declared(topLevel(bar), ".tabsBar", "padding")).toBe("var(--space-3) var(--phone-gutter)");
    expect(declared(phoneBlock(frame), '.page[data-page="lane"] .main', "padding")).toBe(
      "var(--space-3) var(--phone-gutter) var(--space-6)",
    );
  });

  it("gives no scroll padding above 40rem", () => {
    for (const block of [topLevel(frame), mediaBlock(frame, "@media (max-width: 60rem)")]) {
      expect(declared(block, selector, "scroll-padding-top")).toBeUndefined();
      expect(declared(block, ".main", "scroll-padding-top")).toBeUndefined();
    }
  });
});
