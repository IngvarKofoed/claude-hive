/**
 * The comb (docs/specs/2026-11-30-empty-home-animation.md, docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md):
 * the Game of Life behind everything on Home while nothing waits for you, fixed to the window. Two canvases: the empty
 * comb, drawn once per size and theme, and the live cells over it, the orange ones on a second color ramp
 * (docs/specs/2026-12-01-a-few-orange-cells-in-home-s-comb.md). The rules are in combLife.ts; this file draws them
 * and owns the timers, in one imperative controller that a single effect creates and destroys, so React never
 * re-renders per generation.
 *
 * It takes no clicks itself: the page hands it the clicks on bare background (bareBackground) from the element it
 * names, through the controller's click(x, y). It draws only while something moves: a frame loop runs while cells are
 * still growing or fading, at most 30 frames a second, and stops between fades; a frame repaints only the cells still
 * changing. Generations and frames stop while the tab is hidden. The canvases hold 1 pixel per CSS pixel, since the
 * comb is faint, masked and window-sized. Colors, sizes and times are tokens, read with getComputedStyle on the host
 * and read again when the theme changes.
 */
import { useEffect, useRef, type RefObject } from "react";
import {
  MAX_AGE,
  ACCENT_START,
  RESEED_FRACTION,
  START_FRACTION,
  cellCentre,
  clickAt,
  combLayout,
  createGrid,
  nearestCell,
  resizeGrid,
  seed,
  spark,
  stalled,
  step,
  stillPattern,
  tintBirths,
  type CombLayout,
  type Grid,
} from "./combLife";
import { useTheme } from "./theme";
import styles from "./Comb.module.css";

// The look. A cell coming alive grows and fades in over FADE_SHARE of a generation; one dying does the reverse.

/** A cell grows in and fades out over this share of a generation. */
export const FADE_SHARE = 0.7;
/** A cell is drawn at this share of its size, so the comb has gaps between cells… */
export const CELL_FILL = 0.8;
/** …with corners rounded by this share of it. */
export const CELL_ROUND = 0.18;
/** A cell coming alive starts at this scale. */
export const START_SCALE = 0.4;
/** A living cell's color moves from new to old in this many steps. */
export const RAMP_STEPS = 16;
/** At most 30 frames a second. */
export const FRAME_MS = 33;
/** A resize is rebuilt once the size has been still this long. */
export const SETTLE_MS = 120;
/** A stalled comb is reseeded after this long. */
export const STALL_MS = 4000;

/** 0 to 1, easing in and out. */
export function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/** How far a cell's change has come, 0 to 1, after `elapsed` ms of a generation of `generation` ms. */
export function fadeProgress(elapsed: number, generation: number): number {
  const fade = FADE_SHARE * generation;
  if (fade <= 0) return 1;
  return Math.min(1, Math.max(0, elapsed / fade));
}

/** How present a cell is, 0 to 1, on its way from `from` to `to`. */
export function presence(from: number, to: number, progress: number): number {
  return from + (to - from) * smoothstep(progress);
}

/** A cell's scale and opacity at a presence: from 40% and invisible to full size and opaque. */
export function cellLook(p: number): { scale: number; alpha: number } {
  return { scale: START_SCALE + (1 - START_SCALE) * p, alpha: p };
}

/** Where a cell of this age sits on the color ramp, 0 for new to 1 for old: it moves over its first 5 generations. */
export function ageShade(age: number): number {
  if (age <= 1) return 0;
  return Math.min(1, (age - 1) / (MAX_AGE - 1));
}

/** The ramp step for a shade, 0 to RAMP_STEPS - 1. */
export function rampStep(shade: number): number {
  return Math.round(Math.min(1, Math.max(0, shade)) * (RAMP_STEPS - 1));
}

type Rgb = [number, number, number];

