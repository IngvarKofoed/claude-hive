/**
 * The comb's rules (docs/specs/2026-11-30-empty-home-animation.md): a Game of Life on pointy-top hexagonal cells, with
 * no DOM and no timers, so it runs in jsdom and every random draw comes from the caller. Comb.tsx draws it and owns
 * the timers, the 4 s stall included.
 *
 * Cells sit in odd-r offset rows: every odd row is shifted half a cell to the right. The grid wraps at all four edges,
 * and has an even number of rows so the wrap keeps the shifted rows shifted; every cell has 6 neighbours.
 *
 * Orange (docs/specs/2026-12-01-a-few-orange-cells-in-home-s-comb.md) is a flag beside a cell's age. It's set only
 * when a cell is born (inherited from its parents, or by a spark) and cleared when it dies, and it never changes which
 * cells live: step, seed, clickAt, liveHash and stalled don't know it.
 */

/** About this share of the cells come alive at the start. */
export const START_FRACTION = 0.38;
/** After a stall, about this share of the empty cells come alive. */
export const RESEED_FRACTION = 0.2;
/** A live set that matches one of this many earlier generations is a stall. */
export const HISTORY = 12;
/** A click: each of the cell's 6 neighbours comes alive with this chance… */
export const CLICK_NEAR = 0.6;
/** …and each of the 12 cells of the ring beyond with this one. */
export const CLICK_RING = 0.12;
/** The still picture runs at most this many generations off screen. */
export const STILL_MAX = 80;
/** The grid reaches this many cells beyond the comb's box on every side. */
export const MARGIN = 2;
/** A live cell counts its age in generations up to this. */
export const MAX_AGE = 5;
/** A seeding makes this many cells orange. */
export const ACCENT_START = 12;
/** While fewer than this many cells are orange, a generation's sparks top it up. */
export const ACCENT_LOW = 8;
/** No more than this many cells are orange. */
export const ACCENT_MAX = 15;
/** A generation's sparks turn at most this many new cells orange. */
export const ACCENT_SPARKS = 2;

export interface Grid {
  cols: number;
  rows: number;
  /** Per cell: 0 for an empty cell, 1 to MAX_AGE for a live one. */
  ages: Uint8Array;
  /** Per cell: 1 for an orange cell. Invariant: 1 only where `ages > 0`, once `tintBirths` has run after a `step`. */
  accent: Uint8Array;
  /** Per cell, its 6 neighbours: cell i's are at 6i to 6i + 5. */
  neighbours: Int32Array;
  /** The live-set hashes of the last HISTORY generations before this one, oldest first. */
  history: number[];
}

/** Three columns and four rows at least, so the six neighbours are six different cells. */
const MIN_COLS = 3;
const MIN_ROWS = 4;

export function createGrid(cols: number, rows: number): Grid {
  const c = Math.max(MIN_COLS, Math.ceil(cols));
  const r = Math.max(MIN_ROWS, Math.ceil(rows / 2) * 2);
  const neighbours = new Int32Array(c * r * 6);
  for (let row = 0; row < r; row++) {
    // Odd-r: an even row's diagonal neighbours sit at columns c-1 and c, an odd row's at c and c+1.
    const shift = row & 1;
    for (let col = 0; col < c; col++) {
      const at = (row * c + col) * 6;
      const offsets: [number, number][] = [
        [-1, 0],
        [1, 0],
        [shift - 1, -1],
        [shift, -1],
        [shift - 1, 1],
        [shift, 1],
      ];
      offsets.forEach(([dc, dr], k) => {
        const nc = (col + dc + c) % c;
        const nr = (row + dr + r) % r;
        neighbours[at + k] = nr * c + nc;
      });
    }
  }
  return { cols: c, rows: r, ages: new Uint8Array(c * r), accent: new Uint8Array(c * r), neighbours, history: [] };
}

export function liveCount(grid: Grid): number {
  let n = 0;
  for (let i = 0; i < grid.ages.length; i++) if (grid.ages[i]! > 0) n++;
  return n;
}

/** How many cells are orange, over the whole grid. */
export function accentCount(grid: Grid): number {
  let n = 0;
  for (let i = 0; i < grid.accent.length; i++) if (grid.accent[i]! > 0) n++;
  return n;
}

/** The live set as a number: which cells live, never their ages, so a still life whose cells age still repeats. */
export function liveHash(grid: Grid): number {
  let hash = 0x811c9dc5;
  let count = 0;
  for (let i = 0; i < grid.ages.length; i++) {
    if (grid.ages[i]! === 0) continue;
    count++;
    hash = Math.imul(hash ^ i, 0x01000193) >>> 0;
  }
  return count * 0x100000000 + hash;
}

