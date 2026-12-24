// The whole machine's memory in use (docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md): what the OS
// can't hand back. Never `os.freemem()`, which on macOS leaves out the inactive pages and reads near 100% all the time.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { totalmem } from "node:os";
import type { HostOs } from "@hive/shared";

export interface MemoryReading {
  totalBytes: number;
  usedPercent: number;
}

/** `MemTotal` and `MemAvailable` from Linux's `/proc/meminfo`, in bytes. */
export function parseMeminfo(text: string): { totalBytes: number; availableBytes: number } {
  const kb = (name: string): number => {
    const m = new RegExp(`^${name}:\\s+(\\d+)\\s*kB`, "m").exec(text);
    if (!m) throw new Error(`/proc/meminfo has no ${name}.`);
    return Number(m[1]) * 1024;
  };
  return { totalBytes: kb("MemTotal"), availableBytes: kb("MemAvailable") };
}

/** The page size from `vm_stat`'s first line, and its `Pages free` and `Pages inactive` counts. */
export function parseVmStat(text: string): { pageSize: number; freePages: number; inactivePages: number } {
  const size = /page size of (\d+) bytes/.exec(text);
  if (!size) throw new Error("vm_stat gave no page size.");
  const pages = (name: string): number => {
    const m = new RegExp(`^${name}:\\s+(\\d+)\\.?\\s*$`, "m").exec(text);
    if (!m) throw new Error(`vm_stat gave no ${name}.`);
    return Number(m[1]);
  };
  return { pageSize: Number(size[1]), freePages: pages("Pages free"), inactivePages: pages("Pages inactive") };
}

/** Whole percent of `total` not available, clamped to 0–100. */
export function usedPercent(totalBytes: number, availableBytes: number): number {
  if (totalBytes <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round(100 * (1 - availableBytes / totalBytes))));
}

export interface MemoryDeps {
  readFile: (path: string) => Promise<string>;
  vmStat: () => Promise<string>;
  totalmem: () => number;
}

export const VM_STAT_TIMEOUT_MS = 2000;

function runVmStat(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("/usr/bin/vm_stat", [], { timeout: VM_STAT_TIMEOUT_MS }, (error, stdout) => {
      if (error) {
        const e = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string | null };
        reject(new Error(e.killed || e.signal === "SIGTERM" ? "vm_stat timed out." : `vm_stat failed: ${e.message}`));
      } else resolve(stdout);
    });
  });
}

const realDeps: MemoryDeps = {
  readFile: (path) => readFile(path, "utf8"),
  vmStat: runVmStat,
  totalmem,
};

/** The memory in use on this OS: `/proc/meminfo` on Linux, `vm_stat` and `os.totalmem()` on macOS. */
export async function readMemory(os: HostOs, deps: MemoryDeps = realDeps): Promise<MemoryReading> {
  if (os === "linux") {
    const { totalBytes, availableBytes } = parseMeminfo(await deps.readFile("/proc/meminfo"));
    return { totalBytes, usedPercent: usedPercent(totalBytes, availableBytes) };
  }
  const { pageSize, freePages, inactivePages } = parseVmStat(await deps.vmStat());
  const totalBytes = deps.totalmem();
  return { totalBytes, usedPercent: usedPercent(totalBytes, (freePages + inactivePages) * pageSize) };
}
