/**
 * One set of notification settings, saved on every backend (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md,
 * The shared settings): each backend's SettingsResponse, kept fresh from its stream, the newest shared set among them,
 * and the one save that applies a change to the newest set and PUTs it everywhere.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  REMOVED_LIMIT,
  deviceSwitches,
  newerSet,
  type NotifyKind,
  type NotifyTexts,
  type QuietSettings,
  type SettingsResponse,
  type SharedNotifySettings,
} from "@hive/shared";
import { inConnectionOrder, type Backend } from "../api/backend";
import { apiFor } from "../api/client";
import type { Reach } from "./backendReach";
import { useEveryBackend } from "./everyBackend";

/** One change a Settings control makes. `remove` adds the id to `removed` (the newest 50) and drops its `devices` entry. */
export type NotifyChange =
  | { device: string; enabled: boolean }
  | { device: string; badge: boolean }
  | { device: string; kind: NotifyKind; on: boolean }
  | { quiet: Partial<QuietSettings> }
  | { texts: Partial<NotifyTexts> }
  | { remove: string };

/** One backend's settings, in list order: null until it has answered. */
export interface BackendNotifySettings {
  backend: Backend;
  settings: SettingsResponse | null;
  reload: () => Promise<void>;
  /** Whether the backend can be reached; absent counts as ok. */
  reach?: Reach;
  /** The first read has settled, answered or not; absent counts as loaded. */
  loaded?: boolean;
}

export interface SharedNotify {
  /** The newest shared set among the backends that answered, a tie going to list order; null until one has. */
  shared: SharedNotifySettings | null;
  perBackend: BackendNotifySettings[];
  /**
   * Re-reads GET /api/settings from every reachable backend, applies the change to the newest set, stamps it
   * max(now, newest.savedAt + 1 ms) and PUTs it to every reachable backend. Rejects, with words, when no backend
   * answered the re-read or none took the PUT.
   */
  save: (change: NotifyChange) => Promise<void>;
}

/** The change applied to a set, stamped `savedAt` (ISO). Pure. */
export function applyChange(set: SharedNotifySettings, change: NotifyChange, savedAt: string): SharedNotifySettings {
  if ("remove" in change) {
    const devices = { ...set.devices };
    delete devices[change.remove];
    const removed = [...set.removed.filter((id) => id !== change.remove), change.remove].slice(-REMOVED_LIMIT);
    return { ...set, savedAt, devices, removed };
  }
  if ("quiet" in change) return { ...set, savedAt, quiet: { ...set.quiet, ...change.quiet } };
  if ("texts" in change) return { ...set, savedAt, texts: { ...set.texts, ...change.texts } };
  // Kinds this page doesn't know pass through as stored, so an older page never resets a newer kind's switch.
  const stored = Object.prototype.hasOwnProperty.call(set.devices, change.device) ? set.devices[change.device] : undefined;
  const known = deviceSwitches(set, change.device);
  const current = { ...known, kinds: { ...(stored?.kinds ?? {}), ...known.kinds } };
  const next =
    "kind" in change
      ? { ...current, kinds: { ...current.kinds, [change.kind]: change.on } }
      : "badge" in change
        ? { ...current, badge: change.badge }
        : { ...current, enabled: change.enabled };
  return { ...set, savedAt, devices: { ...set.devices, [change.device]: next } };
}

/** The newest of several sets, a tie going to the earlier one. */
function newestOf<T extends { savedAt: string | null }>(sets: readonly T[]): T | null {
  let best: T | null = null;
  for (const set of sets) if (best === null || newerSet(set, best)) best = set;
  return best;
}

const same = (a: SharedNotifySettings, b: SharedNotifySettings) => JSON.stringify(a) === JSON.stringify(b);

const NotifyContext = createContext<SharedNotify>({ shared: null, perBackend: [], save: async () => {} });

export function useSharedNotifySettings(): SharedNotify {
  return useContext(NotifyContext);
}

interface Stamped {
  settings: SettingsResponse;
  /** Counted across every load, event and PUT answer: the higher is newer. */
  seq: number;
}

