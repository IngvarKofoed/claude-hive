import { createRef, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TextField } from "./TextField";

const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Field" });

describe("TextField", () => {
  it("renders a text input with the four ignore attributes", () => {
    render(<TextField aria-label="Field" />);
    expect(field()).toHaveAttribute("type", "text");
    expect(field()).toHaveAttribute("data-lpignore", "true");
    expect(field()).toHaveAttribute("data-1p-ignore", "true");
    expect(field()).toHaveAttribute("data-bwignore", "true");
    expect(field()).toHaveAttribute("data-form-type", "other");
  });

  it("keeps them when a caller passes its own", () => {
    render(<TextField aria-label="Field" data-lpignore="false" data-form-type="login" />);
    expect(field()).toHaveAttribute("data-lpignore", "true");
    expect(field()).toHaveAttribute("data-form-type", "other");
  });

  it("passes the input's own props through", async () => {
    const ref = createRef<HTMLInputElement>();
    function Harness() {
      const [value, setValue] = useState("");
      return (
        <TextField
          ref={ref}
          aria-label="Field"
          className="mine"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Type"
          autoComplete="off"
          spellCheck={false}
        />
      );
    }
    render(<Harness />);
    await userEvent.type(field(), "abc");
    expect(field()).toHaveValue("abc");
    expect(ref.current).toBe(field());
    expect(field()).toHaveClass("mine");
    expect(field()).toHaveAttribute("placeholder", "Type");
    expect(field()).toHaveAttribute("autocomplete", "off");
    expect(field()).toHaveAttribute("spellcheck", "false");
  });

  it("passes disabled and role through", () => {
    render(<TextField aria-label="Field" role="combobox" disabled />);
    const box = screen.getByRole("combobox", { name: "Field" });
    expect(box).toBeDisabled();
    expect(box).toHaveAttribute("type", "text");
  });

  it("keeps the browser's own Enter", () => {
    render(<TextField aria-label="Field" />);
    expect(fireEvent.keyDown(field(), { key: "Enter" })).toBe(true);
  });

  it("submits a form on Enter when it is the form's only field", async () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <TextField aria-label="Field" />
      </form>,
    );
    await userEvent.type(field(), "hello{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

// The source check (docs/DESIGN-PRINCIPLES.md, Keys): a one-line text field is a TextField, so it carries the
// password managers' ignore attributes. Read through Vite's glob, as ui/TextBox.test.tsx does.
const sources = Object.entries(
  import.meta.glob<string>(["../../**/*.tsx", "!../../**/*.test.tsx", "!./TextField.tsx"], {
    query: "?raw",
    import: "default",
    eager: true,
  }),
);

const NOT_TEXT = "checkbox|radio|range|color|file|hidden|button|submit|reset|image";

/** Whether a component renders an `<input>` that isn't a literal checkbox, radio or other non-text type. */
function hasBareInput(source: string): boolean {
  const open = /<input\b/g;
  let match: RegExpExecArray | null;
  while ((match = open.exec(source))) {
    const end = source.indexOf("/>", match.index);
    const tag = source.slice(match.index, end === -1 ? undefined : end);
    if (!new RegExp(`\\btype=(?:"(?:${NOT_TEXT})"|'(?:${NOT_TEXT})')`).test(tag)) return true;
  }
  return false;
}

describe("one-line text fields", () => {
  it("finds what it is meant to find", () => {
    expect(hasBareInput('<input type="text" />')).toBe(true);
    expect(hasBareInput("<input\n  className={styles.field}\n  value={v}\n/>")).toBe(true);
    expect(hasBareInput("<input type={kind} />")).toBe(true);
    expect(hasBareInput("<input onChange={(e) => set(e.target.value)} />")).toBe(true);
    expect(hasBareInput('<input type="checkbox" />')).toBe(false);
    expect(hasBareInput('<input type="radio" />')).toBe(false);
    expect(hasBareInput('<input className={a} type="radio" />')).toBe(false);
    expect(hasBareInput('<input onChange={(e) => set(e.target.checked)} type="checkbox" />')).toBe(false);
    expect(hasBareInput("<TextField value={v} />")).toBe(false);
    expect(hasBareInput('closest("button, a, input, textarea, select")')).toBe(false);
  });

  it("reads the components as text", () => {
    const files = sources.map(([file]) => file);
    expect(files.some((file) => file.endsWith("/AddIdea.tsx"))).toBe(true);
    expect(files.some((file) => file.endsWith("/TextField.tsx"))).toBe(false);
    expect(files.some((file) => file.endsWith(".test.tsx"))).toBe(false);
  });

  it("are all TextFields", () => {
    const bare = sources.filter(([, source]) => hasBareInput(source)).map(([file]) => file);
    expect(
      bare,
      "One-line text fields use TextField from components/ui/TextField.tsx (docs/DESIGN-PRINCIPLES.md, Keys)",
    ).toEqual([]);
  });
});
