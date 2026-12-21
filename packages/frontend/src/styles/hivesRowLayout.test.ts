// @vitest-environment node
// Settings → Hives' rows on the phone (docs/specs/2026-12-21-mobile-friendly-hives-one-offline-icon-a.md). jsdom has
// no layout, so this pins the CSS: a flex row above 40rem, and in the one phone block a grid with the grip in its own
// column spanning every line and the text and buttons in the second, or one full-width column without a grip.
import { describe, expect, it } from "vitest";

const stylesheets = import.meta.glob<string>("../**/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});
const css = stylesheets["../components/settings/BackendPanel.module.css"]!;

const PHONE = "@media (max-width: 40rem) {";
const phoneStart = css.indexOf(PHONE);
const base = css.slice(0, phoneStart);
const phone = css.slice(phoneStart);

/** The body of the rule for exactly `selector`, at the start of a line, from `source`; "" when there is none. */
function body(source: string, selector: string, indent = ""): string {
  const head = `\n${indent}${selector} {`;
  const text = "\n" + source;
  const start = text.indexOf(head);
  if (start === -1) return "";
  const from = start + head.length;
  return text.slice(from, text.indexOf("}", from));
}
const baseRule = (selector: string) => body(base, selector);
const phoneRule = (selector: string) => body(phone, selector, "  ");

describe("Settings → Hives row layout", () => {
  it("has exactly one phone block, written as phone.test.ts reads it", () => {
    expect(phoneStart).toBeGreaterThan(0);
    expect(css.indexOf(PHONE, phoneStart + 1)).toBe(-1);
  });

  it("keeps the row a flex row above 40rem", () => {
    expect(baseRule(".row")).toMatch(/display:\s*flex;/);
  });

  it("makes the row a grid on the phone, one column without a grip", () => {
    expect(phoneRule(".row")).toMatch(/display:\s*grid;/);
    expect(phoneRule(".row")).toMatch(/grid-template-columns:\s*1fr;/);
    expect(phoneRule(".row")).toMatch(
      /grid-template-rows:\s*repeat\(4, auto\);/,
    );
    expect(phoneRule(".row")).toMatch(/row-gap:\s*0;/);
    expect(phoneRule(".row > :not(.grip)")).toMatch(/grid-column:\s*1;/);
  });

  it("puts the grip in column 1 across every line, and the rest in column 2, when there is a grip", () => {
    expect(phoneRule(".row:has(.grip)")).toMatch(
      /grid-template-columns:\s*auto 1fr;/,
    );
    expect(phoneRule(".grip")).toMatch(/grid-column:\s*1;/);
    expect(phoneRule(".grip")).toMatch(/grid-row:\s*1 \/ -1;/);
    expect(phoneRule(".row:has(.grip) > :not(.grip)")).toMatch(
      /grid-column:\s*2;/,
    );
  });

  it("puts the buttons under the text, left-aligned, in column 2 with a grip", () => {
    expect(phoneRule(".buttons")).toMatch(/justify-content:\s*flex-start;/);
    expect(phoneRule(".row:has(.grip) .buttons")).toMatch(/grid-column:\s*2;/);
  });
});
