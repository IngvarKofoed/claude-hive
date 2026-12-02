// The comb's rules (docs/specs/2026-11-30-empty-home-animation.md): the grid, a generation, seeding, the stall check,
// a click, a resize and the still picture, with every random draw injected.
import { describe, expect, it } from "vitest";
import {
  ACCENT_LOW,
  ACCENT_MAX,
  ACCENT_SPARKS,
  ACCENT_START,
  CLICK_NEAR,
  CLICK_RING,
  HISTORY,
  MAX_AGE,
  RESEED_FRACTION,
  START_FRACTION,
  STILL_MAX,
  cellCentre,
  clickAt,
  accentCount,
  combLayout,
  createGrid,
  liveCount,
  liveHash,
  nearestCell,
  resizeGrid,
  ring,
  seed,
  spark,
  stalled,
  step,
  stillPattern,
  tintBirths,
  type Grid,
  type StepResult,
} from "./combLife";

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

/** Draws from a list, in order. */
function draws(values: number[]): () => number {
  let i = 0;
  return () => {
    if (i >= values.length) throw new Error("ran out of draws");
    return values[i++]!;
  };
}

const neighboursOf = (grid: Grid, i: number) => [...grid.neighbours.subarray(i * 6, i * 6 + 6)];
const at = (grid: Grid, col: number, row: number) => row * grid.cols + col;
const alive = (grid: Grid) => [...grid.ages.keys()].filter((i) => grid.ages[i]! > 0);

/** Three cells that are each other's neighbours: the smallest still life. */
function triangle(grid: Grid, centre: number): number[] {
  const near = neighboursOf(grid, centre);
  const second = near.find((n) => neighboursOf(grid, n).some((m) => near.includes(m)))!;
  const third = neighboursOf(grid, second).find((m) => near.includes(m))!;
  return [centre, second, third];
}

describe("the grid", () => {
  it("gives every cell 6 different neighbours, both ways, on grids of several sizes", () => {
    for (const [cols, rows] of [
      [3, 4],
      [5, 6],
      [8, 8],
      [12, 10],
      [31, 18],
    ] as const) {
      const grid = createGrid(cols, rows);
      for (let i = 0; i < grid.cols * grid.rows; i++) {
        const near = neighboursOf(grid, i);
        expect(new Set(near).size, `${cols}×${rows} cell ${i}`).toBe(6);
        expect(near).not.toContain(i);
        for (const n of near) expect(neighboursOf(grid, n)).toContain(i);
      }
    }
  });

  it("rounds an odd row count up, so the wrap keeps shifted rows shifted", () => {
    expect(createGrid(5, 7).rows).toBe(8);
    expect(createGrid(5, 8).rows).toBe(8);
  });

  it("wraps at all four edges", () => {
    const grid = createGrid(10, 8);
    expect(neighboursOf(grid, at(grid, 0, 2))).toContain(at(grid, 9, 2));
    expect(neighboursOf(grid, at(grid, 9, 2))).toContain(at(grid, 0, 2));
    expect(neighboursOf(grid, at(grid, 4, 0))).toContain(at(grid, 4, 7));
    expect(neighboursOf(grid, at(grid, 4, 7))).toContain(at(grid, 4, 0));
  });

  it("makes neighbours of the cells that touch on screen", () => {
    const layout = combLayout(400, 300, 13);
    const grid = createGrid(layout.cols, layout.rows);
    for (let row = 1; row < grid.rows - 1; row++) {
      for (let col = 1; col < grid.cols - 1; col++) {
        const i = at(grid, col, row);
        const c = cellCentre(layout, i);
        for (const n of neighboursOf(grid, i)) {
          const d = cellCentre(layout, n);
          expect(Math.hypot(d.x - c.x, d.y - c.y)).toBeCloseTo(layout.colStep, 6);
        }
      }
    }
  });
});