/** A color token's value, as #rgb, #rrggbb or rgb(): anything else, or an empty token, is null. */
export function parseColor(value: string): Rgb | null {
  const v = value.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  if (short) return [parseInt(short[1]! + short[1]!, 16), parseInt(short[2]! + short[2]!, 16), parseInt(short[3]! + short[3]!, 16)];
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v);
  if (long) return [parseInt(long[1]!, 16), parseInt(long[2]!, 16), parseInt(long[3]!, 16)];
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(v);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

/** RAMP_STEPS colors from new to old. */
export function colorRamp(from: Rgb, to: Rgb): string[] {
  return Array.from({ length: RAMP_STEPS }, (_, k) => {
    const t = k / (RAMP_STEPS - 1);
    const [r, g, b] = from.map((c, i) => Math.round(c + (to[i]! - c) * t)) as Rgb;
    return `rgb(${r}, ${g}, ${b})`;
  });
}

/** A time token in ms: "1400ms" or "1.4s". Empty or unreadable counts as 0. */
export function parseTime(value: string): number {
  const v = value.trim();
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  return /ms$/i.test(v) ? n : /s$/i.test(v) ? n * 1000 : n;
}

interface Tokens {
  cell: string | null;
  ramp: string[] | null;
  /** The orange cells' ramp: the grey one where an accent token is missing, so it's null only when `ramp` is. */
  accentRamp: string[] | null;
  size: number;
  generation: number;
}

/** The grey ramp, then the orange one: a cell's `tone` picks one. */
type Ramps = [string[], string[]];

function readTokens(host: HTMLElement): Tokens {
  const css = window.getComputedStyle(host);
  const get = (name: string) => css.getPropertyValue(name).trim();
  const cell = parseColor(get("--color-comb-cell"));
  const fresh = parseColor(get("--color-comb-new"));
  const old = parseColor(get("--color-comb-old"));
  const accentFresh = parseColor(get("--color-comb-accent-new"));
  const accentOld = parseColor(get("--color-comb-accent-old"));
  const ramp = fresh && old ? colorRamp(fresh, old) : null;
  const size = parseFloat(get("--comb-cell-size"));
  return {
    cell: cell ? `rgb(${cell.join(", ")})` : null,
    ramp,
    accentRamp: accentFresh && accentOld ? colorRamp(accentFresh, accentOld) : ramp,
    size: Number.isFinite(size) ? size : 0,
    generation: parseTime(get("--comb-generation")),
  };
}

/** The corners of a pointy-top hexagon of size 1 around its centre, from the top, clockwise: worked out once. */
const CORNER_X = new Float64Array(6);
const CORNER_Y = new Float64Array(6);
for (let k = 0; k < 6; k++) {
  const angle = (Math.PI / 3) * k - Math.PI / 2;
  CORNER_X[k] = Math.cos(angle);
  CORNER_Y[k] = Math.sin(angle);
}

/**
 * A pointy-top hexagon with rounded corners, added to the current path. It starts and ends on the same edge, and fill()
 * closes it, so there's no closePath(): Chrome's measures the whole path each time, which makes a path of thousands of
 * cells quadratic.
 */
function traceCell(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, round: number) {
  ctx.moveTo(x + (radius * (CORNER_X[5]! + CORNER_X[0]!)) / 2, y + (radius * (CORNER_Y[5]! + CORNER_Y[0]!)) / 2);
  for (let k = 0; k < 6; k++) {
    const next = k === 5 ? 0 : k + 1;
    ctx.arcTo(x + radius * CORNER_X[k]!, y + radius * CORNER_Y[k]!, x + radius * CORNER_X[next]!, y + radius * CORNER_Y[next]!, round);
  }
}

/** A cell's whole tile, a sharp hexagon of the cell's full size, added to the current path: what a frame erases. */
function traceTile(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.moveTo(x + radius * CORNER_X[0]!, y + radius * CORNER_Y[0]!);
  for (let k = 1; k < 6; k++) ctx.lineTo(x + radius * CORNER_X[k]!, y + radius * CORNER_Y[k]!);
}

/**
 * What a click on Home may land on and still do its own thing: a link, a control, an entry (`article`), a heading,
 * anything with a role.
 */
