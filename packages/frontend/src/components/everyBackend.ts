// The one merge hook every page-wide list is built on (docs/specs/2026-12-19-several-backends-in-one-page.md, Merging):
// a slice per backend, in the display order Settings → Hives keeps
// (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, The order), so no page reads a slice by its index:
// the page's own is `sliceOf(slices, ownBackend())`. Loads and streams follow the connection list. Each slice loads at mount, again when its backend's stream opens, and again on
// its own backend's matching events, the newest load winning. A slice keeps its last data while its backend can't be
// reached, so a merged list shows its rows as they were, greyed by their scope.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HiveEvent } from "@hive/shared";
import { BACKENDS, type Backend } from "../api/backend";
import { apiFor, type Api } from "../api/client";
import { onStreamOpen, subscribe } from "../api/events";
import { useOrderedBackends } from "./backendOrder";
import { useEveryReach, type Reach } from "./backendReach";

export interface BackendSlice<T> {
  backend: Backend;
  /** The newest load's data, or what an event applied to it; null until the backend first answers. */
  data: T | null;
  /** The newest load has settled at least once, answered or not. */
  loaded: boolean;
  /**
   * The slice has nothing more to wait for: its first load has settled, answered or not, or its backend has read as
   * unreachable at least once. Once true it stays true, so a reach that flips back to ok while a load runs doesn't
   * blank the page again (docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md). A load that never answers
   * doesn't hold a page back past the reach check.
   */
  settled: boolean;
  /** The newest load's failure, in words; null once one succeeds. */
  error: string | null;
  reach: Reach;
  /** Load this backend's slice again. Settles once the newest load has, even when a later one supersedes it; never rejects. */
  reload: () => Promise<void>;
}

export interface EveryBackendOptions<T> {
  /** Change a slice's data from an event without a load, as a project's recolor does. Runs before `refetchOn`. */
  apply?: (data: T, event: HiveEvent, backend: Backend) => T;
  /** Read nothing while false (a page that isn't shown, say); it loads once it turns true. */
  enabled?: boolean;
}

interface SliceState<T> {
  data: T | null;
  loaded: boolean;
  error: string | null;
}

const EMPTY = { data: null, loaded: false, error: null };

/**
 * `load` reads one backend's data through its API; `refetchOn` says which of its events load it again. Both may change
 * between renders: the newest are used.
 */
export function useEveryBackend<T>(
  load: (api: Api, backend: Backend) => Promise<T>,
  refetchOn: (event: HiveEvent, backend: Backend) => boolean,
  options: EveryBackendOptions<T> = {},
): BackendSlice<T>[] {
  // The list is the page's for its whole life; a test that swaps it mounts afresh.
  const [backends] = useState<Backend[]>(() => BACKENDS.slice());
  const [states, setStates] = useState<SliceState<T>[]>(() => backends.map(() => EMPTY));
  const loadRef = useRef(load);
  loadRef.current = load;
  const refetchRef = useRef(refetchOn);
  refetchRef.current = refetchOn;
  const applyRef = useRef(options.apply);
  applyRef.current = options.apply;
  const enabled = options.enabled ?? true;
  const counters = useRef(backends.map(() => 0));
  const latest = useRef<Promise<void>[]>(backends.map(() => Promise.resolve()));

  const setSlice = useCallback((index: number, update: (prev: SliceState<T>) => SliceState<T>) => {
    setStates((prev) => {
      const next = update(prev[index]!);
      if (next === prev[index]) return prev;
      const copy = prev.slice();
      copy[index] = next;
      return copy;
    });
  }, []);

  const loadOne = useCallback(
    (index: number): Promise<void> => {
      const backend = backends[index]!;
      const mine = (counters.current[index] = (counters.current[index] ?? 0) + 1);
      const run = (async (): Promise<void> => {
        try {
          const data = await loadRef.current(apiFor(backend), backend);
          if (mine !== counters.current[index]) return latest.current[index];
          setSlice(index, () => ({ data, loaded: true, error: null }));
        } catch (err) {
          if (mine !== counters.current[index]) return latest.current[index];
          const error = err instanceof Error ? err.message : "Could not load.";
          setSlice(index, (prev) => ({ ...prev, loaded: true, error }));
        }
      })();
      latest.current[index] = run;
      return run;
    },
    [backends, setSlice],
  );

  useEffect(() => {
    if (!enabled) return;
    const offs: (() => void)[] = [];
    backends.forEach((backend, index) => {
      void loadOne(index);
      offs.push(onStreamOpen(() => void loadOne(index), backend));
      offs.push(
        subscribe((event) => {
          const apply = applyRef.current;
          if (apply) {
            setSlice(index, (prev) => {
              if (prev.data === null) return prev;
              const data = apply(prev.data, event, backend);
              return data === prev.data ? prev : { ...prev, data };
            });
          }
          if (refetchRef.current(event, backend)) void loadOne(index);
        }, backend),
      );
    });
    return () => {
      for (const off of offs) off();
    };
  }, [backends, enabled, loadOne, setSlice]);

  const reach = useEveryReach();
  const ordered = useOrderedBackends();
  const reloads = useMemo(() => backends.map((_, index) => () => loadOne(index)), [backends, loadOne]);

  // Sticky: a slice that has read unreachable once stays settled. Only ever turned on, so writing it in render is safe.
  const sawDown = useRef(backends.map(() => false));
  return useMemo(() => {
    const slices = backends.map((backend, index) => {
      const state = states[index]!;
      const now = reach.find((r) => r.backend.base === backend.base)?.reach.reach ?? "ok";
      if (now === "unreachable") sawDown.current[index] = true;
      return {
        backend,
        ...state,
        settled: state.loaded || sawDown.current[index]!,
        reach: now,
        reload: reloads[index]!,
      };
    });
    const shown = ordered.flatMap((b) => slices.filter((s) => s.backend.base === b.base));
    // A backend the order doesn't know (a test's swapped list) keeps its connection place at the end.
    return shown.length === slices.length ? shown : [...shown, ...slices.filter((s) => !shown.includes(s))];
  }, [backends, states, reach, reloads, ordered]);
}

/** The slice of the backend that owns a thing, found by the backend's base. */
export function sliceOf<T>(slices: readonly BackendSlice<T>[], backend: Backend): BackendSlice<T> | undefined {
  return slices.find((s) => s.backend.base === backend.base);
}
