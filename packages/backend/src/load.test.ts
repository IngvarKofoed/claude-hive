// docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md, Backend: the memory parsers, the CPU maths, the
// lazy sampler's lifetime and GET /api/load.
import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import {
  cpuPercent, cpuTotals, LOAD_FIRST_TICK_MS, LOAD_IDLE_STOP_MS, LOAD_TICK_MS, LoadSampler, parseMeminfo, parseVmStat,
  readMemory,
} from "./load";
import type { MemoryReading } from "./load/memory";
import { Notifier, Presence } from "./notifications";
import { FakeProbe, FakeRunner, FakeUsageSource } from "./testing";
import { UsageService } from "./usage";

const MEMINFO = `MemTotal:       32768000 kB
MemFree:         1024000 kB
MemAvailable:    8192000 kB
Buffers:          512000 kB
Cached:          6000000 kB
SwapCached:            0 kB
`;

const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               12000.
Pages active:                            400000.
Pages inactive:                          388000.
Pages speculative:                         5000.
Pages throttled:                              0.
Pages wired down:                        150000.
Pages purgeable:                           2000.
"Translation faults":                 123456789.
`;

describe("memory parsers", () => {
  it("reads MemTotal and MemAvailable from Linux's /proc/meminfo, in bytes", () => {
    expect(parseMeminfo(MEMINFO)).toEqual({ totalBytes: 32768000 * 1024, availableBytes: 8192000 * 1024 });
  });

  it("reads the page size, free and inactive pages from macOS's vm_stat", () => {
    expect(parseVmStat(VM_STAT)).toEqual({ pageSize: 16384, freePages: 12000, inactivePages: 388000 });
  });

  it("throws a sentence when a field is missing", () => {
    expect(() => parseMeminfo("MemTotal: 100 kB\n")).toThrow("/proc/meminfo has no MemAvailable.");
    expect(() => parseVmStat("Pages free: 1.\n")).toThrow("vm_stat gave no page size.");
    expect(() => parseVmStat("Mach (page size of 4096 bytes)\nPages free: 1.\n")).toThrow("vm_stat gave no Pages inactive.");
  });

  it("counts available memory on Linux from MemAvailable", async () => {
    const mem = await readMemory("linux", { readFile: async () => MEMINFO, vmStat: async () => "", totalmem: () => 0 });
    expect(mem).toEqual({ totalBytes: 32768000 * 1024, usedPercent: 75 });
  });

  it("counts free + inactive pages as available on macOS, with the total from os.totalmem()", async () => {
    const total = 16 * 1024 ** 3; // 1048576 pages of 16 KiB
    const mem = await readMemory("macos", { readFile: async () => "", vmStat: async () => VM_STAT, totalmem: () => total });
    // (12000 + 388000) / 1048576 ≈ 38.1% available → 62% in use; os.freemem()'s 12000 pages alone would say 99%.
    expect(mem).toEqual({ totalBytes: total, usedPercent: 62 });
  });
});

describe("CPU maths", () => {
  const core = (user: number, nice: number, sys: number, idle: number, irq: number) => ({ times: { user, nice, sys, idle, irq } });

  it("sums user + nice + sys + irq as busy, and idle, over every core", () => {
    expect(cpuTotals([core(10, 1, 5, 100, 2), core(20, 0, 5, 50, 0)])).toEqual({ busy: 43, idle: 150 });
  });

  it("rounds the busy share between two snapshots, and is null with no elapsed time", () => {
    expect(cpuPercent({ busy: 100, idle: 100 }, { busy: 142, idle: 158 })).toBe(42);
    expect(cpuPercent({ busy: 0, idle: 0 }, { busy: 2, idle: 1 })).toBe(67);
    expect(cpuPercent({ busy: 5, idle: 5 }, { busy: 5, idle: 5 })).toBeNull();
  });
});

describe("LoadSampler", () => {
  let busy: number;
  let idle: number;
  let memory: () => Promise<MemoryReading>;
  let reads: number;

  const make = () =>
    new LoadSampler({
      cpus: () => [{ times: { user: busy, nice: 0, sys: 0, idle, irq: 0 } }],
      readMemory: () => {
        reads++;
        return memory();
      },
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (t) => clearTimeout(t),
    });
  /** Moves the fake clock and the CPU counters together, at `share` busy. */
  const advance = async (ms: number, share = 0.5) => {
    busy += ms * share;
    idle += ms * (1 - share);
    await vi.advanceTimersByTimeAsync(ms);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T10:00:00.000Z"));
    busy = 1000;
    idle = 1000;
    reads = 0;
    memory = async () => ({ totalBytes: 32e9, usedPercent: 71 });
  });
  afterEach(() => vi.useRealTimers());

  it("starts on the first sample() with no CPU yet, and has it 250 ms later", async () => {
    const sampler = make();
    expect(sampler.sample()).toEqual({ cpuPercent: null, memPercent: null, memTotalBytes: null, readAt: null, error: null });
    expect(sampler.isRunning).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(sampler.sample()).toMatchObject({ cpuPercent: null, memPercent: 71, memTotalBytes: 32e9 });
    await advance(LOAD_FIRST_TICK_MS, 0.42);
    expect(sampler.sample()).toMatchObject({ cpuPercent: 42, memPercent: 71, readAt: "2026-12-23T10:00:00.250Z" });
    sampler.stop();
  });

  it("ticks every 2 s after the first quarter second", async () => {
    const sampler = make();
    sampler.sample();
    await advance(LOAD_FIRST_TICK_MS);
    expect(reads).toBe(2);
    await advance(LOAD_TICK_MS, 0.9);
    expect(reads).toBe(3);
    expect(sampler.sample().cpuPercent).toBe(90);
    await advance(LOAD_TICK_MS, 0.1);
    expect(reads).toBe(4);
    expect(sampler.sample().cpuPercent).toBe(10);
    sampler.stop();
  });

  it("stops 30 s after the last sample() and drops its sample, so a restart never answers old numbers", async () => {
    const sampler = make();
    sampler.sample();
    await advance(LOAD_FIRST_TICK_MS);
    await advance(20_000);
    sampler.sample(); // pushes the stop out again
    await advance(20_000);
    expect(sampler.isRunning).toBe(true);
    await advance(LOAD_IDLE_STOP_MS - 20_000);
    expect(sampler.isRunning).toBe(false);
    const readsWhenStopped = reads;
    await advance(10_000);
    expect(reads).toBe(readsWhenStopped);
    expect(sampler.sample()).toEqual({ cpuPercent: null, memPercent: null, memTotalBytes: null, readAt: null, error: null });
    expect(sampler.starts).toBe(2);
    sampler.stop();
  });

  it("keeps the last memory numbers on a failed read and says why, and the next good read clears it", async () => {
    const sampler = make();
    sampler.sample();
    await advance(LOAD_FIRST_TICK_MS);
    const good = sampler.sample();
    memory = async () => {
      throw new Error("vm_stat timed out.");
    };
    await advance(LOAD_TICK_MS);
    expect(sampler.sample()).toMatchObject({ memPercent: 71, memTotalBytes: 32e9, readAt: good.readAt, error: "vm_stat timed out." });
    memory = async () => ({ totalBytes: 32e9, usedPercent: 73 });
    await advance(LOAD_TICK_MS);
    expect(sampler.sample()).toMatchObject({ memPercent: 73, error: null, readAt: "2026-12-23T10:00:04.250Z" });
    sampler.stop();
  });

  it("serves two callers from one run", async () => {
    const sampler = make();
    sampler.sample();
    sampler.sample();
    await advance(LOAD_FIRST_TICK_MS);
    expect(sampler.sample()).toEqual(sampler.sample());
    expect(sampler.starts).toBe(1);
    sampler.stop();
  });
});

describe("GET /api/load", () => {
  let dir: string;
  let db: HiveDb;
  let notifier: Notifier;
  let server: Server;
  let port: number;
  let load: LoadSampler;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "hive-load-"));
    db = new HiveDb(join(dir, "hive.db"));
    const hub = new EventHub();
    const runner = new FakeRunner();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    const chats = new ProjectChats({ db, hub, runner, role });
    const usage = new UsageService({ source: new FakeUsageSource(), hub });
    const hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats });
    const presence = new Presence();
    notifier = new Notifier({ hive, db, hub, presence, log: () => {} });
    load = new LoadSampler({ readMemory: async () => ({ totalBytes: 8e9, usedPercent: 50 }) });
    const options = { chats, usage, notifier, presence, load };
    const probe = createApp(hive, hub, { ports: [0], ...options }).listen(0, "127.0.0.1");
    await new Promise((r) => probe.once("listening", r));
    port = (probe.address() as AddressInfo).port;
    probe.close();
    server = createApp(hive, hub, { ports: [port], ...options }).listen(port, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
  });
  afterEach(() => {
    load.stop();
    notifier.close();
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const get = (origin?: string) =>
    new Promise<{ status: number; body: any }>((resolve, reject) => {
      const req = httpRequest(
        { host: "127.0.0.1", port, method: "GET", path: "/api/load", headers: { host: `127.0.0.1:${port}`, ...(origin ? { origin } : {}) } },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : null }));
        },
      );
      req.on("error", reject);
      req.end();
    });

  it("answers the MachineLoad shape at once, from one sampler for repeated calls", async () => {
    const first = await get();
    expect(first.status).toBe(200);
    expect(Object.keys(first.body).sort()).toEqual(["cpuPercent", "error", "memPercent", "memTotalBytes", "readAt"]);
    await new Promise((r) => setTimeout(r, LOAD_FIRST_TICK_MS + 100));
    const second = await get();
    expect(second.body).toMatchObject({ memPercent: 50, memTotalBytes: 8e9, error: null });
    expect(typeof second.body.cpuPercent).toBe("number");
    expect(load.starts).toBe(1);
  });

  it("is behind the guard: another site's page is refused", async () => {
    expect((await get("https://evil.example")).status).toBe(403);
    expect(load.starts).toBe(0);
  });
});