/** Nothing lives, or the live set matches one of the last HISTORY generations: a still life or a short repeat. */
export function stalled(grid: Grid): boolean {
  return liveCount(grid) === 0 || grid.history.includes(liveHash(grid));
}

export interface StepResult {
  births: number[];
  deaths: number[];
}

/**
 * One generation: a live cell stays alive with 2 to 4 live neighbours, an empty one comes alive with exactly 4, and
 * every cell that stays alive gets a generation older, up to MAX_AGE. The generation before goes into the history.
 */
export function step(grid: Grid): StepResult {
  grid.history.push(liveHash(grid));
  if (grid.history.length > HISTORY) grid.history.shift();
  const { ages, neighbours } = grid;
  const next = new Uint8Array(ages.length);
  const births: number[] = [];
  const deaths: number[] = [];
  for (let i = 0; i < ages.length; i++) {
    let live = 0;
    for (let k = i * 6; k < i * 6 + 6; k++) if (ages[neighbours[k]!]! > 0) live++;
    const age = ages[i]!;
    if (age > 0) {
      if (live >= 2 && live <= 4) next[i] = Math.min(MAX_AGE, age + 1);
      else deaths.push(i);
    } else if (live === 4) {
      next[i] = 1;
      births.push(i);
    }
  }
  ages.set(next);
  return { births, deaths };
}

/**
 * Brings each empty cell to life with the chance `fraction`, one draw per empty cell in index order. A changed live
 * set starts a new history.
 */
export function seed(grid: Grid, fraction: number, random: () => number): number[] {
  const births: number[] = [];
  for (let i = 0; i < grid.ages.length; i++) {
    if (grid.ages[i]! > 0) continue;
    if (random() < fraction) {
      grid.ages[i] = 1;
      births.push(i);
    }
  }
  grid.history = [];
  return births;
}

/** Fisher–Yates over `items`, in place, one draw per swap. */
function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

/**
 * Turns up to `most` live, grey cells of `cells` orange, picked at random, until `upTo` cells are orange in the whole
 * grid. Returns the cells it turned. No draw when the pool is empty or the count is already at `upTo`.
 */
export function spark(grid: Grid, cells: number[], upTo: number, most: number, random: () => number): number[] {
  const turned: number[] = [];
  let count = accentCount(grid);
  if (cells.length === 0 || count >= upTo) return turned;
  const pool = cells.slice();
  for (let n = 0; n < pool.length && turned.length < most && count < upTo; n++) {
    const j = n + Math.floor(random() * (pool.length - n));
    [pool[n], pool[j]] = [pool[j]!, pool[n]!];
    const i = pool[n]!;
    if (grid.accent[i]! > 0 || grid.ages[i]! === 0) continue;
    grid.accent[i] = 1;
    turned.push(i);
    count++;
  }
  return turned;
}

/**
 * Run right after `step`: orange follows the pattern. Each birth counts its orange parents, deaths lose their flag,
 * the births with an orange parent turn orange with the chance (orange parents) / 4 in random order until ACCENT_MAX,
 * and sparks top a low count up.
 */
export function tintBirths(grid: Grid, result: StepResult, random: () => number): void {
  const { births, deaths } = result;
  const { accent, neighbours } = grid;
  // `step` left the flags as the generation before had them, when they were set only on live cells: an orange
  // neighbour of a birth is one of its parents, the ones that died just now included, and a cell born now is grey.
  const orangeParents = new Map<number, number>();
  for (const i of births) {
    let orange = 0;
    for (let k = i * 6; k < i * 6 + 6; k++) orange += accent[neighbours[k]!]!;
    if (orange > 0) orangeParents.set(i, orange);
  }
  for (const i of deaths) accent[i] = 0;
  const candidates = shuffle([...orangeParents.keys()], random);
  let count = accentCount(grid);
  for (const i of candidates) {
    if (count >= ACCENT_MAX) break;
    if (random() < orangeParents.get(i)! / 4) {
      accent[i] = 1;
      count++;
    }
  }
  spark(grid, births, ACCENT_LOW, ACCENT_SPARKS, random);
}

/** The cells exactly two steps from `index`: 12 of them, where the grid is big enough not to wrap onto itself. */
export function ring(grid: Grid, index: number): number[] {
  const near = new Set([index, ...grid.neighbours.subarray(index * 6, index * 6 + 6)]);
  const out = new Set<number>();
  for (const n of grid.neighbours.subarray(index * 6, index * 6 + 6)) {
    for (const m of grid.neighbours.subarray(n * 6, n * 6 + 6)) if (!near.has(m)) out.add(m);
  }
  return [...out];
}

