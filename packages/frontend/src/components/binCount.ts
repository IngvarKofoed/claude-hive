import { useEveryBackend } from "./everyBackend";

/**
 * How many cards the bin holds, added up over every backend: each read once, then followed through its own
 * `bin.updated` (docs/specs/2026-12-14-bin-for-deleted-cards.md, docs/specs/2026-12-19-several-backends-in-one-page.md).
 */
export function useBinCount(): number {
  const slices = useEveryBackend<number>(
    // A page whose test replaces the client wholesale has no bin(): the count then stays 0.
    async (api) => {
      const list = await Promise.resolve().then(() => api.bin());
      return Array.isArray(list) ? list.length : 0;
    },
    () => false,
    { apply: (count, event) => (event.type === "bin.updated" ? event.count : count) },
  );
  return slices.reduce((n, slice) => n + (slice.data ?? 0), 0);
}
