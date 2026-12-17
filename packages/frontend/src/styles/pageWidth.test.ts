// @vitest-environment node
// How wide the pages grow (docs/specs/2026-11-30-wider-pages-on-desktop-screens.md). jsdom has no layout, so this pins
// the CSS the widths come from: one cap in tokens.css, read by exactly the nine capped pages, each centred; the
// board, For you and Usage on widths of their own; and the card page's even split, which stacks below 60rem. Files
// are read through Vite's glob, as styles/rules.test.ts reads them, since this package's TypeScript has no Node types.
// A card's four pages (the card page, History, Sessions and Tokens) share one shell, CardFrame's
// (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md), so the nine pages are capped in six stylesheets.
import { describe, expect, it } from "vitest";

const stylesheets = import.meta.glob<string>("../**/*.css", { query: "?raw", import: "default", eager: true });
const tokens = stylesheets["./tokens.css"]!;
const page = (name: string) => stylesheets[`../pages/${name}.module.css`]!;

/** The stylesheets that cap the nine pages at `--page-max-width`: CardFrame's shell holds the card's four. */
const CAPPED = ["CardFrame", "ProjectChat", "Projects", "RolePrompts", "Settings", "Stats"];

/** The first rule for a selector: its body, from the selector to its closing brace. */
const rule = (source: string, selector: string) => {
  const start = source.indexOf(`${selector} {`);
  return start === -1 ? "" : source.slice(start, source.indexOf("}", start));
};

/** The text inside a media query, up to the end of the file. */
const media = (source: string, query: string) => {
  const start = source.indexOf(`@media ${query}`);
  return start === -1 ? "" : source.slice(start);
};

describe("page widths", () => {
  it("reads the stylesheets as text", () => {
    expect(tokens).toContain("--page-max-width");
    for (const name of [...CAPPED, "Board", "ForYou", "Usage"]) expect(page(name)).toContain(".main {");
  });

  it("caps the nine pages at 1920px", () => {
    expect(tokens).toMatch(/--page-max-width:\s*1920px;/);
  });

  it("caps each capped stylesheet's .main with the token, centred", () => {
    for (const name of CAPPED) {
      const main = rule(page(name), ".main");
      expect(main, name).toContain("max-width: var(--page-max-width)");
      expect(main, name).toContain("margin: 0 auto");
    }
  });

  it("keeps the cap in one place: only the capped pages' stylesheets read it, and only tokens.css sets it", () => {
    const readers = Object.entries(stylesheets)
      .filter(([, source]) => source.includes("var(--page-max-width)"))
      .map(([file]) => file)
      .sort();
    expect(readers).toEqual(CAPPED.map((name) => `../pages/${name}.module.css`).sort());
    const setters = Object.entries(stylesheets)
      .filter(([, source]) => /--page-max-width\s*:/.test(source))
      .map(([file]) => file);
    expect(setters).toEqual(["./tokens.css"]);
  });

  it("leaves the board at the full width, For you's list at 760px and Usage at 960px", () => {
    expect(rule(page("Board"), ".main")).not.toContain("max-width");
    expect(rule(page("ForYou"), ".main")).toContain("var(--for-you-width)");
    expect(rule(page("Usage"), ".main")).toContain("max-width: var(--usage-page-width)");
    expect(tokens).toMatch(/--for-you-width:\s*760px;/);
    expect(tokens).toMatch(/--usage-page-width:\s*960px;/);
  });

  it("splits the card page evenly, and stacks its columns below 60rem", () => {
    const card = page("Card");
    expect(rule(card, ".columns")).toContain("grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)");
    expect(rule(media(card, "(max-width: 60rem)"), ".columns")).toContain("grid-template-columns: minmax(0, 1fr);");
  });

  it("fits the fitted pages to one column under 40rem, at the phone's gutter", () => {
    for (const name of ["Ideas", "Usage", "Settings", "Projects", "RolePrompts"]) {
      const phone = media(page(name), "(max-width: 40rem)");
      expect(phone, name).toContain("padding: var(--space-5) var(--phone-gutter)");
      expect(rule(phone, ".main button[data-compact]"), name).toContain("min-height: var(--target-min)");
    }
    // History, Sessions and Tokens render inside the card's frame, which sets their padding: they only stack.
    for (const name of ["History", "Sessions", "Tokens"]) expect(page(name), name).toContain("@media (max-width: 40rem)");
  });
});
