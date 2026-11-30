# Home is the main page

When you open the hive, you usually come to see what's waiting for you, but the hive opens on the Board, and the page
listing it, For you, is one click away. This makes that page the hive's main page, at `/`, and renames it **Home**. The
Board moves to `/board`, and the header now reads **Home N · Board**. An old `/for-you` address is replaced by `/`.
Home also loses its old "For you" heading and its "N things are holding up a card…" line, so the list starts with the
first entry. The new name replaces "For you" wherever you read it: the header, Settings' notification text, a hint the
hive gives sessions, and the docs. Code names stay. The server already serves the page at any address outside `/api/`,
so no backend routing changes. The look is the approved mockup,
`docs/mockups/for-you-page-should-be-main-page-204f0b/index.html`, with one difference: the header link reads "Home",
not "For you".

## Outcome

**What you get:**

- Opening the hive at `/` shows Home, the page that was For you. The Board is at `/board`, and looks and works as it
  does today.
- The header's links read **Home N · Board**, in that order, and "Claude Hive" goes to Home.
- Home starts with its first entry, with no heading and no count line above it. The In progress column on its left
  starts level with that entry.
- An old `/for-you` link or bookmark still opens Home, and the address bar then reads `/`.
- Settings and the docs call the page Home. "For you" no longer appears anywhere you read.

**How to verify:**

- Open the hive's address with nothing after the port. You see Home with today's entries. The header reads "Home" with
  its count, then "Board", and Home is marked as the current page. There's no heading and no "holding up a card"
  line, and the In progress heading lines up with the top of the first entry.
- Click Board. The address is `/board` and the Board is unchanged: its heading, summary, layouts and Compact switch.
  Click "Claude Hive", and you're back on Home at `/`.
- Type `/for-you` into the address bar. Home opens and the address bar reads `/`. Browser Back doesn't return to
  `/for-you`.
- Open a card from a Home entry and press a lane action other than Stop. You're back on Home at `/`. Delete a card
  from its ☰ menu, and the Board opens. With no projects, "Add one on the Board" on Projects opens the Board. With
  nothing waiting, Home shows only "Nothing is waiting for you. Everything is running on its own." beside the column.
- On Settings, under What a notification says, the `{what}` placeholder reads "what it wants, as Home words it".

## Key decisions

- **Home at `/`, the Board at `/board`** (breaking). `main.tsx`'s `<Routes>` swap the two pages' addresses. A bookmark
  to `/` now opens Home, not the Board, and nothing redirects it, since `/` is Home's own address now. The brief
  accepts that. The page's other addresses (`/cards/…`, `/projects/…`, `/settings` and the rest) are unchanged.
- **`/for-you` is replaced by `/`** (new). Its route becomes `<Navigate to="/" replace />`, the page's first redirect
  route. With `replace`, an old bookmark leaves no dead history entry, and Home has one address, as the mockup shows.
  There's no `/home`: the main page's address is `/`.
- **The page is called Home wherever you read it, and keeps its code names** (diverges). The header, Settings'
  placeholder text, the hive's hint to sessions and the docs' prose say Home, so the page has one name for you.
  `ForYou.tsx`, `ForYouProvider`, `Hive.forYou()`, `FROM_FOR_YOU`, `--for-you-width` and `GET /api/for-you` stay, so
  the code's name for the page now differs from the one you read. Renaming them would touch dozens of files and tests
  for no change you'd see. The notification kind **Ready for you** keeps its name, because it names a kind, not the page.
- **Every link that meant the board now names `/board`** (reuses). The links stay plain path literals, as they are
  today. There are only a handful, listed under Design, so a shared route-constants module would be a new pattern for
  little gain. Links that meant For you, the Card page's back-to-Home navigation, now name `/`.
- **Home drops the old heading and count line, with no hidden heading in their place** (diverges). Every other
  top-level page opens with a visible `<h1>`. Home won't, deliberately, since the header's count already says what the
  line said. A screen reader still finds the page by the header's Home link, marked as the current page, and by the In
  progress column's `<h2>`. The page doesn't add a visually hidden `<h1>`: the page has no such class today, and it
  would be a new pattern for one page (see Open questions).
