# Mockup entry on For you links to the mockup

A Mockup entry on For you offers Good and its Keep or Don't keep choice, but you can't see the mockup from the entry,
so you open the card to look at it. A Try it entry already links to the card's running app
(`docs/specs/2026-11-29-accept-and-the-app-s-link-on-for-you.md`). This card gives a Mockup entry the same kind of
link. Each Mockup entry gets one link, **Open the mockup ↗**, the same words as on the card page, which opens the
designer's current mockup in a new tab. Until the designer has named a mockup, a muted **No mockup yet** line shows
where the link goes. The server puts the card's `MockupInfo` on the entry. The page builds the link from it with the
same helper the card page's Mockup panel uses, so the two links can't drift apart. The look is the approved mockup,
`docs/mockups/try-it-in-for-you-should-have-link-acfe2a/index.html`.

## Outcome

**What you get:**

- **Open the mockup ↗ on every Mockup entry** in For you, under the entry's line or its question and above the
  buttons. It opens the designer's current mockup in a new tab. Pages open through the hive's sandboxed mockup
  route, and a Claude Design link opens as it is.
- **No mockup yet**, muted, in the link's place until the designer names a mockup with `set_mockup`.
- **The link stays current without a page reload.** When the designer names another mockup, the entry links to the
  new one.

**How to verify:**

- With a card in Mockup whose designer has named a page, open For you. The entry shows "Reply to the designer, or say
  Good.", then **Open the mockup ↗**. Clicking it opens the page in a new tab, at the same address as the card page's
  Open the mockup ↗.
- Paste a Claude Design `https://` link in the Mockup chat and have the designer name it. The entry's link opens that
  address itself, not a hive route.
- With a card in Mockup whose designer asks you a question before naming any mockup, the entry shows the question
  and, under it, "No mockup yet" in muted text.
- Keep For you open in one tab and the card page in another. Ask the designer, in the card's chat, to name a different
  page. When its turn ends, the entry links to the new page without a reload.

## Key decisions

- **The entry carries the card's `MockupInfo`** (extends `ForYouItem`). `ForYouItem` gets
  `mockup: MockupInfo | null`, filled for a card in Mockup and null elsewhere. `Hive.forYou()` already computes
  `this.mockupInfo(card)` for every card, because Keep's greyed reason needs it, so the change adds no new read.
- **The page builds the link, not the server** (diverges from `ForYouItem.app`). The Try it link is worded by the
  server (`entryApp`), and the 2026-11-29 spec gave "the server words every entry" as a reason. This entry works the
  other way. A pages link is the hive's own `/api/cards/:id/mockup/…` path, which `mockupPageHref` in
  `frontend/src/api/client.ts` already builds. If the server built it too, the logic would exist twice, and the entry's
  link could stop matching the card page's. A mockup also needs no process states worked out.
- **One helper for both links** (extends `MockupPanel`). The label and the href logic move out of `MockupPanel.tsx`
  into a small shared module: the label `OPEN_MOCKUP = "Open the mockup ↗"`, and
  `openMockupHref(cardId, mockup)`, which returns a link's own URL, or the mockup route's path for pages, or null
  before any `set_mockup`. Both `MockupPanel` and the entry use it.
- **The link looks like Try it's app link** (reuses). Plain link text in the entry's `.app` style, and "No mockup yet"
  in its muted `.appLine` style. The card page's link is semibold, and the entry's isn't. That is the designer's
  choice in the approved mockup. No new CSS.
- **Every Mockup entry gets the line** (reuses the `app` rule). The entry shows the line whatever its kind: your turn,
  a question, a permission or stuck. It sits after the line or the question card, as Try it's app line does. The
  entry checks the card's lane, not whether `mockup` is set, so a Mockup card with no stored mockup still says "No
  mockup yet".
- **For you reloads on `mockup.updated`** (extends `ForYouProvider`). The event fires on `set_mockup`, at the end of
  each designer turn, and on Good and Keep it after all. That is a few times a turn at most, so the provider reloads
  on every one, with none of the per-card keying that `app.updated` needs.

## Goals

- See the designer's mockup from For you, and say Good there, without opening the card.
- One link, with the card page's words and target, and no second way to build it.

## Non-goals

