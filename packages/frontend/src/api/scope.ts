// The backend a part of the page belongs to (docs/specs/2026-12-19-several-backends-in-one-page.md, The backend scope).
// Its own module, so `api/events.ts` can hear the scope's backend without importing the scope's components.
import { createContext, useContext } from "react";
import { ownBackend, type Backend } from "./backend";

/** Set by `<BackendScope>`; null outside any scope, which is the page's own backend. */
export const BackendContext = createContext<Backend | null>(null);

/** The enclosing scope's backend, or the page's own outside any scope. */
export function useScopeBackend(): Backend {
  return useContext(BackendContext) ?? ownBackend();
}
