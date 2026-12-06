import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { UsageInfo } from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents, useStreamOpen } from "../api/events";

/** What a page outside a provider sees: nothing read yet, nothing fetched. */
const QUIET: UsageInfo = { status: "reading", windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit: null, account: null, others: [] };
const UsageContext = createContext<UsageInfo>(QUIET);

/** The plan usage the hive holds, kept fresh from the event stream. Outside a provider it is the quiet `reading` state. */
export function useUsage(): UsageInfo {
  return useContext(UsageContext);
}

export function UsageProvider({ children }: { children: ReactNode }) {
  const [usage, setUsage] = useState<UsageInfo>(QUIET);
  // An event that lands while a load is in flight is newer than that load's answer.
  const counter = useRef(0);

  const load = useCallback(async () => {
    const mine = ++counter.current;
    try {
      const info = await api.usage();
      if (mine === counter.current) setUsage(info);
    } catch {
      // The meter keeps what it has; the next event or reconnect brings the state.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useStreamOpen(() => void load());
  useHiveEvents((event) => {
    if (event.type === "usage.updated") {
      counter.current++;
      setUsage(event.usage);
    }
  });

  return <UsageContext.Provider value={usage}>{children}</UsageContext.Provider>;
}
