// The tips from `/usage`'s text (docs/specs/2026-11-29-usage-status.md, Tips). The structured usage_report carries
// none, so the "What's contributing to your usage?" section is parsed here. Any line the parser doesn't know turns the
// result into the section's raw text, so a changed format degrades and doesn't break.
import type { UsagePeriod, UsageTips, UsageTop } from "@hive/shared";

export const TIPS_HEADING = "What's contributing to your usage?";

// "Last 24h · 5496 requests · 148 sessions"; counts may carry thousands separators.
const PERIOD = /^(\S.*?) · ([\d][\d,. ]*) requests? · ([\d][\d,. ]*) sessions?$/;
// "59%  Start fresh when you switch tasks · run /clear"
const TIP = /^(\d+(?:\.\d+)?)%\s+(\S.*)$/;
// "Top skills: /code-review 3%, /spec 2%"
const TOP = /^Top (.+?):\s+(\S.*)$/;
const TOP_ITEM = /^(\S.*?) (\d+(?:\.\d+)?)%$/;

const count = (s: string) => Number(s.replace(/\D/g, ""));
const indented = (line: string) => /^\s/.test(line);

/**
 * Parse `/usage`'s text into the tips. The section runs from its heading to the end of the text, as it does in every
 * read seen so far. No heading at all (no plan, or a scan that failed) is `parsed` with no periods.
 */
export function parseTips(text: string): UsageTips {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l) => l.trim() === TIPS_HEADING);
  if (at < 0) return { kind: "parsed", note: null, periods: [] };
  const section = lines.slice(at + 1).map((l) => l.trimEnd());
  const raw = (): UsageTips => ({ kind: "raw", text: section.join("\n").replace(/^\n+|\n+$/g, "") });

  let note: string | null = null;
  const periods: UsagePeriod[] = [];
  let current: UsagePeriod | null = null;
  for (const line of section) {
    if (line.trim() === "") continue;
    if (!indented(line)) {
      const p = PERIOD.exec(line);
      if (p) {
        current = { name: p[1]!, requests: count(p[2]!), sessions: count(p[3]!), tips: [], tops: [] };
        periods.push(current);
        continue;
      }
      // The note is the line right under the heading, before any period.
      if (note === null && periods.length === 0) {
        note = line;
        continue;
      }
      return raw();
    }
    if (!current) return raw();
    const body = line.trim();
    const tip = TIP.exec(body);
    if (tip) {
      const rest = tip[2]!;
      const sep = rest.indexOf(" · ");
      current.tips.push({
        share: Number(tip[1]),
        title: sep < 0 ? rest : rest.slice(0, sep),
        detail: sep < 0 ? null : rest.slice(sep + 3),
      });
      continue;
    }
    const top = TOP.exec(body);
    if (top) {
      const items: UsageTop["items"] = [];
      for (const part of top[2]!.split(", ")) {
        const item = TOP_ITEM.exec(part.trim());
        if (!item) return raw();
        items.push({ name: item[1]!, share: Number(item[2]) });
      }
      current.tops.push({ name: top[1]!, items });
      continue;
    }
    return raw();
  }
  return { kind: "parsed", note, periods };
}
