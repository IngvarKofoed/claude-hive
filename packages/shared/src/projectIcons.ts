// A project's icon (docs/specs/2026-12-15-icons-for-projects.md): a Lucide icon stored as drawn, its name and its
// shapes. The server keeps only plain attributes when it builds its catalog and when it reads a stored row, and the
// page's LucideIcon keeps the same ones when it draws, through this one function, so a tampered row or package can't
// hand React a prop.

/** One shape's attributes, each a string or a number. */
export type IconAttributes = Record<string, string | number>;

/** An icon's shapes, in drawing order: `[shape, attributes]` pairs, as Lucide's `icon-nodes.json` holds them. */
export type IconNode = [shape: string, attributes: IconAttributes][];

/** A project's icon as stored on its row: the Lucide name and the shapes the server took from its catalog. */
export interface ProjectIcon {
  name: string;
  node: IconNode;
}

/** GET /api/project-icons: every icon in the server's copy of Lucide, A to Z by name. */
export interface ProjectIconCatalog {
  /** `lucide-static`'s version. */
  version: string;
  icons: { name: string; node: IconNode; tags: string[] }[];
}

/** The shapes an icon is drawn with: the six Lucide uses, and `polygon`. Anything else is never drawn. */
export const ICON_SHAPES = ["path", "circle", "rect", "line", "polyline", "ellipse", "polygon"] as const;

/** Names React would read as something other than an attribute, or that would throw on a string. */
const NOT_ATTRIBUTES = new Set(["key", "ref", "style", "children", "dangerouslySetInnerHTML"]);

/** A plain attribute name, as Lucide's are: no `__proto__`, no spaces. */
const ATTRIBUTE_NAME = /^[A-Za-z][A-Za-z0-9:_-]*$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A shape's attributes with only string and finite number values, never `key`, `ref`, `style`, `children`,
 * `dangerouslySetInnerHTML`, or a name that starts with `on`. Anything else is dropped.
 */
export function plainAttributes(attrs: unknown): IconAttributes {
  const out: IconAttributes = {};
  if (!isPlainObject(attrs)) return out;
  for (const [name, value] of Object.entries(attrs)) {
    if (!ATTRIBUTE_NAME.test(name) || NOT_ATTRIBUTES.has(name) || /^on/i.test(name)) continue;
    if (typeof value === "string" || (typeof value === "number" && Number.isFinite(value))) out[name] = value;
  }
  return out;
}

/**
 * `value` as an IconNode with plain attributes, or null when it isn't a list of `[shape, attributes]` pairs. Every
 * shape is kept, a known one or not: drawing skips the ones that aren't in ICON_SHAPES.
 */
export function plainIconNode(value: unknown): IconNode | null {
  if (!Array.isArray(value)) return null;
  const node: IconNode = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || typeof entry[0] !== "string" || !isPlainObject(entry[1])) return null;
    node.push([entry[0], plainAttributes(entry[1])]);
  }
  return node;
}

/** A stored `projects.icon`, or null for none and for anything that doesn't read as `{ name, node }`. */
export function parseProjectIcon(json: string | null | undefined): ProjectIcon | null {
  if (!json) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isPlainObject(value) || typeof value.name !== "string" || value.name === "") return null;
  const node = plainIconNode(value.node);
  return node ? { name: value.name, node } : null;
}
