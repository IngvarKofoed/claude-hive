// The comb's canvas (docs/specs/2026-11-30-empty-home-animation.md): where it can't draw, its timing, what it costs,
// a hidden tab, clicks, resizes, Reduce motion, the theme and cleanup. jsdom has no canvas and no ResizeObserver, so
// both are stubbed here, with the tokens getComputedStyle reads, and fake timers stand in for setTimeout,
// requestAnimationFrame and performance.now.
import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cellCentre, combLayout } from "./combLife";
import {
  Comb,
  FADE_SHARE,
  FRAME_MS,
  RAMP_STEPS,
  SETTLE_MS,
  STALL_MS,
  ageShade,
  cellLook,
  createComb,
  fadeProgress,
  parseColor,
  parseTime,
  presence,
  rampStep,
  smoothstep,
  type CombController,
} from "./Comb";
import { ThemeProvider, useTheme } from "./theme";

const LIGHT: Record<string, string> = {
  "--color-comb-cell": "#edece6",
  "--color-comb-new": "#1b1b18",
  "--color-comb-old": "#cfcdc5",
  "--comb-cell-size": "13px",
  "--comb-generation": "1400ms",
};
const DARK: Record<string, string> = {
  ...LIGHT,
  "--color-comb-cell": "#212121",
  "--color-comb-new": "#d4d4d4",
  "--color-comb-old": "#3a3a3a",
};
const GENERATION = 1400;

/** A seeded random source, so a test is the same every run. */
function prng(seedValue: number): () => number {
  let a = seedValue >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class FakeObserver {
  static all: FakeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(private readonly callback: ResizeObserverCallback) {
    FakeObserver.all.push(this);
  }
  observe(element: Element) {
    this.observed.push(element);
  }
  unobserve() {}
  disconnect() {
    this.disconnected = true;
  }
  fire() {
    this.callback([], this as unknown as ResizeObserver);
  }
}

interface FakeContext {
  fillStyle: string;
  globalAlpha: number;
  /** Each fill's style and opacity. */
  fills: { style: string; alpha: number }[];
  /** When each clear happened: one per frame drawn. */
  clears: number[];
  setTransform: ReturnType<typeof vi.fn>;
  clearRect(): void;
  beginPath(): void;
  moveTo(): void;
  arcTo(): void;
  closePath(): void;
  fill(): void;
}

function fakeContext(): FakeContext {
  return {
    fillStyle: "",
    globalAlpha: 1,
    fills: [],
    clears: [],
    setTransform: vi.fn(),
    clearRect() {
      this.clears.push(performance.now());
    },
    beginPath() {},
    moveTo() {},
    arcTo() {},
    closePath() {},
    fill() {
      this.fills.push({ style: this.fillStyle, alpha: this.globalAlpha });
    },
  };
}

let tokens: Record<string, string>;
let width: number;
let height: number;
let visibility: DocumentVisibilityState;
const contexts = new Map<HTMLCanvasElement, FakeContext>();
/** Combs a test started by hand, destroyed after it so their listeners don't reach the next test. */
const started: CombController[] = [];

/** Everything the comb needs to draw, faked. */
function canDraw() {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"],
  });
  vi.stubGlobal("ResizeObserver", FakeObserver);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    let ctx = contexts.get(this);
    if (!ctx) contexts.set(this, (ctx = fakeContext()));
    return ctx as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement["getContext"]);
  vi.spyOn(window, "getComputedStyle").mockImplementation(
    () => ({ getPropertyValue: (name: string) => tokens[name] ?? "" }) as unknown as CSSStyleDeclaration,
  );
}

function pieces() {
  const host = document.createElement("div");
  const empty = document.createElement("canvas");
  const live = document.createElement("canvas");
  host.append(empty, live);
  document.body.append(host);
  return { host, empty, live };
}

