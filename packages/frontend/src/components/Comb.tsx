/**
 * The comb (docs/specs/2026-11-30-empty-home-animation.md): the Game of Life that fills Home's list while nothing
 * waits for you. Two canvases: the empty comb, drawn once per size and theme, and the live cells over it. The rules are
 * in combLife.ts; this file draws them and owns the timers, in one imperative controller that a single effect creates
 * and destroys, so React never re-renders per generation.
 *
 * It draws only while something moves: a frame loop runs while cells are still growing or fading, at most 30 frames
 * a second, and stops between fades. Generations and frames stop while the tab is hidden. Colors, sizes and times are
 * tokens, read with getComputedStyle on the host and read again when the theme changes.
 */
import { useEffect, useRef } from "react";
import {
  MAX_AGE,
  RESEED_FRACTION,
  START_FRACTION,
  cellCentre,
  clickAt,
  combLayout,
  createGrid,
  nearestCell,
  resizeGrid,
  seed,
  stalled,
  step,
  stillPattern,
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
  size: number;
  generation: number;
}

function readTokens(host: HTMLElement): Tokens {
  const css = window.getComputedStyle(host);
  const get = (name: string) => css.getPropertyValue(name).trim();
  const cell = parseColor(get("--color-comb-cell"));
  const fresh = parseColor(get("--color-comb-new"));
  const old = parseColor(get("--color-comb-old"));
  const size = parseFloat(get("--comb-cell-size"));
  return {
    cell: cell ? `rgb(${cell.join(", ")})` : null,
    ramp: fresh && old ? colorRamp(fresh, old) : null,
    size: Number.isFinite(size) ? size : 0,
    generation: parseTime(get("--comb-generation")),
  };
}

/** A pointy-top hexagon with rounded corners, added to the current path. */
function traceCell(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, round: number) {
  const corners: [number, number][] = [];
  for (let k = 0; k < 6; k++) {
    const angle = (Math.PI / 3) * k - Math.PI / 2;
    corners.push([x + radius * Math.cos(angle), y + radius * Math.sin(angle)]);
  }
  const [lx, ly] = corners[5]!;
  const [fx, fy] = corners[0]!;
  ctx.moveTo((lx + fx) / 2, (ly + fy) / 2);
  for (let k = 0; k < 6; k++) {
    const [cx, cy] = corners[k]!;
    const [nx, ny] = corners[(k + 1) % 6]!;
    ctx.arcTo(cx, cy, nx, ny, round);
  }
  ctx.closePath();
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
  /** The cells' ages now, or null for a comb that can't draw. */
  readonly cells: Uint8Array | null;
  /** Generations run since it started. */
  readonly generations: number;
}