- **The In progress column no longer lines up with a title** (extends). Its heading's `min-height`, which made it as
  tall as the For you title beside it, is removed. The column then starts level with the first entry, as in the
  mockup. Nothing else in the column changes.
- **No backend routing or notification-link change** (reuses). `packages/backend/src/app.ts` already sends
  `index.html` for any path outside `/api/`, and Vite's dev server does the same, so `/board` works as it is.
  Notifications link only to `/cards/…` and `/projects/…/chat/…` (`notifications/index.ts`), which don't move.

## Goals

- Open the hive on what needs you.
- Keep the Board one click away, under its own address.
- Give the main page one name, Home, everywhere you read it.
- Lose the lines on Home that repeat the header's count.
- Keep every existing link and bookmark working, except a bookmark to `/` itself, which now opens Home.

## Non-goals

- The Board's heading, layouts, Compact switch and summary line. They stay as they are.
- Anything special for a first run with no projects. Home says nothing is waiting, and the Board is in the header.
- What Home lists, or how its entries and the In progress column work.
- A setting to choose which page the hive opens on.
- Renaming code: files, components, functions, CSS tokens, the API path, or the location state's `"for-you"` value.
  Existing changelog entries and specs keep "For you" too, since entries are never renamed.

## Design

### Routes (`packages/frontend/src/main.tsx`)

```tsx
<Route path="/" element={<ForYou />} />
<Route path="/board" element={<Board />} />
<Route path="/for-you" element={<Navigate to="/" replace />} />
```

The other routes stay as they are. `Navigate` comes from `react-router`, which the page already imports `Routes` and
`Route` from.

### Header (`components/Header.tsx`)

- **The order of the links:** Home first, then Board. Home is `<NavLink to="/" end>`. Its text is "Home", followed by
  the count pill as today, and its `aria-label` is `Home, N waiting` while anything waits. `end` keeps it from being
  current on every page. Board is `<NavLink to="/board">`.
- **"Claude Hive"** stays `<Link to="/">`, which now opens Home.
- **No style changes.** `Header.module.css`'s `.link` and `[aria-current="page"]` styling stays as it is.

### Links that name a page

| Where | Today | Becomes | Why |
| --- | --- | --- | --- |
| `pages/Card.tsx`, back to Home after a lane action | `navigate("/for-you")` | `navigate("/")` | Home's address. Still a push, not a replace (`2026-11-28-back-to-for-you`). |
| `components/DeleteCard.tsx`, a clean delete, and a card deleted elsewhere | `navigate("/")` ×2 | `navigate("/board")` | "Back to the board", as today. |
| `components/DeleteCard.tsx`, "Back to the board" after a delete that left something | `<Link to="/">` | `<Link to="/board">` | Its words say the Board. |
| `pages/Projects.tsx`, "No projects yet. Add one on the Board." | `<Link to="/">` | `<Link to="/board">` | Its words say the Board. |

`FROM_FOR_YOU` (`{ from: "for-you" }`, `components/fromForYou.ts`) is location state, not an address, and stays as it
is. `NewIdea`'s "Add one on the Board first." is plain text, with no link to change.

### Home's top (`pages/ForYou.tsx`, `ForYou.module.css`)

- **The list's first child goes.** That's the `<div>` holding `<h1>For you</h1>` and the count `<p>`. The `.list` then
  holds the error line, the empty line and the entries, in that order, as now. `.title` and `.subtitle` leave the
  stylesheet.
- **What stays:** the error line (`role="alert"`) and "Nothing is waiting for you. Everything is running on its own."
  keep their text, look and conditions. Neither names the page.
- **Before the first load,** the list is empty until the entries arrive. Today the heading showed during that wait.
  The header's Home link, marked current, still says where you are.

### In progress column (`components/InProgressColumn.module.css`)

- **`.heading` loses its `min-height`,** and the "Lines up with the For you title beside it" comment goes with it.
- **The rest of the column is unchanged:** its sticky top, its own scroll and its 60rem cut-off. `ForYou.module.css`'s
  grid and its matching 60rem query stay as they are.

