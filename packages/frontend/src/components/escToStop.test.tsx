import { useEffect, useRef, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatAuthor, ChatItem } from "@hive/shared";
import { comesBack, escapeTaken, forgetSent, rememberSent, useEscToStop, usePutBack } from "./escToStop";
import { TextBox } from "./ui/TextBox";

// ---------- comesBack ----------

let n = 0;
const line = (from: ChatAuthor, text: string): ChatItem => ({ kind: "message", id: `m${n++}`, at: "", from, text });
const you = (text: string) => line("you", text);
const reply = (text: string) => line("product-owner", text);
const hive = (text: string) => line("hive", text);
const errorLine = (message: string): ChatItem => ({ kind: "error", id: `e${n++}`, at: "", message, actions: ["retry"] });

const KEY = "card:c1";

describe("comesBack: the spec's What comes back table", () => {
  beforeEach(() => forgetSent());

  it("you sent A, and the reply is streaming: A", () => {
    rememberSent(KEY, "  A  ");
    // Text still streaming isn't a chat line yet; a text block the reply already finished is.
    expect(comesBack(KEY, [reply("Hi"), you("A")])).toBe("A");
    expect(comesBack(KEY, [reply("Hi"), you("A"), reply("Let me look")])).toBe("A");
  });

  it("you sent A, then B while the reply ran: B", () => {
    rememberSent(KEY, "A");
    rememberSent(KEY, "B");
    expect(comesBack(KEY, [you("A"), reply("Looking"), you("B"), reply("Both, then")])).toBe("B");
  });

  it("you sent A while a question waited, so A talks it over: A", () => {
    rememberSent(KEY, "A");
    const chat = [reply("Which one?"), hive("You chatted about the question: it stays unanswered."), you("A"), reply("Well")];
    expect(comesBack(KEY, chat)).toBe("A");
  });

  it("you answered a question card, and the reply goes on: nothing", () => {
    rememberSent(KEY, "A");
    expect(comesBack(KEY, [you("A"), reply("Which one?"), you("Per printer"), reply("Per printer it is")])).toBeNull();
  });

  it("you sent A, its reply failed, and you pressed Retry: nothing", () => {
    rememberSent(KEY, "A");
    expect(comesBack(KEY, [you("A"), errorLine("The product owner failed.")])).toBeNull();
    expect(comesBack(KEY, [you("A"), errorLine("The product owner failed."), reply("Again")])).toBeNull();
  });

  it("A's reply finished, and the review's findings are being applied while the spec writer asks you: nothing", () => {
    rememberSent(KEY, "A");
    const chat = [you("A"), line("spec-writer", "Done."), hive("The review found two fixes."), line("spec-writer", "Fixing")];
    expect(comesBack(KEY, chat)).toBeNull();
  });

  it("you wrote A in an amendment you hadn't taken over, so the takeover note comes just before A: A", () => {
    rememberSent(KEY, "A");
    const note = hive("You're in the chat, so Sign off is yours for Amendment 1.");
    expect(comesBack(KEY, [line("spec-writer", "Amended."), note, you("A")])).toBe("A");
    expect(comesBack(KEY, [line("spec-writer", "Amended."), note, you("A"), line("spec-writer", "Looking")])).toBe("A");
  });

  it("A's reply wrote no text, and the review's findings are being applied while the spec writer asks you: nothing", () => {
    // Only text blocks become chat lines, so a reply of tool calls alone leaves A as the last line before the note.
    rememberSent(KEY, "A");
    const findings = hive("The review found two fixes. The spec writer is applying them.");
    expect(comesBack(KEY, [you("A"), findings])).toBeNull();
    expect(comesBack(KEY, [you("A"), findings, line("spec-writer", "Which limit?")])).toBeNull();
  });

  it("you reloaded the page after sending A: nothing", () => {
    expect(comesBack(KEY, [you("A")])).toBeNull();
  });

  it("forgets one box's text, and leaves the others", () => {
    rememberSent("card:c1", "A");
    rememberSent("chat:c1", "B");
    forgetSent("card:c1");
    expect(comesBack("card:c1", [you("A")])).toBeNull();
    expect(comesBack("chat:c1", [you("B")])).toBe("B");
  });

  it("keeps each chat's text apart", () => {
    rememberSent("card:c1", "A");
    rememberSent("chat:c1", "B");
    expect(comesBack("card:c1", [you("A")])).toBe("A");
    expect(comesBack("chat:c1", [you("A")])).toBeNull();
    expect(comesBack("card:c2", [you("A")])).toBeNull();
  });
});

