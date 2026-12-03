// Who this page is to the hive (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md): this Mac's own page,
// or a device that reached the hive over Tailscale. There is no pairing, so the two differ only in what they're shown.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "../api/client";

export type ClientKind = "mac" | "device";

const DeviceContext = createContext<{ kind: ClientKind }>({ kind: "mac" });

/**
 * Reads GET /api/device once. It renders nothing until it knows. A read that fails is taken for the Mac's page: the
 * hive's own errors show where they always did.
 */
export function DeviceProvider({ children }: { children: ReactNode }) {
  const [kind, setKind] = useState<ClientKind | null>(null);
  useEffect(() => {
    let live = true;
    api
      .device()
      .then((who) => live && setKind(who.kind))
      .catch(() => live && setKind("mac"));
    return () => {
      live = false;
    };
  }, []);
  if (!kind) return null;
  return <DeviceContext.Provider value={{ kind }}>{children}</DeviceContext.Provider>;
}

/** The client's kind. Without a provider, a test's page is the Mac's. */
export function useClient(): { kind: ClientKind } {
  return useContext(DeviceContext);
}
