# Icons for projects

Today a project is told apart only by its color dot, one of 8 colors, so with several projects two look alike and none
is recognisable at a glance. A project can now have an icon from Lucide, picked on the Projects page from a search over
Lucide's icons, and drawn in the project's color wherever its dot shows today. Its card tiles, mini tiles and Home
entries show it too. The backend owns one pinned copy of Lucide (`lucide-static`): it serves the catalog to the
picker, and stores a picked icon on the project as its name and its shapes, so every page draws it with no icon
library of its own. A project with no icon, every existing one included, looks exactly as today.

## Outcome

**What you get:**

- An **Icon** field next to Color on the Projects page. **Choose an icon** opens a search over all of Lucide's icons
  (2,197 in `lucide-static` 1.92.0, the pinned version), and a click or Enter picks one. **Remove icon** brings the dot back. Every open page
  follows at once, as it does after a recolor.
- A project with an icon shows it, in the project's color, wherever its dot shows today: Home's and the Board's
  headings, the card's band, the Projects selector, the Projects page, Ideas, Bin and Settings' notification table.
  Every row of the Projects selector now shows the project's icon, or its dot when it has none.
- Its card tiles (both Board layouts, Compact, the landed list), Home's mini tiles and Home's entries show the icon
  before the title or the project's name, and keep their color stripe.
- In light and dark, on the Mac and on the phone, where the picker opens as a bottom sheet.

**How to verify:**

- Start the hive on a database from before this change: every project shows its dot, and tiles and entries look as
  they did. No project has an icon.
- On Projects, press **Choose an icon** for one project, type `printer` and press Enter. The printer icon shows in the
  project's color in the field and the heading. A second tab on Home and on the Board, and an open card page of that
  project, show it on headings, tiles, mini tiles, entries and the band, with no reload.
- Press **Remove icon**: the dot is back everywhere, and the tiles and entries look as they did before the pick.
- Switch to Dark: the icon follows the project's color. In a phone-width window the picker opens as a full-height
  sheet, and a tap on an icon picks it. Restart the hive: the icon is still there.

## Key decisions

- **Lucide through `lucide-static`, in the backend only** (new). One dependency, pinned to exactly `1.92.0` in
  `packages/backend` (as `@playwright/mcp` is), read from its `icon-nodes.json` and `tags.json`. That version has
  2,197 icons. Its package has no
  `exports` map, so both files resolve from `node_modules`. No React wrapper, and nothing from Lucide in the
  frontend's bundle.
- **The server serves the catalog** (new). `GET /api/project-icons` answers every icon's name, shapes and search
  tags, which the picker fetches the first time it opens and keeps for the page's life. With one copy of Lucide, the
  picker never offers a name the server would refuse.
- **An icon is stored as drawn** (new). `projects.icon` holds JSON `{ name, node }`, written by the server from its
  catalog: the request carries only the name. No page needs the catalog to draw a project, and a later Lucide upgrade
  that renames or redraws an icon never loses or changes one already picked.
- **The icon rides with the color** (extends). `ProjectSummary.icon`, `CardDetail.projectIcon` and
  `ForYouItem.projectIcon` sit beside the color. `PATCH /api/projects/:id` takes `{ icon }` next to `{ color }`, and
  one `project.updated` follows. Every list that already follows a recolor follows an icon with no new event.
- **`ProjectMark` takes `ProjectDot`'s place at its call sites** (extends). It draws the icon when the project has one,
  and the dot otherwise. It's decorative and `aria-hidden`, like the dot, since the project's name is always beside it.
  The SVG is built as React elements from the stored shapes, never as HTML from data.
- **Tiles and entries get the icon, never a dot** (extends). The icon comes before the title on tiles and mini tiles,
  and before the project's name on Home's entries, and the color stripe stays. A project with no icon gets nothing
  there, so its tiles keep `2026-11-28-project-colors`' choice of a stripe and no dot.
- **Every row of the Projects selector gets a mark** (extends). Today only its one-project line has a dot. Its rows,
  like Settings' table, keep a dot in a box as wide as the icon, so names line up.