// ---------- useEscToStop ----------

/** A chat screen's keys: the reply box, other fields, and a button. */
function Harness({ on, onEsc, marked = false }: { on: boolean; onEsc: () => Promise<unknown> | void; marked?: boolean }) {
  const replyRef = useRef<HTMLTextAreaElement>(null);
  useEscToStop(replyRef, on, onEsc);
  return (
    <div>
      <TextBox ref={replyRef} aria-label="Reply" onSend={() => {}} canSend={false} />
      <input aria-label="Title" />
      <TextBox aria-label="Own words" onSend={() => {}} canSend={false} />
      <select aria-label="Pick">
        <option>One</option>
      </select>
      <button type="button">Plain</button>
      {marked ? <div data-takes-escape>Open menu</div> : null}
    </div>
  );
}

/** Presses Esc on the focused element, or the page; returns whether the default was left alone. */
const esc = (init: KeyboardEventInit & { keyCode?: number } = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape", ...init });

describe("useEscToStop: when it acts", () => {
  it("calls onEsc once on a plain Esc, and prevents its default", () => {
    const onEsc = vi.fn();
    render(<Harness on onEsc={onEsc} />);
    expect(esc()).toBe(false);
    expect(onEsc).toHaveBeenCalledTimes(1);
  });

  it("acts with focus in the reply box, and on a button", () => {
    const onEsc = vi.fn(() => Promise.resolve());
    render(<Harness on onEsc={onEsc} />);
    screen.getByRole("textbox", { name: "Reply" }).focus();
    expect(esc()).toBe(false);
    expect(onEsc).toHaveBeenCalledTimes(1);
  });

  it("acts with focus on a button", async () => {
    const onEsc = vi.fn();
    render(<Harness on onEsc={onEsc} />);
    screen.getByRole("button", { name: "Plain" }).focus();
    await userEvent.keyboard("{Escape}");
    expect(onEsc).toHaveBeenCalledTimes(1);
  });

  it("decides before a bubble-phase handler on the same element sees the key", () => {
    const calls: string[] = [];
    function Box() {
      const replyRef = useRef<HTMLTextAreaElement>(null);
      useEscToStop(replyRef, true, () => void calls.push("stop"));
      return <button type="button" onKeyDown={(event) => event.key === "Escape" && calls.push("button")}>Here</button>;
    }
    render(<Box />);
    screen.getByRole("button").focus();
    esc();
    expect(calls).toEqual(["stop", "button"]);
  });
});

describe("useEscToStop: keys it leaves alone", () => {
  it.each([
    ["Shift", { shiftKey: true }],
    ["Ctrl", { ctrlKey: true }],
    ["Alt", { altKey: true }],
    ["Cmd", { metaKey: true }],
    ["a repeat", { repeat: true }],
    ["an IME picking a word", { isComposing: true }],
    ["Safari's IME keyCode 229", { keyCode: 229 }],
  ])("ignores Esc with %s", (_name, init) => {
    const onEsc = vi.fn();
    render(<Harness on onEsc={onEsc} />);
    expect(esc(init)).toBe(true);
    expect(onEsc).not.toHaveBeenCalled();
  });

  it("ignores other keys", () => {
    const onEsc = vi.fn();
    render(<Harness on onEsc={onEsc} />);
    fireEvent.keyDown(document.body, { key: "Enter" });
    fireEvent.keyDown(document.body, { key: "Esc" });
    expect(onEsc).not.toHaveBeenCalled();
  });
});

describe("useEscToStop: focus it leaves alone", () => {
  it.each([
    ["an input", "Title"],
    ["another textarea", "Own words"],
  ])("ignores Esc while focus is in %s", (_name, label) => {
    const onEsc = vi.fn();
    render(<Harness on onEsc={onEsc} />);
    screen.getByRole("textbox", { name: label }).focus();
    expect(esc()).toBe(true);
    expect(onEsc).not.toHaveBeenCalled();
  });

  it("ignores Esc while focus is in a select", () => {
    const onEsc = vi.fn();
    render(<Harness on onEsc={onEsc} />);
    screen.getByRole("combobox", { name: "Pick" }).focus();
    expect(esc()).toBe(true);
    expect(onEsc).not.toHaveBeenCalled();
  });
});

describe("useEscToStop: whatever takes Esc first", () => {
  it("does nothing while any element carries data-takes-escape", () => {
    const onEsc = vi.fn();
    const { rerender } = render(<Harness on onEsc={onEsc} marked />);
    expect(escapeTaken()).toBe(true);
    expect(esc()).toBe(true);
    expect(onEsc).not.toHaveBeenCalled();

    rerender(<Harness on onEsc={onEsc} />);
    expect(escapeTaken()).toBe(false);
    esc();
    expect(onEsc).toHaveBeenCalledTimes(1);
  });

  it("does nothing on the press that removes the mark: the capture phase sees it first", () => {
    const onEsc = vi.fn();
    /** A confirm row that closes on Esc through a bubble-phase window listener, as DeleteCard's does. */
    function Row() {
      const [open, setOpen] = useState(true);
      useEffect(() => {
        if (!open) return;
        const keyDown = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
        window.addEventListener("keydown", keyDown);
        return () => window.removeEventListener("keydown", keyDown);
      }, [open]);
      return open ? <div role="group" data-takes-escape>Delete?</div> : null;
    }
    render(
      <>
        <Harness on onEsc={onEsc} />
        <Row />
      </>,
    );
    esc();
    expect(screen.queryByRole("group")).toBeNull();
    expect(onEsc).not.toHaveBeenCalled();

    esc();
    expect(onEsc).toHaveBeenCalledTimes(1);
  });
});

describe("useEscToStop: timing", () => {
  it("does nothing on a second Esc while onEsc's promise is pending", async () => {
    let finish = () => {};
    const onEsc = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<Harness on onEsc={onEsc} />);
    expect(esc()).toBe(false);
    expect(esc()).toBe(true);
    expect(onEsc).toHaveBeenCalledTimes(1);

    await act(async () => finish());
    esc();
    expect(onEsc).toHaveBeenCalledTimes(2);
  });

  it("listens only while on: none while off, one once it turns on, none again once off", () => {
    const add = vi.spyOn(window, "addEventListener");
    const onEsc = vi.fn();
    const { rerender } = render(<Harness on={false} onEsc={onEsc} />);
    expect(add.mock.calls.filter(([type]) => type === "keydown")).toEqual([]);
    expect(esc()).toBe(true);
    expect(onEsc).not.toHaveBeenCalled();

    rerender(<Harness on onEsc={onEsc} />);
    expect(add.mock.calls.filter(([type, , options]) => type === "keydown" && options === true)).toHaveLength(1);
    esc();
    expect(onEsc).toHaveBeenCalledTimes(1);

    rerender(<Harness on={false} onEsc={onEsc} />);
    esc();
    expect(onEsc).toHaveBeenCalledTimes(1);
    add.mockRestore();
  });

  it("calls the latest onEsc without adding the listener again", () => {
    const add = vi.spyOn(window, "addEventListener");
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Harness on onEsc={first} />);
    rerender(<Harness on onEsc={second} />);
    esc();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(add.mock.calls.filter(([type]) => type === "keydown")).toHaveLength(1);
    add.mockRestore();
  });
});

