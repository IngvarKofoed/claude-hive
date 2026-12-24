// The header's machine load (docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md): the top hive's CPU and
// memory, polled every 5 s while a tab is visible (in the Mac app, while its window is shown) and while the hive answers.
import { useEffect, useReducer, useRef, useState } from "react";
import type { MachineLoad } from "@hive/shared";
import type { Backend } from "../api/backend";
import { apiFor, HttpError } from "../api/client";
import { desktopBridge } from "./desktop";
import { meterBackend } from "./UsageMeter";
import { useEveryUsage } from "./usage";

export const LOAD_POLL_MS = 5_000;
/** A read older than this, or no success for this long, shows grey. */
export const LOAD_STALE_MS = 15_000;
/**
 * How often a hive whose /api/load answered 404 is asked again: it may be another machine updated from Settings →
 * Hives, which doesn't reload this page.
 */
export const LOAD_UNSUPPORTED_RECHECK_MS = 60_000;

/** A reading with both numbers, the only kind that replaces the last good one. */
export function isFull(reading: MachineLoad | null | undefined): reading is MachineLoad {
  return !!reading && reading.cpuPercent !== null && reading.memPercent !== null;
}

/** The answer replaces the last good reading only when it is full; a sampler that has just started answers nulls. */
export function mergeReading(last: MachineLoad | null, answer: MachineLoad): MachineLoad | null {
  return isFull(answer) ? answer : last;
}

export interface StaleInput {
  unreachable: boolean;
  /** The latest poll failed. */
  failed: boolean;
  /** When a poll last succeeded, in ms; null before the first. */
  lastSuccessAt: number | null;
  /** The latest answer's own error. */
  error: string | null;
  reading: MachineLoad | null;
  now: number;
}

/** Whether the readout turns grey. Before the first answer it never does, unless the hive can't be reached. */
export function isStale(i: StaleInput): boolean {
  if (i.unreachable || i.failed || i.error) return true;
  if (i.lastSuccessAt !== null && i.now - i.lastSuccessAt > LOAD_STALE_MS) return true;
  if (i.reading?.readAt) {
    const at = Date.parse(i.reading.readAt);
    if (!Number.isNaN(at) && i.now - at > LOAD_STALE_MS) return true;
  }
  return false;
}

/** Whether the page is in view: its tab visible and, in the Mac app, its window shown (true without the bridge). */
export function useWindowShown(): boolean {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onChange);
    onChange();
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  useEffect(() => {
    // A Mac app built before onWindowShown runs this page with its old preload: its window counts as shown.
    const bridge = desktopBridge();
    if (typeof bridge?.onWindowShown !== "function") return;
    return bridge.onWindowShown((value) => setShown(value));
  }, []);
  return visible && shown;
}

interface Entry {
  reading: MachineLoad | null;
  error: string | null;
  failed: boolean;
  lastSuccessAt: number | null;
  unsupported: boolean;
}

const fresh = (): Entry => ({ reading: null, error: null, failed: false, lastSuccessAt: null, unsupported: false });

export interface MachineLoadView {
  /** Nothing to show: the top hive has no /api/load. */
  hidden: boolean;
  backend: Backend;
  /** The last full reading of this hive, or null (dashes). */
  reading: MachineLoad | null;
  stale: boolean;
  unreachable: boolean;
  /** The latest answer's error sentence, when the memory read failed. */
  error: string | null;
  now: number;
}

/** The meter's hive's load, polled while the page is in view and the hive isn't unreachable. */
export function useMachineLoad(): MachineLoadView {
  const { backend, reach } = meterBackend(useEveryUsage());
  const inView = useWindowShown();
  const unreachable = reach === "unreachable";
  const entries = useRef(new Map<string, Entry>());
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const entryOf = (base: string): Entry => {
    let entry = entries.current.get(base);
    if (!entry) entries.current.set(base, (entry = fresh()));
    return entry;
  };
  const entry = entryOf(backend.base);
  const active = inView && !unreachable;
  const unsupported = entry.unsupported;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const base = backend.base;
    const poll = () => {
      apiFor(backend)
        .load()
        .then(
          (answer) => {
            if (cancelled) return;
            const e = entryOf(base);
            e.unsupported = false;
            e.reading = mergeReading(e.reading, answer);
            e.error = answer.error;
            e.failed = false;
            e.lastSuccessAt = Date.now();
            bump();
          },
          (err: unknown) => {
            if (cancelled) return;
            const e = entryOf(base);
            if (err instanceof HttpError && err.status === 404) e.unsupported = true;
            else e.failed = true;
            bump();
          },
        );
    };
    // A hive without the route is asked again only now and then; the 404 that marked it already was the first ask.
    if (!unsupported) poll();
    const timer = setInterval(() => {
      poll();
      bump(); // so the clock-based staleness is looked at even while a poll hangs
    }, unsupported ? LOAD_UNSUPPORTED_RECHECK_MS : LOAD_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, unsupported, backend.base]);

  const now = Date.now();
  const stale = isStale({
    unreachable,
    failed: entry.failed,
    lastSuccessAt: entry.lastSuccessAt,
    error: entry.error,
    reading: entry.reading,
    now,
  });
  return { hidden: entry.unsupported, backend, reading: entry.reading, stale, unreachable, error: entry.error, now };
}
