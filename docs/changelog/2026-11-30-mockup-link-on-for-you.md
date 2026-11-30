# Mockup link on Home

A Mockup entry on Home now has **Open the mockup ↗**, which opens the designer's current mockup in a new tab, the
same address as the card page's link. Before the designer names a mockup, it says **No mockup yet**, muted. It sits
where a Try it entry has its app's link (`2026-11-29-try-it-on-for-you`), and follows a new `set_mockup` without a reload.
Spec: `docs/specs/2026-11-30-mockup-entry-on-for-you-links-to-the-moc.md`.

## Detail
- **The page builds this link, not the server,** unlike `ForYouItem.app`. `ForYouItem.mockup` carries the card's
  `MockupInfo` (null outside Mockup), and the entry runs it through `openMockupHref` in
  `frontend/src/components/mockupLink.ts`. The card page's `MockupPanel` uses the same helper and the same
  `OPEN_MOCKUP` label, so the two links can't drift. Rejected: a server-worded `{ url } | { line }` like `app`, which
  would have built the `/api/cards/:id/mockup/…` path in the backend as well as in `api/client.ts`.
- **The line is decided on the card's lane,** not on whether `mockup` is set, so a Mockup card with no stored mockup
  still says No mockup yet. It shows on every kind of Mockup entry, stuck and question included, before the error line
  and the buttons.
- **`ForYouProvider` reloads on every `mockup.updated`.** Rejected: keying it per card like `app.updated`, since the
  event is rare.
- **The entry's link is plain weight and the card page's is semibold,** as in the approved mockup. No new CSS: the
  entry reuses `.app` and `.appLine`.
- **Known gap:** a pages mockup whose folder was emptied still links to its old page, which 404s, as the card page's
  link does.
- **Verified in the browser** with the built page on port 5210, on a scratch database with a throwaway repo and three
  Mockup cards put in place by hand. No Claude session ran. Seen: a pages mockup's entry linked
  `/api/cards/a/mockup/index.html`, the same as its card page, and the click opened the page in a new tab. A Claude
  Design mockup's entry linked the `https://claude.ai/…` address itself. A question asked before any mockup showed No
  mockup yet under the question card. No console errors, and every request returned 200. **Not driven in the
  browser:** the link following a new `set_mockup` without a reload, which needs a live designer turn. The backend
  `Hive.forYou` test and the `ForYouProvider` `mockup.updated` test cover it.