// ---------- usePutBack ----------

function PutBack({ start = "", disabled = false }: { start?: string; disabled?: boolean }) {
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(start);
  const putBack = usePutBack(replyRef, setText);
  return (
    <div>
      <TextBox
        ref={replyRef}
        aria-label="Reply"
        value={text}
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
        onSend={() => {}}
        canSend={false}
      />
      <input aria-label="Title" />
      <button type="button" onClick={() => putBack("Fix the font")}>
        Put back
      </button>
    </div>
  );
}

const replyBox = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Reply" });

describe("usePutBack", () => {
  afterEach(() => vi.restoreAllMocks());

  it("puts the text into an empty box, which takes the cursor at its end without scrolling", () => {
    const focus = vi.spyOn(HTMLTextAreaElement.prototype, "focus");
    render(<PutBack />);
    fireEvent.click(screen.getByRole("button", { name: "Put back" }));
    expect(replyBox()).toHaveValue("Fix the font");
    expect(replyBox()).toHaveFocus();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(replyBox().selectionStart).toBe("Fix the font".length);
    expect(replyBox().selectionEnd).toBe("Fix the font".length);
  });

  it("counts a box of whitespace as empty", () => {
    render(<PutBack start={"  \n "} />);
    fireEvent.click(screen.getByRole("button", { name: "Put back" }));
    expect(replyBox()).toHaveValue("Fix the font");
  });

  it("leaves a box that holds something as it is, and doesn't focus it", () => {
    render(<PutBack start="draft" />);
    fireEvent.click(screen.getByRole("button", { name: "Put back" }));
    expect(replyBox()).toHaveValue("draft");
    expect(replyBox()).not.toHaveFocus();
  });

  it("puts nothing into a greyed-out box", () => {
    render(<PutBack disabled />);
    fireEvent.click(screen.getByRole("button", { name: "Put back" }));
    expect(replyBox()).toHaveValue("");
  });

  it("doesn't take focus from another typing field", () => {
    render(<PutBack />);
    const title = screen.getByRole("textbox", { name: "Title" });
    title.focus();
    // A click would move focus to the button; a keyboard press of it keeps the test's focus where it is.
    act(() => screen.getByRole("button", { name: "Put back" }).click());
    expect(replyBox()).toHaveValue("Fix the font");
    expect(title).toHaveFocus();
  });
});

