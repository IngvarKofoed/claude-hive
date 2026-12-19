// @vitest-environment node
// The styling rules from docs/DESIGN-PRINCIPLES.md (Look), checked over the whole tree so that no session has to
// remember to search its diff: nothing is styled inline, and no raw color, pixel font size or font name appears
// outside tokens.css. The theme is token values only: the dark block redefines names the light set has, and no other
// stylesheet knows which theme is on. Files are read through Vite's glob, since this package's TypeScript has no Node
// types.
import { describe, expect, it } from "vitest";

const read = (files: Record<string, string>) => Object.entries(files);

const cssFiles = read(
  import.meta.glob<string>(["../**/*.css", "!./tokens.css"], { query: "?raw", import: "default", eager: true }),
);
const componentFiles = read(
  import.meta.glob<string>(["../**/*.tsx", "!../**/*.test.tsx"], { query: "?raw", import: "default", eager: true }),
);
const tokens = import.meta.glob<string>("./tokens.css", { query: "?raw", import: "default", eager: true })["./tokens.css"];

/** Every `property: value` declaration in a stylesheet. Selectors such as `a:hover {` are not declarations. */
function declarations(source: string): [string, string][] {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...withoutComments.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)].map((m) => [m[1]!, m[2]!.trim()]);
}

/** The raw values in a stylesheet that belong in tokens.css, as `property: value`. */
export function rawValues(source: string): string[] {
  return declarations(source)
    .filter(([property, value]) => {
      if (/#[0-9a-f]{3,8}\b/i.test(value)) return true;
      if (/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i.test(value)) return true;
      if ((property === "font-size" || property === "font") && /\d(?:\.\d+)?px\b/.test(value)) return true;
      if (property === "font-family" && !/^(?:var\(|inherit$|initial$|unset$|revert$)/.test(value)) return true;
      return false;
    })
    .map(([property, value]) => `${property}: ${value}`);
}

export const LIGHT = ":root";
export const DARK = ':root[data-theme="dark"]';

/** The custom properties defined in the blocks whose selector is exactly `selector`, such as `:root`. */
export function tokenNames(source: string, selector: string): string[] {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1]!.trim() === selector)
    .flatMap((m) => [...m[2]!.matchAll(/(--[\w-]+)\s*:/g)].map((d) => d[1]!));
}

/** The names the dark block defines that no light block does. */
function darkOnly(source: string): string[] {
  const light = new Set(tokenNames(source, LIGHT));
  return tokenNames(source, DARK).filter((name) => !light.has(name));
}

/** Whether a stylesheet knows about the theme: only tokens.css may. */
export function mentionsTheme(source: string): boolean {
  return source.includes("data-theme");
}

