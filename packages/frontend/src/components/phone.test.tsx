// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout.
import { useRef } from "react";
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockMedia } from "../test-setup";
import { PHONE_QUERY, TOUCH_QUERY, usePhone, useTouch, useViewportHeight } from "./phone";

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

describe("useViewportHeight", () => {
  const original = Object.getOwnPropertyDescriptor(window, "visualViewport");
  afterEach(() => {
    if (original) Object.defineProperty(window, "visualViewport", original);
    else delete (window as { visualViewport?: unknown }).visualViewport;
  });

  function Shell() {
    const ref = useRef<HTMLDivElement>(null);
    useViewportHeight(ref);
    return <div ref={ref} data-testid="shell" />;
  }

  it("writes the visual viewport's height as --viewport-height, and follows it as the keyboard opens", () => {
    const viewport = new EventTarget() as EventTarget & { height: number };
    viewport.height = 844;
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    const { unmount } = render(<Shell />);
    const shell = screen.getByTestId("shell");
    expect(shell.style.getPropertyValue("--viewport-height")).toBe("844px");
    viewport.height = 507.6;
    act(() => {
      viewport.dispatchEvent(new Event("resize"));
    });
    expect(shell.style.getPropertyValue("--viewport-height")).toBe("508px");
    unmount();
  });

  it("writes nothing without a visual viewport", () => {
    Object.defineProperty(window, "visualViewport", { configurable: true, value: undefined });
    render(<Shell />);
    expect(screen.getByTestId("shell").style.getPropertyValue("--viewport-height")).toBe("");
  });
});
