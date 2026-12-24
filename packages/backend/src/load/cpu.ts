// The whole machine's CPU busy, from two snapshots of `os.cpus()`' times. `os.cpus()` reports no iowait: its idle is
// idle as htop's bar shows it.

export interface CpuTotals {
  busy: number;
  idle: number;
}

interface CpuTimes {
  times: { user: number; nice: number; sys: number; idle: number; irq: number };
}

/** user + nice + sys + irq as busy, and idle, summed over every core. */
export function cpuTotals(cpus: readonly CpuTimes[]): CpuTotals {
  let busy = 0;
  let idle = 0;
  for (const { times } of cpus) {
    busy += times.user + times.nice + times.sys + times.irq;
    idle += times.idle;
  }
  return { busy, idle };
}

/** Whole percent busy between two snapshots; null when no time passed between them. */
export function cpuPercent(prev: CpuTotals, next: CpuTotals): number | null {
  const busy = next.busy - prev.busy;
  const total = busy + (next.idle - prev.idle);
  if (total <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((100 * busy) / total)));
}