describe("a generation", () => {
  it("keeps a live cell with 2, 3 or 4 live neighbours, and drops it with 0, 1, 5 or 6", () => {
    for (let live = 0; live <= 6; live++) {
      const grid = createGrid(10, 10);
      const cell = at(grid, 5, 5);
      grid.ages[cell] = 1;
      for (const n of neighboursOf(grid, cell).slice(0, live)) grid.ages[n] = 1;
      const { deaths } = step(grid);
      const survives = live >= 2 && live <= 4;
      expect(grid.ages[cell]! > 0, `${live} live neighbours`).toBe(survives);
      expect(deaths.includes(cell)).toBe(!survives);
    }
  });

  it("brings an empty cell to life with exactly 4 live neighbours", () => {
    for (let live = 0; live <= 6; live++) {
      const grid = createGrid(10, 10);
      const cell = at(grid, 5, 5);
      for (const n of neighboursOf(grid, cell).slice(0, live)) grid.ages[n] = 1;
      const { births } = step(grid);
      expect(grid.ages[cell], `${live} live neighbours`).toBe(live === 4 ? 1 : 0);
      expect(births.includes(cell)).toBe(live === 4);
    }
  });

  it("ages a live cell one generation at a time, up to 5", () => {
    const grid = createGrid(10, 10);
    const cells = triangle(grid, at(grid, 5, 5));
    for (const c of cells) grid.ages[c] = 1;
    const seen: number[] = [];
    for (let n = 0; n < 7; n++) {
      step(grid);
      seen.push(grid.ages[cells[0]!]!);
    }
    expect(seen).toEqual([2, 3, 4, 5, 5, 5, 5]);
    expect(MAX_AGE).toBe(5);
  });
});

describe("the start", () => {
  it("brings to life exactly the cells whose draw is under 0.38", () => {
    const grid = createGrid(6, 6);
    const values = Array.from({ length: 36 }, (_, i) => (i * 0.37) % 1);
    seed(grid, START_FRACTION, draws(values));
    expect(START_FRACTION).toBe(0.38);
    for (let i = 0; i < 36; i++) expect(grid.ages[i], `cell ${i}`).toBe(values[i]! < 0.38 ? 1 : 0);
  });
});

describe("stalls", () => {
  it("counts an empty grid as stalled at once", () => {
    expect(stalled(createGrid(10, 10))).toBe(true);
  });

  it("counts a still life as stalled after the next generation", () => {
    const grid = createGrid(10, 10);
    for (const c of triangle(grid, at(grid, 4, 4))) grid.ages[c] = 1;
    expect(stalled(grid)).toBe(false);
    step(grid);
    expect(stalled(grid)).toBe(true);
  });

  it("counts a live set seen in the last 12 generations as stalled, and an older one not", () => {
    const grid = createGrid(10, 10);
    grid.ages[at(grid, 3, 3)] = 1;
    const hash = liveHash(grid);
    grid.history = [hash, ...Array.from({ length: HISTORY - 1 }, (_, i) => i)];
    expect(stalled(grid)).toBe(true);
    // A generation pushes another hash, and the oldest falls out.
    grid.history.push(-1);
    grid.history.shift();
    expect(stalled(grid)).toBe(false);
  });

  it("keeps the last 12 generations in the history", () => {
    const grid = createGrid(20, 20);
    seed(grid, START_FRACTION, prng(1));
    for (let n = 0; n < 30; n++) step(grid);
    expect(grid.history.length).toBe(HISTORY);
  });

  it("reseeds about 20% of the empty cells, keeps the live ones, and clears the history", () => {
    const grid = createGrid(60, 60);
    for (let i = 0; i < grid.ages.length; i += 7) grid.ages[i] = 3;
    const before = alive(grid);
    const empty = grid.ages.length - before.length;
    grid.history = [1, 2, 3];
    const births = seed(grid, RESEED_FRACTION, prng(7));
    expect(births.length / empty).toBeGreaterThan(0.17);
    expect(births.length / empty).toBeLessThan(0.23);
    for (const i of before) expect(grid.ages[i]).toBe(3);
    expect(grid.history).toEqual([]);
  });
});