- **The picker opens as a popover on the Mac and a `Sheet` on the phone** (reuses). The popover sits under the field
  like the Projects selector's panel, at `--popover-width`, and the sheet is `components/ui/Sheet.tsx` with `full`.
  Both carry `data-takes-escape`.

## Goals

- Make each project recognisable at a glance on Home, the Board and the Projects selector, on the Mac and the phone.
- Keep the pick yours: nothing is chosen for you, and taking an icon away is one press.

## Non-goals

- Swapping the app's own hand-drawn icons (☰, grips, buttons) for Lucide's.
- Claude suggesting an icon, or one given at random when a project is added.
- Uploading your own image, or using the repo's logo or favicon.
- Icons in Mac and iPhone notifications.

## Design

### Storage and API

- **The column.** `projects.icon TEXT` holds `{ "name": "printer", "node": [["path", { "d": "…" }], …] }`, or null
  for no icon. It's added through the db's column list, as `color` was, with no backfill: every existing project
  reads null. A value that doesn't parse as that shape reads as null, so a bad row shows the dot, never an error.
- **Only plain attributes are stored.** The server copies a shape's attributes only when their values are strings or
  numbers. It never copies `key`, `dangerouslySetInnerHTML`, `children`, or a name that starts with `on`. It drops
  anything else and keeps the shape.
- **Shared types** (`packages/shared`): `IconNode` is a list of `[shape, attributes]` pairs.
  `ProjectIcon = { name: string; node: IconNode }`. `ProjectSummary.icon: ProjectIcon | null`, and
  `CardDetail.projectIcon` and `ForYouItem.projectIcon` are filled where `projectColor` is (`Hive.card`,
  `Hive.forYou`). `UpdateProjectBody.icon?: string | null`, and `ProjectIconCatalog` is the GET's answer.
- **`PATCH /api/projects/:id { icon }`.** `Hive.updateProject` checks the whole body before it saves anything, as it
  does today. `icon: null` clears it. A string must name an icon in the catalog, or it's refused with 400
  "Lucide has no icon called “…”.", and anything else is refused with 400 "icon must be an icon's name or null.". An
  empty body says "Send a color, an icon or a notify switch.". A catalog that can't be read is a 500 that names
  why, and it touches only picking: every stored icon still draws.
- **`GET /api/project-icons`** answers `{ version, icons: [{ name, node, tags }] }`, A to Z by name, with `version`
  from `lucide-static`'s `package.json`. That's about 0.9 MB of JSON, roughly 170 KB if compressed, which the hive
  doesn't do. Express's ETag turns a second fetch into a 304.
- **The catalog module** (`projects/icons.ts`) reads the two JSON files through `createRequire(import.meta.url)`, once,
  on the first GET or the first PATCH that names an icon. It keeps a map from name to node for the PATCH, and the
  GET's body serialized once.

### Drawing a mark

`components/ui/LucideIcon.tsx` draws an `IconNode` as `<svg viewBox="0 0 24 24" aria-hidden focusable="false">`, one
React element per shape. It draws only the six shapes Lucide uses (`path`, `circle`, `rect`, `line`, `polyline`,
`ellipse`), plus `polygon`, and skips anything else. On each shape it sets only the attributes the server would
store (above), and drops any other, so a tampered row or package can't hand React a prop. Its module sets `fill: none`, `stroke: currentColor`, round caps
and joins, and `stroke-width: var(--project-icon-stroke)`, which is 2, Lucide's own. A shape's own `fill` attribute
still applies, so an icon with a solid dot keeps it.

`components/ui/ProjectMark.tsx`, `ProjectMark({ color, icon, size, className })`, draws `LucideIcon` with
`data-project-color` and `color: var(--project-color)` when `icon` is set, and `ProjectDot` otherwise. Its sizes are
tokens in `tokens.css`, the same in both themes. The color is the project's `--project-color`, which the dark set
already lifts.

