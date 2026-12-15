import { createRef, useState, type KeyboardEvent } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileMatch, FileMatches, FileSource } from "@hive/shared";
import { api } from "../../api/client";
import { mockMedia } from "../../test-setup";
import { TOUCH_QUERY } from "../phone";
import { TextBox, type TextBoxFiles } from "./TextBox";

/** A box that keeps what you type, as every real box does. */
function Harness({
  onSend,
  canSend = true,
  onKeyDown,
}: {
  onSend: () => void;
  canSend?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <TextBox
      aria-label="Box"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onSend={onSend}
      canSend={canSend}
      onKeyDown={onKeyDown}
    />
  );
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Box" });

describe("TextBox keys", () => {
  it("sends on Enter and adds no line", async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await userEvent.type(box(), "hello{Enter}");
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(box()).toHaveValue("hello");
  });

  it.each([
    ["Cmd+Enter", "{Meta>}{Enter}{/Meta}"],
    ["Ctrl+Enter", "{Control>}{Enter}{/Control}"],
    ["Alt+Enter", "{Alt>}{Enter}{/Alt}"],
  ])("sends on %s too", async (_name, keys) => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await userEvent.type(box(), `hello${keys}`);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(box()).toHaveValue("hello");
  });

  it("makes a new line on Shift+Enter, and doesn't send", async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await userEvent.type(box(), "one{Shift>}{Enter}{/Shift}two");
    expect(onSend).not.toHaveBeenCalled();
    expect(box()).toHaveValue("one\ntwo");
  });

  it("does nothing on Enter while the button is greyed out: no send and no new line", async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} canSend={false} />);
    await userEvent.type(box(), "hello{Enter}");
    expect(onSend).not.toHaveBeenCalled();
    expect(box()).toHaveValue("hello");
    // The keydown itself is prevented, so the browser adds no line either.
    expect(fireEvent.keyDown(box(), { key: "Enter" })).toBe(false);
    expect(box()).toHaveValue("hello");
  });

  it("leaves an IME's Enter alone: it only picks the word", () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    // Chrome and Firefox: the keydown arrives while the composition is still open.
    expect(fireEvent.keyDown(box(), { key: "Enter", isComposing: true })).toBe(true);
    // Safari: the composition has ended, and the keydown carries keyCode 229.
    expect(fireEvent.keyDown(box(), { key: "Enter", keyCode: 229 })).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
  });
});

// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Touch: a phone's Return key makes a new line, and
// only the button sends.
describe("TextBox on touch", () => {
  it("makes a new line on Enter, and doesn't send", async () => {
    mockMedia({ [TOUCH_QUERY]: true });
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await userEvent.type(box(), "one{Enter}two");
    expect(onSend).not.toHaveBeenCalled();
    expect(box()).toHaveValue("one\ntwo");
  });

  it("sends on Enter again once touch is gone, as on a Mac", async () => {
    const media = mockMedia({ [TOUCH_QUERY]: true });
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    media.set(TOUCH_QUERY, false);
    await userEvent.type(box(), "hi{Enter}");
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});

describe("TextBox props", () => {
  it("runs a caller's onKeyDown first", async () => {
    const calls: string[] = [];
    render(<Harness onSend={() => calls.push("send")} onKeyDown={() => calls.push("caller")} />);
    await userEvent.type(box(), "{Enter}");
    expect(calls).toEqual(["caller", "send"]);
  });

  it("skips the rule when a caller's onKeyDown prevents the default", async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} onKeyDown={(event) => event.key === "Enter" && event.preventDefault()} />);
    await userEvent.type(box(), "hello{Enter}");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("passes the ref and the textarea's own props through", () => {
    const ref = createRef<HTMLTextAreaElement>();
    render(
      <TextBox ref={ref} aria-label="Box" className="mine" rows={7} disabled defaultValue="" onSend={() => {}} canSend />,
    );
    expect(ref.current).toBe(box());
    expect(box()).toHaveClass("mine");
    expect(box()).toHaveAttribute("rows", "7");
    expect(box()).toBeDisabled();
  });
});

describe("TextBox password managers", () => {
  it("carries the four ignore attributes", () => {
    render(<TextBox aria-label="Box" onSend={() => {}} canSend />);
    expect(box()).toHaveAttribute("data-lpignore", "true");
    expect(box()).toHaveAttribute("data-1p-ignore", "true");
    expect(box()).toHaveAttribute("data-bwignore", "true");
    expect(box()).toHaveAttribute("data-form-type", "other");
  });

  it("keeps them when a caller passes its own", () => {
    render(<TextBox aria-label="Box" data-lpignore="false" data-form-type="login" onSend={() => {}} canSend />);
    expect(box()).toHaveAttribute("data-lpignore", "true");
    expect(box()).toHaveAttribute("data-form-type", "other");
  });
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: the @ list's keys come first, inside the same keydown.
describe("TextBox's @ list", () => {
  afterEach(() => vi.restoreAllMocks());

  const SOURCE: FileSource = { cardId: "c1" };
  const file = (path: string, hit: [number, number] | null = null): FileMatch => ({ path, folder: false, hit });
  const folder = (path: string): FileMatch => ({ path, folder: true, hit: null });
  const answer = (entries: FileMatch[], more = 0): FileMatches => ({ entries, more, from: "worktree", projectName: "hive" });
  const CONC = answer([file("docs/CONCEPT.md", [0, 4]), file("docs/architecture/concurrency.md", [0, 4])]);

  function FilesHarness({
    onSend,
    disabled,
    files = { source: SOURCE, place: "above" },
  }: {
    onSend: () => void;
    disabled?: boolean;
    files?: TextBoxFiles;
  }) {
    const [value, setValue] = useState("");
    return (
      <TextBox
        aria-label="Box"
        value={value}
        disabled={disabled}
        onChange={(event) => setValue(event.target.value)}
        onSend={() => {
          onSend();
          setValue("");
        }}
        canSend={value.trim() !== ""}
        files={files}
      />
    );
  }

  const combo = () => screen.getByRole<HTMLTextAreaElement>("combobox", { name: "Box" });

  it("asks for the files of the @ word as typed, and shows the best match first", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue(CONC);
    render(<FilesHarness onSend={() => {}} />);
    await userEvent.type(combo(), "Look at @conc");
    expect(files).toHaveBeenLastCalledWith(SOURCE, "conc");
    const options = await screen.findAllByRole("option");
    expect(options[0]).toHaveTextContent("CONCEPT.md");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(combo()).toHaveAttribute("aria-expanded", "true");
    expect(combo()).toHaveAttribute("aria-activedescendant", options[0]!.id);
  });

  it("picks on Enter without sending, writing the path in backticks, and sends on the next Enter", async () => {
    vi.spyOn(api, "files").mockResolvedValue(CONC);
    const onSend = vi.fn();
    render(<FilesHarness onSend={onSend} />);
    await userEvent.type(combo(), "Look at @conc");
    await screen.findAllByRole("option");
    await userEvent.keyboard("{Enter}");
    expect(combo()).toHaveValue("Look at `docs/CONCEPT.md` ");
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
    await userEvent.keyboard("{Enter}");
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("does nothing on Enter or Tab while the answer is on its way: no pick and no send", async () => {
    vi.spyOn(api, "files").mockImplementation(() => new Promise(() => {}));
    const onSend = vi.fn();
    render(<FilesHarness onSend={onSend} />);
    await userEvent.type(combo(), "Look at @conc");
    expect(screen.getByRole("option")).toHaveTextContent("Looking…");
    expect(fireEvent.keyDown(combo(), { key: "Enter" })).toBe(false);
    expect(fireEvent.keyDown(combo(), { key: "Tab" })).toBe(false);
    expect(onSend).not.toHaveBeenCalled();
    expect(combo()).toHaveValue("Look at @conc");
    expect(combo()).toHaveFocus();
  });

  it("shows an earlier query's entries greyed while it looks, and they can't be picked", async () => {
    const resolvers = new Map<string, (answer: FileMatches) => void>();
    vi.spyOn(api, "files").mockImplementation((_source, query) => new Promise((r) => resolvers.set(query, r)));
    const onSend = vi.fn();
    render(<FilesHarness onSend={onSend} />);
    await userEvent.type(combo(), "@co");
    await act(async () => resolvers.get("co")!(CONC));
    await userEvent.type(combo(), "n");
    const greyed = screen.getAllByRole("option");
    expect(greyed[0]).toHaveTextContent("CONCEPT.md");
    expect(greyed[0]).toHaveAttribute("aria-disabled", "true");
    fireEvent.mouseDown(greyed[0]!);
    expect(fireEvent.keyDown(combo(), { key: "Enter" })).toBe(false);
    expect(combo()).toHaveValue("@con");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("drops an answer for an earlier query", async () => {
    const resolvers = new Map<string, (answer: FileMatches) => void>();
    vi.spyOn(api, "files").mockImplementation((_source, query) => new Promise((r) => resolvers.set(query, r)));
    render(<FilesHarness onSend={() => {}} />);
    await userEvent.type(combo(), "@xy");
    await act(async () => resolvers.get("x")!(answer([file("stale.md")])));
    expect(screen.queryByText("stale.md")).toBeNull();
    await act(async () => resolvers.get("xy")!(answer([file("fresh.md")])));
    expect(screen.getByRole("option")).toHaveTextContent("fresh.md");
  });

  it("keeps an answered query's entries when you come back to it while a later query's request is on its way", async () => {
    const resolvers = new Map<string, (answer: FileMatches) => void>();
    const files = vi.spyOn(api, "files").mockImplementation((_source, query) => new Promise((r) => resolvers.set(query, r)));
    const onSend = vi.fn();
    render(<FilesHarness onSend={onSend} />);
    await userEvent.type(combo(), "@conc");
    await act(async () => resolvers.get("conc")!(CONC));
    await userEvent.type(combo(), "e{Backspace}");
    expect(files).toHaveBeenCalledTimes(6); // "", c, co, con, conc, conce: none again for conc
    await act(async () => resolvers.get("conce")!(answer([file("docs/conce.md")])));
    // Still conc's entries, pickable: the answer for conce, a query no longer typed, was dropped.
    expect(screen.getAllByRole("option")[0]).toHaveTextContent("CONCEPT.md");
    expect(screen.getAllByRole("option")[0]).not.toHaveAttribute("aria-disabled");
    await userEvent.keyboard("{Enter}");
    expect(combo()).toHaveValue("`docs/CONCEPT.md` ");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("keeps the same textarea, and its focus, when its source becomes known", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue(CONC);
    const { rerender } = render(
      <TextBox aria-label="Box" defaultValue="" onSend={() => {}} canSend files={{ source: null, place: "below" }} />,
    );
    const before = box();
    await userEvent.type(before, "@conc");
    expect(files).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
    rerender(<TextBox aria-label="Box" defaultValue="" onSend={() => {}} canSend files={{ source: SOURCE, place: "below" }} />);
    expect(combo()).toBe(before);
    expect(before).toHaveFocus();
    await userEvent.type(before, "e");
    expect(files).toHaveBeenLastCalledWith(SOURCE, "conce");
  });

  it("closes on an answer with no entries, and Enter sends again", async () => {
    vi.spyOn(api, "files").mockResolvedValue(answer([]));
    const onSend = vi.fn();
    render(<FilesHarness onSend={onSend} />);
    await userEvent.type(combo(), "ask @alice");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await userEvent.keyboard("{Enter}");
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("closes when the request fails, and Enter sends again", async () => {
    vi.spyOn(api, "files").mockRejectedValue(new Error("down"));
    const onSend = vi.fn();
    render(<FilesHarness onSend={onSend} />);
    await userEvent.type(combo(), "ask @alice");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await userEvent.keyboard("{Enter}");
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("moves the highlight with the arrows, wrapping, and picks on Tab", async () => {
    vi.spyOn(api, "files").mockResolvedValue(CONC);
    render(<FilesHarness onSend={() => {}} />);
    await userEvent.type(combo(), "@conc");
    await screen.findAllByRole("option");
    await userEvent.keyboard("{ArrowUp}");
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowDown}{Tab}");
    expect(combo()).toHaveValue("`docs/architecture/concurrency.md` ");
    expect(combo()).toHaveFocus();
  });

  it("picks a row on mousedown, and the box keeps the focus", async () => {
    vi.spyOn(api, "files").mockResolvedValue(CONC);
    render(<FilesHarness onSend={() => {}} />);
    await userEvent.type(combo(), "see @conc now");
    await userEvent.keyboard("{ArrowLeft>4/}");
    const options = await screen.findAllByRole("option");
    const pressed = fireEvent.mouseDown(options[0]!);
    expect(pressed).toBe(false);
    expect(combo()).toHaveValue("see `docs/CONCEPT.md` now");
    expect(combo()).toHaveFocus();
  });

  it("goes into a folder on its pick: @docs/ in the box, and the folder's files asked for", async () => {
    const files = vi
      .spyOn(api, "files")
      .mockImplementation(async (_source, query) => (query === "docs/" ? answer([file("docs/CONCEPT.md")]) : answer([folder("docs/")])));
    render(<FilesHarness onSend={() => {}} />);
    await userEvent.type(combo(), "@do");
    await screen.findByText("docs/");
    await userEvent.keyboard("{Enter}");
    expect(combo()).toHaveValue("@docs/");
    expect(files).toHaveBeenLastCalledWith(SOURCE, "docs/");
    expect(await screen.findByText("CONCEPT.md")).toBeInTheDocument();
  });

  it("closes on Esc for that @ word only", async () => {
    vi.spyOn(api, "files").mockResolvedValue(CONC);
    render(<FilesHarness onSend={() => {}} />);
    await userEvent.type(combo(), "@conc");
    await screen.findAllByRole("option");
    const wrapper = combo().parentElement!;
    expect(wrapper).toHaveAttribute("data-takes-escape");
    expect(fireEvent.keyDown(combo(), { key: "Escape" })).toBe(false);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(wrapper).not.toHaveAttribute("data-takes-escape");
    await userEvent.type(combo(), "e");
    expect(screen.queryByRole("listbox")).toBeNull();
    await userEvent.type(combo(), " @conc");
    expect(await screen.findByRole("listbox")).toBeInTheDocument();
  });

  it("opens again on a new @ typed where the closed one was", async () => {
    vi.spyOn(api, "files").mockResolvedValue(CONC);
    render(<FilesHarness onSend={() => {}} />);
    await userEvent.type(combo(), "@c");
    await screen.findAllByRole("option");
    fireEvent.keyDown(combo(), { key: "Escape" });
    await userEvent.type(combo(), "{Backspace}{Backspace}@c");
    expect(await screen.findByRole("listbox")).toBeInTheDocument();
  });

  it("shows no list in a disabled box", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue(CONC);
    const { rerender } = render(<FilesHarness onSend={() => {}} />);
    await userEvent.type(combo(), "@conc");
    await screen.findAllByRole("option");
    rerender(<FilesHarness onSend={() => {}} disabled />);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(files).toHaveBeenCalled();
  });

  it("leaves an IME's Enter alone: it doesn't pick", async () => {
    vi.spyOn(api, "files").mockResolvedValue(CONC);
    render(<FilesHarness onSend={() => {}} />);
    await userEvent.type(combo(), "@conc");
    await screen.findAllByRole("option");
    expect(fireEvent.keyDown(combo(), { key: "Enter", isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(combo(), { key: "Enter", keyCode: 229 })).toBe(true);
    expect(combo()).toHaveValue("@conc");
  });

  it("makes a new line on Shift+Enter while the list is open", async () => {
    vi.spyOn(api, "files").mockResolvedValue(CONC);
    const onSend = vi.fn();
    render(<FilesHarness onSend={onSend} />);
    await userEvent.type(combo(), "@conc");
    await screen.findAllByRole("option");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    expect(combo()).toHaveValue("@conc\n");
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("on touch, makes a new line on Enter, and a tap picks", async () => {
    mockMedia({ [TOUCH_QUERY]: true });
    vi.spyOn(api, "files").mockResolvedValue(CONC);
    render(<FilesHarness onSend={() => {}} />);
    await userEvent.type(combo(), "@conc");
    await screen.findAllByRole("option");
    await userEvent.keyboard("{Enter}");
    expect(combo()).toHaveValue("@conc\n");
    await userEvent.type(combo(), "@conc");
    const options = await screen.findAllByRole("option");
    fireEvent.mouseDown(options[0]!);
    expect(combo()).toHaveValue("@conc\n`docs/CONCEPT.md` ");
  });

  it("puts the wrapper's class and place on the wrapper, and keeps the textarea's own class", () => {
    render(
      <TextBox
        aria-label="Box"
        className="mine"
        defaultValue=""
        onSend={() => {}}
        canSend
        files={{ source: SOURCE, place: "dock", className: "slot" }}
      />,
    );
    expect(combo()).toHaveClass("mine");
    expect(combo().parentElement).toHaveClass("slot");
    expect(combo().parentElement).toHaveAttribute("data-place", "dock");
  });

  it("is a bare textarea with no wrapper without files", () => {
    const { container } = render(<TextBox aria-label="Box" className="mine" onSend={() => {}} canSend />);
    expect(container.firstElementChild).toBe(box());
    expect(box()).not.toHaveAttribute("role");
    expect(box()).not.toHaveAttribute("aria-expanded");
  });

  it("asks nothing in a box without files", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue(CONC);
    render(<Harness onSend={() => {}} />);
    await userEvent.type(box(), "@conc");
    expect(files).not.toHaveBeenCalled();
  });
});

// The source check (docs/DESIGN-PRINCIPLES.md, Keys): a multi-line box is a TextBox, so it gets the keys. Files are
// read through Vite's glob, as styles/rules.test.ts does, since this package's TypeScript has no Node types.
const sources = Object.entries(
  import.meta.glob<string>(["../../**/*.tsx", "!../../**/*.test.tsx", "!./TextBox.tsx"], {
    query: "?raw",
    import: "default",
    eager: true,
  }),
);

/** Whether a component renders a bare textarea. */
const hasBareTextarea = (source: string) => /<textarea\b/.test(source);

// docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, The card list: the `/` list, the card list, then the
// @ list take the keys, and at most one is open.
describe("TextBox's three lists", () => {
  afterEach(() => vi.restoreAllMocks());

  function ListsHarness({ onSend }: { onSend: () => void }) {
    const [value, setValue] = useState("");
    return (
      <TextBox
        aria-label="Box"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onSend={onSend}
        canSend={value.trim() !== ""}
        files={{ source: { cardId: "c1" }, place: "above" }}
        commands={{ hive: [], claude: null, cards: { cardId: "c1" }, place: "above" }}
      />
    );
  }
  const combo = () => screen.getByRole<HTMLTextAreaElement>("combobox", { name: "Box" });
  const lists = () => screen.queryAllByRole("listbox").map((l) => l.getAttribute("aria-label"));

  it("gives the / list its keys first, then the card list, then the @ list, one list open at a time", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [{ id: "aaaa1111-bbbb", title: "Fix the bin", lane: "build", at: "2026-12-12T15:05:00.000Z" }] });
    vi.spyOn(api, "files").mockResolvedValue({
      entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] }], more: 0, from: "worktree", projectName: "hive",
    });
    const onSend = vi.fn();
    render(<ListsHarness onSend={onSend} />);

    await userEvent.type(combo(), "/read");
    // Only the card list grows past its box: the / list and the @ list keep its width.
    expect((await screen.findByRole("listbox", { name: "Commands" })).closest("[data-wide]")).toBeNull();
    expect(lists()).toEqual(["Commands"]);
    await userEvent.keyboard("{Enter}");
    expect(combo()).toHaveValue("/hive:read ");

    await screen.findByText("Fix the bin");
    expect(lists()).toEqual(["Cards"]);
    expect(screen.getByRole("listbox", { name: "Cards" }).parentElement).toHaveAttribute("data-wide");
    expect(combo()).toHaveAttribute("aria-controls", screen.getByRole("listbox", { name: "Cards" }).id);
    await userEvent.keyboard("{Enter}");
    expect(combo()).toHaveValue("/hive:read aaaa1111-bbbb ");
    expect(lists()).toEqual([]);
    expect(onSend).not.toHaveBeenCalled();

    await userEvent.clear(combo());
    await userEvent.type(combo(), "/hive:read @conc");
    expect((await screen.findByRole("listbox", { name: "Files" })).closest("[data-wide]")).toBeNull();
    expect(lists()).toEqual(["Files"]);
    await userEvent.keyboard("{Enter}");
    expect(combo()).toHaveValue("/hive:read `docs/CONCEPT.md` ");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("opens the card list after a partway /hive:read, and again after a second one, one list at a time", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue({
      cards: [
        { id: "aaaa1111-bbbb", title: "Fix the bin", lane: "build", at: "2026-12-12T15:05:00.000Z" },
        { id: "cccc3333-dddd", title: "Printer fonts", lane: "spec", at: "2026-12-12T15:05:00.000Z" },
      ],
    });
    const onSend = vi.fn();
    render(<ListsHarness onSend={onSend} />);
    await userEvent.type(combo(), "Compare this with /rea");
    await screen.findByRole("listbox", { name: "Commands" });
    await userEvent.keyboard("{Tab}");
    expect(combo()).toHaveValue("Compare this with /hive:read ");
    await screen.findByText("Fix the bin");
    expect(lists()).toEqual(["Cards"]);
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByText("Fix the bin"));
    expect(combo()).toHaveValue("Compare this with /hive:read aaaa1111-bbbb ");
    // The pick wrote the box behind user-event's back: tell it what the box holds now.
    fireEvent.change(combo(), { target: { value: `${combo().value}and /hive:read ` } });
    await screen.findByText("Printer fonts");
    expect(lists()).toEqual(["Cards"]);
    fireEvent.mouseDown(screen.getByText("Printer fonts"));
    expect(combo()).toHaveValue("Compare this with /hive:read aaaa1111-bbbb and /hive:read cccc3333-dddd ");
    expect(lists()).toEqual([]);
    expect(onSend).not.toHaveBeenCalled();
  });
});

describe("multi-line boxes", () => {
  it("finds what it is meant to find", () => {
    expect(hasBareTextarea('<textarea className={styles.box} value={text} />')).toBe(true);
    expect(hasBareTextarea("<textarea\n  id=\"reply\"")).toBe(true);
    expect(hasBareTextarea('<TextBox value={text} onSend={send} canSend />')).toBe(false);
    expect(hasBareTextarea('closest("button, a, input, textarea, select")')).toBe(false);
  });

  it("reads the components as text", () => {
    const files = sources.map(([file]) => file);
    expect(files.some((file) => file.endsWith("/Chat.tsx"))).toBe(true);
    expect(files.some((file) => file.endsWith("/TextBox.tsx"))).toBe(false);
    expect(files.some((file) => file.endsWith(".test.tsx"))).toBe(false);
  });

  it("are all TextBoxes", () => {
    const bare = sources.filter(([, source]) => hasBareTextarea(source)).map(([file]) => file);
    expect(
      bare,
      "Multi-line boxes use TextBox from components/ui/TextBox.tsx (docs/DESIGN-PRINCIPLES.md, Keys)",
    ).toEqual([]);
  });
});

// docs/specs/2026-12-14-commands-in-all-chats.md: the / list's keys come first, inside the same keydown.
describe("TextBox commands", () => {
  const field = () => screen.getByLabelText<HTMLTextAreaElement>("Box");
  function CommandBox({ onSend, withCommands = true }: { onSend: () => void; withCommands?: boolean }) {
    const [value, setValue] = useState("");
    return (
      <TextBox
        aria-label="Box"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onSend={onSend}
        canSend
        commands={
          withCommands
            ? { hive: [{ name: "hive:good", label: "Good", enabled: true, reason: null, press: () => {} }], claude: null, place: "above" }
            : undefined
        }
      />
    );
  }

  it("opens partway with nothing highlighted, Enter sends; at the start Enter picks", async () => {
    const onSend = vi.fn();
    render(<CommandBox onSend={onSend} />);
    await userEvent.type(field(), "later /good");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.queryAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true")).toHaveLength(0);
    await userEvent.keyboard("{Enter}");
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(field()).toHaveValue("later /good");
    onSend.mockClear();
    await userEvent.clear(field());
    await userEvent.type(field(), "/good{Enter}");
    expect(onSend).not.toHaveBeenCalled();
    expect(field()).toHaveValue("");
  });

  it("is a bare textarea without commands or files, and sends on Enter as it always did", async () => {
    const onSend = vi.fn();
    render(<CommandBox onSend={onSend} withCommands={false} />);
    expect(field().parentElement).toBe(document.body.firstElementChild);
    await userEvent.type(field(), "/good{Enter}");
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
