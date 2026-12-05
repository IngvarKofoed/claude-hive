// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout: bottom sheets on <dialog>.
import { useRef, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockMedia } from "../../test-setup";
import { useEscToStop } from "../escToStop";
import { VISIBLE_SCREEN_SETTLE_MS } from "../phone";
import { Sheet } from "./Sheet";

function Harness({ onStop = () => {} }: { onStop?: () => void }) {
  const [open, setOpen] = useState(false);
  // A chat's Esc beside the sheet: it must not stop while the sheet is open.
  const reply = useRef<HTMLTextAreaElement>(null);
  useEscToStop(reply, true, onStop);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Menu">
        <a href="/board">Board</a>
      </Sheet>
    </div>
  );
}

describe("Sheet", () => {
  it("opens with showModal, carries data-takes-escape, and draws its content only while open", async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    render(<Harness />);
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(showModal).toHaveBeenCalledTimes(1);
    const dialog = screen.getByRole("dialog", { name: "Menu" });
    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveAttribute("data-takes-escape");
    expect(screen.getByRole("link", { name: "Board" })).toBeInTheDocument();
  });

  it("closes on Esc, on Close and on the scrim", async () => {
    render(<Harness />);
    const open = () => userEvent.click(screen.getByRole("button", { name: "Open", hidden: true }));
    await open();
    fireEvent.keyDown(screen.getByRole("link", { name: "Board" }), { key: "Escape" });
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
    expect(document.querySelector("dialog")).not.toHaveAttribute("open");
    expect(document.querySelector("dialog")).not.toHaveAttribute("data-takes-escape");

    await open();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();

    await open();
    fireEvent.click(document.querySelector("dialog")!);
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
  });

  it("doesn't let Esc stop a chat while it's open, and the chat's Esc works again once it's closed", async () => {
    const onStop = vi.fn();
    render(<Harness onStop={onStop} />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    fireEvent.keyDown(screen.getByRole("link", { name: "Board" }), { key: "Escape" });
    expect(onStop).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("slides without Reduce motion", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog")).not.toHaveAttribute("data-still");
  });

  it("marks itself still under Reduce motion", async () => {
    mockMedia({ "(prefers-reduced-motion: reduce)": true });
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog")).toHaveAttribute("data-still");
  });
});

// docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md, The focused field. jsdom has no scrollIntoView and
// no visual viewport: both are stubbed, and the settle runs on fake timers.
describe("Sheet's focused field", () => {
  const original = Object.getOwnPropertyDescriptor(window, "visualViewport");
  let viewport: EventTarget;
  let scrollIntoView: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    viewport = new EventTarget();
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView as unknown as Element["scrollIntoView"];
  });

  afterEach(() => {
    vi.useRealTimers();
    if (original) Object.defineProperty(window, "visualViewport", original);
    else delete (window as { visualViewport?: unknown }).visualViewport;
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  function Form({ open }: { open: boolean }) {
    return (
      <div>
        <input aria-label="Outside" />
        <Sheet open={open} onClose={() => {}} title="New idea" full form>
          <input aria-label="Title" />
          <textarea aria-label="Idea" />
        </Sheet>
      </div>
    );
  }

  /** The keyboard slides up: the visual viewport resizes in steps, then stays still. */
  function keyboardOpens() {
    act(() => {
      viewport.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS / 2);
      viewport.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS - 1);
    });
  }
  function settle() {
    act(() => {
      vi.advanceTimersByTime(1);
    });
  }

  it("scrolls the field that has focus into view, once, after the visible screen settles (Verify 2 and 3)", () => {
    const { rerender } = render(<Form open={false} />);
    rerender(<Form open />);
    const idea = screen.getByRole("textbox", { name: "Idea" });
    idea.focus();
    keyboardOpens();
    expect(scrollIntoView).not.toHaveBeenCalled();
    settle();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(idea);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("scrolls nothing while the focus is outside the sheet", () => {
    const { rerender } = render(<Form open={false} />);
    rerender(<Form open />);
    screen.getByRole("textbox", { name: "Outside" }).focus();
    keyboardOpens();
    settle();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("stops listening once the sheet closes", () => {
    const { rerender } = render(<Form open={false} />);
    rerender(<Form open />);
    screen.getByRole("textbox", { name: "Title" }).focus();
    act(() => {
      viewport.dispatchEvent(new Event("resize"));
    });
    rerender(<Form open={false} />);
    screen.getByRole("textbox", { name: "Outside" }).focus();
    keyboardOpens();
    settle();
    act(() => {
      vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS * 10);
    });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("does nothing without a visual viewport", () => {
    Object.defineProperty(window, "visualViewport", { configurable: true, value: undefined });
    const { rerender } = render(<Form open={false} />);
    rerender(<Form open />);
    screen.getByRole("textbox", { name: "Title" }).focus();
    act(() => {
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS * 10);
    });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