const OWN_CLICKS = "a, button, input, select, textarea, label, summary, article, h1, h2, h3, h4, h5, h6, [role]";

/**
 * Whether a click landed on bare background, where it may wake cells: not inside a link, a control, one of Home's
 * entries, a heading or an element with a role, and not the end of a text selection. An entry's solid panel would
 * hide the cells a click on it woke.
 */
export function bareBackground(target: EventTarget | null, selection: Selection | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(OWN_CLICKS)) return false;
  if (selection && !selection.isCollapsed) return false;
  return true;
}

export interface CombOptions {
  /** Reduce motion: one still picture, no timers, no clicks. */
  still: boolean;
  /** Fading out under an entry: resizes are ignored, so the fade never rebuilds. */
  leaving: boolean;
  random?: () => number;
}

export interface CombController {
  destroy(): void;
  /** Read the tokens again and redraw both layers with the same cells. */
  recolor(): void;
  setLeaving(leaving: boolean): void;
  /** A click on bare background, in window coordinates: a small cluster wakes there. A still or leaving comb ignores it. */
  click(clientX: number, clientY: number): void;
  /** The cells' ages now, or null for a comb that can't draw. */
  readonly cells: Uint8Array | null;
  /** The orange flags now (1 for an orange cell), or null for a comb that can't draw. */
  readonly accent: Uint8Array | null;
  /** Generations run since it started. */
  readonly generations: number;
}

const INERT: CombController = {
  destroy() {},
  recolor() {},
  setLeaving() {},
  click() {},
  cells: null,
  accent: null,
  generations: 0,
};

/**
 * Starts the comb in `host`, on its two canvases. Where it can't draw (no ResizeObserver or no 2D context, as in
 * jsdom), it draws nothing, starts nothing and throws nothing.
 */
