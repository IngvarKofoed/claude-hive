// The rulebook file's format (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md, The file).
import { describe, expect, it } from "vitest";
import {
  changedGroupNames, parseRulebook, riderRules, roleSlug, RULEBOOK_INTRO, rulesBlock, writeRulebook,
} from "./format";

const ORDER = ["product-owner", "designer", "spec-writer", "planner", "developer", "reviewer", "manager"];

const EXAMPLE = `# Rulebook

The hive adds these rules to this project's sessions, after each role's instructions. Rules under
"Every role" reach every session; rules under a role's name reach only that role. Edit them on the
hive's Projects page, or here: one "- " item per rule.

## Every role

- Ask before adding a new library.

## designer

- Put test data in every mockup, so each screen opens in the state I need to judge,
  with no clicking.
`;

describe("roleSlug", () => {
  it("reads headings case-insensitively with spaces as hyphens, and Every role as null", () => {
    expect(roleSlug("designer")).toBe("designer");
    expect(roleSlug(" Spec writer ")).toBe("spec-writer");
    expect(roleSlug("Spec   Writer")).toBe("spec-writer");
    expect(roleSlug("Every role")).toBeNull();
    expect(roleSlug("EVERY ROLE")).toBeNull();
  });
});

describe("parseRulebook", () => {
  it("reads the spec's example as Every role and designer, with nothing unread", () => {
    expect(parseRulebook(EXAMPLE)).toEqual({
      groups: [
        { role: null, rules: ["Ask before adding a new library."] },
        {
          role: "designer",
          rules: ["Put test data in every mockup, so each screen opens in the state I need to judge,\nwith no clicking."],
        },
      ],
      unread: 0,
    });
  });

  it("reads `## Spec writer` as spec-writer, joins indented continuation lines, and drops blank rules", () => {
    const text = "## Spec writer\n\n- Write short.\n    Then shorter.\n\t  And again.\n-\n- \n- Second.\n";
    expect(parseRulebook(text).groups).toEqual([
      { role: "spec-writer", rules: ["Write short.\nThen shorter.\nAnd again.", "Second."] },
    ]);
  });

  it("ends a rule at a blank line, so an indented line after it is unread", () => {
    const text = "## designer\n\n- One.\n\n  stray\n- Two.\n";
    expect(parseRulebook(text)).toEqual({ groups: [{ role: "designer", rules: ["One.", "Two."] }], unread: 1 });
  });

  it("counts a paragraph under a heading as unread, but not the hive's own title and intro", () => {
    const text = `${EXAMPLE}\n## planner\n\nSome notes for people.\nMore notes.\n\n- Plan small.\n* not a rule\n`;
    const parsed = parseRulebook(text);
    expect(parsed.unread).toBe(3);
    expect(parsed.groups.map((g) => g.role)).toEqual([null, "designer", "planner"]);
  });

  it("counts lines before the first heading other than the title and intro", () => {
    expect(parseRulebook(`# Rulebook\n\n${RULEBOOK_INTRO.join("\n")}\n\nA note of my own.\n- a rule outside any group\n`).unread).toBe(2);
  });

  it("keeps a heading that names no known role as a group", () => {
    expect(parseRulebook("## Tester\n\n- Test the empty state.\n").groups).toEqual([
      { role: "tester", rules: ["Test the empty state."] },
    ]);
  });

  it("merges a repeated role into the first, and puts Every role first", () => {
    const text = "## designer\n- A.\n## Every role\n- B.\n## Designer\n- C.\n";
    expect(parseRulebook(text).groups).toEqual([
      { role: null, rules: ["B."] },
      { role: "designer", rules: ["A.", "C."] },
    ]);
  });

  it("drops a heading with no rules and counts it as unread, since Save leaves it out", () => {
    expect(parseRulebook("## designer\n\n## planner\n- Plan.\n")).toEqual({
      groups: [{ role: "planner", rules: ["Plan."] }],
      unread: 1,
    });
  });

  it("reads CRLF files", () => {
    expect(parseRulebook(EXAMPLE.replace(/\n/g, "\r\n"))).toEqual(parseRulebook(EXAMPLE));
  });
});

