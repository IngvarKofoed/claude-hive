// The comb's canvas (docs/specs/2026-11-30-empty-home-animation.md, docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md):
// where it can't draw, its timing, what it costs, what a frame repaints, a hidden tab, clicks on bare background,
// resizes, Reduce motion, the theme and cleanup. jsdom has no canvas and no ResizeObserver, so both are stubbed here,
// with the tokens getComputedStyle reads, and fake timers stand in for setTimeout, requestAnimationFrame and
// performance.now. The fake 2D context models the live layer: which cells it shows, in which color, opacity and size.
import { StrictMode, useRef } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cellCentre, combLayout, type CombLayout } from "./combLife";
import {
  CELL_FILL,
  Comb,
  FADE_SHARE,
  FRAME_MS,
  RAMP_STEPS,
  SETTLE_MS,
  STALL_MS,
  ageShade,
  bareBackground,
  cellLook,
  colorRamp,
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
  "--color-comb-cell": "#efeee9",
  "--color-comb-new": "#d4d3cc",
  "--color-comb-old": "#e6e5df",
  "--color-comb-accent-new": "#f0c6a6",
  "--color-comb-accent-old": "#eddccd",
  "--comb-cell-size": "13px",
  "--comb-generation": "1400ms",
};
const DARK: Record<string, string> = {
  ...LIGHT,
  "--color-comb-cell": "#1d1d1d",
  "--color-comb-new": "#353535",
  "--color-comb-old": "#262626",
  "--color-comb-accent-new": "#573720",
  "--color-comb-accent-old": "#33281f",
};
const GENERATION = 1400;
const SIZE = 13;
const FADE = FADE_SHARE * GENERATION;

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

/** What the layer shows of one cell: each source-over draw on it since it was last erased. */
interface Drawn {
  style: string;
  alpha: number;
  radius: number;
}