export function createComb(
  host: HTMLElement,
  emptyCanvas: HTMLCanvasElement,
  liveCanvas: HTMLCanvasElement,
  options: CombOptions,
): CombController {
  // Checked before getContext, which jsdom answers with a "Not implemented" error on the console.
  if (typeof ResizeObserver === "undefined") return INERT;
  const emptyCtx = emptyCanvas.getContext("2d");
  const liveCtx = liveCanvas.getContext("2d");
  if (!emptyCtx || !liveCtx) return INERT;

  const random = options.random ?? Math.random;
  const { still } = options;
  let leaving = options.leaving;
  let tokens = readTokens(host);
  if (tokens.size <= 0) return INERT;

  let width = host.clientWidth;
  let height = host.clientHeight;
  let layout: CombLayout = combLayout(width, height, tokens.size);
  let grid: Grid = createGrid(layout.cols, layout.rows);
  let generations = 0;

  // Each cell's change on screen: its presence and shade from where they were to where they go, since `start`.
  let fromP = new Float32Array(0);
  let toP = new Float32Array(0);
  let fromShade = new Float32Array(0);
  let toShade = new Float32Array(0);
  /** Which ramp each cell is drawn on: 0 grey, 1 orange. */
  let tone = new Uint8Array(0);
  let start = new Float64Array(0);
  /** The last moment any cell is still changing. */
  let animateUntil = -Infinity;
  // The cells whose change a frame may still have to draw, each once: a frame repaints only these.
  let active: number[] = [];
  let isActive = new Uint8Array(0);

  let generationTimer: ReturnType<typeof setTimeout> | null = null;
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let frame: number | null = null;
  let lastFrame = -Infinity;

  const now = () => performance.now();
  const hidden = () => document.visibilityState === "hidden";
  const progressOf = (i: number, t: number) => fadeProgress(t - start[i]!, tokens.generation);

  /** Every cell shown as it is, with nothing changing. */
  function settle() {
    const n = grid.ages.length;
    fromP = new Float32Array(n);
    toP = new Float32Array(n);
    fromShade = new Float32Array(n);
    toShade = new Float32Array(n);
    tone = new Uint8Array(n);
    start = new Float64Array(n).fill(-Infinity);
    for (let i = 0; i < n; i++) {
      const age = grid.ages[i]!;
      fromP[i] = toP[i] = age > 0 ? 1 : 0;
      fromShade[i] = toShade[i] = ageShade(age);
      tone[i] = grid.accent[i]!;
    }
    animateUntil = -Infinity;
    active = [];
    isActive = new Uint8Array(n);
  }

  /** Starts a change for every cell whose age no longer matches what it's heading for, from where it is now. */
  function retarget(t: number) {
    let changed = false;
    for (let i = 0; i < grid.ages.length; i++) {
      const age = grid.ages[i]!;
      const p = age > 0 ? 1 : 0;
      // A dying cell keeps its color while it fades.
      const shade = age > 0 ? ageShade(age) : toShade[i]!;
      if (age > 0) tone[i] = grid.accent[i]!;
      if (p === toP[i] && shade === toShade[i]) continue;
      const k = progressOf(i, t);
      const nowP = presence(fromP[i]!, toP[i]!, k);
      const nowShade = presence(fromShade[i]!, toShade[i]!, k);
      fromP[i] = nowP;
      // A cell that wasn't showing comes in at its new color.
      fromShade[i] = nowP > 0 ? nowShade : shade;
      toP[i] = p;
      toShade[i] = shade;
      start[i] = t;
      changed = true;
      if (!isActive[i]) {
        isActive[i] = 1;
        active.push(i);
      }
    }
    if (!changed) return;
    animateUntil = t + FADE_SHARE * tokens.generation;
    startFrames();
  }

  /** 1 pixel per CSS pixel, whatever the display's ratio: the comb is faint and masked, so its softer edges don't show. */
  function sizeCanvases() {
    for (const canvas of [emptyCanvas, liveCanvas]) {
      canvas.width = Math.round(width);
      canvas.height = Math.round(height);
    }
  }

  function drawEmpty() {
    const ctx = emptyCtx!;
    ctx.clearRect(0, 0, width, height);
    if (!tokens.cell) return;
    const radius = tokens.size * CELL_FILL;
    const round = tokens.size * CELL_ROUND;
    ctx.fillStyle = tokens.cell;
    ctx.beginPath();
    for (let i = 0; i < grid.ages.length; i++) {
      const { x, y } = cellCentre(layout, i);
      traceCell(ctx, x, y, radius, round);
    }
    ctx.fill();
  }

  /** Cells at full presence are filled together, one path per ramp step: the grey steps first, then the orange. */
  function groups(): number[][] {
    return Array.from({ length: 2 * RAMP_STEPS }, () => []);
  }

  /** Draws cell i as it is at t, if it shows: a partial cell at once, a whole one into its ramp step's group. */
  function paintCell(ctx: CanvasRenderingContext2D, ramps: Ramps, whole: number[][], i: number, t: number) {
    const k = progressOf(i, t);
    const p = presence(fromP[i]!, toP[i]!, k);
    if (p <= 0.001) return;
    const shadeStep = rampStep(presence(fromShade[i]!, toShade[i]!, k));
    if (p >= 0.999) {
      whole[tone[i]! * RAMP_STEPS + shadeStep]!.push(i);
      return;
    }
    const { scale, alpha } = cellLook(p);
    const { x, y } = cellCentre(layout, i);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ramps[tone[i]!]![shadeStep]!;
    ctx.beginPath();
    traceCell(ctx, x, y, tokens.size * CELL_FILL * scale, tokens.size * CELL_ROUND * scale);
    ctx.fill();
  }

  function paintWhole(ctx: CanvasRenderingContext2D, ramps: Ramps, whole: number[][]) {
    ctx.globalAlpha = 1;
    const radius = tokens.size * CELL_FILL;
    const round = tokens.size * CELL_ROUND;
    whole.forEach((cells, group) => {
      if (cells.length === 0) return;
      ctx.fillStyle = ramps[Math.floor(group / RAMP_STEPS)]![group % RAMP_STEPS]!;
      ctx.beginPath();
      for (const i of cells) {
        const { x, y } = cellCentre(layout, i);
        traceCell(ctx, x, y, radius, round);
      }
      ctx.fill();
    });
  }

  /** Lets go of the cells whose change has ended by t: the last thing drawn of them is how they stay. */
  function pruneActive(t: number) {
    let kept = 0;
    for (const i of active) {
      if (progressOf(i, t) < 1) active[kept++] = i;
      else isActive[i] = 0;
    }
    active.length = kept;
  }

  function currentRamps(): Ramps | null {
    return tokens.ramp ? [tokens.ramp, tokens.accentRamp ?? tokens.ramp] : null;
  }

  /** The whole live layer again: for the still picture, a new size, a recolor and a tab that comes back. */
  function drawAll(t: number) {
    const ctx = liveCtx!;
    ctx.clearRect(0, 0, width, height);
    pruneActive(t);
    const ramps = currentRamps();
    if (!ramps) return;
    const whole = groups();
    for (let i = 0; i < grid.ages.length; i++) paintCell(ctx, ramps, whole, i, t);
    paintWhole(ctx, ramps, whole);
  }

  /**
   * A frame: only the cells still changing. Each one's whole tile, a full-size hexagon, is erased first; the gaps
   * between drawn cells keep a tile clear of every neighbour, so nothing else is touched. Then each is drawn as it is
   * now, and a cell whose change ended gets this last draw and drops out.
   */
  function drawChanged(t: number) {
    if (active.length === 0) return;
    const ctx = liveCtx!;
    // destination-out reads only alpha, so the erasing fill's color isn't a color you see and gets no token.
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = 1;
    ctx.fillStyle = "black";
    ctx.beginPath();
    for (const i of active) {
      const { x, y } = cellCentre(layout, i);
      traceTile(ctx, x, y, tokens.size);
    }
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    const ramps = currentRamps();
    if (ramps) {
      const whole = groups();
      for (const i of active) paintCell(ctx, ramps, whole, i, t);
      paintWhole(ctx, ramps, whole);
    }
    pruneActive(t);
  }

  function startFrames() {
    if (frame !== null || hidden()) return;
    frame = requestAnimationFrame(onFrame);
  }

  function onFrame() {
    frame = null;
    const t = now();
    if (t - lastFrame >= FRAME_MS) {
      drawChanged(t);
      lastFrame = t;
      if (t >= animateUntil) return;
    }
    frame = requestAnimationFrame(onFrame);
  }

  function stopFrames() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }

  function clearTimer(timer: ReturnType<typeof setTimeout> | null) {
    if (timer !== null) clearTimeout(timer);
    return null;
  }

  /** The next generation, a whole interval from now. */
  function scheduleGeneration() {
    generationTimer = clearTimer(generationTimer);
    if (tokens.generation <= 0 || hidden()) return;
    generationTimer = setTimeout(onGeneration, tokens.generation);
  }

  function onGeneration() {
    generationTimer = null;
    tintBirths(grid, step(grid), random);
    generations++;
    retarget(now());
    if (stalled(grid)) startStall();
    else scheduleGeneration();
  }

  /** Nothing lives, or the pattern repeats: no generations, and new cells after STALL_MS. */
  function startStall() {
    if (stallTimer !== null || hidden()) return;
    stallTimer = setTimeout(() => {
      stallTimer = null;
      spark(grid, seed(grid, RESEED_FRACTION, random), ACCENT_START, ACCENT_START, random);
      retarget(now());
      scheduleGeneration();
    }, STALL_MS);
  }

  function onVisibility() {
    if (hidden()) {
      generationTimer = clearTimer(generationTimer);
      stallTimer = clearTimer(stallTimer);
      stopFrames();
      return;
    }
    const t = now();
    drawAll(t);
    lastFrame = t;
    if (t < animateUntil) startFrames();
    if (stalled(grid)) startStall();
    else scheduleGeneration();
  }

  function onSettled() {
    settleTimer = null;
    const nextWidth = host.clientWidth;
    const nextHeight = host.clientHeight;
    if (nextWidth === width && nextHeight === height) return;
    width = nextWidth;
    height = nextHeight;
    layout = combLayout(width, height, tokens.size);
    grid = resizeGrid(grid, layout.cols, layout.rows);
    sizeCanvases();
    settle();
    drawEmpty();
    drawAll(now());
  }

  const observer = new ResizeObserver(() => {
    if (leaving) return;
    settleTimer = clearTimer(settleTimer);
    settleTimer = setTimeout(onSettled, SETTLE_MS);
  });

  sizeCanvases();
  if (still) {
    grid = stillPattern(layout.cols, layout.rows, random).grid;
    settle();
    drawEmpty();
    drawAll(now());
  } else {
    // An empty comb whose first cells grow in.
    settle();
    drawEmpty();
    spark(grid, seed(grid, START_FRACTION, random), ACCENT_START, ACCENT_START, random);
    retarget(now());
    scheduleGeneration();
    document.addEventListener("visibilitychange", onVisibility);
  }
  observer.observe(host);

  return {
    destroy() {
      generationTimer = clearTimer(generationTimer);
      stallTimer = clearTimer(stallTimer);
      settleTimer = clearTimer(settleTimer);
      stopFrames();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    },
    recolor() {
      const next = readTokens(host);
      tokens = { ...tokens, cell: next.cell, ramp: next.ramp, accentRamp: next.accentRamp };
      drawEmpty();
      drawAll(now());
    },
    setLeaving(next: boolean) {
      leaving = next;
      if (leaving) settleTimer = clearTimer(settleTimer);
    },
    click(clientX: number, clientY: number) {
      if (still || leaving) return;
      const box = host.getBoundingClientRect();
      clickAt(grid, nearestCell(layout, clientX - box.left, clientY - box.top), random);
      stallTimer = clearTimer(stallTimer);
      retarget(now());
      scheduleGeneration();
    },
    get cells() {
      return grid.ages;
    },
    get accent() {
      return grid.accent;
    },
    get generations() {
      return generations;
    },
  };
}