function start(options: { still?: boolean; leaving?: boolean; random?: () => number } = {}) {
  const parts = pieces();
  const comb = createComb(parts.host, parts.empty, parts.live, {
    still: options.still ?? false,
    leaving: options.leaving ?? false,
    random: options.random ?? prng(1),
  });
  started.push(comb);
  return { ...parts, comb, emptyCtx: contexts.get(parts.empty)!, liveCtx: contexts.get(parts.live)! };
}

/** How many cells live now. */
const living = (comb: CombController) => comb.cells!.filter((age) => age > 0).length;

function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  tokens = { ...LIGHT };
  width = 400;
  height = 300;
  visibility = "visible";
  FakeObserver.all = [];
  contexts.clear();
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
});

afterEach(() => {
  for (const comb of started.splice(0)) comb.destroy();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (document as { visibilityState?: unknown }).visibilityState;
  delete (window as { devicePixelRatio?: unknown }).devicePixelRatio;
  document.body.innerHTML = "";
});

describe("where nothing can draw", () => {
  it("without a ResizeObserver, renders two hidden canvases and never asks for a context", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
    const errors = vi.spyOn(console, "error");
    const { container, unmount } = render(
      <ThemeProvider>
        <Comb still={false} leaving={false} />
      </ThemeProvider>,
    );
    const canvases = container.querySelectorAll("canvas");
    expect(canvases).toHaveLength(2);
    for (const canvas of canvases) expect(canvas.getAttribute("aria-hidden")).toBe("true");
    expect(getContext).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    unmount();
  });

  it("with no 2D context, draws nothing and starts nothing", () => {
    vi.useFakeTimers();
    vi.stubGlobal("ResizeObserver", FakeObserver);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const errors = vi.spyOn(console, "error");
    const { unmount } = render(
      <ThemeProvider>
        <Comb still={false} leaving={false} />
      </ThemeProvider>,
    );
    expect(vi.getTimerCount()).toBe(0);
    expect(FakeObserver.all).toHaveLength(0);
    expect(errors).not.toHaveBeenCalled();
    unmount();
  });
});

describe("the look", () => {
  it("eases from 0 to 1 and back without a jump", () => {
    expect(smoothstep(0)).toBe(0);
    expect(smoothstep(0.5)).toBe(0.5);
    expect(smoothstep(1)).toBe(1);
    expect(smoothstep(-1)).toBe(0);
    expect(smoothstep(2)).toBe(1);
    let last = 0;
    for (let x = 0; x <= 1; x += 0.001) {
      const y = smoothstep(x);
      expect(y).toBeGreaterThanOrEqual(last);
      expect(y - last).toBeLessThan(0.002);
      last = y;
    }
  });

  it("grows a cell coming alive from 40% and invisible to full size and opaque over 70% of a generation", () => {
    const fade = FADE_SHARE * GENERATION;
    expect(FADE_SHARE).toBe(0.7);
    expect(cellLook(presence(0, 1, fadeProgress(0, GENERATION)))).toEqual({ scale: 0.4, alpha: 0 });
    expect(cellLook(presence(0, 1, fadeProgress(fade, GENERATION)))).toEqual({ scale: 1, alpha: 1 });
    expect(cellLook(presence(0, 1, fadeProgress(fade * 2, GENERATION)))).toEqual({ scale: 1, alpha: 1 });
    expect(presence(0, 1, fadeProgress(fade / 4, GENERATION))).toBeCloseTo(smoothstep(0.25));
    let last = cellLook(0);
    for (let t = 0; t <= fade; t += 5) {
      const look = cellLook(presence(0, 1, fadeProgress(t, GENERATION)));
      expect(look.scale).toBeGreaterThanOrEqual(last.scale);
      expect(look.alpha - last.alpha).toBeLessThan(0.02);
      last = look;
    }
  });

  it("shrinks and fades a dying cell the same way, in reverse", () => {
    const fade = FADE_SHARE * GENERATION;
    expect(cellLook(presence(1, 0, fadeProgress(0, GENERATION)))).toEqual({ scale: 1, alpha: 1 });
    expect(cellLook(presence(1, 0, fadeProgress(fade, GENERATION)))).toEqual({ scale: 0.4, alpha: 0 });
    for (let t = 0; t <= fade; t += 50) {
      expect(presence(1, 0, fadeProgress(t, GENERATION))).toBeCloseTo(1 - presence(0, 1, fadeProgress(t, GENERATION)));
    }
  });

  it("walks a living cell's color through the 16 steps over its first 5 generations, never back", () => {
    const steps: number[] = [];
    for (let age = 1; age <= 6; age++) {
      const from = ageShade(age - 1 < 1 ? 1 : age - 1);
      for (let p = 0; p <= 1; p += 0.01) steps.push(rampStep(presence(from, ageShade(age), p)));
    }
    expect(steps[0]).toBe(0);
    expect(steps.at(-1)).toBe(RAMP_STEPS - 1);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1]!);
    expect(new Set(steps).size).toBe(RAMP_STEPS);
    expect(ageShade(5)).toBe(1);
  });

  it("reads the color and time tokens", () => {
    expect(parseColor("#edece6")).toEqual([237, 236, 230]);
    expect(parseColor(" #fff ")).toEqual([255, 255, 255]);
    expect(parseColor("rgb(33, 33, 33)")).toEqual([33, 33, 33]);
    expect(parseColor("rgb(33 34 35)")).toEqual([33, 34, 35]);
    expect(parseColor("")).toBeNull();
    expect(parseTime("1400ms")).toBe(1400);
    expect(parseTime("1.4s")).toBe(1400);
    expect(parseTime("")).toBe(0);
  });
});