describe("a click", () => {
  it("brings the cell to life, its neighbours under 0.6 and the ring beyond under 0.12, and clears the history", () => {
    const grid = createGrid(12, 12);
    const cell = at(grid, 6, 6);
    const near = [0.1, 0.59, 0.6, 0.9, 0.3, 0.61];
    const far = [0.05, 0.11, 0.12, 0.5, 0.0, 0.2, 0.119, 0.9, 0.13, 0.01, 0.6, 0.12];
    grid.history = [1, 2];
    const beyond = ring(grid, cell);
    expect(beyond).toHaveLength(12);
    clickAt(grid, cell, draws([...near, ...far]));
    expect(grid.ages[cell]).toBe(1);
    neighboursOf(grid, cell).forEach((n, k) => expect(grid.ages[n], `neighbour ${k}`).toBe(near[k]! < CLICK_NEAR ? 1 : 0));
    beyond.forEach((m, k) => expect(grid.ages[m], `ring cell ${k}`).toBe(far[k]! < CLICK_RING ? 1 : 0));
    expect(grid.history).toEqual([]);
  });

  it("keeps the age of a cell that was already alive", () => {
    const grid = createGrid(12, 12);
    const cell = at(grid, 6, 6);
    grid.ages[cell] = 4;
    clickAt(grid, cell, () => 0.99);
    expect(grid.ages[cell]).toBe(4);
  });
});

describe("a resize", () => {
  /** A pattern in the middle of a grid, far from every edge. */
  function middle(grid: Grid, random: () => number) {
    for (let row = 4; row < grid.rows - 4; row++)
      for (let col = 4; col < grid.cols - 4; col++) if (random() < 0.4) grid.ages[at(grid, col, row)] = 2;
  }

  it("keeps the live cells centred, moving rows by an even count", () => {
    const old = createGrid(10, 10);
    middle(old, prng(3));
    const bigger = resizeGrid(old, 14, 14);
    for (let row = 0; row < 10; row++)
      for (let col = 0; col < 10; col++) expect(bigger.ages[at(bigger, col + 2, row + 2)]).toBe(old.ages[at(old, col, row)]);
    expect(liveCount(bigger)).toBe(liveCount(old));

    // Two more rows would be a shift of one row, which would change which cells touch: no shift instead.
    const taller = resizeGrid(old, 10, 12);
    for (let row = 0; row < 10; row++)
      for (let col = 0; col < 10; col++) expect(taller.ages[at(taller, col, row)]).toBe(old.ages[at(old, col, row)]);
  });

  it("keeps the cells' neighbours, so the next generation is the same", () => {
    for (const [cols, rows] of [
      [16, 16],
      [13, 18],
      [20, 14],
    ] as const) {
      const old = createGrid(14, 14);
      middle(old, prng(cols * rows));
      const resizedThenStepped = resizeGrid(old, cols, rows);
      step(resizedThenStepped);
      step(old);
      const steppedThenResized = resizeGrid(old, cols, rows);
      expect(liveCount(steppedThenResized), `${cols}×${rows}`).toBeGreaterThan(0);
      expect(resizedThenStepped.ages, `${cols}×${rows}`).toEqual(steppedThenResized.ages);
    }
  });

  it("drops the cells that no longer fit", () => {
    const old = createGrid(10, 10);
    old.ages[at(old, 0, 0)] = 1;
    old.ages[at(old, 5, 5)] = 1;
    const smaller = resizeGrid(old, 6, 6);
    expect(alive(smaller)).toEqual([at(smaller, 3, 3)]);
  });
});

describe("the still picture", () => {
  it("is the same for the same random", () => {
    const a = stillPattern(30, 20, prng(11));
    const b = stillPattern(30, 20, prng(11));
    expect(a.grid.ages).toEqual(b.grid.ages);
  });

  it("runs no more than 80 generations", () => {
    for (let s = 0; s < 5; s++) expect(stillPattern(40, 30, prng(s)).generations).toBeLessThanOrEqual(STILL_MAX);
    expect(STILL_MAX).toBe(80);
  });

  it("is never empty: a pattern that died is seeded again", () => {
    // The first seeding brings nothing to life, so the pattern is dead at once.
    let n = 0;
    const later = prng(5);
    const { grid, generations } = stillPattern(10, 10, () => (n++ < 100 ? 0.99 : later()));
    expect(generations).toBe(1);
    expect(liveCount(grid)).toBeGreaterThan(0);
  });
});

