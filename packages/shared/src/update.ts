// Update a hive from Settings (docs/specs/2026-12-20-update-a-hive-from-settings.md): the contract between
// `scripts/run-hive.mjs`, the backend's `update.ts` and the page. `run-hive.mjs` is plain Node and can't import this
// file, so it repeats the exit code and the two names, and `runHive.test.ts` checks they match.

/** The backend exits with this after Update; `npm run hive` updates and restarts only on it. */
export const UPDATE_EXIT_CODE = 75;

/** Set to "1" by `npm run hive`: the hive was started by the script, so Update may run. */
export const RUN_SCRIPT_ENV = "HIVE_RUN_SCRIPT";

/** The last update's outcome, as JSON (`LastUpdate`), set by `npm run hive` when it starts the hive again. */
export const LAST_UPDATE_ENV = "HIVE_LAST_UPDATE";

/** What the script did the last time the hive exited to update. */
export interface LastUpdate {
  /** When the script finished the update, ISO. */
  at: string;
  outcome: "updated" | "refused";
  /** The version that ran before. */
  from: string;
  /** Why it was refused, in words. */
  reason?: string;
}

/** True for a well-formed `LastUpdate`; the backend parses `HIVE_LAST_UPDATE` with it. */
export function isLastUpdate(value: unknown): value is LastUpdate {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.at !== "string" || !v.at) return false;
  if (v.outcome !== "updated" && v.outcome !== "refused") return false;
  if (typeof v.from !== "string") return false;
  if (v.reason !== undefined && typeof v.reason !== "string") return false;
  return true;
}

/** GET /api/update. */
export interface UpdateInfo {
  /** APP_VERSION. */
  version: string;
  startedAt: string;
  /** Commits on origin/main the running commit lacks; null when it can't tell. */
  behind: number | null;
  /** Why Update is greyed, in words; null when it may run. */
  refusal: string | null;
  running: { turns: number; landings: number };
  last: LastUpdate | null;
}

/** POST /api/update's 202. */
export interface UpdateStarted {
  /** The startedAt of the hive that's exiting: the page waits for health to answer another. */
  startedAt: string;
}

/** Why Update can't run, in the order the backend checks them, and the second press's answer. */
export const UPDATE_REFUSALS = {
  notByScript: "Start this hive with npm run hive to update it from here.",
  noOrigin: "The hive's checkout has no origin to update from.",
  fetchFailed: (why: string): string => `Couldn't fetch origin's main: ${why}`,
  notOnMain: (branch: string): string => `The hive's checkout is on ${branch}, not main.`,
  dirty: "The hive's checkout has uncommitted changes.",
  diverged: "The checkout's main and origin's main have both moved on. Bring them together in its terminal.",
  upToDate: "Already runs origin's main.",
  alreadyUpdating: "Already updating.",
} as const;
