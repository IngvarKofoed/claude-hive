// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout.
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockMedia } from "../test-setup";
import { PHONE_QUERY, TOUCH_QUERY, usePhone, useTouch, VisibleScreen } from "./phone";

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
