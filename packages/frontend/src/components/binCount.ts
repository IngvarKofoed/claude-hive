import { useEffect, useRef, useState } from "react";
import { useHiveEvents } from "../api/events";
import { api } from "../api/client";

/** How many cards the bin holds: read once, then followed through `bin.updated` (docs/specs/2026-12-14-bin-for-deleted-cards.md). */
export function useBinCount(): number {
  const [count, setCount] = useState(0);
  // An event is newer than the first read, whichever answers last.
  const heard = useRef(false);
  useEffect(() => {
    let live = true;
    // A page whose test replaces the client wholesale has no bin(): the count then stays 0.
    Promise.resolve()
      .then(() => api.bin())
      .then((list) => {
        if (live && !heard.current && Array.isArray(list)) setCount(list.length);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  useHiveEvents((event) => {
    if (event.type !== "bin.updated") return;
    heard.current = true;
    setCount(event.count);
  });
  return count;
}
