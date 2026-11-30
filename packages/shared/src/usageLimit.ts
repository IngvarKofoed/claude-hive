// The words for the plan's usage limit (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md): one place,
// so the backend's chat lines and the page's tiles and header say the same thing.

/**
 * The limit's name from Claude Code's `rateLimitType`: "5-hour limit", "weekly limit", "weekly Opus limit", "weekly
 * Sonnet limit", or "usage limit" for anything else.
 */
export function limitWords(type: string | null | undefined): string {
  switch (type) {
    case "five_hour":
      return "5-hour limit";
    case "seven_day":
      return "weekly limit";
    case "seven_day_opus":
      return "weekly Opus limit";
    case "seven_day_sonnet":
      return "weekly Sonnet limit";
    default:
      return "usage limit";
  }
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/**
 * When the limit resets, in local 24-hour time: "15:50" today, "Sat 6 Dec 03:00" on another day. An unreadable time
 * reads as an empty string.
 */
export function resetWords(resetsAt: string, now: Date = new Date()): string {
  const at = new Date(resetsAt);
  if (Number.isNaN(at.getTime())) return "";
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const sameDay = at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth() && at.getDate() === now.getDate();
  if (sameDay) return time;
  return `${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]} ${time}`;
}