export function Comb({
  still,
  leaving,
  clicksFrom,
}: {
  still: boolean;
  leaving: boolean;
  /** The element whose clicks on bare background wake cells (Home's <main>): the comb's own box takes none. */
  clicksFrom?: RefObject<HTMLElement | null>;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const emptyRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const controller = useRef<CombController | null>(null);
  const leavingRef = useRef(leaving);
  const { resolved } = useTheme();
  const drawnTheme = useRef(resolved);

  // One controller per still or moving: Reduce motion turned on or off starts the comb over. A moving one hears the
  // clicks on bare background in clicksFrom, with one listener that goes with the controller.
  useEffect(() => {
    const comb = createComb(hostRef.current!, emptyRef.current!, liveRef.current!, { still, leaving: leavingRef.current });
    controller.current = comb;
    drawnTheme.current = resolved;
    const from = still ? null : (clicksFrom?.current ?? null);
    const onClick = (event: MouseEvent) => {
      if (bareBackground(event.target, window.getSelection())) comb.click(event.clientX, event.clientY);
    };
    from?.addEventListener("click", onClick);
    return () => {
      from?.removeEventListener("click", onClick);
      comb.destroy();
      controller.current = null;
    };
    // The theme is read when the controller starts; a later change only recolors, below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still]);

  useEffect(() => {
    leavingRef.current = leaving;
    controller.current?.setLeaving(leaving);
  }, [leaving]);

  // A theme change recolors the same cells.
  useEffect(() => {
    if (drawnTheme.current === resolved) return;
    drawnTheme.current = resolved;
    controller.current?.recolor();
  }, [resolved]);

  return (
    <div ref={hostRef} className={styles.comb} data-moving={still ? "false" : "true"}>
      <canvas ref={emptyRef} className={styles.layer} aria-hidden="true" />
      <canvas ref={liveRef} className={styles.layer} aria-hidden="true" />
    </div>
  );
}
