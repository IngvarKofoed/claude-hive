import { join } from "node:path";

/** What the installer writes into the bundle as `config.json`. */
export interface AppConfig {
  url: string;
  /** The hive root's SHA-256 fingerprint, or null when the installer couldn't read it. */
  fingerprint: string | null;
  /** The hive's root as base64 DER, kept by the installer only when it's the fingerprint's; null without one. */
  root: string | null;
  /** A Try build: it never sets the login item. */
  try: boolean;
}

export function parseConfig(text: string): AppConfig {
  const raw = JSON.parse(text) as Partial<AppConfig>;
  if (typeof raw.url !== "string") throw new Error("config.json has no url");
  new URL(raw.url);
  return {
    url: raw.url,
    fingerprint: typeof raw.fingerprint === "string" && raw.fingerprint ? raw.fingerprint : null,
    root: typeof raw.root === "string" && raw.root ? raw.root : null,
    try: raw.try === true,
  };
}

export function readConfig(appPath: string, readFile: (path: string) => string): AppConfig {
  return parseConfig(readFile(join(appPath, "config.json")));
}

/** The page's origin, which every link, navigation and IPC sender is judged against. */
export function originOf(url: string): string {
  return new URL(url).origin;
}

/** True when `url` is on `origin`; anything unparseable is not. */
export function onOrigin(url: string | undefined | null, origin: string): boolean {
  if (!url) return false;
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}
