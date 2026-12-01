# "(Recommended)" inside the spec keeper's button

When the spec keeper asks you about a spec issue, its recommended choice is an outlined button with a separate
**Recommended** tag beside it. Claude Code, and the sessions' own questions in the hive, show the same thing as
"(Recommended)" at the end of the button's label. This card makes the spec keeper's question do the same. The page
adds " (Recommended)" to the recommended button's text, and drops the outline and the tag, so the button looks like
the other one. Only the button's text changes. The option's label, and so your answer and where the card goes, stay
exactly as they are. The `--color-recommended` token goes with the outline. The look is the approved mockup,
`docs/mockups/spec-issue-fd1042/check.html`, with the same question card on `build.html` and `home.html`.

## Outcome

**What you get:**

- The spec keeper's recommended button reads, for example, **Keep it as built (Recommended)**, with the word inside
  the button. No tag sits beside it.
- The recommended button looks like the other choice: the same border and text color, with no outline, in light and
  dark. It fills only when you pick it, as any choice does.
- It looks the same in Check's chat, in Build (a blocked build's **Change the spec (Recommended)**) and on Home.
- Your answer is still the bare choice, so the card moves exactly as before.

**How to verify:**

- With a card in Check whose spec keeper asks you about an issue, the recommended button reads "… (Recommended)", no
  Recommended tag shows anywhere on the question, and the two buttons have the same border and text color. Switch
  Settings to Dark: still no outline.
- Pick the recommended button and press Send. The chat shows your answer as the bare choice ("Keep it as built"),
  and the card goes where that answer sent it before this change.
- Under the buttons, each choice's line starts with its bare label ("Keep it as built: …"), with no "(Recommended)".
- The same question on Home, and a blocked build's question in Build, look and answer the same way.

## Key decisions

- **The page adds the word, the hive doesn't** (extends `PendingCard`). The keeper's options keep their bare labels
  (`KEEP_AS_BUILT`, `CHANGE_THE_CODE`, `CHANGE_THE_SPEC`, `KEEP_THE_SPEC` in `hive.ts`). The question card puts
  " (Recommended)" after the label only in the button's text, for the option named by `explained[n].recommended`,
  which already marks it today. Picks still store `option.label`. `answerKeeper` matches your answer to those labels
  exactly (`given === keepLabel`), so it, the stored item and the backend don't change.
- **The recommended button is an ordinary compact `Button`** (diverges from `2026-11-29-keeper-questions-in-plain-words`).
  That change gave it an outline in `--color-recommended` and a `Badge` beside it. Both go, as the person chose in
  Refine, so the button looks like the others, as in Claude Code. A pick still fills it through `aria-pressed`.
- **The button's name includes "(Recommended)"** (diverges from the same entry). The earlier change kept the name as
  the bare label and linked the badge with `aria-describedby`. Now the word is the button's own text, so a screen
  reader hears "Keep it as built (Recommended)", the same as a session's own question whose label carries the word.
  `aria-describedby` and the `useId` behind it go.
- **Only keeper questions with plain words get the word** (reuses the `explained` rule). An option is marked only
  when its question has an `explained` entry, as today. A spec keeper question from before plain words keeps no mark
  and still says it in the line under the buttons ("The spec keeper recommends this. …"). A session's own question
  has no `explained` and already carries "(Recommended)" in its labels, so it's untouched.
- **`--color-recommended` goes** (breaking). It's a role token in `DESIGN-PRINCIPLES.md`'s dark theme list and in
  `styles/rules.test.ts`'s list of role tokens. Its only reader is `PendingCard.module.css`. All three change in this
  card, so nothing is left that depends on it.

## Goals

- One look for "recommended" across the hive: the word in the button's label, as Claude Code shows it.
- No change to what you answer or where the card goes.

## Non-goals

- Questions the sessions ask themselves: they already write "(Recommended)" into their own labels.
- Spec keeper questions from before plain words: they keep no mark, and still say it in the line under the buttons.
- Which option the spec keeper recommends, and its place first in the list.
- Picking the recommended option for you in advance.
- Rewriting earlier specs that describe the outline (`2026-11-29-readable-spec-keeper-questions`,
  `2026-11-29-dark-theme-chosen-in-settings`). They stay as written; the changelog entry says what changed.

## Design

### The question card

All three places render the same `QuestionCard` in `packages/frontend/src/components/PendingCard.tsx`: Check's and
Build's chats through `ChatLog.tsx`, Home through `ForYouEntry.tsx`. So one change covers all three.

In the option loop, `recommended` stays as it is (`e !== null && option.label === e.recommended`). The button changes:

- Its text is `option.label`, plus " (Recommended)" when `recommended`. One space, then the word in parentheses, as
  Claude Code writes it.
- No `className` for recommended, and no `aria-describedby`.
- No `<span className={styles.choice}>` wrapper and no `Badge`: every option returns its button alone.

What stays as it is: `key`, `aria-pressed`, `title` (the option's description), the `onClick` that toggles
`option.label`, and the line under the buttons, which writes `<strong>{o.label}:</strong>` with the bare label.

`useId` and `badgeId`, and the `Badge` import, go from `PendingCard.tsx`, since nothing else in it uses them.
`.choice` and `.recommended` go from `PendingCard.module.css`.

### Tokens and docs

- `packages/frontend/src/styles/tokens.css`: `--color-recommended` and its comment go from the light `:root` block,
  and its line goes from the dark block. The dark block's text comment, "Links, the focus ring and the recommended
  outline are soft white too", loses "and the recommended outline".
- `packages/frontend/src/styles/rules.test.ts`: `--color-recommended` leaves the list of role tokens the light set must
  define.
- `docs/DESIGN-PRINCIPLES.md`: the bullet "**`--color-recommended`** outlines a question's recommended option." goes
  from the dark theme's list of role tokens.
- `ARCHITECTURE.md` and `CONCEPT.md` don't change: `explained` still holds the recommended option's label, and
  neither describes the outline.

### Changelog

A new entry, `docs/changelog/2026-11-30-recommended-in-the-button-label.md`. It says this reverses the outline and the
Recommended tag from `2026-11-29-keeper-questions-in-plain-words`, and drops the dark value of `--color-recommended`
that `2026-11-30-dark-theme` set.

## Open questions

- **Q:** Does the button still read "(Recommended)" once you pick it? **Default:** yes. The word names the option,
  as in a session's own question, and the fill already shows it's picked.

## Alternatives considered

- **Write "(Recommended)" into the option's label in `keeperQuestion`.** Then your answer would carry the word, so
  `answerKeeper`'s exact match and the line under the buttons would have to strip it, and questions already waiting
  would look different from new ones. Rejected: the page adding it keeps the answer and the backend as they are.
- **Keep the outline, drop only the tag.** Rejected in Refine: the person chose no outline, as in Claude Code.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent: the hive's Opus 5.5 developer does it itself.** One component and its stylesheet, the token in
  `tokens.css` and `rules.test.ts`, the tests in `PendingCard.test.tsx` and `ForYouEntry.test.tsx` that look for the
  badge or the bare button name, one line in `DESIGN-PRINCIPLES.md`, and the changelog entry. The work is
  Sonnet-level, but it's one short thread with nothing worth handing off.
