// Times as the page writes them, in the viewer's own time zone and on a 24-hour clock: History's visit lines and the
// `/hive:read` card list (docs/specs/2026-12-15-hive-read-card-list-newest-first-with-da.md, Each row).

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
/** "09:12" */
export const hm = (t: Date) => `${pad(t.getHours())}:${pad(t.getMinutes())}`;
/** "30 Nov" */
export const dayShort = (t: Date) => `${t.getDate()} ${MONTHS[t.getMonth()]}`;
/** The same local calendar day. */
export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/**
 * A short time for a list row: "14:32" today, "Yesterday 09:10", "12 Dec 16:05" earlier this year and
 * "28 Nov 2025 16:05" in another year. Today and yesterday are local calendar days as seen at `now`; yesterday is the
 * date one day back, not 24 hours back, so a daylight-saving change doesn't move it. "" for a time that isn't one.
 */
export function shortWhen(at: string, now: number): string {
  const t = new Date(at);
  if (Number.isNaN(t.getTime())) return "";
  const today = new Date(now);
  if (sameDay(t, today)) return hm(t);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameDay(t, yesterday)) return `Yesterday ${hm(t)}`;
  if (t.getFullYear() === today.getFullYear()) return `${dayShort(t)} ${hm(t)}`;
  return `${dayShort(t)} ${t.getFullYear()} ${hm(t)}`;
}

/** The whole date and time, for a tooltip: "12 Dec 2026, 16:05". "" for a time that isn't one. */
export function fullWhen(at: string): string {
  const t = new Date(at);
  if (Number.isNaN(t.getTime())) return "";
  return `${dayShort(t)} ${t.getFullYear()}, ${hm(t)}`;
}