/**
 * A click: the cell comes alive, each of its 6 neighbours with the chance CLICK_NEAR and each cell of the ring beyond
 * with CLICK_RING, one draw each, neighbours first. Cells already alive keep their age. It clears the history.
 */
export function clickAt(grid: Grid, index: number, random: () => number): number[] {
  const births: number[] = [];
  const wake = (i: number) => {
    if (grid.ages[i]! === 0) {
      grid.ages[i] = 1;
      births.push(i);
    }
  };
  wake(index);
  for (const n of grid.neighbours.subarray(index * 6, index * 6 + 6)) if (random() < CLICK_NEAR) wake(n);
  for (const m of ring(grid, index)) if (random() < CLICK_RING) wake(m);
  grid.history = [];
  return births;
}

/**
 * The grid at a new size, with the live cells that still fit, centred. Rows move by an even count, so a cell stays on
 * a row of the same kind and keeps its neighbours.
 */
export function resizeGrid(old: Grid, cols: number, rows: number): Grid {
  const grid = createGrid(cols, rows);
  const dc = Math.floor((grid.cols - old.cols) / 2);
  const dr = 2 * Math.floor((grid.rows - old.rows) / 4);
  for (let row = 0; row < old.rows; row++) {
    const nr = row + dr;
    if (nr < 0 || nr >= grid.rows) continue;
    for (let col = 0; col < old.cols; col++) {
      const nc = col + dc;
      if (nc < 0 || nc >= grid.cols) continue;
      grid.ages[nr * grid.cols + nc] = old.ages[row * old.cols + col]!;
      grid.accent[nr * grid.cols + nc] = old.accent[row * old.cols + col]!;
    }
  }
  return grid;
}

/**
 * The still picture for Reduce motion: seeded as at the start, then run off screen until the pattern dies, repeats or
 * has run STILL_MAX generations. One that died is seeded again, so the picture is never empty.
 */
export function stillPattern(cols: number, rows: number, random: () => number): { grid: Grid; generations: number } {
  const grid = createGrid(cols, rows);
  spark(grid, seed(grid, START_FRACTION, random), ACCENT_START, ACCENT_START, random);
  let generations = 0;
  while (generations < STILL_MAX) {
    tintBirths(grid, step(grid), random);
    generations++;
    if (stalled(grid)) break;
  }
  if (liveCount(grid) === 0) spark(grid, seed(grid, START_FRACTION, random), ACCENT_START, ACCENT_START, random);
  // A still life has no births to inherit from: top up over every live cell.
  const live: number[] = [];
  for (let i = 0; i < grid.ages.length; i++) if (grid.ages[i]! > 0) live.push(i);
  spark(grid, live, ACCENT_LOW, ACCENT_LOW, random);
  grid.history = [];
  return { grid, generations };
}

// Geometry. A cell's size is centre to corner, as --comb-cell-size; a pointy-top hex is √3 × size wide, and its rows
// are 1.5 × size apart.

export interface CombLayout {
  cols: number;
  rows: number;
  /** The first cell's centre, in the box's CSS pixels. */
  originX: number;
  originY: number;
  /** Centre to centre along a row, and from one row to the next. */
  colStep: number;
  rowStep: number;
}

/** The grid that covers a box of this size plus MARGIN cells on every side, centred on the box. */
export function combLayout(width: number, height: number, cellSize: number): CombLayout {
  const colStep = Math.sqrt(3) * cellSize;
  const rowStep = 1.5 * cellSize;
  const cols = Math.max(MIN_COLS, Math.ceil(width / colStep) + 2 * MARGIN);
  const rows = Math.max(MIN_ROWS, Math.ceil((Math.ceil(height / rowStep) + 2 * MARGIN) / 2) * 2);
  // Centre the grid's centres on the box: a row reaches half a step further when it's shifted.
  const originX = width / 2 - (colStep * (cols - 0.5)) / 2;
  const originY = height / 2 - (rowStep * (rows - 1)) / 2;
  return { cols, rows, originX, originY, colStep, rowStep };
}

export function cellCentre(layout: CombLayout, index: number): { x: number; y: number } {
  const col = index % layout.cols;
  const row = Math.floor(index / layout.cols);
  return {
    x: layout.originX + layout.colStep * (col + 0.5 * (row & 1)),
    y: layout.originY + layout.rowStep * row,
  };
}

/** The cell whose centre is closest to a point: on a hex grid, the cell the point is in. */
export function nearestCell(layout: CombLayout, x: number, y: number): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < layout.cols * layout.rows; i++) {
    const c = cellCentre(layout, i);
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  return best;
}