describe("writeRulebook", () => {
  it("writes the spec's example exactly", () => {
    expect(writeRulebook(parseRulebook(EXAMPLE).groups, ORDER)).toBe(EXAMPLE);
  });

  it("orders Every role, then roles in roleOrder, then unknown roles by name, and leaves empty groups out", () => {
    const text = writeRulebook(
      [
        { role: "zeta", rules: ["Z."] },
        { role: "developer", rules: ["D."] },
        { role: "planner", rules: ["  ", ""] },
        { role: "alpha", rules: ["A."] },
        { role: "designer", rules: ["Des."] },
        { role: null, rules: ["All."] },
      ],
      ORDER,
    )!;
    const headings = text.split("\n").filter((l) => l.startsWith("## "));
    expect(headings).toEqual(["## Every role", "## designer", "## developer", "## alpha", "## zeta"]);
  });

  it("indents continuation lines two spaces and trims each line", () => {
    const text = writeRulebook([{ role: "designer", rules: ["  First line  \n   second\n\nthird"] }], ORDER)!;
    expect(text.endsWith("## designer\n\n- First line\n  second\n  third\n")).toBe(true);
  });

  it("is null when no rule is left", () => {
    expect(writeRulebook([], ORDER)).toBeNull();
    expect(writeRulebook([{ role: null, rules: ["", "  "] }, { role: "designer", rules: [] }], ORDER)).toBeNull();
  });

  it("round-trips: write, parse, write gives the same file and the same groups", () => {
    const groups = [
      { role: "spec-writer", rules: ["Write for someone new.\nNo jargon."] },
      { role: null, rules: ["Ask first.", "Keep it small."] },
      { role: "tester", rules: ["Test empty states."] },
    ];
    const once = writeRulebook(groups, ORDER)!;
    const parsed = parseRulebook(once);
    expect(parsed.unread).toBe(0);
    expect(writeRulebook(parsed.groups, ORDER)).toBe(once);
    expect(parseRulebook(writeRulebook(parsed.groups, ORDER)!)).toEqual(parsed);
  });
});

describe("rulesBlock", () => {
  const rulebook = parseRulebook(EXAMPLE + "\n## planner\n\n- Plan small.\n");

  it("is null for no rulebook and for a role with no rule when there are no every-role rules", () => {
    expect(rulesBlock(null, "designer")).toBeNull();
    expect(rulesBlock({ groups: [{ role: "designer", rules: ["X."] }] }, "planner")).toBeNull();
  });

  it("lists every-role rules before the role's own, after the spec's preamble", () => {
    expect(rulesBlock(rulebook, "designer")).toBe(
      [
        "# This project's rulebook",
        "",
        "The person's own rules for this project, from docs/hive/rulebook.md on main. Follow them.",
        "Where one disagrees with your instructions above about how to do the work, the rule wins.",
        "No rule changes which files you may change, the report you end with, or that you ask",
        "questions only with AskUserQuestion: there, your instructions above win.",
        "When you hand work to a subagent, put the rules that bear on its work in its brief:",
        "subagents don't get this block.",
        "",
        "- Ask before adding a new library.",
        "- Put test data in every mockup, so each screen opens in the state I need to judge,",
        "  with no clicking.",
      ].join("\n"),
    );
  });

  it("gives a role with no own rules the every-role rules only", () => {
    const block = rulesBlock(rulebook, "product-owner")!;
    expect(block).toContain("- Ask before adding a new library.");
    expect(block).not.toContain("mockup");
    expect(block).not.toContain("Plan small");
  });
});

describe("riderRules", () => {
  const rulebook = parseRulebook("## Every role\n- Ask first.\n## spec-keeper\n- Judge strictly.\n");

  it("gives the rider role's own rules only, never every role's", () => {
    const rider = riderRules(rulebook, "spec-keeper")!;
    expect(rider.startsWith("This project's rulebook adds these rules for this job:\n\n- Judge strictly.")).toBe(true);
    expect(rider).not.toContain("Ask first");
  });

  it("is null when the rider role has no rules", () => {
    expect(riderRules(rulebook, "feedback-reader")).toBeNull();
    expect(riderRules(null, "spec-keeper")).toBeNull();
  });
});

describe("changedGroupNames", () => {
  it("names every role first, then the roles whose rules changed, added or went", () => {
    const before = [
      { role: null, rules: ["A."] },
      { role: "planner", rules: ["P."] },
      { role: "developer", rules: ["D."] },
    ];
    const after = [
      { role: "designer", rules: ["New."] },
      { role: null, rules: ["A.", "B."] },
      { role: "developer", rules: ["D."] },
    ];
    expect(changedGroupNames(before, after)).toEqual(["every role", "designer", "planner"]);
  });

  it("is empty when only the layout changes", () => {
    expect(changedGroupNames([{ role: "designer", rules: ["X.  "] }], [{ role: "designer", rules: ["X."] }])).toEqual([]);
  });
});