export function NotifySettingsProvider({ children }: { children: ReactNode }) {
  const clock = useRef(0);
  const slices = useEveryBackend<Stamped>(
    async (api) => {
      const seq = ++clock.current;
      return { settings: await api.settings(), seq };
    },
    () => false,
    {
      apply: (data, event) =>
        event.type === "settings.updated" ? { settings: event.settings, seq: ++clock.current } : data,
    },
  );
  // A PUT's answer, ordered against loads and events by `seq`.
  const [answers, setAnswers] = useState<Record<string, Stamped>>({});

  const perBackend = useMemo<BackendNotifySettings[]>(
    () =>
      slices.map((slice) => {
        const answer = answers[slice.backend.base];
        const settings =
          answer && (!slice.data || answer.seq > slice.data.seq) ? answer.settings : (slice.data?.settings ?? null);
        return { backend: slice.backend, settings, reload: slice.reload, reach: slice.reach, loaded: slice.loaded };
      }),
    [slices, answers],
  );
  const perRef = useRef(perBackend);
  perRef.current = perBackend;

  const reachable = (list: BackendNotifySettings[]) => list.filter((entry) => entry.reach !== "unreachable");

  const shared = useMemo(
    // A tie between equally new sets goes to the connection order, not the display order
    // (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, The order).
    () =>
      newestOf(
        inConnectionOrder(perBackend).flatMap((entry) => (entry.settings ? [entry.settings.shared] : [])),
      ),
    [perBackend],
  );

  const keep = useCallback((backend: Backend, settings: SettingsResponse) => {
    setAnswers((prev) => ({ ...prev, [backend.base]: { settings, seq: ++clock.current } }));
  }, []);

  const putEverywhere = useCallback(
    async (targets: BackendNotifySettings[], set: SharedNotifySettings): Promise<number> => {
      const results = await Promise.allSettled(targets.map((t) => apiFor(t.backend).putSettings(set)));
      let took = 0;
      results.forEach((result, i) => {
        if (result.status === "fulfilled") {
          took++;
          keep(targets[i]!.backend, result.value);
        }
      });
      return took;
    },
    [keep],
  );

  const save = useCallback(
    async (change: NotifyChange) => {
      const targets = reachable(perRef.current);
      const reads = await Promise.allSettled(targets.map((t) => apiFor(t.backend).settings()));
      const sets: SharedNotifySettings[] = [];
      reads.forEach((result, i) => {
        if (result.status !== "fulfilled") return;
        keep(targets[i]!.backend, result.value);
        sets.push(result.value.shared);
      });
      const newest = newestOf(sets);
      if (!newest) throw new Error("No hive answered, so nothing was saved. Try again.");
      const floor = newest.savedAt === null ? 0 : Date.parse(newest.savedAt) + 1;
      const savedAt = new Date(Math.max(Date.now(), Number.isNaN(floor) ? 0 : floor)).toISOString();
      const took = await putEverywhere(targets, applyChange(newest, change, savedAt));
      if (took === 0) throw new Error("No hive took the change. Try again.");
    },
    [keep, putEverywhere],
  );

  // A backend holding another set than the newest gets the newest, once each. Two never-saved sets that differ are
  // stamped first, so the page's choice is one set everywhere.
  const putOnce = useRef(new Set<string>());
  useEffect(() => {
    const live = reachable(perBackend);
    if (live.some((entry) => entry.loaded === false)) return;
    const answered = live.filter((entry) => entry.settings);
    if (answered.length < 2) return;
    const newest = newestOf(answered.map((entry) => entry.settings!.shared));
    if (!newest) return;
    const differing = answered.filter((entry) => !same(entry.settings!.shared, newest));
    if (differing.length === 0) return;
    const restamp = newest.savedAt === null;
    const targets = (restamp ? answered : differing).filter((entry) => {
      const key = `${entry.backend.base}|${restamp ? "restamp|" : ""}${JSON.stringify(newest)}`;
      if (putOnce.current.has(key)) return false;
      putOnce.current.add(key);
      return true;
    });
    if (targets.length === 0) return;
    void putEverywhere(targets, restamp ? { ...newest, savedAt: new Date().toISOString() } : newest);
  }, [perBackend, putEverywhere]);

  const value = useMemo<SharedNotify>(() => ({ shared, perBackend, save }), [shared, perBackend, save]);
  return <NotifyContext.Provider value={value}>{children}</NotifyContext.Provider>;
}