describe("a moving comb", () => {
  beforeEach(canDraw);

  it("sizes its canvases at the host's size times the pixel ratio", () => {
    const { empty, live } = start();
    for (const canvas of [empty, live]) {
      expect(canvas.width).toBe(800);
      expect(canvas.height).toBe(600);
    }
  });

  it("runs a new generation every --comb-generation ms", () => {
    const { comb } = start();
    vi.advanceTimersByTime(GENERATION - 1);
    expect(comb.generations).toBe(0);
    vi.advanceTimersByTime(1);
    expect(comb.generations).toBe(1);
    vi.advanceTimersByTime(GENERATION);
    expect(comb.generations).toBe(2);
    vi.advanceTimersByTime(GENERATION);
    expect(comb.generations).toBe(3);
  });

  it("draws frames only while cells fade, at least 33 ms apart", () => {
    const { comb, liveCtx } = start();
    vi.advanceTimersByTime(GENERATION);
    expect(comb.generations).toBe(1);
    const stepAt = performance.now();
    liveCtx.clears = [];
    // Mid-fade: a frame and the next generation are pending.
    vi.advanceTimersByTime(FADE_SHARE * GENERATION * 0.5);
    expect(vi.getTimerCount()).toBe(2);
    // Once the fade is over, only the next generation is.
    vi.advanceTimersByTime(FADE_SHARE * GENERATION * 0.5 + FRAME_MS + 16);
    expect(vi.getTimerCount()).toBe(1);
    const frames = liveCtx.clears;
    expect(frames.length).toBeGreaterThan(10);
    for (let i = 1; i < frames.length; i++) expect(frames[i]! - frames[i - 1]!).toBeGreaterThanOrEqual(FRAME_MS);
    expect(frames.at(-1)! - stepAt).toBeGreaterThanOrEqual(FADE_SHARE * GENERATION);
    // Nothing is drawn between the fade's end and the next generation.
    const drawn = frames.length;
    vi.advanceTimersByTime(stepAt + GENERATION - performance.now() - 1);
    expect(liveCtx.clears.length).toBe(drawn);
  });

  it("stops while the tab is hidden, and waits a whole interval when it's back", () => {
    const { comb } = start();
    vi.advanceTimersByTime(300);
    setVisibility("hidden");
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(20_000);
    expect(comb.generations).toBe(0);
    setVisibility("visible");
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(GENERATION - 1);
    expect(comb.generations).toBe(0);
    vi.advanceTimersByTime(1);
    expect(comb.generations).toBe(1);
  });

  it("brings the clicked cell to life, and waits a whole interval before the next generation", () => {
    const { comb, host } = start();
    vi.advanceTimersByTime(700);
    const layout = combLayout(width, height, 13);
    const target = [...comb.cells!.keys()].find((i) => {
      const c = cellCentre(layout, i);
      return comb.cells![i] === 0 && c.x > 100 && c.y > 100;
    })!;
    const centre = cellCentre(layout, target);
    fireEvent.click(host, { clientX: centre.x + 3, clientY: centre.y - 2 });
    expect(comb.cells![target]).toBe(1);
    vi.advanceTimersByTime(GENERATION - 1);
    expect(comb.generations).toBe(0);
    vi.advanceTimersByTime(1);
    expect(comb.generations).toBe(1);
  });

  it("reseeds a stalled comb after 4 s, with no frames meanwhile", () => {
    // A first seeding that brings nothing to life, so the first generation finds the comb empty; later draws are random.
    const layout = combLayout(width, height, 13);
    let draws = 0;
    const later = prng(2);
    const { comb, liveCtx } = start({ random: () => (draws++ < layout.cols * layout.rows ? 0.99 : later()) });
    vi.advanceTimersByTime(GENERATION);
    expect(comb.generations).toBe(1);
    expect(living(comb)).toBe(0);
    const drawn = liveCtx.clears.length;
    vi.advanceTimersByTime(STALL_MS - 1);
    expect(vi.getTimerCount()).toBe(1);
    expect(liveCtx.clears.length).toBe(drawn);
    expect(living(comb)).toBe(0);
    vi.advanceTimersByTime(1);
    // About 20% of the empty cells, growing in, and the next generation a whole interval later.
    expect(living(comb) / comb.cells!.length).toBeGreaterThan(0.12);
    expect(living(comb) / comb.cells!.length).toBeLessThan(0.28);
    vi.advanceTimersByTime(GENERATION - 1);
    expect(comb.generations).toBe(1);
    vi.advanceTimersByTime(1);
    expect(comb.generations).toBe(2);
  });

  it("rebuilds after 120 ms of quiet on a resize, keeping the live cells, and not while leaving", () => {
    const { comb, empty } = start();
    const live = living(comb);
    width = 500;
    FakeObserver.all[0]!.fire();
    vi.advanceTimersByTime(SETTLE_MS - 1);
    FakeObserver.all[0]!.fire();
    vi.advanceTimersByTime(SETTLE_MS - 1);
    const before = combLayout(400, 300, 13);
    expect(comb.cells!.length).toBe(before.cols * before.rows);
    vi.advanceTimersByTime(1);
    const after = combLayout(500, 300, 13);
    expect(comb.cells!.length).toBe(after.cols * after.rows);
    expect(living(comb)).toBe(live);
    expect(empty.width).toBe(1000);

    comb.setLeaving(true);
    width = 600;
    FakeObserver.all[0]!.fire();
    vi.advanceTimersByTime(SETTLE_MS * 2);
    expect(comb.cells!.length).toBe(after.cols * after.rows);
    expect(empty.width).toBe(1000);
  });

  it("recolors with the theme's tokens, keeping the same cells", () => {
    const { comb, emptyCtx, liveCtx } = start();
    vi.advanceTimersByTime(1000);
    const cells = [...comb.cells!];
    tokens = { ...DARK };
    comb.recolor();
    expect([...comb.cells!]).toEqual(cells);
    expect(comb.generations).toBe(0);
    expect(emptyCtx.fills.at(-1)!.style).toBe("rgb(33, 33, 33)");
    // Every cell is a generation old: the dark theme's new color.
    expect(liveCtx.fills.at(-1)!.style).toBe("rgb(212, 212, 212)");
  });
});

