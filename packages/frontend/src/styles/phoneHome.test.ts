// @vitest-environment node
// No empty space above In progress on the phone (docs/specs/2026-12-04-no-empty-space-above-projects-on-the-pho.md).
// jsdom has no layout, so this pins the CSS: in the phone block only, Home's rows pack at the top and an empty list
// takes no row. Files are read through Vite's glob, as styles/combBackdrop.test.ts and pageWidth.test.ts read them.
import { describe, expect, it } from "vitest";

const stylesheets = import.meta.glob<string>("../**/*.css", { query: "?raw", import: "default", eager: true });
const home = stylesheets["../pages/ForYou.module.css"]!;

const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

/** The text inside the phone's media block (brace-matched) and everything outside it. */
function split(source: string): { inside: string; outside: string } {
  const text = withoutComments(source);
  const start = text.indexOf("@media (max-width: 40rem)");
  if (start === -1) throw new Error("no phone block");
  const open = text.indexOf("{", start);
  let depth = 0;
  let end = open;
  for (; end < text.length; end++) {
    if (text[end] === "{") depth++;
    else if (text[end] === "}" && --depth === 0) break;
  }
  return { inside: text.slice(open + 1, end), outside: text.slice(0, start) + text.slice(end + 1) };
}

/** The body of every rule whose selector is exactly `selector`, joined. */
function rules(text: string, selector: string): string {
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1]!.trim() === selector)
    .map((m) => m[2]!)
    .join(";");
}

describe("Home on the phone", () => {
  const { inside, outside } = split(home);

  it("packs the grid's rows at the top and drops an empty list, inside the phone block", () => {
    expect(rules(inside, ".main")).toMatch(/align-content:\s*start\s*;/);
    expect(rules(inside, ".list:empty")).toMatch(/display:\s*none\s*;/);
  });

  it("leaves wider windows as they were", () => {
    expect(rules(outside, ".main")).toMatch(/flex:\s*1\b/);
    expect(rules(outside, ".main")).not.toContain("align-content");
    expect(outside).not.toContain(".list:empty");
  });
});