| Place | Today | With an icon | Size |
| --- | --- | --- | --- |
| Home's In progress headings (`HomeProjectHeading`), the Board's headings in both layouts and Compact (`ProjectHeading`) | dot | icon | `--project-icon-size`, 16px |
| The card's band, on the Mac and the phone, so History, Sessions and Tokens too (`CardBand`) | dot, then the name | icon, then the name | `--project-icon-size-sm`, 14px |
| The Projects selector (`ProjectFilter`) | a dot on the one-project line only | a mark on every row and the one-project line | sm |
| The Projects page's heading | dot | icon | `--project-icon-size-lg`, 20px |
| Ideas' project line, Bin's entries, Settings' What to notify about rows (`NotifyTable`) | dot | icon | sm |
| Card tiles (`CardTile`), mini tiles (`MiniTile`) | stripe | stripe, and the icon before the title | sm |
| Home's entries (`ForYouEntry`) | stripe | stripe, and the icon before the project's name | sm |

- **On a tile and a mini tile,** the icon sits on the title's first line, and the title's further lines are indented
  past it. On a Compact tile the title still ends in an ellipsis after it. `CardTile` and `MiniTile` take
  `projectIcon` beside `projectColor`.
- **In the band,** the label still gives way first, down to the mark alone, with its `min-width` set to the mark's
  width (`2026-11-28-project-colors`, Detail).
- **In the selector and Settings' table,** a dot sits centred in a box as wide as the icon, so names line up whether
  a project has an icon or not.

### The Icon field

On the Projects page, each project's panel gets an **Icon** fieldset beside **Color**. It holds:

- **A tile**, `--target-min` square with a strong border, showing the icon in the project's color at
  `--icon-tile-glyph`. With no icon, its border is dashed and it shows the dot. It opens the picker, and its label
  says "Icon: cloud sun. Change it" or "No icon. Choose one".
- **With an icon:** its Lucide name in mono (`cloud-sun`), then **Change**, which opens the picker, and **Remove
  icon**, a ghost button that sends `{ icon: null }` with no confirm, since picking again is one search away.
- **With none:** "None yet: its dot shows." and **Choose an icon**.

A pick behaves as a swatch press does today. It shows at once in the field, and a failure puts the stored icon back,
with the server's words under the field in the color's error style.

### The picker

**On the Mac** it's a popover under the tile, at `--popover-width` and with the selector panel's look. A click
outside or Esc closes it. **On the phone** (`usePhone()`) it's a full-height `Sheet` titled "Icon for <project>" with
Close, and the grid fills the rest of the sheet. Both hold, top to bottom:

- **The search,** a `TextField` in a `<form>` (placeholder "Search Lucide's icons").
- **A count line:** "All 2,197 icons, A to Z" while the search is empty, "12 icons match “cloud”" otherwise. It's
  `aria-live`. Its numbers are counted from the catalog and the matches, never written out, so an upgrade keeps them
  true.
- **The grid** of `--target-min` cells, up to `--icon-picker-height` tall on the Mac before it scrolls. Each cell is
  a button drawing the icon at `--icon-picker-glyph` in a muted text color, which turns the project's color on hover
  and focus. The current icon is `aria-pressed`, with an inset ring in the project's color, and is scrolled into view
  when the picker opens. Each cell's label is its name with spaces.
- **A foot, on the Mac only.** It shows the icon under the pointer or the keys by name, with "Click or press Enter to
  use it", or "Its icon now" on the current one. It ends with "Lucide · ISC license".
- **No match:** "No icon matches “…”. Try a shorter word." in place of the grid.
- **While the catalog loads,** "Loading the icons…". When it fails, "Couldn't load the icons: <reason>" with **Try
  again**. The page fetches the catalog through one module-level promise, which a failure clears.

**Search.** The query is split into words, and an icon matches when every word is in its name (hyphens read as
spaces) or in one of its tags. Matches rank as follows: the exact name; then a name that starts with the query; then a
name with a word that starts with the first word; then a name that contains the query; then the rest, which matched
only on tags. They're A to Z within a rank. So `weather` finds `cloud-sun` by its tags, after any icon named for it.

**Keys.**

