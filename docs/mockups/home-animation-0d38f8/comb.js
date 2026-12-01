// The comb, as the app runs it today: packages/frontend/src/components/combLife.ts (the rules) and Comb.tsx (the
// drawing and the timers), ported to plain script for the mockup. The rules, speed, cell size, fades, stall reseed and
// still picture are unchanged. What's new is only where it sits (the whole window) and its colors (app.css, "New").
// Nothing here is part of the app.
(function () {
  "use strict";

  // combLife.ts
  const START_FRACTION = 0.38;
  const RESEED_FRACTION = 0.2;
  const HISTORY = 12;
  const CLICK_NEAR = 0.6;
  const CLICK_RING = 0.12;
  const STILL_MAX = 80;
  const MARGIN = 2;
  const MAX_AGE = 5;
  const MIN_COLS = 3;
  const MIN_ROWS = 4;

  function createGrid(cols, rows) {
    const c = Math.max(MIN_COLS, Math.ceil(cols));
    const r = Math.max(MIN_ROWS, Math.ceil(rows / 2) * 2);
    const neighbours = new Int32Array(c * r * 6);
    for (let row = 0; row < r; row++) {
      const shift = row & 1;
      for (let col = 0; col < c; col++) {
        const at = (row * c + col) * 6;
        const offsets = [[-1, 0], [1, 0], [shift - 1, -1], [shift, -1], [shift - 1, 1], [shift, 1]];
        offsets.forEach(([dc, dr], k) => {
          neighbours[at + k] = ((row + dr + r) % r) * c + ((col + dc + c) % c);
        });
      }
    }
    return { cols: c, rows: r, ages: new Uint8Array(c * r), neighbours, history: [] };
  }

  function liveCount(grid) {
    let n = 0;
    for (let i = 0; i < grid.ages.length; i++) if (grid.ages[i] > 0) n++;
    return n;
  }

  function liveHash(grid) {
    let hash = 0x811c9dc5;
    let count = 0;
    for (let i = 0; i < grid.ages.length; i++) {
      if (grid.ages[i] === 0) continue;
      count++;
      hash = Math.imul(hash ^ i, 0x01000193) >>> 0;
    }
    return count * 0x100000000 + hash;
  }

  function stalled(grid) {
    return liveCount(grid) === 0 || grid.history.includes(liveHash(grid));
  }

  function step(grid) {
    grid.history.push(liveHash(grid));
    if (grid.history.length > HISTORY) grid.history.shift();
    const { ages, neighbours } = grid;
    const next = new Uint8Array(ages.length);
    for (let i = 0; i < ages.length; i++) {
      let live = 0;
      for (let k = i * 6; k < i * 6 + 6; k++) if (ages[neighbours[k]] > 0) live++;
      const age = ages[i];
      if (age > 0) {
        if (live >= 2 && live <= 4) next[i] = Math.min(MAX_AGE, age + 1);
      } else if (live === 4) {
        next[i] = 1;
      }
    }
    ages.set(next);
  }

  function seed(grid, fraction, random) {
    for (let i = 0; i < grid.ages.length; i++) {
      if (grid.ages[i] > 0) continue;
      if (random() < fraction) grid.ages[i] = 1;
    }
    grid.history = [];
  }

  function ring(grid, index) {
    const near = new Set([index, ...grid.neighbours.subarray(index * 6, index * 6 + 6)]);
    const out = new Set();
    for (const n of grid.neighbours.subarray(index * 6, index * 6 + 6)) {
      for (const m of grid.neighbours.subarray(n * 6, n * 6 + 6)) if (!near.has(m)) out.add(m);
    }
    return [...out];
  }

  function clickAt(grid, index, random) {
    const wake = (i) => {
      if (grid.ages[i] === 0) grid.ages[i] = 1;
    };
    wake(index);
    for (const n of grid.neighbours.subarray(index * 6, index * 6 + 6)) if (random() < CLICK_NEAR) wake(n);
    for (const m of ring(grid, index)) if (random() < CLICK_RING) wake(m);
    grid.history = [];
  }

  function resizeGrid(old, cols, rows) {
    const grid = createGrid(cols, rows);
    const dc = Math.floor((grid.cols - old.cols) / 2);
    const dr = 2 * Math.floor((grid.rows - old.rows) / 4);
    for (let row = 0; row < old.rows; row++) {
      const nr = row + dr;
      if (nr < 0 || nr >= grid.rows) continue;
      for (let col = 0; col < old.cols; col++) {
        const nc = col + dc;
        if (nc < 0 || nc >= grid.cols) continue;
        grid.ages[nr * grid.cols + nc] = old.ages[row * old.cols + col];
      }
    }
    return grid;
  }

  function stillPattern(cols, rows, random) {
    const grid = createGrid(cols, rows);
    seed(grid, START_FRACTION, random);
    let generations = 0;
    while (generations < STILL_MAX) {
      step(grid);
      generations++;
      if (stalled(grid)) break;
    }
    if (liveCount(grid) === 0) seed(grid, START_FRACTION, random);
    grid.history = [];
    return grid;
  }

  function combLayout(width, height, cellSize) {
    const colStep = Math.sqrt(3) * cellSize;
    const rowStep = 1.5 * cellSize;
    const cols = Math.max(MIN_COLS, Math.ceil(width / colStep) + 2 * MARGIN);
    const rows = Math.max(MIN_ROWS, Math.ceil((Math.ceil(height / rowStep) + 2 * MARGIN) / 2) * 2);
    const originX = width / 2 - (colStep * (cols - 0.5)) / 2;
    const originY = height / 2 - (rowStep * (rows - 1)) / 2;
    return { cols, rows, originX, originY, colStep, rowStep };
  }

  function cellCentre(layout, index) {
    const col = index % layout.cols;
    const row = Math.floor(index / layout.cols);
    return {
      x: layout.originX + layout.colStep * (col + 0.5 * (row & 1)),
      y: layout.originY + layout.rowStep * row,
    };
  }

  function nearestCell(layout, x, y) {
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

  // Comb.tsx
  const FADE_SHARE = 0.7;
  const CELL_FILL = 0.8;
  const CELL_ROUND = 0.18;
  const START_SCALE = 0.4;
  const RAMP_STEPS = 16;
  const FRAME_MS = 33;
  const SETTLE_MS = 120;
  const STALL_MS = 4000;

  const smoothstep = (x) => {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
  };
  const fadeProgress = (elapsed, generation) => {
    const fade = FADE_SHARE * generation;
    if (fade <= 0) return 1;
    return Math.min(1, Math.max(0, elapsed / fade));
  };
  const presence = (from, to, progress) => from + (to - from) * smoothstep(progress);
  const cellLook = (p) => ({ scale: START_SCALE + (1 - START_SCALE) * p, alpha: p });
  const ageShade = (age) => (age <= 1 ? 0 : Math.min(1, (age - 1) / (MAX_AGE - 1)));
  const rampStep = (shade) => Math.round(Math.min(1, Math.max(0, shade)) * (RAMP_STEPS - 1));

  function parseColor(value) {
    const v = value.trim();
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
    if (short) return [1, 2, 3].map((k) => parseInt(short[k] + short[k], 16));
    const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v);
    if (long) return [1, 2, 3].map((k) => parseInt(long[k], 16));
    const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(v);
    if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    return null;
  }

  function colorRamp(from, to) {
    return Array.from({ length: RAMP_STEPS }, (_, k) => {
      const t = k / (RAMP_STEPS - 1);
      const [r, g, b] = from.map((c, i) => Math.round(c + (to[i] - c) * t));
      return `rgb(${r}, ${g}, ${b})`;
    });
  }

  function parseTime(value) {
    const v = value.trim();
    const n = parseFloat(v);
    if (!Number.isFinite(n)) return 0;
    return /ms$/i.test(v) ? n : /s$/i.test(v) ? n * 1000 : n;
  }

  function readTokens(host) {
    const css = window.getComputedStyle(host);
    const get = (name) => css.getPropertyValue(name).trim();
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

  function traceCell(ctx, x, y, radius, round) {
    const corners = [];
    for (let k = 0; k < 6; k++) {
      const angle = (Math.PI / 3) * k - Math.PI / 2;
      corners.push([x + radius * Math.cos(angle), y + radius * Math.sin(angle)]);
    }
    const [lx, ly] = corners[5];
    const [fx, fy] = corners[0];
    ctx.moveTo((lx + fx) / 2, (ly + fy) / 2);
    for (let k = 0; k < 6; k++) {
      const [cx, cy] = corners[k];
      const [nx, ny] = corners[(k + 1) % 6];
      ctx.arcTo(cx, cy, nx, ny, round);
    }
    ctx.closePath();
  }

  /** Starts a comb in `host` on its two canvases. `click(x, y)` takes window coordinates. */
  function createComb(host, emptyCanvas, liveCanvas, options) {
    const emptyCtx = emptyCanvas.getContext("2d");
    const liveCtx = liveCanvas.getContext("2d");
    const random = Math.random;
    const still = options.still;
    let leaving = false;
    let tokens = readTokens(host);

    let width = host.clientWidth;
    let height = host.clientHeight;
    let ratio = window.devicePixelRatio || 1;
    let layout = combLayout(width, height, tokens.size);
    let grid = createGrid(layout.cols, layout.rows);

    let fromP = new Float32Array(0);
    let toP = new Float32Array(0);
    let fromShade = new Float32Array(0);
    let toShade = new Float32Array(0);
    let start = new Float64Array(0);
    let animateUntil = -Infinity;

    let generationTimer = null;
    let stallTimer = null;
    let settleTimer = null;
    let frame = null;
    let lastFrame = -Infinity;

    const now = () => performance.now();
    const hidden = () => document.visibilityState === "hidden";
    const progressOf = (i, t) => fadeProgress(t - start[i], tokens.generation);

    function settle() {
      const n = grid.ages.length;
      fromP = new Float32Array(n);
      toP = new Float32Array(n);
      fromShade = new Float32Array(n);
      toShade = new Float32Array(n);
      start = new Float64Array(n).fill(-Infinity);
      for (let i = 0; i < n; i++) {
        const age = grid.ages[i];
        fromP[i] = toP[i] = age > 0 ? 1 : 0;
        fromShade[i] = toShade[i] = ageShade(age);
      }
      animateUntil = -Infinity;
    }

    function retarget(t) {
      let changed = false;
      for (let i = 0; i < grid.ages.length; i++) {
        const age = grid.ages[i];
        const p = age > 0 ? 1 : 0;
        const shade = age > 0 ? ageShade(age) : toShade[i];
        if (p === toP[i] && shade === toShade[i]) continue;
        const k = progressOf(i, t);
        const nowP = presence(fromP[i], toP[i], k);
        const nowShade = presence(fromShade[i], toShade[i], k);
        fromP[i] = nowP;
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
      emptyCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
      liveCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    function drawEmpty() {
      emptyCtx.clearRect(0, 0, width, height);
      if (!tokens.cell) return;
      const radius = tokens.size * CELL_FILL;
      const round = tokens.size * CELL_ROUND;
      emptyCtx.fillStyle = tokens.cell;
      emptyCtx.beginPath();
      for (let i = 0; i < grid.ages.length; i++) {
        const { x, y } = cellCentre(layout, i);
        traceCell(emptyCtx, x, y, radius, round);
      }
      emptyCtx.fill();
    }

    function drawLive(t) {
      const ctx = liveCtx;
      ctx.clearRect(0, 0, width, height);
      const ramp = tokens.ramp;
      if (!ramp) return;
      const radius = tokens.size * CELL_FILL;
      const round = tokens.size * CELL_ROUND;
      const whole = Array.from({ length: RAMP_STEPS }, () => []);
      for (let i = 0; i < grid.ages.length; i++) {
        const k = progressOf(i, t);
        const p = presence(fromP[i], toP[i], k);
        if (p <= 0.001) continue;
        const shadeStep = rampStep(presence(fromShade[i], toShade[i], k));
        if (p >= 0.999) {
          whole[shadeStep].push(i);
          continue;
        }
        const { scale, alpha } = cellLook(p);
        const { x, y } = cellCentre(layout, i);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = ramp[shadeStep];
        ctx.beginPath();
        traceCell(ctx, x, y, radius * scale, round * scale);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      whole.forEach((cells, shadeStep) => {
        if (cells.length === 0) return;
        ctx.fillStyle = ramp[shadeStep];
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

    function clearTimer(timer) {
      if (timer !== null) clearTimeout(timer);
      return null;
    }

    function scheduleGeneration() {
      generationTimer = clearTimer(generationTimer);
      if (tokens.generation <= 0 || hidden()) return;
      generationTimer = setTimeout(onGeneration, tokens.generation);
    }

    function onGeneration() {
      generationTimer = null;
      step(grid);
      retarget(now());
      if (stalled(grid)) startStall();
      else scheduleGeneration();
    }

    function startStall() {
      if (stallTimer !== null || hidden()) return;
      stallTimer = setTimeout(() => {
        stallTimer = null;
        seed(grid, RESEED_FRACTION, random);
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
      grid = stillPattern(layout.cols, layout.rows, random);
      settle();
      drawEmpty();
      drawLive(now());
    } else {
      settle();
      drawEmpty();
      seed(grid, START_FRACTION, random);
      retarget(now());
      scheduleGeneration();
      document.addEventListener("visibilitychange", onVisibility);
    }
    observer.observe(host);

    return {
      still,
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
        tokens = { ...tokens, cell: next.cell, ramp: next.ramp };
        drawEmpty();
        drawLive(now());
      },
      setLeaving(next) {
        leaving = next;
        if (leaving) settleTimer = clearTimer(settleTimer);
      },
      /** A click on bare background, in window coordinates: a small cluster comes alive. */
      click(clientX, clientY) {
        if (still || leaving) return;
        const box = host.getBoundingClientRect();
        clickAt(grid, nearestCell(layout, clientX - box.left, clientY - box.top), random);
        stallTimer = clearTimer(stallTimer);
        retarget(now());
        scheduleGeneration();
      },
    };
  }

  window.HiveComb = { createComb, parseTime };
})();
