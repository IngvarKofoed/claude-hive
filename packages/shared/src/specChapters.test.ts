import { describe, expect, it } from "vitest";
import { howToVerify, nothingToTry, specChapters, whatYouGet } from "./specChapters";

const spec = [
  "# Bigger font",
  "",
  "Intro.",
  "",
  "## Outcome",
  "",
  "**What you get:**",
  "",
  "- A size per printer.",
  "",
  "```md",
  "## Key decisions",
  "not a heading: it's inside a fence",
  "```",
  "",
  "## Key Decisions",
  "",
  "- **Per printer** (new).",
  "",
  "### A subsection stays in",
  "",
  "## Goals",
  "",
  "- Readable labels.",
].join("\n");

describe("specChapters", () => {
  it("takes Outcome and Key decisions with their headings, up to the next chapter, in the spec's order", () => {
    expect(specChapters(spec)).toEqual([
      "## Outcome\n\n**What you get:**\n\n- A size per printer.\n\n```md\n## Key decisions\nnot a heading: it's inside a fence\n```",
      "## Key Decisions\n\n- **Per printer** (new).\n\n### A subsection stays in",
    ]);
  });

  it("ends a chapter at the spec's title too, and finds nothing in a spec without them", () => {
    expect(specChapters("## Outcome\n\n- Done.\n# Appendix\n\nMore.")).toEqual(["## Outcome\n\n- Done."]);
    expect(specChapters("# Title\n\n## Goals\n\n- One.")).toEqual([]);
    expect(specChapters("")).toEqual([]);
  });

  it("reads a chapter that runs to the end of the file", () => {
    expect(specChapters("## Goals\n\n- One.\n\n## Outcome\n\n- Last.\n")).toEqual(["## Outcome\n\n- Last."]);
  });

  it("reads a spec with Windows line endings", () => {
    expect(specChapters("# T\r\n\r\n## Outcome\r\n\r\n- A.\r\n\r\n## Goals\r\n- B.\r\n")).toEqual(["## Outcome\n\n- A."]);
  });

  it("keeps a fence open past a line with an info string, and ends a chapter at an empty heading", () => {
    expect(specChapters("## Outcome\n```\n```ts\n## Goals\n```\n## Goals\n- B.")).toEqual([
      "## Outcome\n```\n```ts\n## Goals\n```",
    ]);
    expect(specChapters("## Outcome\n- A.\n##\n- B.")).toEqual(["## Outcome\n- A."]);
  });
});

describe("whatYouGet", () => {
  const outcome = (body: string[], after: string[] = ["", "## Key decisions", "", "- **Per printer** (new)."]) =>
    ["# Bigger font", "", "Intro.", "", "## Outcome", "", ...body, ...after].join("\n");

  it("takes the Markdown under What you get up to How to verify, trimmed, with bold and code as written", () => {
    const text = outcome([
      "**What you get:**",
      "",
      "- **A size per printer** in `printer.fontSize`, from 8 to 24,",
      "  chosen in the printer's settings.",
      "- Existing printers get 12.",
      "",
      "**How to verify:**",
      "",
      "- Set a printer to 20 and print.",
    ]);
    expect(whatYouGet(text)).toBe(
      "- **A size per printer** in `printer.fontSize`, from 8 to 24,\n  chosen in the printer's settings.\n- Existing printers get 12.",
    );
  });

  it("doesn't end at an indented all-bold continuation line or at a bold line with no colon", () => {
    const text = outcome([
      "**What you get:**",
      "",
      "- **The review's question card** offers",
      "  **Send & sign off**",
      "  beside Send.",
      "**Still part of it**",
      "- Another bullet.",
      "**How to verify:**",
      "- Press it.",
    ]);
    expect(whatYouGet(text)).toBe(
      "- **The review's question card** offers\n  **Send & sign off**\n  beside Send.\n**Still part of it**\n- Another bullet.",
    );
  });

  it("doesn't end at a label inside a code fence, and doesn't start at one", () => {
    const fenced = outcome([
      "```md",
      "**What you get:**",
      "- Not this.",
      "```",
      "",
      "**What you get:**",
      "",
      "- Shown:",
      "",
      "  ~~~~",
      "  **How to verify:**",
      "  ### Not a heading",
      "  ~~~",
      "  ~~~~",
      "- Still shown.",
      "",
      "**How to verify:**",
      "- Hidden.",
    ]);
    expect(whatYouGet(fenced)).toBe(
      "- Shown:\n\n  ~~~~\n  **How to verify:**\n  ### Not a heading\n  ~~~\n  ~~~~\n- Still shown.",
    );
    expect(whatYouGet(outcome(["```", "**What you get:**", "- Not this.", "```"]))).toBeNull();
  });

  it("takes the colon outside the bold and any case, and ends at a ### heading or the chapter's end", () => {
    expect(whatYouGet(outcome(["**WHAT you get**:", "- One.", "", "### Later", "- Two."]))).toBe("- One.");
    expect(whatYouGet(outcome(["  **What You Get:**  ", "- One.", "- Two."]))).toBe("- One.\n- Two.");
    expect(whatYouGet(outcome(["**What you get:**", "- Last."], ["", "# Appendix", "", "- Not this."]))).toBe("- Last.");
    expect(whatYouGet(outcome(["**What you get:**", "- One."], ["", "## Key decisions", "", "**How to verify:**"]))).toBe(
      "- One.",
    );
  });

  it("ends at a bold label with trailing spaces, but not at a bullet that starts with a bold label", () => {
    expect(whatYouGet(outcome(["**What you get:**", "- **Kept:** yes.", "- Two.", "**Out of scope:**   ", "- No."]))).toBe(
      "- **Kept:** yes.\n- Two.",
    );
  });

  it("is null for no text, no Outcome, no label, or a label with nothing after it", () => {
    expect(whatYouGet(null)).toBeNull();
    expect(whatYouGet("# T\n\n## Goals\n\n**What you get:**\n- Not the Outcome.")).toBeNull();
    expect(whatYouGet(outcome(["- A size per printer.", "", "**How to verify:**", "- Print."]))).toBeNull();
    expect(whatYouGet(outcome(["**What you get:**", "", "**How to verify:**", "- Print."]))).toBeNull();
    expect(whatYouGet(outcome(["**What you get:** inline words", "- One."]))).toBeNull();
  });
});

