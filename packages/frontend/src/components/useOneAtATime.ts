import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A card's read that loads once, then again when `load()` is called, one fetch at a time: a call while one is under way
 * is folded into a single fetch that follows it, so a burst of events never piles up requests. The value resets when
 * `id` changes. Shared by the Tokens and History pages.
 */
export function useOneAtATime<T>(id: string | undefined, fetcher: (id: string) => Promise<T>, failure: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const again = useRef(false);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;

  const load = useCallback(() => {
    if (!id) return;
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    fetchRef
      .current(id)
      .then(
        (value) => {
          setData(value);
          setError(null);
        },
        (err: unknown) => setError(err instanceof Error ? err.message : failure),
      )
      .finally(() => {
        busy.current = false;
        if (again.current) {
          again.current = false;
          load();
        }
      });
  }, [id, failure]);

  useEffect(() => {
    setData(null);
    setError(null);
    load();
  }, [load]);

  return { data, error, load };
}
