// Which hives the page talks to (docs/specs/2026-12-19-several-backends-in-one-page.md, The list): the page's own
// backend, always first, then the other machines on the same tailnet that Settings → Backend added, kept in this
// browser. Read once at module load, so every scope, stream and cache is built from one list. A change reloads the page
// at Home, so nothing built for one list outlives it.

/** The other machines' Tailscale names, in the order they were added. */
export const BACKENDS_KEY = "hive.backends";
/** The last card's one backend (docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md): moved into the list once. */
export const OLD_BACKEND_KEY = "hive.backend";

export interface Backend {
  /** The machine's first label, which addresses and headings name; null for an unlabelled page (plain HTTP or an IP). */
  label: string | null;
  /** The machine's full Tailscale name; null like the label. */
  name: string | null;
  /** Where the backend answers: the page's own origin, or `https://<name>:<page's port>`. */
  origin: string;
  /** Where its `/api` calls go: `/api` for the page's own. */
  base: string;
  own: boolean;
}

/** What the page's own location says: the parts the list depends on. */
export interface PageLocation {
  protocol: string;
  hostname: string;
  port: string;
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const LABEL = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/** A page lists other backends only over https at a name: never plain http, never an IP address. */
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

/** A machine name's first label, which headings and addresses show. */
export function machineLabel(name: string): string {
  return name.split(".")[0] ?? name;
}

function originOf(page: PageLocation, host: string): string {
  return `${page.protocol}//${host}${page.port ? `:${page.port}` : ""}`;
}

/**
 * Pure: the list for a page and the stored names. The page's own comes first; on a page that can't list others it's
 * the only one, unlabelled. Stored names that `tailnetName` refuses, duplicates and the page's own host are dropped.
 */
export function resolveBackends(page: PageLocation, stored: readonly string[]): Backend[] {
  const can = canPointElsewhere(page);
  const host = page.hostname.toLowerCase();
  const own: Backend = {
    label: can ? machineLabel(host) : null,
    name: can ? host : null,
    origin: originOf(page, page.hostname),
    base: "/api",
    own: true,
  };
  if (!can) return [own];
  const list = [own];
  const seen = new Set([host]);
  for (const value of stored) {
    if (typeof value !== "string") continue;
    const parsed = tailnetName(value, page.hostname);
    if (!("name" in parsed) || seen.has(parsed.name)) continue;
    seen.add(parsed.name);
    const origin = `https://${parsed.name}${page.port ? `:${page.port}` : ""}`;
    list.push({ label: machineLabel(parsed.name), name: parsed.name, origin, base: `${origin}/api`, own: false });
  }
  return list;
}

/**
 * The stored names, moving the last card's `hive.backend` into the list on the first load that finds it with no list.
 * Anything unreadable is an empty list.
 */
export function readStoredNames(): string[] {
  try {
    const raw = localStorage.getItem(BACKENDS_KEY);
    if (raw === null) {
      const old = localStorage.getItem(OLD_BACKEND_KEY);
      if (old === null) return [];
      const names = old.trim() ? [old.trim()] : [];
      localStorage.setItem(BACKENDS_KEY, JSON.stringify(names));
      localStorage.removeItem(OLD_BACKEND_KEY);
      return names;
    }
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((n): n is string => typeof n === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Every backend the page talks to, the page's own first. A test helper (`components/backendFixtures.tsx`) may swap its
 * entries in place; code reads it at render time, never caching an entry at module load.
 */
export const BACKENDS: Backend[] = resolveBackends(window.location, readStoredNames());

/** The page's own backend, always the list's first entry. */
export function ownBackend(): Backend {
  return BACKENDS[0]!;
}

/** The backend a named address's machine names, if the page has it. */
export function backendByLabel(label: string): Backend | undefined {
  const wanted = label.toLowerCase();
  return BACKENDS.find((b) => b.label !== null && b.label === wanted);
}

/** The other machines' names as the list holds them, for Settings → Backend. */
export function otherNames(): string[] {
  return BACKENDS.filter((b) => !b.own && b.name !== null).map((b) => b.name!);
}

/** Store the other machines' names and reload at Home. */
export function saveBackends(names: readonly string[]): void {
  try {
    localStorage.setItem(BACKENDS_KEY, JSON.stringify(names));
    localStorage.removeItem(OLD_BACKEND_KEY);
  } catch {
    // Storage refuses: the reload then shows the list as it was.
  }
  window.location.assign("/");
}
