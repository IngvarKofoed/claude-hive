import { useEffect, useState } from "react";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");

/** Local time on a 24-hour clock: "05:38". Empty for an unreadable time. */
export function clockTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** The time left as whole minutes, hours (with the minutes over) and days, each floored. */
function timeLeft(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  return { minutes, hours, restMinutes: minutes % 60, days: Math.floor(hours / 24) };
}

function untilText(ms: number): string {
  const { minutes, hours, restMinutes, days } = timeLeft(ms);
  if (minutes < 1) return "in under a minute";
  if (minutes < 60) return `in ${minutes} min`;
  if (hours < 24) return restMinutes === 0 ? `in ${hours} h` : `in ${hours} h ${restMinutes} min`;
  return days === 1 ? "in 1 day" : `in ${days} days`;
}

/** The short countdown for the header: "41m", "4h 41m", "6d"; "now" once passed, null for no or an unreadable time. */
export function countdownText(iso: string | null, nowMs: number): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  const remaining = at - nowMs;
  if (remaining <= 0) return "now";
  const { minutes, hours, restMinutes, days } = timeLeft(remaining);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  if (hours < 24) return restMinutes === 0 ? `${hours}h` : `${hours}h ${restMinutes}m`;
  return `${days}d`;
}

/** "Resets today at 11:00 · in 4 h 41 min" or "Resets Sat 6 Dec at 03:00 · in 6 days", in local time. */
export function resetText(iso: string | null, nowMs: number): string {
  if (!iso) return "Reset time unknown";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "Reset time unknown";
  const remaining = at.getTime() - nowMs;
  if (remaining <= 0) return "Resetting now";
  const dayDiff = Math.round((startOfDay(at) - startOfDay(new Date(nowMs))) / 86_400_000);
  const when =
    dayDiff === 0
      ? "today"
      : dayDiff === 1
        ? "tomorrow"
        : `${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`;
  return `Resets ${when} at ${clockTime(iso)} · ${untilText(remaining)}`;
}

/** The short form for a tooltip: "today 11:00", "Sat 6 Dec 03:00". */
export function resetShort(iso: string | null, nowMs: number): string {
  if (!iso) return "at an unknown time";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "at an unknown time";
  const dayDiff = Math.round((startOfDay(at) - startOfDay(new Date(nowMs))) / 86_400_000);
  const day =
    dayDiff === 0 ? "today" : dayDiff === 1 ? "tomorrow" : `${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`;
  return `${day} ${clockTime(iso)}`;
}

/** When the next read runs: "in 30 s", "in 5 min". */
export function nextReadText(iso: string | null, nowMs: number): string {
  if (!iso) return "";
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const seconds = Math.max(0, Math.round((at - nowMs) / 1000));
  if (seconds < 1) return "in a moment";
  if (seconds < 60) return `in ${seconds} s`;
  return `in ${Math.ceil(seconds / 60)} min`;
}

/** A read's error as a sentence: the backend's messages ("Claude Code didn't answer within 30 s") have no full stop. */
export function errorSentence(error: string | null): string {
  const text = (error ?? "").trim() || "Couldn't read usage.";
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** The current time in ms, re-rendering the caller every `intervalMs`. */
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
