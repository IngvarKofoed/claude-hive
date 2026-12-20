// The hives in the order this browser keeps (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, The
// order). `BACKENDS` stays the connection list, the page's own first; what's drawn follows `useOrderedBackends()`,
// which changes at once on a move in Settings, and on another tab's move through the `storage` event.
import { useSyncExternalStore } from "react";
import { BACKENDS, ORDER_KEY, onOrderSaved, orderBackends, readOrder, type Backend } from "../api/backend";

const listeners = new Set<() => void>();
let offSaved: (() => void) | null = null;

function notify() {
  for (const listener of [...listeners]) listener();
}

function onStorage(event: StorageEvent) {
  if (event.key === ORDER_KEY || event.key === null) notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    offSaved = onOrderSaved(notify);
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      offSaved?.();
      offSaved = null;
      window.removeEventListener("storage", onStorage);
    }
  };
}

function rawOrder(): string {
  try {
    return localStorage.getItem(ORDER_KEY) ?? "";
  } catch {
    return "";
  }
}

let snapshot: { key: string; list: Backend[] } | null = null;

/** `BACKENDS` in the display order, the same array while neither the list nor the order changes. */
export function orderedBackends(): Backend[] {
  const key = `${BACKENDS.map((b) => b.base).join("\n")}\n\n${rawOrder()}`;
  if (snapshot?.key !== key) snapshot = { key, list: orderBackends(BACKENDS, readOrder()) };
  return snapshot.list;
}

/** Every hive the page lists, in the order Settings → Hives put them. */
export function useOrderedBackends(): Backend[] {
  return useSyncExternalStore(subscribe, orderedBackends);
}

/** Tests: forget the cached order, and re-render whoever draws it. */
export function resetOrderForTest() {
  snapshot = null;
  notify();
}
