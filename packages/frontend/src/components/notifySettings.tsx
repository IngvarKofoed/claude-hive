import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SettingsResponse } from "@hive/shared";
import { BACKENDS, type Backend } from "../api/backend";
import { subscribe } from "../api/events";
import { useScopeBackend } from "../api/scope";
import { useEveryBackend } from "./everyBackend";

interface NotifySettings {
  settings: SettingsResponse | null;
  reload: () => Promise<void>;
  set: (settings: SettingsResponse) => void;
}

/** Every backend's notification settings, in list order (docs/specs/2026-12-19-several-backends-in-one-page.md). */
export interface BackendNotifySettings extends NotifySettings {
  backend: Backend;
}

const NONE: NotifySettings = { settings: null, reload: async () => {}, set: () => {} };
const NotifyContext = createContext<BackendNotifySettings[]>([]);

/**
 * The notification settings and status the enclosing scope's backend holds, kept fresh from its event stream. Outside
 * any scope that is the page's own backend, which `phonePush` relies on. Outside a provider: null.
 */
export function useNotifySettings(): NotifySettings {
  const all = useContext(NotifyContext);
  const backend = useScopeBackend();
  return all.find((entry) => entry.backend.base === backend.base) ?? NONE;
}

/** Every backend's settings, for the places that ask all of them: ☰'s warning mark, Settings' parts. */
export function useEveryNotifySettings(): BackendNotifySettings[] {
  return useContext(NotifyContext);
}

interface Stamped {
  settings: SettingsResponse;
  /** When this was read or heard, counted across every backend: the higher one is newer. */
  seq: number;
}

export function NotifySettingsProvider({ children }: { children: ReactNode }) {
  // A load, an event and a `set` are ordered by when they started: an event that lands while a load is in flight is
  // newer than that load's answer.
  const clock = useRef(0);
  const slices = useEveryBackend<Stamped>(
    async (api) => {
      const seq = ++clock.current;
      return { settings: await api.settings(), seq };
    },
    () => false,
  );
  const [heard, setHeard] = useState<Record<string, Stamped>>({});

  useEffect(() => {
    const offs = BACKENDS.map((backend) =>
      subscribe((event) => {
        if (event.type === "settings.updated")
          setHeard((prev) => ({ ...prev, [backend.base]: { settings: event.settings, seq: ++clock.current } }));
      }, backend),
    );
    return () => {
      for (const off of offs) off();
    };
  }, []);

  const setOf = useCallback(
    (base: string) => (next: SettingsResponse) =>
      setHeard((prev) => ({ ...prev, [base]: { settings: next, seq: ++clock.current } })),
    [],
  );

  const value = useMemo<BackendNotifySettings[]>(
    () =>
      slices.map((slice) => {
        const newer = heard[slice.backend.base];
        const settings = newer && (!slice.data || newer.seq > slice.data.seq) ? newer.settings : (slice.data?.settings ?? null);
        return { backend: slice.backend, settings, reload: slice.reload, set: setOf(slice.backend.base) };
      }),
    [slices, heard, setOf],
  );
  return <NotifyContext.Provider value={value}>{children}</NotifyContext.Provider>;
}
