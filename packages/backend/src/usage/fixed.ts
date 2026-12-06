// A fixed usage file for checking (docs/specs/2026-12-06-usage-on-the-phone.md, The fixed usage file): a
// `fixed-usage.json` beside the database stands in for `/usage`, so a card's test hive can show any usage a check
// needs. Missing fields take the quiet `reading` values; a file that doesn't parse shows as a failed read naming it.
import { existsSync, readFileSync } from "node:fs";
import type { UsageInfo, UsageStatus } from "@hive/shared";

export const FIXED_USAGE_FILE = "fixed-usage.json";
/** The file is looked at every 2 s. */
export const FIXED_USAGE_POLL_MS = 2000;

const STATUSES: UsageStatus[] = ["reading", "ok", "no-limits", "failed"];

function defaults(path: string): UsageInfo {
  return {
    status: "reading", account: null, windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit: null, others: [],
    fixedFrom: path,
  };
}

function isObject(v: unknown): boolean {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function failed(path: string, reason: string): UsageInfo {
  return { ...defaults(path), status: "failed", error: `Couldn't read ${path}: ${reason}` };
}

/** Parse the file's text into a UsageInfo, with a light shape check. Never throws. */
function parseFixed(path: string, text: string | null): UsageInfo {
  if (text === null) return failed(path, "the file isn't there");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return failed(path, err instanceof Error ? err.message : String(err));
  }
  if (!isObject(raw)) return failed(path, "it isn't a JSON object");
  const o = raw as Record<string, unknown>;
  for (const key of ["windows", "others"]) {
    if (o[key] !== undefined && !Array.isArray(o[key])) return failed(path, `${key} isn't an array`);
  }
  for (const key of ["limit", "account", "tips"]) {
    if (o[key] !== undefined && o[key] !== null && !isObject(o[key])) return failed(path, `${key} isn't an object or null`);
  }
  if (o.status !== undefined && !STATUSES.includes(o.status as UsageStatus)) return failed(path, `status isn't one of ${STATUSES.join(", ")}`);
  return { ...defaults(path), ...(o as Partial<UsageInfo>), fixedFrom: path };
}

function readText(path: string): string | null {
  if (!existsSync(path)) return null;
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export function readFixedUsage(path: string): UsageInfo {
  return parseFixed(path, readText(path));
}

/** Watches the file by polling its text; a change calls back with the new parse. */
export class FixedUsage {
  private text: string | null = null;
  private info: UsageInfo;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly path: string) {
    this.text = readText(path);
    this.info = parseFixed(path, this.text);
  }

  current(): UsageInfo {
    return this.info;
  }

  start(onChange: (info: UsageInfo) => void): void {
    this.stop();
    this.text = readText(this.path);
    this.info = parseFixed(this.path, this.text);
    this.timer = setInterval(() => {
      const text = readText(this.path);
      if (text === this.text) return;
      this.text = text;
      this.info = parseFixed(this.path, text);
      onChange(this.info);
    }, FIXED_USAGE_POLL_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
