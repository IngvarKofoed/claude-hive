// The header's machine load (docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md, Backend): a sampler
// that starts on the first GET /api/load and stops 30 s after the last, so nothing runs while no page asks. One per
// backend, shared by every request.
import { cpus as osCpus } from "node:os";
import type { MachineLoad } from "@hive/shared";
import { hostOs } from "../machine";
import { cpuPercent, cpuTotals, type CpuTotals } from "./cpu";
import { readMemory, type MemoryReading } from "./memory";

export { cpuPercent, cpuTotals } from "./cpu";
export { parseMeminfo, parseVmStat, readMemory, usedPercent } from "./memory";

/** The second CPU reading after a start, so cpuPercent is null only this long. */
export const LOAD_FIRST_TICK_MS = 250;
export const LOAD_TICK_MS = 2000;
/** How long the sampler runs after the last sample(). */
export const LOAD_IDLE_STOP_MS = 30_000;

type Timer = ReturnType<typeof setTimeout>;

export interface LoadSamplerDeps {
  cpus: () => Parameters<typeof cpuTotals>[0];
  readMemory: () => Promise<MemoryReading>;
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => Timer;
  clearTimeout: (t: Timer) => void;
}

const empty = (): MachineLoad => ({ cpuPercent: null, memPercent: null, memTotalBytes: null, readAt: null, error: null });

function unref(t: Timer): Timer {
  (t as { unref?: () => void }).unref?.();
  return t;
}

export class LoadSampler {
  private readonly deps: LoadSamplerDeps;
  private running = false;
  /** Bumped on every stop, so a memory read that ends after it is dropped. */
  private generation = 0;
  private tickTimer: Timer | null = null;
  private stopTimer: Timer | null = null;
  private prevCpu: CpuTotals | null = null;
  private reading = false;
  private latest: MachineLoad = empty();
  /** How many times the sampler started: for tests. */
  starts = 0;

  constructor(deps: Partial<LoadSamplerDeps> = {}) {
    const os = hostOs();
    this.deps = {
      cpus: osCpus,
      readMemory: () => readMemory(os),
      now: Date.now,
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (t) => clearTimeout(t),
      ...deps,
    };
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** The latest sample, at once; starts the sampler if it isn't running and keeps it running 30 s more. */
  sample(): MachineLoad {
    if (!this.running) this.start();
    if (this.stopTimer) this.deps.clearTimeout(this.stopTimer);
    this.stopTimer = unref(this.deps.setTimeout(() => this.stop(), LOAD_IDLE_STOP_MS));
    return { ...this.latest };
  }

  /** Stops the timers and drops the sample, so a later start never answers old numbers. */
  stop(): void {
    if (this.tickTimer) this.deps.clearTimeout(this.tickTimer);
    if (this.stopTimer) this.deps.clearTimeout(this.stopTimer);
    this.tickTimer = this.stopTimer = null;
    this.running = false;
    this.generation++;
    this.reading = false;
    this.prevCpu = null;
    this.latest = empty();
  }

  private start(): void {
    this.running = true;
    this.starts++;
    this.prevCpu = cpuTotals(this.deps.cpus());
    this.readMem();
    this.schedule(LOAD_FIRST_TICK_MS);
  }

  private schedule(ms: number): void {
    this.tickTimer = unref(this.deps.setTimeout(() => this.tick(), ms));
  }

  private tick(): void {
    if (!this.running) return;
    const next = cpuTotals(this.deps.cpus());
    if (this.prevCpu) {
      const percent = cpuPercent(this.prevCpu, next);
      if (percent !== null) this.latest = { ...this.latest, cpuPercent: percent };
    }
    this.prevCpu = next;
    this.readMem();
    this.schedule(LOAD_TICK_MS);
  }

  private readMem(): void {
    if (this.reading) return;
    this.reading = true;
    const generation = this.generation;
    this.deps.readMemory().then(
      (mem) => {
        if (generation !== this.generation) return;
        this.reading = false;
        this.latest = {
          ...this.latest,
          memPercent: mem.usedPercent,
          memTotalBytes: mem.totalBytes,
          readAt: new Date(this.deps.now()).toISOString(),
          error: null,
        };
      },
      (error: unknown) => {
        if (generation !== this.generation) return;
        this.reading = false;
        const message = error instanceof Error ? error.message : String(error);
        this.latest = { ...this.latest, error: message || "Couldn't read the memory." };
      },
    );
  }
}