describe("where a click lands", () => {
  const layout = combLayout(300, 200, 13);

  it("finds the cell under each cell's centre", () => {
    for (let i = 0; i < layout.cols * layout.rows; i += 5) {
      const c = cellCentre(layout, i);
      expect(nearestCell(layout, c.x, c.y)).toBe(i);
    }
  });

  it("picks the closer cell near the edge between two", () => {
    const grid = createGrid(layout.cols, layout.rows);
    const cell = at(grid, 6, 5);
    const c = cellCentre(layout, cell);
    for (const n of neighboursOf(grid, cell)) {
      const d = cellCentre(layout, n);
      const point = (t: number) => [c.x + (d.x - c.x) * t, c.y + (d.y - c.y) * t] as const;
      expect(nearestCell(layout, ...point(0.49))).toBe(cell);
      expect(nearestCell(layout, ...point(0.51))).toBe(n);
    }
  });

  it("centres the grid on the box and covers it with 2 cells to spare", () => {
    const first = cellCentre(layout, 0);
    const last = cellCentre(layout, layout.cols * layout.rows - 1);
    expect(first.x).toBeLessThan(-layout.colStep);
    expect(first.y).toBeLessThan(-layout.rowStep);
    expect(last.x).toBeGreaterThan(300 + layout.colStep);
    expect(last.y).toBeGreaterThan(200 + layout.rowStep);
    expect(layout.rows % 2).toBe(0);
  });
});

