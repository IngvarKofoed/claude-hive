// A page address that names its backend (docs/specs/2026-12-19-several-backends-in-one-page.md).

/** `/on/<label>` before a page's own path, which starts with `/`: `namedPath("studio", "/cards/c1")` is `/on/studio/cards/c1`. */
export function namedPath(label: string, path: string): string {
  return `/on/${encodeURIComponent(label)}${path}`;
}
