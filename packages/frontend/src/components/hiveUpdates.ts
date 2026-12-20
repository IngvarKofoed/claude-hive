// Which hives are updating (docs/specs/2026-12-20-update-a-hive-from-settings.md, Updating): a module store like
// backendReach.ts, keyed by the backend's base, holding `{ since, startedAt }`. The press's 202 (`markUpdating`) or a
// `hive.updating` event from any backend's stream (`<HiveUpdatesStartup />`) sets it. While set, it reads that
// backend's `GET /api/health` every 2 s with a 2 s abort, and clears once the hive answers with a `startedAt` other than
// the one it holds, or after UPDATE_WAIT_MS. The page's own hive coming back reloads the page.
import { useEffect, useSyncExternalStore } from "react";
import { BACKENDS, ownBackend, type Backend } from "../api/backend";
import { apiFor } from "../api/client";
import { subscribe as subscribeEvents } from "../api/events";

/** How long the page waits for an updating hive before it counts as can't be reached. */
export const UPDATE_WAIT_MS = 5 * 60_000;
const POLL_MS = 2000;
const ABORT_MS = 2000;

export interface Updating {
  since: number;
  startedAt: string;
}

interface Entry extends Updating {
  backend: Backend;
  poll: ReturnType<typeof setInterval>;
  giveUp: ReturnType<typeof setTimeout>;
  inFlight: boolean;
}

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let reload: () => void = () => location.reload();
let snapshot: { key: string; list: { backend: Backend; updating: Updating }[] } | null = null;

function notify() {
  for (const listener of [...listeners]) listener();
}

function clear(entry: Entry) {
  clearInterval(entry.poll);
  clearTimeout(entry.giveUp);
  if (entries.get(entry.backend.base) === entry) entries.delete(entry.backend.base);
  notify();
}

function readHealth(entry: Entry) {
  if (entry.inFlight) return;
  entry.inFlight = true;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ABORT_MS);
  apiFor(entry.backend)
    .health(abort.signal)
    .then((health) => {
      if (entries.get(entry.backend.base) !== entry || !health.startedAt || health.startedAt === entry.startedAt) return;
      clear(entry);
      if (entry.backend.base === ownBackend().base) reload();
    })
    .catch(() => {
      // No answer: the hive is still down, so it stays updating.
    })
    .finally(() => {
      clearTimeout(timer);
      entry.inFlight = false;
    });
}

/** Mark a hive updating: it exits and starts again, and its health will answer another `startedAt`. */
export function markUpdating(backend: Backend, startedAt: string) {
  const held = entries.get(backend.base);
  if (held) {
    if (held.startedAt === startedAt) return;
    clearInterval(held.poll);
    clearTimeout(held.giveUp);
  }
  const entry: Entry = {
    backend,
    startedAt,
    since: Date.now(),
    poll: setInterval(() => readHealth(entry), POLL_MS),
    giveUp: setTimeout(() => clear(entry), UPDATE_WAIT_MS),
    inFlight: false,
  };
  entries.set(backend.base, entry);
  notify();
}

function sub(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function entryOf(backend: Backend): Updating | null {
  const e = entries.get(backend.base);
  return e ? { since: e.since, startedAt: e.startedAt } : null;
}

const held = new Map<string, Updating>();
function stable(backend: Backend): Updating | null {
  const now = entryOf(backend);
  const before = held.get(backend.base);
  if (!now) {
    held.delete(backend.base);
    return null;
  }
  if (before && before.since === now.since && before.startedAt === now.startedAt) return before;
  held.set(backend.base, now);
  return now;
}

/** Whether a hive is updating, and since when. */
export function useUpdating(backend: Backend): Updating | null {
  return useSyncExternalStore(sub, () => stable(backend));
}

/** Whether a hive is updating. */
export function useHiveUpdating(backend: Backend): boolean {
  return useUpdating(backend) !== null;
}

function everyNow() {
  const list = BACKENDS.flatMap((backend) => {
    const updating = stable(backend);
    return updating ? [{ backend, updating }] : [];
  });
  const key = list.map((e) => `${e.backend.base} ${e.updating.startedAt} ${e.updating.since}`).join("\n");
  if (snapshot?.key !== key) snapshot = { key, list };
  return snapshot.list;
}

/** The hives that are updating, in list order. */
export function useEveryUpdating(): { backend: Backend; updating: Updating }[] {
  return useSyncExternalStore(sub, everyNow);
}

/** Take `hive.updating` from every listed hive's stream for the page's life. Safe to repeat. */
export function startHiveUpdates(): () => void {
  const offs = BACKENDS.map((backend) =>
    subscribeEvents((event) => {
      if (event.type === "hive.updating") markUpdating(backend, event.startedAt);
    }, backend),
  );
  return () => {
    for (const off of offs) off();
  };
}

/** Mounted once in main.tsx. */
export function HiveUpdatesStartup(): null {
  useEffect(() => startHiveUpdates(), []);
  return null;
}

/** Tests: replace what the page's own coming back runs. */
export function setReloadForTest(fn: (() => void) | null) {
  reload = fn ?? (() => location.reload());
}

/** Tests: forget every mark and timer. */
export function resetHiveUpdatesForTest() {
  for (const e of entries.values()) {
    clearInterval(e.poll);
    clearTimeout(e.giveUp);
  }
  entries.clear();
  held.clear();
  snapshot = null;
  notify();
}
