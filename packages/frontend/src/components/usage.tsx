import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { UsageInfo } from "@hive/shared";
import { ownBackend, type Backend } from "../api/backend";
import { useScopeBackend } from "../api/scope";
import type { Reach } from "./backendReach";
import { useEveryBackend } from "./everyBackend";

/** What a page outside a provider sees: nothing read yet, nothing fetched. */
const QUIET: UsageInfo = { status: "reading", windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit: null, account: null, others: [] };

/** One backend's plan usage. The plan is one account per machine, so each backend reads its own. */
export interface BackendUsage {
  backend: Backend;
  usage: UsageInfo;
  /** Whether the backend answers; an unreachable one keeps its last read in `usage`. */
  reach: Reach;
}

const UsageContext = createContext<BackendUsage[] | null>(null);

/** Every backend's plan usage the hive holds, in list order, kept fresh from each event stream. */
export function useEveryUsage(): BackendUsage[] {
  const all = useContext(UsageContext);
  return useMemo(() => all ?? [{ backend: ownBackend(), usage: QUIET, reach: "ok" as const }], [all]);
}

/**
 * The plan usage of the enclosing scope's backend, the page's own outside any scope. Outside a provider it is the quiet
 * `reading` state.
 */
export function useUsage(): UsageInfo {
  const all = useContext(UsageContext);
  const backend = useScopeBackend();
  return all?.find((entry) => entry.backend.base === backend.base)?.usage ?? QUIET;
}

export function UsageProvider({ children }: { children: ReactNode }) {
  const slices = useEveryBackend<UsageInfo>(
    (api) => api.usage(),
    () => false,
    { apply: (usage, event) => (event.type === "usage.updated" ? event.usage : usage) },
  );
  // The meter keeps what it has when a read fails: the next event or reconnect brings the state.
  const value = useMemo(() => slices.map((slice) => ({ backend: slice.backend, usage: slice.data ?? QUIET, reach: slice.reach })), [slices]);
  return <UsageContext.Provider value={value}>{children}</UsageContext.Provider>;
}