const INERT: CombController = {
  destroy() {},
  recolor() {},
  setLeaving() {},
  cells: null,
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
  let ratio = window.devicePixelRatio || 1;
  let layout: CombLayout = combLayout(width, height, tokens.size);
  let grid: Grid = createGrid(layout.cols, layout.rows);
  let generations = 0;

  // Each cell's change on screen: its presence and shade from where they were to where they go, since `start`.
  let fromP = new Float32Array(0);
  let toP = new Float32Array(0);
  let fromShade = new Float32Array(0);
  let toShade = new Float32Array(0);
  let start = new Float64Array(0);
  /** The last moment any cell is still changing. */
  let animateUntil = -Infinity;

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
    start = new Float64Array(n).fill(-Infinity);
    for (let i = 0; i < n; i++) {
      const age = grid.ages[i]!;
      fromP[i] = toP[i] = age > 0 ? 1 : 0;
      fromShade[i] = toShade[i] = ageShade(age);
    }
    animateUntil = -Infinity;
  }

  /** Starts a change for every cell whose age no longer matches what it's heading for, from where it is now. */
  function retarget(t: number) {
    let changed = false;
    for (let i = 0; i < grid.ages.length; i++) {
      const age = grid.ages[i]!;
      const p = age > 0 ? 1 : 0;
      // A dying cell keeps its color while it fades.
      const shade = age > 0 ? ageShade(age) : toShade[i]!;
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
    }
    if (!changed) return;
    animateUntil = t + FADE_SHARE * tokens.generation;
    startFrames();
  }

  function sizeCanvases() {
    for (const canvas of [emptyCanvas, liveCanvas]) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    // A new size resets the contexts.
    emptyCtx!.setTransform(ratio, 0, 0, ratio, 0, 0);
    liveCtx!.setTransform(ratio, 0, 0, ratio, 0, 0);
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

  function drawLive(t: number) {
    const ctx = liveCtx!;
    ctx.clearRect(0, 0, width, height);
    const ramp = tokens.ramp;
    if (!ramp) return;
    const radius = tokens.size * CELL_FILL;
    const round = tokens.size * CELL_ROUND;
    // Cells at full presence are filled together, one path per ramp step; the others one by one.
    const whole: number[][] = Array.from({ length: RAMP_STEPS }, () => []);
    for (let i = 0; i < grid.ages.length; i++) {
      const k = progressOf(i, t);
      const p = presence(fromP[i]!, toP[i]!, k);
      if (p <= 0.001) continue;
      const shadeStep = rampStep(presence(fromShade[i]!, toShade[i]!, k));
      if (p >= 0.999) {
        whole[shadeStep]!.push(i);
        continue;
      }
      const { scale, alpha } = cellLook(p);
      const { x, y } = cellCentre(layout, i);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ramp[shadeStep]!;
      ctx.beginPath();
      traceCell(ctx, x, y, radius * scale, round * scale);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    whole.forEach((cells, shadeStep) => {
      if (cells.length === 0) return;
      ctx.fillStyle = ramp[shadeStep]!;
      ctx.beginPath();
      for (const i of cells) {
        const { x, y } = cellCentre(layout, i);
        traceCell(ctx, x, y, radius, round);
      }
      ctx.fill();
    });
  }

  function startFrames() {
    if (frame !== null || hidden()) return;
    frame = requestAnimationFrame(onFrame);
  }

  function onFrame() {
    frame = null;
    const t = now();
    if (t - lastFrame >= FRAME_MS) {
      drawLive(t);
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
    step(grid);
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
      seed(grid, RESEED_FRACTION, random);
      retarget(now());
      scheduleGeneration();
    }, STALL_MS);
  }

  function onClick(event: MouseEvent) {
    const box = host.getBoundingClientRect();
    clickAt(grid, nearestCell(layout, event.clientX - box.left, event.clientY - box.top), random);
    stallTimer = clearTimer(stallTimer);
    retarget(now());
    scheduleGeneration();
  }

  function onVisibility() {
    if (hidden()) {
      generationTimer = clearTimer(generationTimer);
      stallTimer = clearTimer(stallTimer);
      stopFrames();
      return;
    }
    const t = now();
    drawLive(t);
    lastFrame = t;
    if (t < animateUntil) startFrames();
    if (stalled(grid)) startStall();
    else scheduleGeneration();
  }

  function onSettled() {
    settleTimer = null;
    const nextWidth = host.clientWidth;
    const nextHeight = host.clientHeight;
    const nextRatio = window.devicePixelRatio || 1;
    if (nextWidth === width && nextHeight === height && nextRatio === ratio) return;
    width = nextWidth;
    height = nextHeight;
    ratio = nextRatio;
    layout = combLayout(width, height, tokens.size);
    grid = resizeGrid(grid, layout.cols, layout.rows);
    sizeCanvases();
    settle();
    drawEmpty();
    drawLive(now());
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
    drawLive(now());
  } else {
    // An empty comb whose first cells grow in.
    settle();
    drawEmpty();
    seed(grid, START_FRACTION, random);
    retarget(now());
    scheduleGeneration();
    host.addEventListener("click", onClick);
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
      host.removeEventListener("click", onClick);
      document.removeEventListener("visibilitychange", onVisibility);
    },
    recolor() {
      const next = readTokens(host);
      tokens = { ...tokens, cell: next.cell, ramp: next.ramp };
      drawEmpty();
      drawLive(now());
    },
    setLeaving(next: boolean) {
      leaving = next;
      if (leaving) settleTimer = clearTimer(settleTimer);
    },
    get cells() {
      return grid.ages;
    },
    get generations() {
      return generations;
    },
  };
}

export function Comb({ still, leaving }: { still: boolean; leaving: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const emptyRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const controller = useRef<CombController | null>(null);
  const leavingRef = useRef(leaving);
  const { resolved } = useTheme();
  const drawnTheme = useRef(resolved);

  // One controller per still or moving: Reduce motion turned on or off starts the comb over.
  useEffect(() => {
    const comb = createComb(hostRef.current!, emptyRef.current!, liveRef.current!, { still, leaving: leavingRef.current });
    controller.current = comb;
    drawnTheme.current = resolved;
    return () => {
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
