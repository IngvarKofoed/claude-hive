import { describe, expect, it } from "vitest";
import type { ClaudeCommand } from "@hive/shared";
import { cardWordAt, commandAt, matchCards, matchCommands, onlyCommandWord, type HiveCommand } from "./commandWord";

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
  it("finds the word, with leading whitespace, and the query up to the cursor", () => {
    expect(commandAt("/con", 4)).toEqual({ start: 0, end: 4, query: "con" });
    expect(commandAt("  /context rest", 6)).toEqual({ start: 2, end: 10, query: "con" });
    expect(commandAt("/", 1)).toEqual({ start: 0, end: 1, query: "" });
  });

  it("is none when the cursor is outside the word, before its slash or after its end", () => {
    expect(commandAt("/con rest", 0)).toBeNull();
    expect(commandAt("/con rest", 6)).toBeNull();
    expect(commandAt("/con ", 5)).toBeNull();
  });

  it("is none for a word that doesn't start with / and for a selection", () => {
    expect(commandAt("context", 3)).toBeNull();
    expect(commandAt("/context", 3, 5)).toBeNull();
  });

  it("follows a / word anywhere: after other words, the second of two, and after a newline", () => {
    expect(commandAt("hello /con", 10)).toEqual({ start: 6, end: 10, query: "con" });
    expect(commandAt("/a /con", 7)).toEqual({ start: 3, end: 7, query: "con" });
    expect(commandAt("first line\n/con", 15)).toEqual({ start: 11, end: 15, query: "con" });
  });

  it("is none for a / inside a word, after an opener, and for a cursor before the slash", () => {
    expect(commandAt("src/foo", 7)).toBeNull();
    expect(commandAt("and/or", 6)).toBeNull();
    expect(commandAt("https://x.dk", 12)).toBeNull();
    expect(commandAt("(/x", 3)).toBeNull();
    expect(commandAt('"/x', 3)).toBeNull();
    expect(commandAt("hello /con", 6)).toBeNull();
  });

  it("is none when the query holds a character a command name can't, and keeps - _ . and :", () => {
    expect(commandAt("/Users/me", 9)).toBeNull();
    expect(commandAt("/Users/me", 6)).toEqual({ start: 0, end: 9, query: "Users" });
    expect(commandAt("a /code-review", 14)?.query).toBe("code-review");
    expect(commandAt("a /my_cmd.x:y", 13)?.query).toBe("my_cmd.x:y");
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

describe("insert entries", () => {
  it("carry their argument hint, and press entries have none", () => {
    const found = matchCommands(
      "read",
      [
        { name: "hive:read", label: "Read", enabled: true, reason: null, insert: true, argumentHint: "<card>" },
        { name: "hive:list", label: "List", enabled: true, reason: null, insert: true },
      ],
      [],
    );
    expect(found.map((e) => [e.name, e.argumentHint])).toEqual([["hive:read", "<card>"]]);
    const list = matchCommands("list", [{ name: "hive:list", label: "List", enabled: true, reason: null, insert: true }], []);
    expect(list[0]!.argumentHint).toBe("");
  });
});

describe("onlyCommandWord with the card words", () => {
  it("is true for /hive:list alone and false for /hive:read abc", () => {
    expect(onlyCommandWord("/hive:list")).toBe(true);
    expect(onlyCommandWord("/hive:read abc")).toBe(false);
  });
});

describe("cardWordAt", () => {
  it("matches right after the space, with an empty query", () => {
    expect(cardWordAt("/hive:read ", 11)).toEqual({ start: 11, end: 11, query: "" });
  });

  it("matches in the second word, up to the cursor", () => {
    expect(cardWordAt("/hive:read the bin", 14)).toEqual({ start: 11, end: 14, query: "the" });
    expect(cardWordAt("  /Hive:Read ab", 15)).toEqual({ start: 13, end: 15, query: "ab" });
  });

  it("is none in the first word, a third word, a selection or without the space", () => {
    expect(cardWordAt("/hive:read", 10)).toBeNull();
    expect(cardWordAt("/hive:read abc def", 16)).toBeNull();
    expect(cardWordAt("/hive:read abc", 14, 12)).toBeNull();
    expect(cardWordAt("/hive:read abc", 5)).toBeNull();
  });

  it("is none for another first word, and leaves an @ second word to the @ list", () => {
    expect(cardWordAt("/hive:readme x", 14)).toBeNull();
    expect(cardWordAt("/hive:good x", 12)).toBeNull();
    expect(cardWordAt("/hive:read @src", 15)).toBeNull();
  });
});

describe("cardWordAt partway", () => {
  it("follows a /hive:read after other words", () => {
    expect(cardWordAt("Compare /hive:read ab", 21)).toEqual({ start: 19, end: 21, query: "ab" });
    expect(cardWordAt("Compare /hive:read ", 19)).toEqual({ start: 19, end: 19, query: "" });
  });

  it("gives each of two /hive:read words its own card word", () => {
    const v = "/hive:read abc and /hive:read de";
    expect(cardWordAt(v, 14)).toEqual({ start: 11, end: 14, query: "abc" });
    expect(cardWordAt(v, v.length)).toEqual({ start: 30, end: 32, query: "de" });
  });

  it("is none when /hive:read isn't a whole word, or the next word is a / or @ word, a third word or inside spaces", () => {
    expect(cardWordAt("x/hive:read ab", 14)).toBeNull();
    expect(cardWordAt("/hive:readme x", 14)).toBeNull();
    expect(cardWordAt("a /hive:read /go", 16)).toBeNull();
    expect(cardWordAt("a /hive:read @src", 17)).toBeNull();
    expect(cardWordAt("a /hive:read abc def", 20)).toBeNull();
    expect(cardWordAt("/hive:read   x", 12)).toBeNull();
  });

  it("reads /hive:read in any case", () => {
    expect(cardWordAt("see /HIVE:Read ab", 17)).toEqual({ start: 15, end: 17, query: "ab" });
  });
});

describe("matchCards", () => {
  const cards = [
    { id: "aaaa1111bbbb", title: "Fix the bin", lane: "build" as const, at: "2026-12-12T15:05:00.000Z" },
    { id: "bbbb2222cccc", title: "Bin page", lane: "done" as const, at: "2026-12-12T15:05:00.000Z" },
    { id: "cccc3333dddd", title: "Robin hood", lane: "spec" as const, at: "2026-12-12T15:05:00.000Z" },
    { id: "binx4444eeee", title: "Something else", lane: "plan" as const, at: "2026-12-12T15:05:00.000Z" },
    { id: "dddd5555ffff", title: "Bin again", lane: "ideas" as const, at: "2026-12-12T15:05:00.000Z" },
  ];

  it("keeps every card in order for an empty query", () => {
    expect(matchCards("", cards).map((m) => m.card.id)).toEqual(cards.map((c) => c.id));
  });

  it("ranks starts-with, then a word's start, then contains, then the id, ties in input order", () => {
    const found = matchCards("BIN", cards);
    expect(found.map((m) => m.card.title)).toEqual(["Bin page", "Bin again", "Fix the bin", "Robin hood", "Something else"]);
    expect(found[0]!.hit).toEqual([0, 3]);
    expect(found[2]!.hit).toEqual([8, 11]);
    expect(found[3]!.hit).toEqual([2, 5]);
    expect(found[4]!.hit).toBeNull();
  });

  it("leaves out a card that matches nothing", () => {
    expect(matchCards("zzz", cards)).toEqual([]);
  });
});
