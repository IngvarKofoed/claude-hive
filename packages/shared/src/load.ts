// The whole machine's CPU and memory in use, as `GET /api/load` answers it for the header's readout
// (docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md). Every field is null until its first read.

export interface MachineLoad {
  /** Whole percent of every core's time busy since the last tick. */
  cpuPercent: number | null;
  /** Whole percent of memory the OS can't hand back. */
  memPercent: number | null;
  memTotalBytes: number | null;
  /** ISO time of the latest successful tick. */
  readAt: string | null;
  /** Why the latest memory read failed, as a sentence; null once a read succeeds. */
  error: string | null;
}