// ---------- the mark: whatever closes on Esc carries data-takes-escape ----------

// Files are read through Vite's glob, as ui/TextBox.test.tsx does, since this package's TypeScript has no Node types.
const sources = Object.entries(
  import.meta.glob<string>(["../**/*.tsx", "../**/*.ts", "!../**/*.test.tsx", "!../**/*.test.ts", "!./escToStop.ts"], {
    query: "?raw",
    import: "default",
    eager: true,
  }),
);

/** Whether a source handles the Escape key: compares a key with "Escape" in code, not in a comment. */
const handlesEscape = (source: string) => /\.key\s*[!=]==?\s*["']Escape["']|["']Escape["']\s*[!=]==?\s*\w+\.key\b/.test(source);
const marksItself = (source: string) => source.includes("data-takes-escape");

describe("whatever closes on Esc takes it first", () => {
  it("finds what it is meant to find", () => {
    expect(handlesEscape('if (event.key === "Escape") close();')).toBe(true);
    expect(handlesEscape("if (event.key !== 'Escape' || !open) return;")).toBe(true);
    expect(handlesEscape('} else if (event.key === "Escape") {')).toBe(true);
    expect(handlesEscape("// Escape closes the question with nothing done")).toBe(false);
    expect(handlesEscape('fireEvent.keyDown(box, { key: "Enter" })')).toBe(false);
    expect(marksItself("<div data-takes-escape={open || undefined}>")).toBe(true);
  });

  it("reads the components as text", () => {
    const files = sources.map(([file]) => file);
    expect(files.some((file) => file.endsWith("/DeleteCard.tsx"))).toBe(true);
    expect(files.some((file) => file.endsWith("/pages/Board.tsx"))).toBe(true);
    expect(files.some((file) => file.endsWith("/escToStop.ts"))).toBe(false);
    expect(files.some((file) => file.includes(".test."))).toBe(false);
    // Today's handlers, so a broken pattern can't pass by finding none.
    const handling = sources.filter(([, source]) => handlesEscape(source)).map(([file]) => file);
    for (const name of ["/ConfirmRow.tsx", "/DeleteCard.tsx", "/HeaderMenu.tsx", "/ProjectChatList.tsx", "/pages/Projects.tsx"]) {
      expect(handling.some((file) => file.endsWith(name)), name).toBe(true);
    }
  });

  it("marks every component that handles Esc", () => {
    const unmarked = sources.filter(([, source]) => handlesEscape(source) && !marksItself(source)).map(([file]) => file);
    expect(
      unmarked,
      "A component that closes on Esc sets data-takes-escape on its root while open (docs/DESIGN-PRINCIPLES.md, Keys)",
    ).toEqual([]);
  });
});
