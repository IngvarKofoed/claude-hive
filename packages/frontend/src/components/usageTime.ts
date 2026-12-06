import { useEffect, useState } from "react";
import type { UsageInfo } from "@hive/shared";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");

/** Local time on a 24-hour clock: "05:38". Empty for an unreadable time. */
export function clockTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/**
 * The time left until a reset, worked out from the reset rounded to the whole second, so every countdown changes
 * exactly on a whole second. Null for an unreadable time.
 */
function leftUntil(iso: string, nowMs: number): number | null {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : Math.round(at / 1000) * 1000 - nowMs;
}

/** The two largest units of the time left, floored, the second padded: "1d 23h", "4h 00m", "12m 05s", "45s". */
function timeLeftText(ms: number): string {
  const s = Math.floor(ms / 1000);
  const days = Math.floor(s / 86_400);
  const hours = Math.floor((s % 86_400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  if (days >= 1) return `${days}d ${pad(hours)}h`;
  if (hours >= 1) return `${hours}h ${pad(minutes)}m`;
  if (minutes >= 1) return `${minutes}m ${pad(seconds)}s`;
  return `${seconds}s`;
}

/** Under a second left counts as passed, so a floored "0s" never shows. */
const passed = (left: number) => Math.floor(left / 1000) <= 0;

/**
 * The countdown for the header: "45s", "12m 05s", "4h 00m", "1d 23h"; "now" once under a second is left, null for no
 * or an unreadable time. The Usage page's reset line ends with the same text.
 */
export function countdownText(iso: string | null, nowMs: number): string | null {
  if (!iso) return null;
  const left = leftUntil(iso, nowMs);
  if (left === null) return null;
  return passed(left) ? "now" : timeLeftText(left);
}

/**
 * "Resets today at 11:00 · in 4h 41m" or "Resets Tue 1 Dec at 13:00 · in 1d 23h", in local time. The text after
 * "in " is the header's `countdownText`.
 */
export function resetText(iso: string | null, nowMs: number): string {
  if (!iso) return "Reset time unknown";
  const at = new Date(iso);
  const left = leftUntil(iso, nowMs);
  if (left === null) return "Reset time unknown";
  if (passed(left)) return "Resetting now";
  const dayDiff = Math.round((startOfDay(at) - startOfDay(new Date(nowMs))) / 86_400_000);
  const when =
    dayDiff === 0
      ? "today"
      : dayDiff === 1
        ? "tomorrow"
        : `${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`;
  return `Resets ${when} at ${clockTime(iso)} · in ${timeLeftText(left)}`;
}

/** The day of a time in words: "today", "tomorrow" or "Sat 6 Dec". Empty for an unreadable time. */
export function dayWords(iso: string, nowMs: number): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const dayDiff = Math.round((startOfDay(at) - startOfDay(new Date(nowMs))) / 86_400_000);
  return dayDiff === 0 ? "today" : dayDiff === 1 ? "tomorrow" : `${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`;
}

/** The short form for a tooltip: "today 11:00", "Sat 6 Dec 03:00". */
export function resetShort(iso: string | null, nowMs: number): string {
  if (!iso) return "at an unknown time";
  const day = dayWords(iso, nowMs);
  if (!day) return "at an unknown time";
  return `${day} ${clockTime(iso)}`;
}

/**
 * The phone's red note's reset (docs/specs/2026-12-06-usage-on-the-phone.md): the clock alone on the reset's own local
 * day ("15:50"), the weekday and clock on any other day, tomorrow included ("Sat 03:00"). A weekly limit resets within
 * the week, so the weekday is enough. Empty for no or an unreadable time.
 */
export function limitResetShort(iso: string | null, nowMs: number): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const clock = clockTime(iso);
  return startOfDay(at) === startOfDay(new Date(nowMs)) ? clock : `${DAYS[at.getDay()]} ${clock}`;
}

/** "today at 13:05" or "Fri 5 Dec at 13:05": when a read was made. Empty for an unreadable time. */
export function readWhen(iso: string, nowMs: number): string {
  const day = dayWords(iso, nowMs);
  return day ? `${day} at ${clockTime(iso)}` : "";
}

/** True when a window's reset passed after the read that holds it: both times readable and readAt < resetsAt <= now. */
export function resetSinceRead(resetsAt: string | null, readAt: string | null, nowMs: number): boolean {
  if (!resetsAt || !readAt) return false;
  const reset = Date.parse(resetsAt);
  const read = Date.parse(readAt);
  return Number.isFinite(reset) && Number.isFinite(read) && Number.isFinite(nowMs) && read < reset && reset <= nowMs;
}

/** Every reset the page and the header meter count down to: the held windows' and every other subscription's. */
export function clockResets(usage: UsageInfo): (string | null)[] {
  return [...usage.windows, ...usage.others.flatMap((o) => o.windows)].map((w) => w.resetsAt);
}

/** A subscription type with its first letter capitalised: "max" becomes "Max", "Claude Team" stays. */
export function typeWords(type: string): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

/** When the next read runs, while the read has failed: the clock's and the retry text's input. */
export const retryAt = (usage: UsageInfo) => (usage.status === "failed" ? usage.nextReadAt : null);

/**
 * "Tries again in 4m 59s." down to "Tries again in 1s.", then "Trying again…" once under a second is left; "" for no or
 * an unreadable time. The time is `countdownText`'s, so it changes on the same second as every reset countdown.
 */
export function retryText(iso: string | null, nowMs: number): string {
  const text = countdownText(iso, nowMs);
  if (text === null) return "";
  return text === "now" ? "Trying again…" : `Tries again in ${text}.`;
}

/** A read's error as a sentence: the backend's messages ("Claude Code didn't answer within 30 s") have no full stop. */
export function errorSentence(error: string | null): string {
  const text = (error ?? "").trim() || "Couldn't read usage.";
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** A countdown this close is already ticking by the second when it drops under an hour. */
const LIVE_MS = 61 * 60_000;

/**
 * The current time in ms for the countdowns to `resetsAt` and to `retryIso`, the next read's time while a read has
 * failed. It re-renders the caller every second while any of them is under 61 minutes away and not passed, and every
 * 30 s otherwise. A live tick lands 5 ms after the whole second that follows the rendered `now`, so every countdown on
 * the page flips together and none skips or repeats a second. A `now` that is already past that moment (a slow commit,
 * or a clock going live with a `now` up to 30 s old) ticks at once and catches up. A new, non-null `retryIso` reads
 * `Date.now()` before that render paints, so a retry countdown never starts from a `now` up to 30 s old.
 */
export function useCountdownNow(resetsAt: (string | null)[], retryIso: string | null = null): number {
  const [now, setNow] = useState(() => Date.now());
  const [seenRetry, setSeenRetry] = useState(retryIso);
  if (retryIso !== seenRetry) {
    // Adjusting state while rendering: React re-runs this component at once, before anything is committed.
    setSeenRetry(retryIso);
    if (retryIso !== null) setNow(Date.now());
  }
  const live = [...resetsAt, retryIso].some((iso) => {
    const left = iso ? Date.parse(iso) - now : NaN;
    return left > 0 && left < LIVE_MS; // NaN is never live
  });
  useEffect(() => {
    // Timed from the rendered `now`, not from when the effect runs: X.300 → X+1.005, X.000 → X.005, X+1.005 → X+2.005.
    const wait = live ? Math.max(0, Math.floor((now - 5) / 1000) * 1000 + 1005 - Date.now()) : 30_000;
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [live, now]);
  return now;
}
