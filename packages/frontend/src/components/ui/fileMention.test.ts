// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { FileMatch } from "@hive/shared";
import { insertPick, mentionAt, pickText } from "./fileMention";

const file = (path: string): FileMatch => ({ path, folder: false, hit: null });
const folder = (path: string): FileMatch => ({ path, folder: true, hit: null });

/** The text with `|` as the cursor, as [text, caret]. */
function at(marked: string): [string, number] {
  const caret = marked.indexOf("|");
  return [marked.replace("|", ""), caret];
}

describe("mentionAt", () => {
  it("opens on an @ word after a space, with the query up to the cursor", () => {
    const [text, caret] = at("Look at @conc|");
    expect(mentionAt(text, caret)).toEqual({ start: 8, end: 13, query: "conc" });
  });

  it("opens on a bare @ at the start of the text, with an empty query", () => {
    expect(mentionAt("@", 1)).toEqual({ start: 0, end: 1, query: "" });
  });

  it("opens after a line break", () => {
    const [text, caret] = at("first line\n@spec|");
    expect(mentionAt(text, caret)).toEqual({ start: 11, end: 16, query: "spec" });
  });

  it("doesn't open inside an email address or a@b", () => {
    const [mail, mailCaret] = at("mail me@example.com|");
    expect(mentionAt(mail, mailCaret)).toBeNull();
    const [ab, abCaret] = at("a@b|");
    expect(mentionAt(ab, abCaret)).toBeNull();
  });

  it.each(["(", "[", '"', "'", "`"])("opens after an opening %s", (opener) => {
    const [text, caret] = at(`see ${opener}@x|`);
    expect(mentionAt(text, caret)).toEqual({ start: 5, end: 7, query: "x" });
  });

  it("puts the query up to a cursor in the middle of the word, and its end at the word's end", () => {
    const [text, caret] = at("Look at @co|nc please");
    expect(mentionAt(text, caret)).toEqual({ start: 8, end: 13, query: "co" });
  });

  it("doesn't open with a selection that isn't empty", () => {
    expect(mentionAt("Look at @conc", 9, 13)).toBeNull();
  });

  it("doesn't open with the cursor before the @, or after the word's space", () => {
    expect(mentionAt("Look at @conc", 8)).toBeNull();
    const [text, caret] = at("Look at @conc |");
    expect(mentionAt(text, caret)).toBeNull();
  });
});

describe("pickText", () => {
  it("writes a file as its path in backticks, with no @ and one space after it", () => {
    const [text, caret] = at("Look at @conc|");
    const mention = mentionAt(text, caret)!;
    const picked = pickText(text, mention, file("docs/CONCEPT.md"));
    expect(picked.text).toBe("Look at `docs/CONCEPT.md` ");
    expect(picked.caret).toBe(picked.text.length);
  });

  it("adds no second space when one already follows, and puts the cursor past it", () => {
    const [text, caret] = at("Look at @co|nc please");
    const mention = mentionAt(text, caret)!;
    const picked = pickText(text, mention, file("docs/CONCEPT.md"));
    expect(picked.text).toBe("Look at `docs/CONCEPT.md` please");
    expect(picked.caret).toBe("Look at `docs/CONCEPT.md` ".length);
  });

  it("writes a folder as @folder/ with no space, the cursor after it", () => {
    const [text, caret] = at("@do|");
    const mention = mentionAt(text, caret)!;
    const picked = pickText(text, mention, folder("docs/"));
    expect(picked.text).toBe("@docs/");
    expect(picked.caret).toBe(6);
    expect(mentionAt(picked.text, picked.caret)?.query).toBe("docs/");
  });

  it("writes a folder before text that follows, leaving the space that's there", () => {
    const [text, caret] = at("see @d| now");
    const picked = pickText(text, mentionAt(text, caret)!, folder("docs/"));
    expect(picked.text).toBe("see @docs/ now");
    expect(picked.caret).toBe(10);
  });
});

describe("insertPick", () => {
  it("writes the pick into the box and fires a bubbling input event when execCommand can't", () => {
    const box = document.createElement("textarea");
    document.body.append(box);
    box.value = "Look at @conc";
    let inputs = 0;
    document.body.addEventListener("input", () => (inputs += 1));
    const mention = mentionAt(box.value, 13)!;
    const picked = pickText(box.value, mention, file("docs/CONCEPT.md"));
    insertPick(box, mention, picked);
    expect(box.value).toBe("Look at `docs/CONCEPT.md` ");
    expect(box.selectionStart).toBe(picked.caret);
    expect(inputs).toBe(1);
    box.remove();
  });
});
