// Who this page is to the hive (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md): this Mac's own page,
// or a device that reached the hive over Tailscale. There is no pairing, so the two differ only in what they're shown.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { canPointElsewhere, type PageLocation } from "../api/backend";
import { api } from "../api/client";
import { useScopeBackend } from "../api/scope";

export type ClientKind = "mac" | "device";

const DeviceContext = createContext<{ kind: ClientKind }>({ kind: "mac" });

/**
 * On a page at a Tailscale name the kind is `device` from the first render, and GET /api/device isn't read: the page
 * may be a saved copy opened while its own backend is down (docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md).
 * Elsewhere it reads the page's own backend's GET /api/device once and renders nothing until it knows; a read that
 * fails is taken for the Mac's page, so the hive's own errors show where they always did. `page` is a test seam.
 */
export function DeviceProvider({
  children,
  page = window.location,
}: {
  children: ReactNode;
  page?: Pick<PageLocation, "protocol" | "hostname">;
}) {
  const named = canPointElsewhere(page);
  const [kind, setKind] = useState<ClientKind | null>(named ? "device" : null);
  useEffect(() => {
    if (named) return;
    let live = true;
    api
      .device()
      .then((who) => live && setKind(who.kind))
      .catch(() => live && setKind("mac"));
    return () => {
      live = false;
    };
  }, [named]);
  if (!kind) return null;
  return <DeviceContext.Provider value={{ kind }}>{children}</DeviceContext.Provider>;
}

const DEVICE = { kind: "device" as const };

/**
 * The client's kind. Without a provider, a test's page is the Mac's. Inside another backend's scope it's a device,
 * since that backend always counts the page as one (docs/specs/2026-12-19-several-backends-in-one-page.md).
 */
export function useClient(): { kind: ClientKind } {
  const own = useContext(DeviceContext);
  return useScopeBackend().own ? own : DEVICE;
}
