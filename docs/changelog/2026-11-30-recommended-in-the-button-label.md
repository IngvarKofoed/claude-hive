# "(Recommended)" in the spec keeper's button label

The spec keeper's recommended choice now reads "Keep it as built (Recommended)", the word inside the button, as
Claude Code and the sessions' own questions write it. No outline and no Recommended tag: it looks like the other
choice until you pick it. Your answer is still the bare label, so where the card goes doesn't change. Built to
`docs/specs/2026-11-30-recommended-inside-the-spec-keeper-s-but.md`.

## Detail
- **Reverses the outline and the Recommended badge from `2026-11-29-keeper-questions-in-plain-words`,** and the
  badge's `aria-describedby` link. The button's accessible name now includes "(Recommended)", the same as a session's
  own question whose label carries the word.
- **`--color-recommended` is gone,** light and dark (the dark value came from `2026-11-30-dark-theme`): from
  `tokens.css`, the role-token list in `styles/rules.test.ts`, and `DESIGN-PRINCIPLES.md`. The card's mockup folder
  keeps its own copy of `tokens.css` as the approved reference.
- **The page adds the word, only for the option `explained[n].recommended` names.** A keeper question from before
  plain words has no `explained`, so it gets no mark and still says it in the line under the buttons. A session's own
  question is untouched: its label already carries the word, and it isn't doubled.
- **The button keeps the word once picked;** the fill shows the pick. The description lines under the buttons keep
  the bare label ("Keep it as built: …").
- **Rejected: writing "(Recommended)" into the label in `keeperQuestion`.** `answerKeeper` matches your answer to the
  labels exactly, so it and the description lines would have to strip the word, and questions already waiting would
  look different from new ones.
- **Verified in the running page** on a seeded database: Check's and Build's card pages and Home, in light and dark,
  showed the word inside the button, no tag, and the same border and text color on both buttons; picking filled it
  and kept the word; Send on the Check card posted the bare "Keep it as built". Send on a blocked build's question
  wasn't pressed there, since it starts a real keeper turn; the component test covers its bare answer.