- Showing the mockup inside For you, as a preview or a screenshot.
- Mockup versions and Pick a version, which aren't built yet.
- Commenting on the mockup from For you.
- Any change to the Try it link, to the card page's Mockup panel as you see it, or to Good's and Keep's rules.
- A link on entries outside Mockup, such as a Spec entry linking to a mockup that was kept.

## Design

### The server

In `Hive.forYou()` (`backend/src/hive.ts`) the item gets
`mockup: card.lane === "mockup" ? input.mockup : null`, where `input.mockup` is the `MockupInfo` the lane actions
already read. `ForYouItem` in `packages/shared/src/index.ts` gets the field and a doc comment that names this spec. The
notifier reads `Hive.forYou()` too, but it keys its waits on the card and `since`, so the new field sends no new
notification.

### The link

The new module, say `frontend/src/components/mockupLink.ts`, holds the label and the href:

```ts
export const OPEN_MOCKUP = "Open the mockup ↗";
/** Where Open the mockup goes: a link as it is, pages through the hive's mockup route; null before any set_mockup. */
export function openMockupHref(cardId: string, mockup: Pick<MockupInfo, "folder" | "current"> | null): string | null
```

For `{ kind: "pages", page }` it returns `mockupPageHref(cardId, mockup, page)`, which cuts the folder off and
encodes each segment, as today. `MockupPanel`'s `OpenLink` and its two callers switch to it, and the panel looks the
same as before. The look-back's link keeps its own text, the URL.

### The entry

`ForYouEntry.tsx` gets a `MockupLine`, next to `AppLine`, rendered when `item.card.lane === "mockup"`:

- **A href:** `<a href target="_blank" rel="noopener">Open the mockup ↗</a>` in a `<p>` with the `.app` class. It uses
  the same `rel` as the card page's link.
- **No href:** `<p>` with the `.appLine` class: "No mockup yet".

It goes where `AppLine` goes, after the text line or the `PendingCard` and before the error line and the buttons.
Good · keep in docs/mockups stays greyed with "Keep needs a mockup: the designer hasn't named one yet." while there's
no mockup, from the shared lane actions as now. No other entry changes.

### Keeping it live

`ForYouProvider` in `frontend/src/components/forYou.tsx` adds `mockup.updated` to the events that reload the list.
The designer usually calls `set_mockup` mid-turn, while the card is ▶ working and off the list. So in practice the
link updates when the turn ends, through the `card.updated` reload that already happens. The new event covers the
cases where `mockup.updated` comes without a `card.updated`, and it doesn't rely on which of the two arrives first.

### Docs

- **CONCEPT.md, The Page, For you:** after the Try it sentence, add "A Mockup entry links to the designer's current
  mockup, or says there's none yet."
- **CONCEPT.md, Mockups:** "the card links to them" becomes "the card and its For you entry link to them".
- **ARCHITECTURE.md, API:** the For you line becomes "each with its lane actions and, in Try it, its app, and in
  Mockup, its mockup".
- **A changelog entry,** `docs/changelog/2026-11-30-mockup-link-on-for-you.md`. It cites
  `2026-11-29-try-it-on-for-you` for the link it copies, and records that the page builds this link, not the server.

## Open questions

- **Q:** A pages mockup whose folder the designer emptied still has its `current` page, so the link would open a 404.
  Should the entry say something else? **Default:** no, show the link as the card page does. Keep's greyed reason
  already says "There's nothing to keep: the mockup's folder is empty."
- **Q:** Should a stuck Mockup entry (a designer turn that failed) show the link? **Default:** yes. The mockup is still
  there to look at, and Try it's app line shows on every Try it entry too.

## Alternatives considered

- **The server words it, as `{ url } | { line }` like `app`.** Rejected. The backend would build the page's `/api/…`
  path, which the frontend's api client owns, and a change to one copy could leave the entry's link and the card
  page's link pointing at different places.
- **Reload only when `current` changed, keyed per card like `app.updated`.** Rejected. `mockup.updated` is rare, so
  keying it would add state and save nothing.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent: the hive's Opus 5.5 developer does it itself.** It's about six small edits on one thread: the shared
  `ForYouItem`, one line in `Hive.forYou()`, the helper pulled out of `MockupPanel`, the entry's `MockupLine`, the
  provider's event list, and the docs with the changelog. All of them hang on the field's shape. The work is
  Sonnet-level, but a subagent would need most of this spec to do any one part.
