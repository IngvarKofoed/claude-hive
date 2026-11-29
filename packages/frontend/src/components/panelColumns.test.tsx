import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PANEL_COLUMNS, panelColumns, panelsFit, usePanelsFit } from "./panelColumns";

describe("panelsFit", () => {
  it.each([
    [1422, 400, 16, 3],
    [1232, 400, 16, 3],
    [1231, 400, 16, 2],
    [552, 400, 16, 1],
    [300, 400, 16, 1],
    [0, 400, 16, 1],
  ])("fits %dpx at %d/%d as %d", (width, minWidth, gap, fit) => {
    expect(panelsFit(width, minWidth, gap)).toBe(fit);
  });

  it("gives 1 for anything it can't read", () => {
    expect(panelsFit(NaN, 400, 16)).toBe(1);
    expect(panelsFit(1422, NaN, 16)).toBe(1);
    expect(panelsFit(1422, 400, NaN)).toBe(1);
    expect(panelsFit(Infinity, 400, 16)).toBe(1);
    expect(panelsFit(1422, 0, 0)).toBe(1);
  });

  it("caps a very wide board at MAX_PANEL_COLUMNS", () => {
    expect(MAX_PANEL_COLUMNS).toBe(12);
    expect(panelsFit(10000, 400, 16)).toBe(MAX_PANEL_COLUMNS);
  });
});

describe("panelColumns", () => {
  // As few rows as fit, then as few columns as fill them.
  it.each([
    [0, 3, 1],
    [1, 3, 1],
    [2, 3, 2],
    [3, 3, 3],
    [4, 3, 2],
    [5, 3, 3],
    [6, 3, 3],
    [7, 3, 3],
    [8, 3, 3],
    [5, 4, 3],
    [6, 4, 3],
    [5, 1, 1],
    [20, 12, 10],
  ])("gives %d projects where %d fit %d columns", (count, fit, cols) => {
    expect(panelColumns(count, fit)).toBe(cols);
  });
});

describe("usePanelsFit", () => {
  let width = 1422;
  let renders = 0;
  let observed: (() => void) | null = null;
  const observe = vi.fn();
  const disconnect = vi.fn();

  function Probe() {
    const [ref, fit] = usePanelsFit();
    renders += 1;
    return <div ref={ref} data-probe data-fit={fit} />;
  }

  function stubMeasurements() {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ width }) as DOMRect);
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      () =>
        ({
          columnGap: "16px",
          getPropertyValue: (name: string) => (name === "--board-panel-min-width" ? " 400px" : ""),
        }) as CSSStyleDeclaration,
    );
  }

  const fitOf = (container: HTMLElement) => container.querySelector("[data-probe]")!.getAttribute("data-fit");

  beforeEach(() => {
    width = 1422;
    renders = 0;
    observed = null;
    observe.mockClear();
    disconnect.mockClear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function stubObserver() {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          observed = callback;
        }
        observe = observe;
        unobserve() {}
        disconnect = disconnect;
      },
    );
  }

  it("sets the fit on attach, from the element's width and the two CSS values, before any resize", () => {
    stubMeasurements();
    stubObserver();
    const { container } = render(<Probe />);
    expect(fitOf(container)).toBe("3");
    expect(observe).toHaveBeenCalledWith(container.querySelector("[data-probe]"));
  });

  it("updates the fit across a threshold, and renders nothing more when the fit stays", () => {
    stubMeasurements();
    stubObserver();
    const { container } = render(<Probe />);
    const settled = renders;

    width = 1232; // still 3: a resize that keeps the fit, as a height-only change does
    act(() => observed!());
    act(() => observed!());
    expect(renders).toBe(settled);
    expect(fitOf(container)).toBe("3");

    width = 1231;
    act(() => observed!());
    expect(fitOf(container)).toBe("2");
    expect(renders).toBe(settled + 1);
  });

  it("disconnects when the element goes", () => {
    stubMeasurements();
    stubObserver();
    const { unmount } = render(<Probe />);
    expect(disconnect).not.toHaveBeenCalled();
    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("measures once without a ResizeObserver, and gives 1 where nothing can be measured (jsdom)", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { container, unmount } = render(<Probe />);
    expect(fitOf(container)).toBe("1");
    expect(() => unmount()).not.toThrow();

    stubMeasurements();
    const again = render(<Probe />);
    expect(fitOf(again.container)).toBe("3");
  });
});
