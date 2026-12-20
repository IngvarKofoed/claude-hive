// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout.
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockMedia } from "../test-setup";
import {
  PHONE_QUERY,
  TOUCH_QUERY,
  usePhone,
  useRevealFocusedField,
  useTouch,
  VISIBLE_SCREEN_SETTLE_MS,
  VisibleScreen,
} from "./phone";

function Probe() {
  const phone = usePhone();
  const touch = useTouch();
  return <p>{`phone ${phone} · touch ${touch}`}</p>;
}

describe("usePhone and useTouch", () => {
  it("are false where the browser can't tell", () => {
    render(<Probe />);
    expect(screen.getByText("phone false · touch false")).toBeInTheDocument();
  });

  it("follow their media queries live", () => {
    const media = mockMedia({ [PHONE_QUERY]: true });
    render(<Probe />);
    expect(screen.getByText("phone true · touch false")).toBeInTheDocument();
    media.set(TOUCH_QUERY, true);
    expect(screen.getByText("phone true · touch true")).toBeInTheDocument();
    media.set(PHONE_QUERY, false);
    expect(screen.getByText("phone false · touch true")).toBeInTheDocument();
  });

  it("are written as the breakpoint and the input check the spec names", () => {
    expect(PHONE_QUERY).toBe("(max-width: 40rem)");
    expect(TOUCH_QUERY).toBe("(hover: none) and (pointer: coarse)");
  });
});

describe("the root writer of the visible screen", () => {
  const original = Object.getOwnPropertyDescriptor(window, "visualViewport");
  afterEach(() => {
    if (original) Object.defineProperty(window, "visualViewport", original);
    else delete (window as { visualViewport?: unknown }).visualViewport;
  });

  type FakeViewport = EventTarget & { height: number; offsetTop: number };
  function stubViewport(height: number, offsetTop = 0): FakeViewport {
    const viewport = new EventTarget() as FakeViewport;
    viewport.height = height;
    viewport.offsetTop = offsetTop;
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    return viewport;
  }
  const root = () => document.documentElement.style;

  it("writes --viewport-height and --viewport-top on <html> at mount, rounded to px", () => {
    stubViewport(843.6, 0.4);
    const { unmount } = render(<VisibleScreen />);
    expect(root().getPropertyValue("--viewport-height")).toBe("844px");
    expect(root().getPropertyValue("--viewport-top")).toBe("0px");
    unmount();
  });

  it("follows the visual viewport as the keyboard opens and as Safari pans it", () => {
    const viewport = stubViewport(844);
    const { unmount } = render(<VisibleScreen />);
    viewport.height = 507.6;
    act(() => {
      viewport.dispatchEvent(new Event("resize"));
    });
    expect(root().getPropertyValue("--viewport-height")).toBe("508px");
    viewport.offsetTop = 120;
    act(() => {
      viewport.dispatchEvent(new Event("scroll"));
    });
    expect(root().getPropertyValue("--viewport-top")).toBe("120px");
    expect(root().getPropertyValue("--viewport-height")).toBe("508px");
    unmount();
  });

  it("removes both lengths and stops listening on unmount", () => {
    const viewport = stubViewport(844);
    const { unmount } = render(<VisibleScreen />);
    unmount();
    expect(root().getPropertyValue("--viewport-height")).toBe("");
    expect(root().getPropertyValue("--viewport-top")).toBe("");
    viewport.height = 500;
    viewport.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("scroll"));
    expect(root().getPropertyValue("--viewport-height")).toBe("");
    expect(root().getPropertyValue("--viewport-top")).toBe("");
  });

  it("writes nothing without a visual viewport", () => {
    Object.defineProperty(window, "visualViewport", { configurable: true, value: undefined });
    render(<VisibleScreen />);
    expect(root().getPropertyValue("--viewport-height")).toBe("");
    expect(root().getPropertyValue("--viewport-top")).toBe("");
  });
});

// docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md, Revealing the focused field. jsdom has no
// scrollIntoView and no visual viewport: both are stubbed, and the settle and the frame run on fake timers.
describe("useRevealFocusedField", () => {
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

  function Shell({ on = true }: { on?: boolean }) {
    const [middle, setMiddle] = useState<HTMLElement | null>(null);
    useRevealFocusedField(on ? middle : null);
    return (
      <div>
        <input aria-label="In the dock" />
        <div ref={setMiddle}>
          <textarea aria-label="Own words" />
          <input aria-label="Title" />
          <input type="email" aria-label="Email" />
          <input type="checkbox" aria-label="Pick" />
          <button type="button">Send</button>
          <dialog open>
            <input aria-label="In a sheet" />
          </dialog>
        </div>
      </div>
    );
  }

  const revealed = () => scrollIntoView.mock.contexts as Element[];
  function focus(name: string) {
    act(() => {
      (screen.getByRole(name === "Pick" ? "checkbox" : "textbox", { name }) as HTMLElement).focus();
    });
  }
  function wait(ms: number) {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  }
  function fire(type: "resize" | "scroll") {
    act(() => {
      viewport.dispatchEvent(new Event(type));
    });
  }

  it("reveals a focused textarea at once and again once the visible screen settles after the focus", () => {
    render(<Shell />);
    focus("Own words");
    const words = screen.getByRole("textbox", { name: "Own words" });
    expect(revealed()).toEqual([words]);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    wait(VISIBLE_SCREEN_SETTLE_MS - 1);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    wait(1);
    expect(revealed()).toEqual([words, words]);
    wait(VISIBLE_SCREEN_SETTLE_MS * 10);
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it("waits for the last resize or scroll after the focus: the keyboard sliding up, or iOS panning to the field", () => {
    render(<Shell />);
    focus("Title");
    const title = screen.getByRole("textbox", { name: "Title" });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    wait(VISIBLE_SCREEN_SETTLE_MS / 2);
    fire("resize");
    wait(VISIBLE_SCREEN_SETTLE_MS / 2);
    fire("scroll");
    wait(VISIBLE_SCREEN_SETTLE_MS - 1);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    wait(1);
    expect(revealed()).toEqual([title, title]);
  });

  it("reveals the focused field once a later resize settles, as the QuickType bar comes and goes", () => {
    render(<Shell />);
    focus("Email");
    wait(VISIBLE_SCREEN_SETTLE_MS);
    scrollIntoView.mockClear();
    fire("resize");
    wait(VISIBLE_SCREEN_SETTLE_MS / 2);
    fire("resize");
    wait(VISIBLE_SCREEN_SETTLE_MS - 1);
    expect(scrollIntoView).not.toHaveBeenCalled();
    wait(1);
    expect(revealed()).toEqual([screen.getByRole("textbox", { name: "Email" })]);
  });

  it("reveals nothing on a visual viewport scroll outside the moment after a focus: a drag on the header or the dock", () => {
    render(<Shell />);
    focus("Own words");
    wait(VISIBLE_SCREEN_SETTLE_MS);
    scrollIntoView.mockClear();
    fire("scroll");
    wait(VISIBLE_SCREEN_SETTLE_MS * 10);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("reveals the focused field a frame after each input from it", () => {
    render(<Shell />);
    focus("Own words");
    wait(VISIBLE_SCREEN_SETTLE_MS);
    scrollIntoView.mockClear();
    const words = screen.getByRole("textbox", { name: "Own words" });
    act(() => {
      fireEvent.input(words, { target: { value: "a" } });
      fireEvent.input(words, { target: { value: "ab" } });
    });
    expect(scrollIntoView).not.toHaveBeenCalled();
    wait(50);
    // Two keystrokes in one frame reveal once.
    expect(revealed()).toEqual([words]);
  });

  it("leaves a checkbox, a button, a field outside the middle and a field in a sheet alone", () => {
    render(<Shell />);
    focus("Pick");
    act(() => {
      screen.getByRole("button", { name: "Send" }).focus();
    });
    focus("In the dock");
    focus("In a sheet");
    fire("resize");
    act(() => {
      fireEvent.input(screen.getByRole("textbox", { name: "In a sheet" }), { target: { value: "a" } });
    });
    wait(VISIBLE_SCREEN_SETTLE_MS * 10);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("does nothing with a null middle, or without a visual viewport", () => {
    const { unmount } = render(<Shell on={false} />);
    focus("Own words");
    fire("resize");
    wait(VISIBLE_SCREEN_SETTLE_MS * 10);
    expect(scrollIntoView).not.toHaveBeenCalled();
    unmount();

    Object.defineProperty(window, "visualViewport", { configurable: true, value: undefined });
    render(<Shell />);
    focus("Own words");
    wait(VISIBLE_SCREEN_SETTLE_MS * 10);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("drops its listeners, its settle and its frame on unmount", () => {
    const { unmount } = render(<Shell />);
    focus("Own words");
    const words = screen.getByRole("textbox", { name: "Own words" });
    act(() => {
      fireEvent.input(words, { target: { value: "a" } });
    });
    scrollIntoView.mockClear();
    unmount();
    wait(VISIBLE_SCREEN_SETTLE_MS * 10);
    fire("resize");
    fire("scroll");
    wait(VISIBLE_SCREEN_SETTLE_MS * 10);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
