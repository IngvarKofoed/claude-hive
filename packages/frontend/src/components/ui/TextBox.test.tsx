import { createRef, useState, type KeyboardEvent } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockMedia } from "../../test-setup";
import { TOUCH_QUERY } from "../phone";
import { TextBox } from "./TextBox";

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