/** Inline styles in a component: a `style` prop or a style object. */
export function inlineStyles(source: string): string[] {
  return [...source.matchAll(/\sstyle=\{|\bCSSProperties\b/g)].map((m) => m[0].trim());
}

describe("styling rules", () => {
  it("finds what it is meant to find", () => {
    expect(rawValues(".a { color: #fff; } .b:hover { background: rgb(0 0 0); }")).toEqual([
      "color: #fff",
      "background: rgb(0 0 0)",
    ]);
    expect(rawValues(".a { font-size: 13px; font-family: Inter, sans-serif; }")).toHaveLength(2);
    expect(rawValues(".a:hover { color: var(--color-text); font-family: var(--font-ui); }")).toEqual([]);
    expect(rawValues(".a { font-family: inherit; }")).toEqual([]);
    expect(inlineStyles('<div style={{ color: "red" }} />')).toEqual(["style={"]);
    expect(inlineStyles("<div className={styles.box} />")).toEqual([]);
    const themed = ':root { --a: 1px; /* --c: 0 */ } :root { --b: 2px; } :root[data-theme="dark"] { --a: 3px; --d: 4px; }';
    expect(tokenNames(themed, LIGHT)).toEqual(["--a", "--b"]);
    expect(tokenNames(themed, DARK)).toEqual(["--a", "--d"]);
    expect(darkOnly(themed)).toEqual(["--d"]);
    expect(mentionsTheme('[data-theme="dark"] .x {}')).toBe(true);
    expect(mentionsTheme(".x { color: var(--color-text); }")).toBe(false);
  });

  it("reads the stylesheets as text", () => {
    expect(tokens).toContain("--color-");
    expect(cssFiles.length).toBeGreaterThan(0);
    expect(componentFiles.length).toBeGreaterThan(0);
  });

  it("keeps raw values in tokens.css", () => {
    const found = cssFiles.flatMap(([file, source]) => rawValues(source).map((value) => `${file}: ${value}`));
    expect(found).toEqual([]);
  });

  it("has a dark block that redefines only names the light set has", () => {
    expect(tokenNames(tokens!, DARK).length).toBeGreaterThan(0);
    expect(darkOnly(tokens!)).toEqual([]);
  });

  it("defines the theme's role tokens in the light set", () => {
    const light = tokenNames(tokens!, LIGHT);
    for (const name of [
      "--font-chat",
      "--color-scheme",
      "--decoration-link",
      "--color-selected-bg",
      "--color-selected-text",
      "--color-control-accent",
    ]) {
      expect(light).toContain(name);
    }
  });

  it("keeps data-theme out of every stylesheet but tokens.css", () => {
    expect(cssFiles.filter(([, source]) => mentionsTheme(source)).map(([file]) => file)).toEqual([]);
  });

  // docs/specs/2026-12-15-icons-for-projects.md: a project's mark is ProjectMark, which draws the icon or the dot.
  it("draws a project's mark only through ProjectMark", () => {
    const own = new Set(["../components/ui/ProjectMark.tsx", "../components/ui/ProjectDot.tsx"]);
    const found = componentFiles
      .filter(([file, source]) => !own.has(file) && /import[^;]*\bProjectDot\b[^;]*from/.test(source))
      .map(([file]) => file);
    expect(found).toEqual([]);
  });

  it("styles nothing inline", () => {
    const found = componentFiles.flatMap(([file, source]) => inlineStyles(source).map((hit) => `${file}: ${hit}`));
    expect(found).toEqual([]);
  });
});

// docs/specs/2026-12-19-several-backends-in-one-page.md, Key decisions: no component imports `api` directly. Components
// call `useBackend().api`, so every call goes to the backend the component belongs to; the URL builders come from the
// same object. The exceptions are the merge layer and what only the page's own backend has.
describe("the api import rule", () => {
  const sources = read(
    import.meta.glob<string>(["../**/*.ts", "../**/*.tsx", "!../**/*.test.ts", "!../**/*.test.tsx"], {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  );
  const FORBIDDEN = ["api", "imageUrl", "mockupHref", "mockupPageHref", "certificateHref"];
  const ALLOWED = new Set([
    "../components/backendScope.tsx",
    "../components/everyBackend.ts",
    "../components/backendReach.ts",
    "../components/addressLookup.tsx",
    "../components/device.tsx",
    "../components/phonePush.ts",
    "../pages/RolePrompts.tsx",
    // Test helpers.
    "../components/backendFixtures.tsx",
    "../components/imageTestUtils.ts",
    "../test-setup.ts",
  ]);

  /** The forbidden names a source imports from `api/client`. */
  function importedNames(source: string): string[] {
    const names: string[] = [];
    for (const m of source.matchAll(/import\s*(type\s*)?\{([^}]*)\}\s*from\s*["'](?:\.\.?\/)+(?:api\/)?client["']/g)) {
      if (m[1]) continue;
      for (const part of m[2]!.split(",")) {
        const name = part.trim().replace(/\s+as\s+\w+$/, "");
        if (FORBIDDEN.includes(name)) names.push(name);
      }
    }
    return names;
  }

  it("finds what it is meant to find", () => {
    expect(importedNames('import { api, HttpError } from "../api/client";')).toEqual(["api"]);
    expect(importedNames('import {\n  apiFor,\n  imageUrl,\n} from "../../api/client";')).toEqual(["imageUrl"]);
    expect(importedNames('import { api as ownApi } from "./client";')).toEqual(["api"]);
    expect(importedNames('import type { Api } from "../api/client";')).toEqual([]);
    expect(importedNames('import { apiFor, HttpError, type Api } from "../api/client";')).toEqual([]);
  });

  it("is kept: only the merge layer and the page's own features import api or a URL builder from api/client", () => {
    const offenders = sources
      .filter(([file]) => !file.startsWith("../api/") && !ALLOWED.has(file))
      .filter(([, source]) => importedNames(source).length > 0)
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });
});
