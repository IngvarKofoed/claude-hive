// The hive's one copy of Lucide (docs/specs/2026-12-15-icons-for-projects.md, Storage and API): `lucide-static`,
// pinned in this package, read from its `icon-nodes.json` and `tags.json`. It answers GET /api/project-icons, and gives
// the PATCH the shapes it stores for a picked name, so the page never offers a name the server would refuse.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { plainIconNode, type IconNode, type ProjectIconCatalog } from "@hive/shared";

export interface IconCatalog {
  /** The named icon's shapes, or undefined when Lucide has none by that name. Throws when the catalog can't be read. */
  node(name: string): IconNode | undefined;
  /** GET /api/project-icons's body, serialized once. Throws when the catalog can't be read. */
  body(): string;
}

/** The catalog as read: a map for the PATCH, and the GET's body. */
export interface LoadedCatalog {
  nodes: Map<string, IconNode>;
  body: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Builds the catalog from Lucide's files as parsed: every icon whose node reads as `[shape, attributes]` pairs, with
 * only plain attributes, A to Z by name, each with its tags (none when `tags.json` has none for it).
 */
export function buildCatalog(version: string, nodes: unknown, tags: unknown): LoadedCatalog {
  if (!isRecord(nodes)) throw new Error("icon-nodes.json isn't a map of icons.");
  const tagMap = isRecord(tags) ? tags : {};
  const map = new Map<string, IconNode>();
  const icons: ProjectIconCatalog["icons"] = [];
  for (const name of Object.keys(nodes).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const node = plainIconNode(nodes[name]);
    if (!node) continue;
    const own = Object.hasOwn(tagMap, name) ? tagMap[name] : undefined;
    const iconTags = Array.isArray(own) ? own.filter((t): t is string => typeof t === "string") : [];
    map.set(name, node);
    icons.push({ name, node, tags: iconTags });
  }
  const answer: ProjectIconCatalog = { version, icons };
  return { nodes: map, body: JSON.stringify(answer) };
}

/** Reads `lucide-static`'s files from node_modules. Throws an Error that says why when one can't be read. */
export function readLucide(): LoadedCatalog {
  const require = createRequire(import.meta.url);
  const read = (file: string): unknown => {
    try {
      return JSON.parse(readFileSync(require.resolve(`lucide-static/${file}`), "utf8"));
    } catch (error) {
      throw new Error(`Couldn't read Lucide's ${file}: ${(error as Error).message}`);
    }
  };
  const pkg = read("package.json");
  const version = isRecord(pkg) && typeof pkg.version === "string" ? pkg.version : "unknown";
  return buildCatalog(version, read("icon-nodes.json"), read("tags.json"));
}

/**
 * The catalog, read once on first use. A read that fails throws its reason and isn't kept, so the next call reads
 * again.
 */
export function lucideCatalog(read: () => LoadedCatalog = readLucide): IconCatalog {
  let loaded: LoadedCatalog | null = null;
  const load = () => (loaded ??= read());
  return {
    node: (name) => load().nodes.get(name),
    body: () => load().body,
  };
}
