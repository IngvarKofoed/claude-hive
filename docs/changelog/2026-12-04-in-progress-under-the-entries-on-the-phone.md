# In progress sits under the entries on the phone

On the phone, Home's In progress sits right under the entries, an error line or the "No projects yet" line, and 12px
under the header when nothing waits. The grid's rows pack at the top and an empty list takes no row. Windows wider
than 40rem are unchanged.

## Detail
- Spec: `docs/specs/2026-12-04-no-empty-space-above-projects-on-the-pho.md`. Two rules in the phone block of
  `ForYou.module.css`: `align-content: start` on `.main` and `.list:empty { display: none; }`.
- Rejected rendering the list only when it holds something: it changes the DOM at every width and breaks
  `ForYou.test.tsx`'s `main > div:last-child` reads.
- Rejected dropping `flex: 1` on the phone: `<main>` would end under In progress, and a click below it would miss the
  comb.
- The grid's 16px gap above In progress goes with the empty list's row, by choice, made in Refine.
- Still binds: `.list:empty` relies on the list rendering no nodes at all when nothing is listed. A future
  always-present child or whitespace text would bring the gap back. `ForYou.test.tsx` pins this (empty while loading
  and with nothing waiting, not empty with an entry, an error or "No projects yet"); `styles/phoneHome.test.ts` pins
  the CSS.
- Checked in a browser at 390x844 and 1280x900, not on a real iPhone.
