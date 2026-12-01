# Home says nothing when nothing waits

Home no longer shows "Nothing is waiting for you. Everything is running on its own." when nothing waits. That holds
in every layout and setting (Animation Off, When nothing waits for you or Always, below 60rem) and for screen readers
too: the list is simply empty.
Revisits `empty-home-comb` and `home-comb-backdrop`, whose specs kept the line as the comb's text.

## Detail
- A first load and an empty Home now look the same, an empty list, by choice: there is no `data-empty`, `aria-busy`,
  hidden copy or live region to tell them apart. Tests wait on the mocked `api.forYou` instead of on text.
- Old specs and mockups still quote the line, as a record of what was true then. `components/Comb.test.tsx` keeps
  "Nothing is waiting for you." as fixture text for a click on plain text, so a grep for the line finds it there.
