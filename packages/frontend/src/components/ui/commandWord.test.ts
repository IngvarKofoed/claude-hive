import { describe, expect, it } from "vitest";
import type { ClaudeCommand } from "@hive/shared";
import { commandAt, matchCommands, onlyCommandWord, type HiveCommand } from "./commandWord";

const claude = (name: string, over: Partial<ClaudeCommand> = {}): ClaudeCommand => ({
  name,
  description: "",
  argumentHint: "",
  aliases: [],
  builtin: true,
  ...over,
});
const hive = (name: string, label = name, enabled = true): HiveCommand => ({ name, label, enabled, reason: null, press: () => {} });
const names = (found: { name: string }[]) => found.map((e) => e.name);

describe("commandAt", () => {
  it("finds the first word, with leading whitespace, and the query up to the cursor", () => {
    expect(commandAt("/con", 4)).toEqual({ start: 0, end: 4, query: "con" });
    expect(commandAt("  /context rest", 6)).toEqual({ start: 2, end: 10, query: "con" });
    expect(commandAt("/", 1)).toEqual({ start: 0, end: 1, query: "" });
  });

  it("is none when the cursor is outside the word, before its slash or after its end", () => {
    expect(commandAt("/con rest", 0)).toBeNull();
    expect(commandAt("/con rest", 6)).toBeNull();
    expect(commandAt("/con ", 5)).toBeNull();
  });

  it("is none for a second / word, for a word that doesn't start with / and for a selection", () => {
    expect(commandAt("hello /con", 10)).toBeNull();
    expect(commandAt("/a /con", 7)).toBeNull();
    expect(commandAt("context", 3)).toBeNull();
    expect(commandAt("/context", 3, 5)).toBeNull();
  });
});

describe("onlyCommandWord", () => {
  it("is true when the whole trimmed text is one / word", () => {
    expect(onlyCommandWord("/acc")).toBe(true);
    expect(onlyCommandWord("  /acc \n")).toBe(true);
    expect(onlyCommandWord("/acc it broke")).toBe(false);
    expect(onlyCommandWord("")).toBe(false);
    expect(onlyCommandWord("it broke")).toBe(false);
  });
});

describe("matchCommands", () => {
  const list = [
    claude("compact", { description: "Clear conversation history but keep a summary" }),
    claude("context", { description: "Show context usage" }),
    claude("review", { description: "Review a pull request" }),
    claude("code-review", { description: "Review the diff" }),
    claude("usage", { description: "Show your usage" }),
  ];

  it("puts /context first for con, then /compact, whose description holds it", () => {
    expect(names(matchCommands("con", [], list)).slice(0, 2)).toEqual(["context", "compact"]);
  });

  it("matches case-insensitively and drops what matches nothing", () => {
    expect(names(matchCommands("CON", [], list))).toEqual(["context", "compact"]);
    expect(matchCommands("zzz", [hive("hive:good")], list)).toEqual([]);
  });

  it("finds a hive entry by its name without hive:, first for good", () => {
    const found = matchCommands("good", [hive("hive:good", "Good · on to Mockup")], [claude("goodbye")]);
    expect(names(found)).toEqual(["hive:good", "goodbye"]);
    expect(found[0]!.hit).toEqual([5, 9]);
    expect(found[0]!.description).toBe("Good · on to Mockup");
  });

  it("orders the tiers: equals, starts with, a part after - or :, contains, description", () => {
    const found = matchCommands(
      "review",
      [],
      [
        claude("x", { description: "does a review" }),
        claude("pre-review"),
        claude("unreviewed"),
        claude("review-x"),
        claude("review"),
      ],
    );
    expect(names(found)).toEqual(["review", "review-x", "pre-review", "unreviewed", "x"]);
    expect(found[2]!.hit).toEqual([4, 10]);
  });

  it("breaks ties Hive, then Yours, then Claude Code, then the shorter name, then alphabetically", () => {
    const found = matchCommands(
      "ab",
      [hive("hive:ab")],
      [
        claude("abz"),
        claude("abc", { builtin: false }),
        claude("aby"),
        claude("abcd", { builtin: false }),
        claude("ab", { builtin: true }),
      ],
    );
    // ab equals the query for the hive entry and for the builtin; the rest only start with it.
    expect(found.map((e) => `${e.kind}:${e.name}`)).toEqual([
      "hive:hive:ab", // matches as "ab" (equals) via its short name
      "claude:ab",
      "yours:abc",
      "yours:abcd",
      "claude:aby",
      "claude:abz",
    ]);
  });

  it("lists the hive entries first for a bare /, in their order, then everything else alphabetically", () => {
    const found = matchCommands("", [hive("hive:zeta"), hive("hive:alpha")], [claude("usage"), claude("compact", { builtin: false })]);
    expect(names(found)).toEqual(["hive:zeta", "hive:alpha", "compact", "usage"]);
  });

  it("counts aliases as names", () => {
    const found = matchCommands("reset", [], [claude("clear", { aliases: ["reset"] }), claude("other")]);
    expect(names(found)).toEqual(["clear"]);
    expect(found[0]!.hit).toBeNull();
  });

  it("carries a greyed hive entry's state", () => {
    const found = matchCommands("sign", [{ ...hive("hive:sign-off", "Sign off", false), reason: "Review first" }], []);
    expect(found[0]).toMatchObject({ enabled: false, reason: "Review first" });
  });
});