describe("orange cells", () => {
  const accented = (grid: Grid) => [...grid.accent.keys()].filter((i) => grid.accent[i]! > 0);
  const invariant = (grid: Grid) => accented(grid).every((i) => grid.ages[i]! > 0);

  /** Makes these cells live and orange. */
  function fill(grid: Grid, cells: number[]) {
    for (const i of cells) {
      grid.ages[i] = 3;
      grid.accent[i] = 1;
    }
  }

  /**
   * A grid of 40 × 40 with one birth at its centre, whose 4 parents (the first 4 neighbours) have `orange` flags set
   * for the first `orangeParents` of them, plus `extra` orange cells elsewhere.
   */
  function birthScene(orangeParents: number, extra: number) {
    const grid = createGrid(40, 40);
    const born = at(grid, 20, 20);
    grid.ages[born] = 1;
    const parents = neighboursOf(grid, born).slice(0, 4);
    parents.forEach((p, k) => {
      grid.ages[p] = 2;
      if (k < orangeParents) grid.accent[p] = 1;
    });
    const far = Array.from({ length: extra }, (_, k) => at(grid, 2 + k, 2));
    fill(grid, far);
    return { grid, born, parents, result: { births: [born], deaths: [] } as StepResult };
  }

  it("starts a new grid with no orange", () => {
    const grid = createGrid(10, 10);
    expect(accentCount(grid)).toBe(0);
    expect(grid.accent.length).toBe(grid.ages.length);
  });

  it("carries flags through a resize and drops those that fall off", () => {
    const grid = createGrid(10, 10);
    const a = at(grid, 5, 4);
    grid.ages[a] = 2;
    grid.accent[a] = 1;
    const bigger = resizeGrid(grid, 20, 20);
    expect(accentCount(bigger)).toBe(1);
    const only = accented(bigger)[0]!;
    expect(bigger.ages[only]).toBe(2);
    expect(only).toBe(at(bigger, 10, 8));
    // Centred again on a small grid, the cell still fits.
    const smaller = resizeGrid(bigger, 3, 4);
    expect(accented(smaller)).toEqual([at(smaller, 1, 0)]);
    expect(smaller.ages[at(smaller, 1, 0)]).toBe(2);
    // A corner cell falls off the smaller grid, and its flag with it.
    const gone = createGrid(10, 10);
    gone.ages[0] = 1;
    gone.accent[0] = 1;
    expect(accentCount(resizeGrid(gone, 3, 4))).toBe(0);
  });

  describe("spark", () => {
    it("turns up to `most` cells of the pool orange, never beyond `upTo`", () => {
      const grid = createGrid(20, 20);
      const pool = [1, 2, 3, 4, 5, 6];
      for (const i of pool) grid.ages[i] = 1;
      const turned = spark(grid, pool, 10, 2, prng(1));
      expect(turned).toHaveLength(2);
      expect(accentCount(grid)).toBe(2);
      expect(turned.every((i) => pool.includes(i))).toBe(true);
      const more = spark(grid, pool, 3, 5, prng(2));
      expect(more).toHaveLength(1);
      expect(accentCount(grid)).toBe(3);
    });

    it("skips cells that are orange and cells that are dead", () => {
      const grid = createGrid(20, 20);
      grid.ages[1] = 1;
      grid.accent[1] = 1;
      grid.ages[2] = 1;
      const turned = spark(grid, [1, 2, 3], 10, 10, prng(3));
      expect(turned).toEqual([2]);
      expect(grid.accent[3]).toBe(0);
    });

    it("makes no draw for an empty pool or a count already at upTo", () => {
      const grid = createGrid(20, 20);
      grid.ages[1] = 1;
      expect(spark(grid, [], 5, 5, draws([]))).toEqual([]);
      grid.accent[1] = 1;
      grid.ages[2] = 1;
      expect(spark(grid, [2], 1, 5, draws([]))).toEqual([]);
    });
  });

  describe("tintBirths", () => {
    it("inherits with the chance of orange parents / 4", () => {
      for (const [random, expected] of [
        [0.999, [false, false, false, false, true]],
        [0.6, [false, false, false, true, true]],
      ] as const) {
        for (let parents = 0; parents <= 4; parents++) {
          const { grid, born, result } = birthScene(parents, 8);
          // The draws: the shuffle (none for one candidate), then the birth's chance. No spark: 8 are orange already.
          tintBirths(grid, result, () => random);
          expect(grid.accent[born] === 1, `${parents} parents at ${random}`).toBe(expected[parents]);
        }
      }
    });

    it("clears the flag of every death, after counting it as a parent", () => {
      const { grid, born, parents } = birthScene(4, 8);
      // One parent died this generation: it's dead now but was orange and still a parent.
      const dead = parents[0]!;
      grid.ages[dead] = 0;
      tintBirths(grid, { births: [born], deaths: [dead] }, () => 0);
      expect(grid.accent[dead]).toBe(0);
      expect(grid.accent[born]).toBe(1);
      expect(invariant(grid)).toBe(true);
    });

    it("stops at the cap", () => {
      const { grid, born, result } = birthScene(4, ACCENT_MAX - 4);
      expect(accentCount(grid)).toBe(ACCENT_MAX);
      tintBirths(grid, result, () => 0);
      expect(accentCount(grid)).toBe(ACCENT_MAX);
      expect(grid.accent[born]).toBe(0);
    });

    it("picks capped candidates in random order", () => {
      const winners = new Set<number>();
      for (let s = 1; s <= 200; s++) {
        const grid = createGrid(40, 40);
        const births = [at(grid, 10, 10), at(grid, 30, 10), at(grid, 10, 30)];
        for (const b of births) {
          grid.ages[b] = 1;
          const near = neighboursOf(grid, b);
          for (const p of near.slice(0, 4)) {
            grid.ages[p] = 2;
            grid.accent[p] = 1;
          }
        }
        // Orange parents are orange cells too: 12 of them; the cap leaves room for one more.
        expect(accentCount(grid)).toBe(12);
        const filler = Array.from({ length: ACCENT_MAX - 1 - 12 }, (_, k) => at(grid, 2 + k, 2));
        fill(grid, filler);
        tintBirths(grid, { births, deaths: [] }, prng(s));
        const won = births.filter((b) => grid.accent[b] === 1);
        expect(won.length).toBeLessThanOrEqual(1);
        for (const b of won) winners.add(births.indexOf(b));
      }
      expect(winners.has(0)).toBe(true);
      expect(winners.has(2)).toBe(true);
    });

    it("sparks only below the low mark, at most 2 a generation", () => {
      const low = createGrid(30, 30);
      const births = Array.from({ length: 6 }, (_, k) => at(low, 3 + 3 * k, 5));
      for (const b of births) low.ages[b] = 1;
      tintBirths(low, { births, deaths: [] }, prng(5));
      expect(accentCount(low)).toBe(ACCENT_SPARKS);
      const high = createGrid(30, 30);
      fill(high, Array.from({ length: ACCENT_LOW }, (_, k) => at(high, 2 + k, 2)));
      for (const b of births) high.ages[b] = 1;
      tintBirths(high, { births, deaths: [] }, draws([]));
      expect(accentCount(high)).toBe(ACCENT_LOW);
    });

    it("makes no draw when nothing is born", () => {
      const grid = createGrid(10, 10);
      tintBirths(grid, { births: [], deaths: [] }, draws([]));
    });
  });

  it("a click wakes only grey cells", () => {
    const grid = createGrid(20, 20);
    fill(grid, [at(grid, 2, 2)]);
    const woken = clickAt(grid, at(grid, 10, 10), () => 0);
    expect(woken.length).toBeGreaterThan(0);
    expect(woken.every((i) => grid.accent[i] === 0)).toBe(true);
  });

  it("a seeding makes exactly 12 orange, and a reseed tops back up counting survivors", () => {
    const grid = createGrid(30, 30);
    const random = prng(7);
    spark(grid, seed(grid, START_FRACTION, random), ACCENT_START, ACCENT_START, random);
    expect(accentCount(grid)).toBe(ACCENT_START);
    // A stall: half the orange cells die, the rest survive; a reseed tops back up to 12.
    const orange = accented(grid);
    for (const i of orange.slice(0, 6)) {
      grid.ages[i] = 0;
      grid.accent[i] = 0;
    }
    expect(accentCount(grid)).toBe(6);
    spark(grid, seed(grid, RESEED_FRACTION, random), ACCENT_START, ACCENT_START, random);
    expect(accentCount(grid)).toBe(ACCENT_START);
    expect(invariant(grid)).toBe(true);
  });

  it("the still picture has orange on live cells, between min(8, live) and 15, the same for the same random", () => {
    // On a small grid, many runs end below 8 orange (seeds 3 and 4 do): the last top-up brings them back to 8.
    for (const [cols, rows, seeds] of [
      [30, 30, 10],
      [8, 8, 40],
    ]) {
      for (let s = 1; s <= seeds!; s++) {
        const { grid } = stillPattern(cols!, rows!, prng(s));
        const n = accentCount(grid);
        expect(n, `${cols} × ${rows}, seed ${s}`).toBeGreaterThanOrEqual(Math.min(ACCENT_LOW, liveCount(grid)));
        expect(n).toBeLessThanOrEqual(ACCENT_MAX);
        expect(invariant(grid)).toBe(true);
        expect([...stillPattern(cols!, rows!, prng(s)).grid.accent]).toEqual([...grid.accent]);
      }
    }
  });

  it("never changes which cells live", () => {
    const a = createGrid(40, 30);
    const b = createGrid(40, 30);
    seed(a, START_FRACTION, prng(11));
    seed(b, START_FRACTION, prng(11));
    spark(b, alive(b), ACCENT_START, ACCENT_START, prng(12));
    const random = prng(13);
    for (let g = 0; g < 60; g++) {
      step(a);
      tintBirths(b, step(b), random);
      expect([...b.ages]).toEqual([...a.ages]);
    }
  });

  it("holds its invariant and keeps a handful over 300 generations of the comb's loop", () => {
    const layout = combLayout(2560, 1440, 13);
    const stats: string[] = [];
    for (const s of [21, 22, 23]) {
      const random = prng(s);
      const grid = createGrid(layout.cols, layout.rows);
      spark(grid, seed(grid, START_FRACTION, random), ACCENT_START, ACCENT_START, random);
      let enough = 0;
      let min = Infinity;
      const generations = 300;
      for (let g = 0; g < generations; g++) {
        tintBirths(grid, step(grid), random);
        if (stalled(grid)) spark(grid, seed(grid, RESEED_FRACTION, random), ACCENT_START, ACCENT_START, random);
        const n = accentCount(grid);
        expect(invariant(grid)).toBe(true);
        expect(n).toBeLessThanOrEqual(ACCENT_MAX);
        if (n >= 5) enough++;
        min = Math.min(min, n);
      }
      stats.push(`seed ${s}: min ${min}, ${enough}/${generations} at 5 or more`);
      expect(enough / generations).toBeGreaterThanOrEqual(0.85);
    }
    console.info(stats.join("\n"));
  });
});
