import type { ProjectIconCatalog } from "@hive/shared";

export type CatalogIcon = ProjectIconCatalog["icons"][number];

/** An icon's name as words: hyphens read as spaces. */
export const nameWords = (name: string) => name.replace(/-/g, " ");

const byName = (a: CatalogIcon, b: CatalogIcon) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * The picker's search (docs/specs/2026-12-15-icons-for-projects.md, Search). The query is split into words; an icon
 * matches when every word is in its name (hyphens read as spaces) or in one of its tags. Ranks: the exact name, a name
 * that starts with the query, a name with a word that starts with the first word, a name that contains the query (or
 * has every word without them touching), then the icons that matched only through a tag. A to Z within a rank. An empty
 * query gives every icon, A to Z.
 */
export function searchIcons(icons: readonly CatalogIcon[], query: string): CatalogIcon[] {
  const words = nameWords(query.trim().toLowerCase()).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...icons].sort(byName);
  const whole = words.join(" ");
  const first = words[0]!;
  const ranked: { icon: CatalogIcon; rank: number }[] = [];
  for (const icon of icons) {
    const name = nameWords(icon.name.toLowerCase());
    const tags = icon.tags.map((tag) => tag.toLowerCase());
    let tagOnly = false;
    let matches = true;
    for (const word of words) {
      if (name.includes(word)) continue;
      if (tags.some((tag) => tag.includes(word))) tagOnly = true;
      else {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    let rank: number;
    if (tagOnly) rank = 4;
    else if (name === whole) rank = 0;
    else if (name.startsWith(whole)) rank = 1;
    else if (name.split(" ").some((word) => word.startsWith(first))) rank = 2;
    else rank = 3;
    ranked.push({ icon, rank });
  }
  return ranked.sort((a, b) => a.rank - b.rank || byName(a.icon, b.icon)).map((r) => r.icon);
}