- Enter in the search submits the form, which picks the first match, but only while the search has words and at
  least one icon matches. That's the browser's own Enter on a one-line field, as DESIGN-PRINCIPLES asks. With an empty
  search, no match, or a catalog still loading, Enter does nothing, so opening Change to browse never swaps the icon
  for the first one A to Z.
- ↓ moves from the search into the grid. The arrows move by cell and by row, and ↑ from the top row goes back to the
  search.
- The grid is one Tab stop, with a roving `tabindex`, so Tab doesn't walk through 2,197 buttons.
- Enter or Space on a cell picks it.
- Esc closes the picker first (`data-takes-escape`).
- A pick or a close puts the focus back on the field's tile.
- On the Mac the search takes the cursor when the picker opens. On touch (`useTouch()`) it doesn't, so the keyboard
  doesn't cover the grid, as with a chat's reply box. A tap on the field searches.

### Live updates

The PATCH's answer updates the Projects page, and the `project.updated` it sends reaches every other list as a recolor
does today. The Board, Home's In progress column, the selector and Settings apply it through `applyProjectEvent`.
Ideas, Bin and Home's entries refetch on it. `cardState.ts` copies `project.icon` into `detail.projectIcon` beside the color, so an
open card's band follows too.

### Docs

The build updates the docs, which are the source of truth:

- `CONCEPT.md`, Project and The Page's Projects bullet: a project's icon, picked by you, in place of its dot.
- `docs/architecture/data-model.md`, the Project row: `icon`.
- `docs/architecture/api.md`: the PATCH body and the new GET.
- `ARCHITECTURE.md`, Tech Stack: `lucide-static`, pinned, in the backend.
- `DESIGN-PRINCIPLES.md`, Look: one line saying that a project's mark is `ProjectMark`, and is never drawn by hand.

## Open questions

- **Q:** Render all 2,197 cells at once when the picker opens? **Default:** yes. It's about 10k SVG elements, which
  is fine on the Mac. If the phone stutters, `content-visibility: auto` on the cells is the fix, not a virtual list.
- **Q:** Compress the catalog's answer? **Default:** no. It's about 0.9 MB once per page load, and a 304 after. Gzip
  for the whole API would be a change of its own.
- **Q:** Trim the tags the GET sends to the first 8 per icon, as the mockup did, to save about a third? **Default:**
  no. Every tag helps the search, and the size is fine on Tailscale.
- **Q:** Show the Lucide name (`cloud-sun`) in the field, or a spaced one ("cloud sun")? **Default:** the Lucide name
  in mono, as the mockup showed. It's the word that finds the icon again.

## Alternatives considered

- **`lucide-react`.** It's one component per icon. A picker over all of them either bundles the whole set into the
  page, or makes 2,197 lazy chunks that it fetches at once. Neither gives the search tags.
- **The catalog as a lazy chunk in the page's bundle.** That's two copies of Lucide to keep at one version, and the
  server still needs one to check a name and to store the shapes.
- **Store only the name, and draw from the catalog on every read.** That loads the catalog for every project list,
  and an icon Lucide renames turns back into a dot.
- **The icon as an SVG string set with `innerHTML`,** as the mockup did. Rejected: no HTML from data on the page.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead builds the shared types, the backend (`projects/icons.ts`, the
  column, the PATCH and the GET, `Hive.card` and `Hive.forYou`), and `ui/LucideIcon` and `ui/ProjectMark` with their
  tokens. That settles the interface. Then, in parallel:
  - one subagent builds the Icon field and the picker (`pages/Projects.tsx` and a new `components/IconPicker.tsx`);
  - one does the sweep: `ProjectDot` to `ProjectMark` at every call site, icons on `CardTile`, `MiniTile`,
    `ForYouEntry` and the selector's rows, and `cardState.ts`.
  The lead finishes with the docs and the integration pass.
- **Opus 5.5 lead, Sonnet 5.5 for both chunks.** The picker needs judgment on keys and the phone, but no design calls
  are left. The sweep is mostly mechanical, with layout nuance on tiles and the band that Haiku would miss.