describe("howToVerify", () => {
  const outcome = (body: string[], after: string[] = ["", "## Key decisions", "", "- **Per printer** (new)."]) =>
    ["# Bigger font", "", "Intro.", "", "## Outcome", "", "**What you get:**", "- Got.", "", ...body, ...after].join("\n");

  it("reads this card's own spec as 4 bullets with their continuation lines", async () => {
    // The shared package has no Node types, so the file system comes in untyped and the path is built from a string.
    const { readFileSync } = (await import(/* @vite-ignore */ ["node", "fs"].join(":"))) as {
      readFileSync: (path: string, encoding: string) => string;
    };
    const here = decodeURIComponent((import.meta as unknown as { url: string }).url.replace(/^file:\/\//, ""));
    const path = here.replace(/packages\/shared\/src\/[^/]*$/, "docs/specs/2026-12-02-tester-in-check-for-web-apps.md");
    const bullets = howToVerify(readFileSync(path, "utf8"));
    expect(bullets).toHaveLength(4);
    expect(bullets[0]).toMatch(/^\*\*A passing card:\*\*/);
    expect(bullets[0]).toContain("the chat says the app is starting for the tester");
    expect(bullets[3]).toMatch(/^\*\*No page to open:\*\*/);
  });

  it("keeps continuation lines and sub-bullets with their bullet", () => {
    const text = outcome([
      "**How to verify:**",
      "",
      "Lead-in paragraph, not a bullet.",
      "",
      "- One wraps",
      "  onto a second line.",
      "  - Sub a",
      "  - Sub b",
      "",
      "  A paragraph after a blank line.",
      "- Two.",
    ]);
    expect(howToVerify(text)).toEqual([
      "One wraps\nonto a second line.\n  - Sub a\n  - Sub b\n\nA paragraph after a blank line.",
      "Two.",
    ]);
  });

  it("stops at the next bold label and at a heading", () => {
    expect(howToVerify(outcome(["**How to verify:**", "- One.", "**Out of scope:**", "- No."]))).toEqual(["One."]);
    expect(howToVerify(outcome(["**How to verify:**", "- One.", "### Later", "- No."]))).toEqual(["One."]);
    expect(howToVerify(outcome(["**How to verify:**", "- One."]))).toEqual(["One."]);
  });

  it("keeps a fence and what's inside it in its bullet", () => {
    const text = outcome([
      "**How to verify:**",
      "- Run:",
      "  ```sh",
      "  - not a bullet",
      "  **Label:**",
      "  ## Heading",
      "  ```",
      "- Two.",
    ]);
    expect(howToVerify(text)).toEqual(["Run:\n```sh\n- not a bullet\n**Label:**\n## Heading\n```", "Two."]);
    const unindented = outcome(["**How to verify:**", "- Run:", "```", "- x", "**Label:**", "```", "- Two."]);
    expect(howToVerify(unindented)).toEqual(["Run:\n```\n- x\n**Label:**\n```", "Two."]);
  });

  it("takes the label with the colon outside the bold, in any case, and * and 1. markers", () => {
    expect(howToVerify(outcome(["**HOW to Verify**:", "* One.", "* Two."]))).toEqual(["One.", "Two."]);
    expect(howToVerify(outcome(["  **How to verify:**  ", "1. One.", "2) Two.", "+ Three."]))).toEqual([
      "One.",
      "Two.",
      "Three.",
    ]);
  });

  it("gives [] for no spec, no Outcome, no label, or no bullets", () => {
    expect(howToVerify(null)).toEqual([]);
    expect(howToVerify("# T\n\n## Goals\n\n**How to verify:**\n- One.")).toEqual([]);
    expect(howToVerify(outcome([]))).toEqual([]);
    expect(howToVerify(outcome(["**How to verify:**", "", "Just words."]))).toEqual([]);
    expect(howToVerify(outcome(["```", "**How to verify:**", "- No.", "```"]))).toEqual([]);
  });
});

describe("nothingToTry", () => {
  const outcome = (body: string[], after: string[] = ["", "## Key decisions", "", "- **Per printer** (new)."]) =>
    [
      "# Planner wording",
      "",
      "## Outcome",
      "",
      "**What you get:**",
      "- Got.",
      "",
      "**How to verify:**",
      "- Read the plan.",
      "",
      ...body,
      ...after,
    ].join("\n");

  it("reads the reason under the label, up to the chapter's end", () => {
    const text = outcome(["**Nothing to try:**", "", "Only the planner's instructions change; Check's reviewer reads it."]);
    expect(nothingToTry(text)).toBe("Only the planner's instructions change; Check's reviewer reads it.");
    expect(nothingToTry(outcome(["**Nothing to try:**", "Last words."], []))).toBe("Last words.");
  });

  it("reads a reason on the label's own line, and joins it with the lines under it", () => {
    expect(nothingToTry(outcome(["**Nothing to try:** Only docs change."]))).toBe("Only docs change.");
    expect(nothingToTry(outcome(["**Nothing to try:** Only docs", "  change,", "", "and roles."]))).toBe(
      "Only docs change, and roles.",
    );
  });

  it("takes the colon inside or outside the bold, in any case, on a trimmed line", () => {
    expect(nothingToTry(outcome(["**Nothing to try**:", "Backend only."]))).toBe("Backend only.");
    expect(nothingToTry(outcome(["  **NOTHING to Try:**  ", "Backend only."]))).toBe("Backend only.");
  });

  it("collapses a reason over several lines into one paragraph", () => {
    expect(nothingToTry(outcome(["**Nothing to try:**", "", "Only   routing", "\tchanges.", "", "  Nothing shows."]))).toBe(
      "Only routing changes. Nothing shows.",
    );
  });

  it("ends the reason at the next bold label or heading, and leaves fenced code out", () => {
    expect(nothingToTry(outcome(["**Nothing to try:**", "Docs only.", "**Out of scope:**", "- No."]))).toBe("Docs only.");
    expect(nothingToTry(outcome(["**Nothing to try:**", "Docs only.", "### Later", "More."]))).toBe("Docs only.");
    expect(nothingToTry(outcome(["**Nothing to try:**", "Docs", "```", "**Out of scope:**", "```", "only."]))).toBe(
      "Docs only.",
    );
  });

  it("is null for a label with no reason", () => {
    expect(nothingToTry(outcome(["**Nothing to try:**"]))).toBeNull();
    expect(nothingToTry(outcome(["**Nothing to try:**", "", "**Out of scope:**", "- No."]))).toBeNull();
    expect(nothingToTry(outcome(["**Nothing to try:**   ", "", "### Later", "Not it."]))).toBeNull();
  });

  it("ignores a label inside a code fence", () => {
    expect(nothingToTry(outcome(["```md", "**Nothing to try:**", "Not this.", "```"]))).toBeNull();
    expect(nothingToTry(outcome(["~~~", "**Nothing to try:** Not this.", "~~~", "", "**Nothing to try:**", "This."]))).toBe(
      "This.",
    );
  });

  it("is null for no spec, no Outcome, or no label", () => {
    expect(nothingToTry(null)).toBeNull();
    expect(nothingToTry("# T\n\n## Goals\n\n**Nothing to try:**\nNot the Outcome.")).toBeNull();
    expect(nothingToTry(outcome([]))).toBeNull();
    expect(nothingToTry(outcome(["Nothing to try: plain words don't count."]))).toBeNull();
  });

  it("never lets How to verify or What you get take in a reason on the label's line", () => {
    const sameLine = outcome(["**Nothing to try:** Only docs change."]);
    expect(howToVerify(sameLine)).toEqual(["Read the plan."]);
    const noVerify = [
      "## Outcome",
      "",
      "**What you get:**",
      "- Got.",
      "**Nothing to try:** Only docs change.",
    ].join("\n");
    expect(whatYouGet(noVerify)).toBe("- Got.");
    const ownLine = outcome(["**Nothing to try:**", "Only docs change."]);
    expect(howToVerify(ownLine)).toEqual(["Read the plan."]);
  });
});
