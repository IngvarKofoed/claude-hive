# A typed answer no longer leaves an option looking picked

On a session's question you can pick an option and also type in "Or answer in your own words". Only your words are
sent, because `buildAnswers` lets them win over a pick, but the picked button stays pressed. So the card looks like it
sends the pick, and it doesn't. This card makes a question's answer either your picks or your own words, never both on
screen. Typing words un-picks that question's options. Clicking an option empties that question's own-words field. The
rule lives as two small pure functions in `answers.ts`, beside `togglePick`, and the one question card every page uses
calls them. What the session gets when you answer doesn't change.

## Outcome

**What you get:**

- Typing in a question's "Or answer in your own words" un-picks that question's options, every one of them on a "Pick
  any that apply" question. What looks pressed is what Send sends.
- Clicking an option empties that question's own-words field, and the option is the answer.
- In a card with several questions, each is on its own: typing in one leaves another's picks pressed.
- It's the same on the card page, on Home and in project chats, on the spec keeper's questions and on a question that
  offers Send & sign off.

**How to verify:**

- On a session's question, click an option, then type "Something else" in its own-words field. The option is no longer
  pressed. Press Send: your chat bubble says "Something else".
- Type in a question's field, then click an option. The field empties, the option is pressed, and Send sends the
  option's label.
- On a card with two questions, pick an option in the first and type in the second's field. The first's option stays
  pressed. Send sends the pick for the first and your words for the second.
- On a "Pick any that apply" question with two options picked, type a word in its field: both un-pick. Typing only
  spaces un-picks nothing.

## Key decisions

- **The rule lives in `answers.ts`** (extends). Two pure functions join `togglePick` there, `pickOption` and
  `typeOwnWords`, each taking the card's `QuestionInput` and returning the next one. `QuestionCard` in
  `PendingCard.tsx` calls them from the option's `onClick` and the field's `onChange` instead of building the state
  inline. The module already holds how picks and words become answers, and its tests sit there, which is where the
  brief wants the new ones.
- **The state itself never holds both** (new). Clearing happens when you click or type, in `QuestionInput`, not when
  the card is drawn. So `aria-pressed`, which reads `input.picks`, is true to what `buildAnswers` sends, with no extra
  check at render.
- **Blank words don't un-pick** (extends `buildAnswers`' trim). Typing only spaces leaves the picks alone, because
  `buildAnswers` already ignores blank words: they aren't an answer, so they don't replace one. The first character
  that isn't a space un-picks.
- **Cleared picks don't come back** (new). Emptying the field again leaves the question unanswered, with nothing
  pressed, and Send greyed until you pick or type. A pick you cleared by typing is gone; one click picks it again.
- **`buildAnswers` keeps "your own words win"** (reuses). The card can no longer reach a state with both, but the rule
  stays as the tie-break, so `buildAnswers`, `isComplete` and the `{ answers }` body are unchanged.
- **One fix for every place** (reuses `PendingCard`). The card page's chat and project chats render it through
  `ChatLog.tsx`, Home through `ForYouEntry.tsx`. Nothing outside the question card changes.

## Goals

- What looks picked on a question is what Send sends.
- The fix reaches every page that shows a session's or the spec keeper's question.

## Non-goals

- What the session gets: still one answer per question, picks joined with ", " or your words, as today.
- Sending a pick and your words together.
- Chat about this and the reply box. Back to the question still restores the card as you left it.
- Permission cards (Allow / Deny).
- How the question card looks: no style, token or text changes.

## Design

### The two transitions

`QuestionInput` keeps its shape, `{ picks, free }`, keyed by the question's text. Two functions in
`packages/frontend/src/components/answers.ts` make every change to it:

```ts
/** A click on an option: toggle it, and empty this question's own words. */
export function pickOption(input: QuestionInput, q: Question, label: string): QuestionInput {
  const picks = togglePick(input.picks[q.question] ?? [], label, q.multiSelect);
  return { picks: { ...input.picks, [q.question]: picks }, free: { ...input.free, [q.question]: "" } };
}

/** Typing in this question's field: keep the text as typed, and un-pick every option once it isn't blank. */
export function typeOwnWords(input: QuestionInput, q: Question, text: string): QuestionInput {
  const picks = text.trim() === "" ? input.picks : { ...input.picks, [q.question]: [] };
  return { picks, free: { ...input.free, [q.question]: text } };
}
```

- **Every option click empties the field,** the click that un-picks included. That click can only come when the field
  is empty or blank, since words would already have un-picked the option, so it changes nothing you can see.
- **The field keeps exactly what you typed,** spaces and all. Only `buildAnswers` trims, as today.
- **Only the question you touched changes.** Every other question's picks and words are copied as they are.

### The question card

In `QuestionCard`, the option button's `onClick` becomes `setInput((prev) => pickOption(prev, q, option.label))` and
the field's `onChange` becomes `setInput((prev) => typeOwnWords(prev, q, event.target.value))`. The button's
`aria-pressed`, the field's `value`, `buildAnswers`, `isComplete` and both Send buttons stay as they are: they already
read `input`, which now never holds both. The card is still keyed by the item's id, so a new question starts empty.

An input method's composing text arrives through `onChange` like any typing, so a word being composed un-picks too.

### Tests

`answers.test.ts` gets cases for both functions next to the existing `buildAnswers` and `togglePick` ones: typing
un-picks a single-select and every pick on a multi-select, blank text doesn't, a click empties the field, another
question is untouched, and emptying the field brings nothing back. `PendingCard.test.tsx` gets one case that drives the
real card both ways and checks `aria-pressed`, the field's value and the body Send posts.

## Open questions

- **Q:** Should emptying the own-words field bring back the picks your typing cleared? **Default:** no. The brief has
  your words replace the picks; bringing them back would mean the card remembers an answer you can't see, which is the
  kind of hidden state this card removes.

## Alternatives considered

- **Work out "pressed" when the card is drawn** (pressed only while the field is blank). One line in the button, but
  the state would still hold both, and emptying the field would press a pick again that you thought was gone.
- **Grey out the options while the field has words.** It also keeps the screen honest, but makes you empty the field
  before you can pick, where the brief has a click win and clear the words.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Two small source files and their two test files on one code path, with the functions
  given in the spec. Nothing to hand off, and nothing to interpret that Opus would do better.
