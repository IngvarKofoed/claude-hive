// @vitest-environment node
// The Usage page's layout (docs/specs/2026-12-20-usage-trim.md). jsdom has no layout, so this pins the CSS: windows in
// a grid on a wide window, the tight values as the base, today's values restored in the one phone block, which comes
// last. Files are read as text through Vite's glob, as styles/pageWidth.test.ts reads them.
import { describe, expect, it } from "vitest";

const stylesheets = import.meta.glob<string>("../**/*.css", { query: "?raw", import: "default", eager: true });
const tokens = stylesheets["./tokens.css"]!;
const usage = stylesheets["../pages/Usage.module.css"]!;

const PHONE = "@media (max-width: 40rem) {";
const phoneStart = usage.indexOf(PHONE);
const base = usage.slice(0, phoneStart);
const phone = usage.slice(phoneStart);

/** The body of the rule for exactly `selector`, at the start of a line, from `source`; "" when there is none. */
function body(source: string, selector: string, indent = ""): string {
  const head = `\n${indent}${selector} {`;
  const start = ("\n" + source).indexOf(head);
  if (start === -1) return "";
  const from = start + head.length;
  return ("\n" + source).slice(from, ("\n" + source).indexOf("}", from));
}
const baseRule = (selector: string) => body(base, selector);
const phoneRule = (selector: string) => body(phone, selector, "  ");

describe("Usage page layout", () => {
  it("sets the two layout tokens", () => {
    expect(tokens).toMatch(/--usage-window-min-width:\s*240px;/);
    expect(tokens).toMatch(/--usage-machine-col:\s*7em;/);
  });

  it("has one phone block, last in the file", () => {
    expect(usage.match(/@media/g)).toHaveLength(1);
    expect(phoneStart).toBeGreaterThan(0);
    expect(usage.trimEnd().endsWith("}")).toBe(true);
    // The block's closing brace is the file's last one: braces balance to zero only there.
    let depth = 0;
    let end = -1;
    for (let i = phoneStart; i < usage.length; i++) {
      if (usage[i] === "{") depth++;
      if (usage[i] === "}" && --depth === 0) {
        end = i;
        break;
      }
    }
    expect(usage.slice(end + 1).trim()).toBe("");
  });

  it("lays the windows out in a grid, and back as a column on the phone", () => {
    const limits = baseRule(".limits");
    expect(limits).toContain("display: grid;");
    expect(limits).toContain("grid-template-columns: repeat(auto-fill, minmax(min(var(--usage-window-min-width), 100%), 1fr));");
    expect(limits).toContain("gap: var(--space-6) var(--space-8);");
    const back = phoneRule(".limits");
    expect(back).toContain("display: flex;");
    expect(back).toContain("flex-direction: column;");
    expect(back).toContain("gap: var(--space-7);");
  });

  // [selector, the new base declaration, today's declaration, which the phone block restores]
  const SPACING: [string, string, string][] = [
    [".main", "gap: var(--space-5);", "gap: var(--space-5);"],
    [".main", "padding: var(--space-7) var(--space-8);", "padding: var(--space-5) var(--phone-gutter) var(--space-8);"],
    [".main .panel", "padding: var(--space-5) var(--space-6);", "padding: var(--space-6);"],
    [".panelTitle", "margin-bottom: var(--space-3);", "margin-bottom: var(--space-5);"],
    [".panelHead", "margin-bottom: var(--space-3);", "margin-bottom: var(--space-5);"],
    [".account", "margin: calc(-1 * var(--space-1)) 0 var(--space-4);", "margin: calc(-1 * var(--space-2)) 0 var(--space-5);"],
    [".limit", "gap: var(--space-1);", "gap: var(--space-2);"],
    [".subscriptions", "gap: var(--space-5);", "gap: var(--space-8);"],
    [".subscription + .subscription", "padding-top: var(--space-5);", "padding-top: var(--space-8);"],
    [".subscription", "gap: var(--space-3);", "gap: var(--space-5);"],
    [".section", "gap: var(--space-5);", "gap: var(--space-6);"],
    [".periods", "gap: var(--space-7);", "gap: var(--space-8);"],
    [".period", "gap: var(--space-3);", "gap: var(--space-4);"],
    [".tips", "gap: var(--space-2);", "gap: var(--space-4);"],
  ];

  it.each(SPACING)("%s: the tight value is the base, today's is the phone's", (selector, tight, today) => {
    expect(baseRule(selector), `${selector} base`).toContain(tight);
    expect(phoneRule(selector), `${selector} phone`).toContain(today);
  });

  it("keeps a long window name inside its column, and a percent on one line", () => {
    expect(baseRule(".limit")).toContain("min-width: 0;");
    expect(baseRule(".limitPercent")).toContain("white-space: nowrap;");
  });

  it("lays a Suggested line in two columns, one column on the phone", () => {
    expect(baseRule(".line")).toContain("grid-template-columns: var(--usage-machine-col) minmax(0, 1fr);");
    expect(phoneRule(".line")).toContain("grid-template-columns: minmax(0, 1fr);");
  });

  it("draws the rules between machines' lines and tips from the container", () => {
    expect(base).toContain("\n.lines > * + * > .line {");
    expect(base).toContain("\n.tipsBlocks > * + * > .tipsBlock {");
  });
});