interface FakeContext {
  fillStyle: string;
  globalAlpha: number;
  globalCompositeOperation: string;
  /** Each fill's style and opacity. */
  fills: { style: string; alpha: number }[];
  /** When each whole clear happened. */
  clears: number[];
  /** When each erasing fill (destination-out) happened: one per frame that repaints only the changing cells. */
  erases: number[];
  /** Each fill, in order: when, how, and how many hexagons its path traced. */
  paths: { at: number; erase: boolean; hexagons: number }[];
  /** The layer: per cell centre, what it shows. */
  layer: Map<string, Drawn[]>;
  /** Erases larger than a cell's tile, which would reach into a neighbour's. */
  overreach: number;
  setTransform: ReturnType<typeof vi.fn>;
  clearRect(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arcTo(x: number, y: number): void;
  closePath(): void;
  fill(): void;
}

/** A cell's key in the layer: its centre, to the hundredth of a pixel. */
const keyAt = (x: number, y: number) => `${x.toFixed(2)},${y.toFixed(2)}`;

function fakeContext(): FakeContext {
  // Each traced hexagon's six corners: arcTo's corner points for a rounded cell, moveTo's and lineTo's for a sharp tile.
  let path: [number, number][][] = [];
  let sharp = false;
  return {
    fillStyle: "",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    fills: [],
    clears: [],
    erases: [],
    paths: [],
    layer: new Map(),
    overreach: 0,
    setTransform: vi.fn(),
    clearRect() {
      this.clears.push(performance.now());
      this.layer.clear();
    },
    beginPath() {
      path = [];
    },
    moveTo(x: number, y: number) {
      path.push([]);
      sharp = true;
      path.at(-1)!.push([x, y]);
    },
    lineTo(x: number, y: number) {
      path.at(-1)!.push([x, y]);
    },
    arcTo(x: number, y: number) {
      // A rounded cell starts mid-edge: its moveTo point isn't a corner.
      if (sharp) path.at(-1)!.pop();
      sharp = false;
      path.at(-1)!.push([x, y]);
    },
    closePath() {},
    fill() {
      const erase = this.globalCompositeOperation === "destination-out";
      this.fills.push({ style: this.fillStyle, alpha: this.globalAlpha });
      this.paths.push({ at: performance.now(), erase, hexagons: path.length });
      if (erase) this.erases.push(performance.now());
      for (const corners of path) {
        expect(corners).toHaveLength(6);
        // A hexagon's centre is the mean of its six corners; its size, centre to corner.
        const x = corners.reduce((sum, [cx]) => sum + cx, 0) / corners.length;
        const y = corners.reduce((sum, [, cy]) => sum + cy, 0) / corners.length;
        const radius = Math.hypot(corners[0]![0] - x, corners[0]![1] - y);
        const key = keyAt(x, y);
        if (erase) {
          // An erase reaches past its tile into a neighbour's, or falls short of what it erases and leaves its edge.
          if (radius > SIZE + 0.01) this.overreach++;
          const drawn = this.layer.get(key);
          if (drawn?.every((d) => d.radius <= radius + 0.01)) this.layer.delete(key);
          continue;
        }
        const drawn = this.layer.get(key) ?? [];
        drawn.push({ style: this.fillStyle, alpha: this.globalAlpha, radius: Number(radius.toFixed(3)) });
        this.layer.set(key, drawn);
      }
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

/** Every moment the live layer was drawn on: a whole clear, or a frame's erase. */
const draws = (ctx: FakeContext) => [...ctx.clears, ...ctx.erases].sort((a, b) => a - b);

/** The layer as a plain object, to compare. */
const snapshot = (ctx: FakeContext) => Object.fromEntries([...ctx.layer].map(([key, drawn]) => [key, [...drawn]]));

/** A theme's grey ramp (prefix "") or orange ramp ("accent-"). */
function rampOf(theme: Record<string, string>, prefix: string): string[] {
  return colorRamp(parseColor(theme[`--color-comb-${prefix}new`]!)!, parseColor(theme[`--color-comb-${prefix}old`]!)!);
}

/** How many cells are orange now. */
const orange = (comb: CombController) => comb.accent!.filter((f) => f > 0).length;

/** What the layer shows with every cell settled: each living cell once, whole, in its age's color. */
function settledLayer(comb: CombController, layout: CombLayout, theme = LIGHT): Record<string, Drawn[]> {
  const ramp = rampOf(theme, "");
  const hasAccent = theme["--color-comb-accent-new"] && theme["--color-comb-accent-old"];
  const accentRamp = hasAccent ? rampOf(theme, "accent-") : ramp;
  const out: Record<string, Drawn[]> = {};
  comb.cells!.forEach((age, i) => {
    if (age === 0) return;
    const { x, y } = cellCentre(layout, i);
    const style = (comb.accent![i] ? accentRamp : ramp)[rampStep(ageShade(age))]!;
    out[keyAt(x, y)] = [{ style, alpha: 1, radius: Number((SIZE * CELL_FILL).toFixed(3)) }];
  });
  return out;
}

/** An empty cell well inside the box, by index, and its centre. */
function emptyCell(comb: CombController, layout: CombLayout, not: number[] = []): { index: number; x: number; y: number } {
  const index = [...comb.cells!.keys()].find((i) => {
    const c = cellCentre(layout, i);
    return comb.cells![i] === 0 && !not.includes(i) && c.x > 100 && c.x < width - 100 && c.y > 100 && c.y < height - 100;
  })!;
  return { index, ...cellCentre(layout, index) };
}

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

  it("sizes its canvases at the host's CSS size, 1 pixel per CSS pixel, whatever the pixel ratio", () => {
    const { empty, live } = start();
    for (const canvas of [empty, live]) {
      expect(canvas.width).toBe(400);
      expect(canvas.height).toBe(300);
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
    liveCtx.erases = [];
    // Mid-fade: a frame and the next generation are pending.
    vi.advanceTimersByTime(FADE * 0.5);
    expect(vi.getTimerCount()).toBe(2);
    // Once the fade is over, only the next generation is.
    vi.advanceTimersByTime(FADE * 0.5 + FRAME_MS + 16);
    expect(vi.getTimerCount()).toBe(1);
    const frames = liveCtx.erases;
    expect(frames.length).toBeGreaterThan(10);
    for (let i = 1; i < frames.length; i++) expect(frames[i]! - frames[i - 1]!).toBeGreaterThanOrEqual(FRAME_MS);
    expect(frames.at(-1)! - stepAt).toBeGreaterThanOrEqual(FADE);
    // Nothing is drawn between the fade's end and the next generation.
    const drawn = draws(liveCtx).length;
    vi.advanceTimersByTime(stepAt + GENERATION - performance.now() - 1);
    expect(draws(liveCtx).length).toBe(drawn);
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

  it("reseeds a stalled comb after 4 s, with no frames meanwhile", () => {
    // A first seeding that brings nothing to life, so the first generation finds the comb empty; later draws are random.
    const layout = combLayout(width, height, SIZE);
    let drawsSoFar = 0;
    const later = prng(2);
    const { comb, liveCtx } = start({ random: () => (drawsSoFar++ < layout.cols * layout.rows ? 0.99 : later()) });
    vi.advanceTimersByTime(GENERATION);
    expect(comb.generations).toBe(1);
    expect(living(comb)).toBe(0);
    const drawn = draws(liveCtx).length;
    vi.advanceTimersByTime(STALL_MS - 1);
    expect(vi.getTimerCount()).toBe(1);
    expect(draws(liveCtx).length).toBe(drawn);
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
    const before = combLayout(400, 300, SIZE);
    expect(comb.cells!.length).toBe(before.cols * before.rows);
    vi.advanceTimersByTime(1);
    const after = combLayout(500, 300, SIZE);
    expect(comb.cells!.length).toBe(after.cols * after.rows);
    expect(living(comb)).toBe(live);
    expect(empty.width).toBe(500);

    comb.setLeaving(true);
    width = 600;
    FakeObserver.all[0]!.fire();
    vi.advanceTimersByTime(SETTLE_MS * 2);
    expect(comb.cells!.length).toBe(after.cols * after.rows);
    expect(empty.width).toBe(500);
  });

  it("doesn't rebuild for a new pixel ratio alone", () => {
    const { comb, empty, liveCtx } = start();
    vi.advanceTimersByTime(FADE + 100);
    const cells = [...comb.cells!];
    const clears = liveCtx.clears.length;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1 });
    FakeObserver.all[0]!.fire();
    vi.advanceTimersByTime(SETTLE_MS);
    expect(liveCtx.clears.length).toBe(clears);
    expect([...comb.cells!]).toEqual(cells);
    expect(empty.width).toBe(400);
  });

  it("recolors with the theme's tokens, keeping the same cells", () => {
    const { comb, emptyCtx, liveCtx } = start();
    vi.advanceTimersByTime(1000);
    const cells = [...comb.cells!];
    const accent = [...comb.accent!];
    tokens = { ...DARK };
    comb.recolor();
    expect([...comb.cells!]).toEqual(cells);
    expect(comb.generations).toBe(0);
    expect(emptyCtx.fills.at(-1)!.style).toBe("rgb(29, 29, 29)");
    // Every cell is a generation old: the dark theme's new colors, grey and orange.
    const styles = liveCtx.fills.slice(-2).map((f) => f.style);
    expect(styles).toContain("rgb(53, 53, 53)");
    expect(styles).toContain("rgb(87, 55, 32)");
    expect([...comb.accent!]).toEqual(accent);
  });
});

describe("what a frame repaints", () => {
  beforeEach(canDraw);

  it("after the first fade, repaints only the cells a click wakes, and stops when their fade ends", () => {
    const { comb, liveCtx } = start({ random: prng(4) });
    const layout = combLayout(width, height, SIZE);
    vi.advanceTimersByTime(GENERATION - 100);
    // The first fade is over: nothing is drawn now.
    const settledDraws = draws(liveCtx).length;
    vi.advanceTimersByTime(50);
    expect(draws(liveCtx).length).toBe(settledDraws);

    const before = living(comb);
    const clears = liveCtx.clears.length;
    const fromPath = liveCtx.paths.length;
    const clickAt = performance.now();
    const { x, y } = emptyCell(comb, layout);
    comb.click(x, y);
    const woken = living(comb) - before;
    expect(woken).toBeGreaterThan(0);
    vi.advanceTimersByTime(FADE + FRAME_MS + 16);

    expect(liveCtx.clears.length).toBe(clears);
    // Each frame: one erasing fill, then the cells drawn; at most two hexagons per woken cell.
    const frames: number[] = [];
    for (const path of liveCtx.paths.slice(fromPath)) {
      if (path.erase) frames.push(0);
      frames[frames.length - 1]! += path.hexagons;
    }
    expect(frames.length).toBeGreaterThan(10);
    for (const traced of frames) expect(traced).toBeLessThanOrEqual(2 * woken);
    expect(liveCtx.erases.at(-1)! - clickAt).toBeGreaterThanOrEqual(FADE);
    // The fade is over: only the next generation waits, a whole interval after the click.
    expect(vi.getTimerCount()).toBe(1);
    const drawn = draws(liveCtx).length;
    vi.advanceTimersByTime(clickAt + GENERATION - performance.now() - 1);
    expect(draws(liveCtx).length).toBe(drawn);
    expect(comb.generations).toBe(0);
    expect(snapshot(liveCtx)).toEqual(settledLayer(comb, layout));
  });

  it("leaves the layer as a whole repaint draws it, between fades, over many generations and a click mid-fade", () => {
    const { comb, liveCtx } = start({ random: prng(5) });
    const layout = combLayout(width, height, SIZE);
    const checked: number[] = [];
    const check = () => {
      expect(snapshot(liveCtx)).toEqual(settledLayer(comb, layout));
      checked.push(comb.generations);
    };
    // Between the fades of the first eight generations.
    vi.advanceTimersByTime(GENERATION - 100);
    check();
    for (let n = 0; n < 8; n++) {
      vi.advanceTimersByTime(GENERATION);
      check();
    }
    // A click mid-fade: its cells and the generation's share frames.
    vi.advanceTimersByTime(200);
    const { x, y } = emptyCell(comb, layout);
    comb.click(x, y);
    vi.advanceTimersByTime(GENERATION - 100);
    check();
    for (let n = 0; n < 3; n++) {
      vi.advanceTimersByTime(GENERATION);
      check();
    }
    expect(new Set(checked).size).toBeGreaterThan(8);
    expect(liveCtx.overreach).toBe(0);
    // And a whole repaint with the same tokens draws exactly what the frames left.
    const left = snapshot(liveCtx);
    const clears = liveCtx.clears.length;
    comb.recolor();
    expect(liveCtx.clears.length).toBe(clears + 1);
    expect(snapshot(liveCtx)).toEqual(left);
  });

  it("repaints the whole layer, once, for a resize, a recolor and a tab that comes back", () => {
    const { liveCtx, comb } = start();
    vi.advanceTimersByTime(GENERATION - 100);
    const clears = liveCtx.clears.length;
    width = 500;
    FakeObserver.all[0]!.fire();
    vi.advanceTimersByTime(SETTLE_MS);
    expect(liveCtx.clears.length).toBe(clears + 1);
    comb.recolor();
    expect(liveCtx.clears.length).toBe(clears + 2);
    setVisibility("hidden");
    setVisibility("visible");
    expect(liveCtx.clears.length).toBe(clears + 3);
    expect(snapshot(liveCtx)).toEqual(settledLayer(comb, combLayout(500, 300, SIZE)));
  });
});

describe("clicks", () => {
  beforeEach(canDraw);

  /** The host's box at an offset in the window. */
  function offsetHost(host: HTMLElement, left: number, top: number) {
    vi.spyOn(host, "getBoundingClientRect").mockReturnValue({
      left,
      top,
      x: left,
      y: top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      toJSON: () => ({}),
    });
  }

  it("bring the cell under a point in window coordinates to life, and the next generation waits a whole interval", () => {
    const { comb, host } = start();
    offsetHost(host, 50, 80);
    vi.advanceTimersByTime(700);
    const layout = combLayout(width, height, SIZE);
    const target = emptyCell(comb, layout);
    comb.click(target.x + 50 + 3, target.y + 80 - 2);
    expect(comb.cells![target.index]).toBe(1);
    vi.advanceTimersByTime(GENERATION - 1);
    expect(comb.generations).toBe(0);
    vi.advanceTimersByTime(1);
    expect(comb.generations).toBe(1);
  });

  it("on the comb's own host change nothing: the page hands it its clicks", () => {
    const { comb, host } = start();
    vi.advanceTimersByTime(700);
    const layout = combLayout(width, height, SIZE);
    const target = emptyCell(comb, layout);
    const cells = [...comb.cells!];
    fireEvent.click(host, { clientX: target.x, clientY: target.y });
    expect([...comb.cells!]).toEqual(cells);
  });

  it("are ignored by a leaving comb", () => {
    const { comb } = start();
    vi.advanceTimersByTime(700);
    comb.setLeaving(true);
    const layout = combLayout(width, height, SIZE);
    const target = emptyCell(comb, layout);
    const cells = [...comb.cells!];
    comb.click(target.x, target.y);
    expect([...comb.cells!]).toEqual(cells);
    // The next generation keeps its time.
    vi.advanceTimersByTime(GENERATION - 700);
    expect(comb.generations).toBe(1);
  });
});

describe("bare background", () => {
  function page() {
    const main = document.createElement("main");
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, parent: Element = main) => {
      const element = document.createElement(tag);
      parent.append(element);
      return element;
    };
    const plain = make("div");
    const line = make("p");
    line.textContent = "Nothing is waiting for you.";
    const section = make("section");
    const list = make("ul", section);
    const item = make("li", list);
    const link = make("a", item);
    link.href = "#card";
    const inLink = make("span", link);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    link.append(svg);
    const roleBox = make("div");
    roleBox.setAttribute("role", "status");
    const inRole = make("span", roleBox);
    const details = make("details");
    const summary = make("summary", details);
    const label = make("label");
    const entry = make("article");
    const inEntry = make("p", entry);
    inEntry.textContent = "It stopped";
    const own = [
      entry,
      inEntry,
      link,
      inLink,
      svg,
      make("button"),
      make("span", make("button")),
      make("input"),
      make("select"),
      make("textarea"),
      label,
      summary,
      ...(["h1", "h2", "h3", "h4", "h5", "h6"] as const).map((h) => make(h)),
      make("span", make("h3")),
      roleBox,
      inRole,
    ];
    document.body.append(main);
    return { plain, line, section, list, item, own };
  }

  const collapsed = { isCollapsed: true } as Selection;
  const selected = { isCollapsed: false } as Selection;

  it("is a plain box, the empty line, and the gaps of a section or list", () => {
    const { plain, line, section, list } = page();
    for (const target of [plain, line, section, list]) {
      expect(bareBackground(target, collapsed), target.tagName).toBe(true);
      expect(bareBackground(target, null), target.tagName).toBe(true);
    }
  });

  it("isn't inside a link, a control, a label, a summary, an entry, a heading or anything with a role", () => {
    const { own } = page();
    for (const target of own) expect(bareBackground(target, collapsed), target.outerHTML).toBe(false);
  });

  it("isn't the end of a text selection", () => {
    const { line } = page();
    expect(bareBackground(line, selected)).toBe(false);
  });

  it("isn't something that isn't an element", () => {
    const { line } = page();
    expect(bareBackground(line.firstChild, collapsed)).toBe(false);
    expect(bareBackground(document, collapsed)).toBe(false);
    expect(bareBackground(null, collapsed)).toBe(false);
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
    expect(draws(liveCtx)).toHaveLength(1);
    expect(comb.generations).toBe(0);
    expect(snapshot(liveCtx)).toEqual(settledLayer(comb, combLayout(width, height, SIZE)));
  });

  it("ignores clicks", () => {
    const { comb } = start({ still: true });
    const cells = [...comb.cells!];
    for (let x = 20; x < 380; x += 40) comb.click(x, 150);
    expect([...comb.cells!]).toEqual(cells);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("marks its host as not moving", () => {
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

  /** A page whose <main> hands the comb its clicks, as Home does. */
  function Page({ still = false }: { still?: boolean }) {
    const main = useRef<HTMLElement>(null);
    return (
      <ThemeProvider>
        <Comb still={still} leaving={false} clicksFrom={main} />
        <main ref={main} data-testid="main">
          <p>Nothing is waiting for you.</p>
          <a href="#card">A card</a>
        </main>
      </ThemeProvider>
    );
  }

  /** The live layer's context: the second canvas asked for one. */
  const liveContext = () => [...contexts.values()][1]!;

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
    expect(emptyCtx.fills.at(-1)!.style).toBe("rgb(29, 29, 29)");
  });

  it("wakes cells on a click on bare background in the element it hears, and not on a link or a selection", () => {
    vi.spyOn(Math, "random").mockImplementation(prng(6));
    render(<Page />);
    act(() => vi.advanceTimersByTime(GENERATION - 200));
    const layout = combLayout(width, height, SIZE);
    const live = liveContext();
    /** An empty cell well inside the box, read off the layer. */
    const shown = () => new Set(live.layer.keys());
    const emptyAt = (not: string[] = []) => {
      for (let i = 0; i < layout.cols * layout.rows; i++) {
        const c = cellCentre(layout, i);
        const key = keyAt(c.x, c.y);
        if (c.x > 100 && c.x < 300 && c.y > 100 && c.y < 200 && !shown().has(key) && !not.includes(key)) return { ...c, key };
      }
      throw new Error("no empty cell");
    };

    const onLink = emptyAt();
    fireEvent.click(screen.getByRole("link"), { clientX: onLink.x, clientY: onLink.y });
    const withSelection = emptyAt([onLink.key]);
    const getSelection = vi.spyOn(window, "getSelection").mockReturnValue({ isCollapsed: false } as Selection);
    fireEvent.click(screen.getByText(/Nothing is waiting/), { clientX: withSelection.x, clientY: withSelection.y });
    getSelection.mockRestore();
    act(() => vi.advanceTimersByTime(100));
    expect(shown().has(onLink.key)).toBe(false);
    expect(shown().has(withSelection.key)).toBe(false);

    const bare = emptyAt();
    fireEvent.click(screen.getByText(/Nothing is waiting/), { clientX: bare.x, clientY: bare.y });
    act(() => vi.advanceTimersByTime(FADE + FRAME_MS + 16));
    expect(shown().has(bare.key)).toBe(true);
  });

  it("hears no clicks while still", () => {
    const targets: EventTarget[] = [];
    const add = EventTarget.prototype.addEventListener;
    vi.spyOn(EventTarget.prototype, "addEventListener").mockImplementation(function (this: EventTarget, type, listener, opts) {
      if (type === "click") targets.push(this);
      return add.call(this, type, listener, opts);
    });
    render(<Page still />);
    expect(targets).not.toContain(screen.getByTestId("main"));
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
        <Page />
      </StrictMode>,
    );
    const main = screen.getByTestId("main");
    act(() => vi.advanceTimersByTime(500));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(FakeObserver.all.length).toBeGreaterThan(0);
    expect(FakeObserver.all.every((o) => o.disconnected)).toBe(true);
    // The comb's own: the hidden-tab listener on the document, and the click listener on the element it hears.
    const ours = added.filter(
      ([target, type]) => (target === document && type === "visibilitychange") || (type === "click" && target === main),
    );
    expect(ours.some(([, type]) => type === "visibilitychange")).toBe(true);
    expect(ours.some(([, type]) => type === "click")).toBe(true);
    // Nothing on the comb's host.
    expect(added.some(([target, type]) => type === "click" && target instanceof HTMLElement && target.dataset.moving !== undefined)).toBe(false);
    for (const [target, type, listener] of ours) {
      expect(removed.some(([t, ty, l]) => t === target && ty === type && l === listener), type).toBe(true);
    }
  });
});

describe("orange cells", () => {
  beforeEach(canDraw);

  const grey = rampOf(LIGHT, "");
  const accentRamp = rampOf(LIGHT, "accent-");

  it("starts with 12 orange cells, drawn in the accent ramp's new color", () => {
    const { comb, liveCtx } = start();
    expect(orange(comb)).toBe(12);
    vi.advanceTimersByTime(FADE + FRAME_MS + 16);
    const layout = combLayout(width, height, SIZE);
    for (const i of comb.accent!.keys()) {
      if (!comb.accent![i]) continue;
      const { x, y } = cellCentre(layout, i);
      expect(liveCtx.layer.get(keyAt(x, y))![0]!.style).toBe(accentRamp[0]);
    }
  });

  it("draws every orange cell on the accent ramp at its age's step, after generations", () => {
    const { comb, liveCtx } = start({ random: prng(3) });
    const layout = combLayout(width, height, SIZE);
    vi.advanceTimersByTime(4 * GENERATION + GENERATION - 100);
    let seen = 0;
    comb.cells!.forEach((age, i) => {
      if (age === 0) return;
      const { x, y } = cellCentre(layout, i);
      const style = liveCtx.layer.get(keyAt(x, y))![0]!.style;
      const step = rampStep(ageShade(age));
      if (comb.accent![i]) {
        seen++;
        expect(style).toBe(accentRamp[step]);
      } else {
        expect(style).toBe(grey[step]);
      }
    });
    expect(seen).toBeGreaterThan(0);
  });

  it("draws a dying orange cell, caught mid-fade, in the accent ramp at partial opacity", () => {
    const { comb, liveCtx } = start({ random: prng(3) });
    const layout = combLayout(width, height, SIZE);
    let caught = 0;
    vi.advanceTimersByTime(GENERATION - 1);
    for (let n = 0; n < 20 && caught === 0; n++) {
      const before = [...comb.accent!];
      vi.advanceTimersByTime(1);
      vi.advanceTimersByTime(300);
      for (const [i, flag] of before.entries()) {
        if (!flag || comb.cells![i] !== 0) continue;
        const { x, y } = cellCentre(layout, i);
        const drawn = liveCtx.layer.get(keyAt(x, y));
        if (!drawn) continue;
        caught++;
        expect(drawn.at(-1)!.alpha).toBeLessThan(1);
        expect(accentRamp).toContain(drawn.at(-1)!.style);
      }
      vi.advanceTimersByTime(GENERATION - 301);
    }
    expect(caught).toBeGreaterThan(0);
  });

  it("wakes cells with a click that are grey, drawn on the grey ramp", () => {
    const { comb, liveCtx } = start();
    const layout = combLayout(width, height, SIZE);
    vi.advanceTimersByTime(GENERATION - 100);
    const before = [...comb.cells!];
    const { x, y } = emptyCell(comb, layout);
    comb.click(x, y);
    const woken = [...comb.cells!.keys()].filter((i) => before[i] === 0 && comb.cells![i]! > 0);
    expect(woken.length).toBeGreaterThan(0);
    vi.advanceTimersByTime(FADE + FRAME_MS + 16);
    for (const i of woken) {
      expect(comb.accent![i]).toBe(0);
      const c = cellCentre(layout, i);
      expect(liveCtx.layer.get(keyAt(c.x, c.y))![0]!.style).toBe(grey[0]);
    }
  });

  it("falls back to the grey ramp without accent tokens, with no holes", () => {
    delete tokens["--color-comb-accent-new"];
    delete tokens["--color-comb-accent-old"];
    const { comb, liveCtx } = start({ random: prng(6) });
    const layout = combLayout(width, height, SIZE);
    vi.advanceTimersByTime(3 * GENERATION + GENERATION - 100);
    expect(orange(comb)).toBeGreaterThan(0);
    expect(snapshot(liveCtx)).toEqual(settledLayer(comb, layout, tokens));
    for (const drawn of liveCtx.layer.values()) expect(grey).toContain(drawn[0]!.style);
    const fills = liveCtx.fills.length;
    comb.recolor();
    const fresh = liveCtx.fills.slice(fills);
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((f) => grey.includes(f.style))).toBe(true);
  });

  it("gives a still comb at least min(8, live) orange cells, on the accent ramp", () => {
    const { comb, liveCtx } = start({ still: true, random: prng(8) });
    expect(orange(comb)).toBeGreaterThanOrEqual(Math.min(8, living(comb)));
    expect(orange(comb)).toBeLessThanOrEqual(15);
    expect(liveCtx.fills.some((f) => accentRamp.includes(f.style))).toBe(true);
    expect(snapshot(liveCtx)).toEqual(settledLayer(comb, combLayout(width, height, SIZE)));
  });

  it("repaints with at most 2 × RAMP_STEPS whole-group fills", () => {
    const { comb, liveCtx } = start();
    vi.advanceTimersByTime(GENERATION - 100);
    const fills = liveCtx.fills.length;
    comb.recolor();
    expect(liveCtx.fills.length - fills).toBeLessThanOrEqual(2 * RAMP_STEPS);
    expect(liveCtx.fills.length - fills).toBeGreaterThan(0);
  });
});
