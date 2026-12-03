import { useRef } from "react";
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockMedia } from "../test-setup";
import { useFocusOnArrival } from "./focusOnArrival";
import { TOUCH_QUERY } from "./phone";
import { TextBox } from "./ui/TextBox";

/** A chat's reply box beside other fields, as on a page: a one-line field, a picker and a button. */
function Harness({ arrival, allowed, withBox = true }: { arrival: string | null; allowed: boolean; withBox?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useFocusOnArrival(ref, arrival, allowed);
  return (
    <div>
      <input aria-label="Title" />
      <select aria-label="Pick">
        <option>One</option>
      </select>
      <button type="button">Press</button>
      {withBox ? <TextBox ref={ref} aria-label="Reply" value="" onChange={() => {}} onSend={() => {}} canSend={false} /> : null}
    </div>
  );
}

const box = () => screen.getByRole("textbox", { name: "Reply" });

afterEach(() => vi.restoreAllMocks());

describe("useFocusOnArrival", () => {
  it("focuses the box once the key first arrives and focus is allowed, without scrolling", () => {
    const focus = vi.spyOn(HTMLTextAreaElement.prototype, "focus");
    render(<Harness arrival="card/refine" allowed />);
    expect(box()).toHaveFocus();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("does nothing while the key is null, and focuses when the chat has loaded", () => {
    const { rerender } = render(<Harness arrival={null} allowed />);
    expect(box()).not.toHaveFocus();
    rerender(<Harness arrival="chat-1" allowed />);
    expect(box()).toHaveFocus();
  });

  it("never focuses a key that arrived while focus wasn't allowed, even once it is", () => {
    const { rerender } = render(<Harness arrival="card/spec" allowed={false} />);
    expect(box()).not.toHaveFocus();
    // The question is answered, or the review ends: the same arrival.
    rerender(<Harness arrival="card/spec" allowed />);
    expect(box()).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("leaves focus where you put it on every re-render with the same key", () => {
    const { rerender } = render(<Harness arrival="card/refine" allowed />);
    expect(box()).toHaveFocus();
    act(() => screen.getByRole("button", { name: "Press" }).focus());
    rerender(<Harness arrival="card/refine" allowed />);
    rerender(<Harness arrival="card/refine" allowed={false} />);
    rerender(<Harness arrival="card/refine" allowed />);
    expect(screen.getByRole("button", { name: "Press" })).toHaveFocus();
  });

  it("focuses again on the next arrival", () => {
    const { rerender } = render(<Harness arrival="card/refine" allowed />);
    act(() => screen.getByRole("button", { name: "Press" }).focus());
    rerender(<Harness arrival="card/mockup" allowed />);
    expect(box()).toHaveFocus();
  });

  it.each([
    ["a one-line field", () => screen.getByRole("textbox", { name: "Title" })],
    ["a picker", () => screen.getByRole("combobox", { name: "Pick" })],
  ])("leaves focus in %s", (_name, field) => {
    const { rerender } = render(<Harness arrival={null} allowed />);
    act(() => field().focus());
    rerender(<Harness arrival="card/refine" allowed />);
    expect(field()).toHaveFocus();
  });

  it("leaves focus in another text box", () => {
    function TwoBoxes({ arrival }: { arrival: string | null }) {
      const ref = useRef<HTMLTextAreaElement>(null);
      useFocusOnArrival(ref, arrival, true);
      return (
        <div>
          <TextBox aria-label="Notes" value="" onChange={() => {}} onSend={() => {}} canSend={false} />
          <TextBox ref={ref} aria-label="Reply" value="" onChange={() => {}} onSend={() => {}} canSend={false} />
        </div>
      );
    }
    const { rerender } = render(<TwoBoxes arrival={null} />);
    const notes = screen.getByRole("textbox", { name: "Notes" });
    act(() => notes.focus());
    rerender(<TwoBoxes arrival="card/refine" />);
    expect(notes).toHaveFocus();
  });

  it("takes focus from a button, such as the link or button you pressed to get here", () => {
    const { rerender } = render(<Harness arrival={null} allowed />);
    act(() => screen.getByRole("button", { name: "Press" }).focus());
    rerender(<Harness arrival="chat-2" allowed />);
    expect(box()).toHaveFocus();
  });

  it("does nothing, and doesn't throw, without a box", () => {
    const { rerender } = render(<Harness arrival="card/plan" allowed withBox={false} />);
    expect(document.body).toHaveFocus();
    rerender(<Harness arrival="card/build" allowed withBox={false} />);
    expect(document.body).toHaveFocus();
  });

  // docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Touch: opening a card doesn't throw up the keyboard.
  it("does nothing on touch", () => {
    mockMedia({ [TOUCH_QUERY]: true });
    const focus = vi.spyOn(HTMLTextAreaElement.prototype, "focus");
    const { rerender } = render(<Harness arrival="card/refine" allowed />);
    rerender(<Harness arrival="card/mockup" allowed />);
    expect(box()).not.toHaveFocus();
    expect(focus).not.toHaveBeenCalled();
  });
});
