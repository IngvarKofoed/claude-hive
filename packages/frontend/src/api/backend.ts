// Which hive the page talks to (docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md, The base): the
// page's own backend, or another machine on the same tailnet, kept in this browser. Read once at module load, so every
// URL the page builds starts from one base. A change reloads the page at Home, so no cache, stream or card id ever
// mixes two backends.

export const BACKEND_KEY = "hive.backend";

export type Backend = { kind: "own" } | { kind: "other"; name: string; origin: string };

/** What the page's own location says: the three parts the choice depends on. */
export interface PageLocation {
  protocol: string;
  hostname: string;
  port: string;
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const LABEL = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/** A page can be let in by another backend only over https at a name: never plain http, never an IP address. */
export function canPointElsewhere(page: Pick<PageLocation, "protocol" | "hostname">): boolean {
  if (page.protocol !== "https:") return false;
  const host = page.hostname;
  return !IPV4.test(host) && !host.startsWith("[") && !host.includes(":");
}

/** The page's host without its first label: the tailnet's own suffix, empty for a host with no dot. */
function suffixOf(pageHost: string): string {
  return pageHost.toLowerCase().split(".").slice(1).join(".");
}

/**
 * What Settings' Tailscale name field takes: `studio`, `studio.<suffix>` or a pasted URL of one. It returns the full
 * name on the page's own tailnet, or why not.
 */
export function tailnetName(input: string, pageHost: string): { name: string } | { reason: string } {
  const suffix = suffixOf(pageHost);
  const reason = {
    reason: suffix
      ? `Give a machine on this tailnet: studio, or studio.${suffix}.`
      : "Give a machine on this tailnet: studio.",
  };
  let host = input.trim().toLowerCase();
  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  host = host.split(/[/?#]/)[0] ?? "";
  host = host.replace(/^[^@]*@/, "").replace(/:\d*$/, "").replace(/\.$/, "");
  if (!host) return reason;
  const labels = host.split(".");
  if (labels.length === 1) {
    if (!suffix || !LABEL.test(host)) return reason;
    return { name: `${host}.${suffix}` };
  }
  const [first, ...rest] = labels;
  if (!suffix || rest.join(".") !== suffix || !first || !LABEL.test(first)) return reason;
  return { name: host };
}

/** Pure: the backend for a page and what's stored. Own whenever the page can't be let in elsewhere or the value is no use. */
export function resolveBackend(page: PageLocation, stored: string | null): Backend {
  if (!canPointElsewhere(page) || !stored) return { kind: "own" };
  const parsed = tailnetName(stored, page.hostname);
  if (!("name" in parsed) || parsed.name === page.hostname.toLowerCase()) return { kind: "own" };
  return { kind: "other", name: parsed.name, origin: `https://${parsed.name}${page.port ? `:${page.port}` : ""}` };
}

/** A machine name's first label, which the header shows beside the version. */
export function machineLabel(name: string): string {
  return name.split(".")[0] ?? name;
}

function readStored(): string | null {
  try {
    return localStorage.getItem(BACKEND_KEY);
  } catch {
    return null;
  }
}

export const BACKEND: Backend = resolveBackend(window.location, readStored());

/** Where every `/api` call goes. */
export const API_BASE: string = BACKEND.kind === "other" ? `${BACKEND.origin}/api` : "/api";

/** Store the backend's name, or remove it with null, and reload at Home. */
export function switchBackend(name: string | null): void {
  try {
    if (name === null) localStorage.removeItem(BACKEND_KEY);
    else localStorage.setItem(BACKEND_KEY, name);
  } catch {
    // Storage refuses: the reload then shows the backend as it was.
  }
  window.location.assign("/");
}
