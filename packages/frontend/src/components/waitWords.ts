import { resetWords, type CardWaiting } from "@hive/shared";

/**
 * "Waiting for the limit · resets 15:50", or without the reset when it isn't known. Null unless the wait is a limit.
 * "resets 15:50" is held together with no-break spaces, so a narrow tile wraps before it, never inside it.
 */
export function limitWaitLine(waiting: CardWaiting | undefined): string | null {
  if (waiting?.kind !== "limit") return null;
  const resets = waiting.resetsAt ? resetWords(waiting.resetsAt) : "";
  return resets ? `Waiting for the limit · ${`resets ${resets}`.replace(/ /g, "\u00a0")}` : "Waiting for the limit";
}

/** "Trying again in 24 s", or "in 2 min" from a minute up, counted from `at` (ISO). "now" once it has passed. */
export function apiWaitLine(at: string, nowMs: number): string {
  const left = Math.ceil((Date.parse(at) - nowMs) / 1000);
  if (Number.isNaN(left) || left <= 0) return "Trying again now";
  if (left >= 60) return `Trying again in ${Math.ceil(left / 60)} min`;
  return `Trying again in ${left} s`;
}