describe("a still comb (Reduce motion)", () => {
  beforeEach(canDraw);

  it("draws one picture, and starts no timer or frame", () => {
    const { comb, liveCtx } = start({ still: true });
    expect(living(comb)).toBeGreaterThan(0);
    expect(liveCtx.clears).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(20_000);
    expect(liveCtx.clears).toHaveLength(1);
    expect(comb.generations).toBe(0);
  });

  it("ignores clicks", () => {
    const { comb, host } = start({ still: true });
    const cells = [...comb.cells!];
    for (let x = 20; x < 380; x += 40) fireEvent.click(host, { clientX: x, clientY: 150 });
    expect([...comb.cells!]).toEqual(cells);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("marks its host as not moving, so the cursor stays the default", () => {
    const { container, rerender } = render(
      <ThemeProvider>
        <Comb still leaving={false} />
      </ThemeProvider>,
    );
    expect(container.firstElementChild!.getAttribute("data-moving")).toBe("false");
    rerender(
      <ThemeProvider>
        <Comb still={false} leaving={false} />
      </ThemeProvider>,
    );
    expect(container.firstElementChild!.getAttribute("data-moving")).toBe("true");
  });
});

describe("the component", () => {
  beforeEach(canDraw);

  function DarkButton() {
    const { setChoice } = useTheme();
    return <button onClick={() => setChoice("dark")}>Dark</button>;
  }

  it("recolors on a theme change without starting over", () => {
    render(
      <ThemeProvider>
        <Comb still={false} leaving={false} />
        <DarkButton />
      </ThemeProvider>,
    );
    expect(FakeObserver.all).toHaveLength(1);
    const reads = vi.mocked(window.getComputedStyle).mock.calls.length;
    tokens = { ...DARK };
    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(vi.mocked(window.getComputedStyle).mock.calls.length).toBeGreaterThan(reads);
    // The same controller: no new observer, so no new comb.
    expect(FakeObserver.all).toHaveLength(1);
    const emptyCtx = [...contexts.values()][0]!;
    expect(emptyCtx.fills.at(-1)!.style).toBe("rgb(33, 33, 33)");
  });

  it("leaves no timer, frame, observer or listener behind, under StrictMode too", () => {
    const added: [EventTarget, string, unknown][] = [];
    const removed: [EventTarget, string, unknown][] = [];
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    vi.spyOn(EventTarget.prototype, "addEventListener").mockImplementation(function (this: EventTarget, type, listener, opts) {
      added.push([this, type, listener]);
      return add.call(this, type, listener, opts);
    });
    vi.spyOn(EventTarget.prototype, "removeEventListener").mockImplementation(function (this: EventTarget, type, listener, opts) {
      removed.push([this, type, listener]);
      return remove.call(this, type, listener, opts);
    });
    const { unmount } = render(
      <StrictMode>
        <ThemeProvider>
          <Comb still={false} leaving={false} />
        </ThemeProvider>
      </StrictMode>,
    );
    act(() => vi.advanceTimersByTime(500));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(FakeObserver.all.length).toBeGreaterThan(0);
    expect(FakeObserver.all.every((o) => o.disconnected)).toBe(true);
    // The comb's own: the hidden-tab listener on the document, and the click listener on its host.
    const ours = added.filter(
      ([target, type]) =>
        (target === document && type === "visibilitychange") ||
        (type === "click" && target instanceof HTMLElement && target.dataset.moving !== undefined),
    );
    expect(ours.some(([, type]) => type === "visibilitychange")).toBe(true);
    expect(ours.some(([, type]) => type === "click")).toBe(true);
    for (const [target, type, listener] of ours) {
      expect(removed.some(([t, ty, l]) => t === target && ty === type && l === listener), type).toBe(true);
    }
  });
});
