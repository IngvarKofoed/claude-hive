# Project icons

A project can have a Lucide icon, picked on the Projects page from a search over all 2,197 of `lucide-static` 1.92.0's
icons. It shows in the project's color wherever its dot did, and before the title on its tiles, mini tiles and Home's
entries, beside their stripe. A project with no icon, every existing one included, looks as before. The backend owns
the one pinned copy of Lucide; the page draws a stored icon's shapes with no icon library of its own. Spec:
`docs/specs/2026-12-15-icons-for-projects.md`.

## Detail
- **Extends `2026-11-28-project-colors`:** the icon rides on the project row and `project.updated` like the color, and
  tiles still get no dot, only the stripe, when the project has no icon.
- **One sanitizer for the server and the page:** `plainIconNode` and `parseProjectIcon` in `shared/projectIcons.ts`.
  The catalog, the db reader and `LucideIcon` all call it, so "the attributes the server would store" is one piece of
  code. Beyond the spec's list (`key`, `dangerouslySetInnerHTML`, `children`, names starting `on`), it also drops
  `style` and `ref`, which React throws on as strings, and any name that isn't a plain attribute name
  (`/^[A-Za-z][A-Za-z0-9:_-]*$/`, so no `__proto__`). Lucide uses none of them: `icons.test.ts` checks that every real
  icon passes through unchanged and draws only shapes in `ICON_SHAPES`, so an upgrade that breaks either fails there
  first. A shape outside `ICON_SHAPES` is kept in the row and skipped at draw.
- **The catalog isn't compressed:** about 0.9 MB, once per page load, then a 304 through Express's weak ETag
  (checked with curl on the card's port). A failed read throws its reason, isn't kept, and is tried again on the next
  call. The picker's module-level promise is cleared on failure the same way.
- **Token values the spec left open:** `--icon-tile-glyph` 22px, `--icon-picker-glyph` 20px, `--icon-picker-height`
  320px. None has a dark value.
- **`LucideIcon` fills its box:** callers size the box. `ProjectMark` passes `className` to the dot when there's no
  icon, so Ideas and Bin pass their smaller dot's class only then.
- **Search ranking, where the spec was silent:** a query whose words are all in the name but not next to each other
  (`sun cloud`) ranks with "name contains". A match where any word was found only in a tag ranks as tag-only. Hyphens in
  the query read as spaces, as in names.
- **The picker puts the focus back on the tile** after a pick, Esc or the sheet's Close. A mousedown outside the Mac
  popover closes it without moving the focus. The tile's own mousedown doesn't count as outside, so it toggles the
  picker. Picking the icon the project already has sends nothing, as a swatch does.
- **The Preview Service section of ARCHITECTURE moved** to `docs/architecture/preview-service.md`. This change's doc
  lines took CLAUDE.md and the docs it loads past 150k characters.
- **Checked in Chromium** on the card's port, with a scratch database whose `icon` column was dropped first. Every
  project read null and showed its dot. A pick of `printer` by Enter reached Home's heading, mini tiles and entries,
  both Board layouts, Compact, the landed list, the selector's rows and an open card's band, with no reload. The icon
  followed a recolor and the dark theme. At 390px wide the picker was a full-height sheet whose grid scrolled under a
  fixed search, and a tap picked `cloud-sun` from a `weather` search. Icons survived a restart. Remove icon brought
  back the dots, and the Board's tiles had no icon element left.
- **Not checked in a browser:** the Bin page with an icon and a catalog that fails to load, which unit tests cover; and
  a real iPhone, where only touch focus is unit-tested and the keyboard over the sheet isn't checked at all.
