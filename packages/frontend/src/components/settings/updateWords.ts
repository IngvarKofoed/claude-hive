// The words of Update in Settings → Hives (docs/specs/2026-12-20-update-a-hive-from-settings.md, The page): pure, so the
// row and its tests share them.
import type { LastUpdate } from "@hive/shared";
import { clockTime } from "../usageTime";

/** The confirm question, from the hive's shown name and what runs there. */
export function updateQuestion(name: string, running: { turns: number; landings: number }): string {
  const landing = running.landings > 0 ? " A card landing on main is undone, for you to Retry." : "";
  if (running.turns > 0) {
    const turns = running.turns === 1 ? "1 turn is" : `${running.turns} turns are`;
    return (
      `Update ${name}? ${turns} running there, and updating cuts them off. Most hands-off turns carry on by ` +
      `themselves once it's back. A few stop with Retry, and a chat reply ends with a line saying it was cut off.${landing}`
    );
  }
  if (running.landings > 0) {
    // A landing with no turn: the cut-off is the landing alone.
    return `Update ${name}? Nothing else is running there.${landing} It's back in a minute or so.`;
  }
  return `Update ${name}? Nothing is running there. It's back in a minute or so.`;
}

/** How far behind origin's main a hive is; null behind is "Can't tell how far behind". */
export function behindWords(behind: number | null): string {
  if (behind === null) return "Can't tell how far behind";
  if (behind === 0) return "Up to date";
  return `${behind} ${behind === 1 ? "commit" : "commits"} behind origin's main`;
}

/** The last update's line, or null when there is none. */
export function lastUpdateWords(last: LastUpdate | null): string | null {
  if (!last) return null;
  const at = clockTime(last.at);
  if (last.outcome === "refused") return `Update at ${at} refused: ${last.reason ?? "no reason given"}`;
  return `Updated at ${at}, from ${last.from}.`;
}

/** Why Update is greyed on a hive from before Update. */
export function oldVersionWords(label: string): string {
  return `${label} runs a version from before Update. Update it from its terminal once.`;
}