### The name in texts outside the page

These are the only strings outside the header and the removed heading that name the page:

- **`packages/shared/src/notifications.ts`:** the `what` placeholder's description in `NOTIFY_PLACEHOLDERS`,
  "what it wants, in For you's words", becomes "what it wants, as Home words it". The words a notification sends
  don't change, only the description Settings shows.
- **`packages/backend/src/hive.ts`:** the ask-again hint for Chat about this says the person "often see[s] only your
  next question, in For you". That becomes "on Home".

Other "for you" strings are ordinary words, not the page's name, and stay as they are: "Nothing is waiting for you",
"Could not load what is waiting for you.", the Board's "7 waiting for you", Build's "Waits for you", and the
**Ready for you** notification kind. Code comments that say "For you" aren't swept. A comment in a block the build
touches anyway may be brought along.

### Docs

- **Every mention of the page as "For you" in prose becomes "Home"** in `docs/CONCEPT.md`, `docs/ARCHITECTURE.md`,
  `docs/DESIGN-PRINCIPLES.md`, `docs/mockups/README.md` and `docs/CLAUDE_TODO.md`, with its preposition fixed: "on
  Home", "a Home entry", "back to Home", DESIGN-PRINCIPLES' "Home's Open link", and the mockups README's page table
  and "The Home count". Code names stay as they are, such as `Hive.forYou()`, `/api/for-you` and the mockup file name
  `ForYou.dc.html`.
- **`docs/CONCEPT.md`, The Page:** the Home bullet moves above Board and opens with "the page the hive opens on". The
  Board bullet stays as it is otherwise. The Notifications section's "in For you's words" becomes "as Home words it",
  matching Settings.
- **`docs/ARCHITECTURE.md`:**
  - the overview diagram reads "Home · Board · Card · …";
  - the `pages/` comment in Project Structure lists Home first;
  - one bullet under Frontend gives the addresses and the name: Home at `/`, the Board at `/board`, `/for-you`
    replaced by `/`, and Home's code still named `ForYou`.
- **A changelog entry,** `docs/changelog/2026-11-30-home-is-the-main-page.md`. It cites `2026-11-27-for-you` and
  `2026-11-28-back-to-for-you`, says For you is now called Home with its code names kept, and notes that bookmarks to
  `/` now open Home.

## Open questions

- **Q:** After a clean Delete card, should the page go to the Board or to Home? **Default:** the Board, as today. That
  matches the "Back to the board" link shown when a delete leaves something behind, and the brief keeps links that
  meant the board on the Board.
- **Q:** Should Home keep a visually hidden `<h1>Home</h1>` for screen readers? **Default:** no. The header's current
  link already names the page, and a visually hidden class would be new to the page's styles for one use.

## Alternatives considered

- **Keep the page at `/for-you` and redirect `/` there.** That also opens the hive on it, but the main page would sit
  at a sub-address, every visit would add a redirect hop, and the Board would have no address of its own. Rejected for
  the brief's `/` and `/board`.
- **Keep `/for-you` as a second live route.** Rejected: one page with two addresses, and two candidates for the
  header's current link.
- **Other names for the page:** Needs you (the badge's words), Inbox and Waiting. You picked Home, since it says it's
  the main page.
- **Rename only the header link.** Rejected: the docs and Settings would keep calling the page For you, which gives it
  two names.
- **Rename the code too** (`Home.tsx`, `/api/home` and the rest). Rejected: dozens of files and tests change with
  nothing you'd see.
- **Shared route constants** (`paths.ts` with `HOME` and `BOARD`). Rejected for now: only five call sites, all listed
  above, and every other page address in the app is a literal.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** The work is about ten small files on one thread: routes, the header, the four links,
  Home's top, the column's heading and the two strings outside the page. Then come the tests that name those
  addresses, the removed heading or the old label, and the prose rename in five docs. This spec settles every edit,
  and the docs' wording needs the same reading of the spec as the code, so no chunk is worth a brief of its own.
