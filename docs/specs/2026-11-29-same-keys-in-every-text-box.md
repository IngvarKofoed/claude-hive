# Same keys in every text box

Every text box on the page that can hold more than one line gets the same keys: Enter and Cmd+Enter (Mac) /
Ctrl+Enter (Windows) press the box's button, and Shift+Enter makes a new line. Today only the three chat boxes do
this, each with its own copy of the key check, while New idea, the Ideas lane's editor, Make it an idea and Try it's
feedback can't be sent from the keyboard at all. The rule moves into one shared building block, `TextBox` in
`components/ui/`, and is written down in a new `docs/DESIGN-PRINCIPLES.md`, which also takes over the styling rules
from ARCHITECTURE.md's Frontend section, so the next UI rule has a place to go.

## Outcome

**What you get:**

- Enter sends from every multi-line box: the card's reply box, the project chat, Chat about this (card page and For
  you), New idea (Add), the Ideas lane's editor (Save), Make it an idea (Add) and Try it's feedback (Send back).
  Cmd/Ctrl+Enter does the same; Shift+Enter makes a new line.
- While a box's button is greyed out, Enter does nothing at all: no send and no new line.
- `docs/DESIGN-PRINCIPLES.md`: the keyboard rule and the styling rules, listed in CLAUDE.md as a source of truth
  beside CONCEPT.md and ARCHITECTURE.md.

**How to verify:**

- In each of the seven boxes, type a line, press Shift+Enter, type another, press Enter: the two-line text is sent,
  added or saved exactly as its button would (New idea closes and the card shows in Ideas; Try it shows "The spec
  keeper is reading your feedback…"). Cmd+Enter does the same.
- With the button greyed out (an empty box, New idea with no title, the Ideas editor with nothing changed), press
  Enter: nothing happens and the text gets no new line.
- With a Japanese input source, type a word and press Enter to pick it: the word is committed and nothing is sent.
- Open `docs/DESIGN-PRINCIPLES.md`: it has the keyboard rule and every styling rule that was in ARCHITECTURE.md's
  Frontend section, which now only points to it.

## Key decisions

- **One `TextBox` building block** (extends). A new `components/ui/TextBox.tsx` wraps `<textarea>` with two props
  of its own, `onSend` and `canSend`, beside the shared Button, Chip and Panel. A component rather than a key
  handler helper, because a component is what a new screen reaches for, and a bare `<textarea>` can be caught.
- **Enter is gated by the button's own state** (new). Each box computes one `canSend` and passes it to both its
  button (`disabled={!canSend}`) and its `TextBox`, so Enter and the button can't disagree. Enter always prevents
  the browser's default, so a greyed-out button means Enter adds no line either.
- **Enter calls the button's action, never the form's submit** (reuses). The chat boxes already call `send()`
  directly. `form.requestSubmit()` ignores a disabled submit button, and four of the seven boxes aren't in a form.
- **Shift is the only new-line modifier** (reuses). Every other Enter, plain or with Cmd, Ctrl or Alt, sends. That's
  the check all three chat boxes run today (`key === "Enter" && !shiftKey`), so they don't change.
- **The IME guard also checks `keyCode === 229`** (extends). Today's `isComposing` check misses Safari, which ends
  the composition before the Enter's keydown arrives; 229 is what that keydown carries.
- **A source check keeps bare textareas out** (new). A frontend test fails on any `<textarea` in
  `packages/frontend/src` outside `ui/TextBox.tsx`. The repo has no linter, and this is what makes "a new box gets
  the rule" hold after this card.
- **A third source-of-truth doc** (new). `docs/DESIGN-PRINCIPLES.md` holds how the page looks and behaves. The
  Frontend section's rules move there as they are, ARCHITECTURE.md keeps a one-line pointer, and CLAUDE.md
  @-includes it next to the other two.

## Goals

- One keyboard rule for every multi-line box, held in one place in the code.
- A box added later gets the rule by using `TextBox`, and a test says so when it doesn't.
- A doc where page-wide UI rules live, so they stop being decided again per screen.

## Non-goals

- A key hint under or in the boxes.
- One-line fields (Title, project path, the Ideas cell, the own-words field on a question).
- Other UI rules that need tidying: the doc has room for them, but they come as cards of their own.
- Custom key bindings, or a setting for the keys.
- One look for all text boxes. Each keeps its own class and styling; `TextBox` adds none.

## Design

### `TextBox`

`components/ui/TextBox.tsx` takes every `<textarea>` prop plus:

- `onSend: () => void`: what the box's button does.
- `canSend: boolean`: whether the button is enabled right now.

It renders a plain `<textarea>` with the caller's props (className, rows, value, onChange, disabled, id, aria-label,
autoFocus, and `ref`, which React 19 passes as a prop, so NewIdea's `textRef` focus keeps working). Its keydown:

```ts
if (event.key !== "Enter" || event.shiftKey) return;            // Shift+Enter: the browser's new line
if (event.nativeEvent.isComposing || event.keyCode === 229) return; // an IME is picking a word
event.preventDefault();
if (canSend) onSend();
```

A caller's own `onKeyDown`, if one is ever passed, runs first, and a `preventDefault()` in it skips the rule. None
of the seven boxes passes one. `TextBox` has no CSS module: the boxes look exactly as they do now.

### The seven boxes

Each box swaps `<textarea>` for `<TextBox>` and pulls its button's enabled state into one `canSend` used by both.
The three chat boxes drop their own `onKeyDown`.

| Box | File | Enter does | `canSend` (today's button state) |
| --- | --- | --- | --- |
| Card reply box | `Chat.tsx` | `send()` | `!closed && text.trim() !== ""` |
| Project chat | `ProjectChatPane.tsx` | `send()` | `!drafting && text.trim() !== ""` |
| Chat about this, card page and For you | `PendingCard.tsx` | `sendChat()` | `message.trim() !== "" && !sending` |
| New idea | `NewIdea.tsx` | `add()` | `canAdd` |
| Ideas lane's editor | `IdeaPanel.tsx` | Save's `run(save, …)` | `!busy && changed && filled` |
| Make it an idea | `IdeaDraftForm.tsx` | Add's `run(api.newCard…)` | `!busy && !drafting && filled` |
| Try it's feedback | `TryItPanel.tsx` | Send back's `run("send-back", …)` | `!busy && sendBack.enabled` |

- **The Ideas editor's Enter presses Save,** not Start, though Start is the primary button: Save is the box's own
  action, and Start moves the card.
- **Try it's Enter presses Send back,** a lane action, through the same `run` as the button, so it reports to the
  lane-action context and returns to For you as a click would. Send back can't be pulled back: a half-written one
  that goes off by mistake is fixed with a second Send back once the card is in Try it again. You chose this
  knowing that, after the review raised it.

### Keeping it that way

A test beside `TextBox` reads every `.tsx` under `packages/frontend/src` (tests left out) and fails, naming the
file, when one other than `ui/TextBox.tsx` contains `<textarea`. Its message says to use `TextBox`. Tests of the
key rule itself (Enter, Cmd+Enter, Shift+Enter, greyed out, IME) live on `TextBox`, and the existing Enter tests in
`Chat.test.tsx` and `PendingCard.test.tsx` keep passing.

### `docs/DESIGN-PRINCIPLES.md`

A new doc, "Claude Hive — Design principles": how the page looks and behaves on every screen. Its short opening
says new page-wide UI rules go here, and that code which breaks one is a mismatch to point out, as with the other
two docs. Two sections:

- **Look:** ARCHITECTURE.md's Frontend section, moved as it is: the mockup as the source of the look, tokens as the
  only place for a raw value, role names and the project-palette exception, `data-project-color`, CSS Modules, no
  inline styles, shared building blocks in `components/ui/` (now listing the text box), and a second theme.
- **Keys:** every multi-line text box is a `TextBox`. Enter and Cmd+Enter / Ctrl+Enter press its button, Shift+Enter
  makes a new line, Enter does nothing while the button is greyed out, and an IME's Enter only picks the word.
  One-line fields keep the browser's own Enter.

The pointers to it:

- **ARCHITECTURE.md:** the Frontend section becomes one line pointing to the new doc. Project Structure's
  `components/ui/` line adds "text box".
- **CLAUDE.md:** "These two docs" becomes three, with `@docs/DESIGN-PRINCIPLES.md — how the page looks and behaves.`
  beside the other two.
- **`docs/mockups/README.md`:** its line sending the reader to "the CSS rules in `ARCHITECTURE.md`, under Frontend"
  points to the new doc instead.

## Open questions

- **Q:** Three one-line fields do nothing on Enter today, because they sit outside a form: the Ideas editor's Title,
  Make it an idea's Title, and the own-words field on a question. Should this card give them Enter too?
  **Default:** no. The brief keeps one-line fields out; the gap goes on a card of its own.
- **Q:** The card reply box and the project chat have no "sending" state, so two fast Enters (or clicks) can send a
  message twice. Fix it here? **Default:** no. The brief says the chat boxes keep working as today, and the button
  has the same gap.
- **Q:** The doc's name. **Default:** `docs/DESIGN-PRINCIPLES.md`, upper case like CONCEPT.md and ARCHITECTURE.md.

## Alternatives considered

- **A shared key handler helper** (`sendOnEnter(send, canSend)`) instead of a component. Smaller, but a box that
  forgets it looks exactly like one that uses it, and there's nothing to check for. Rejected.
- **Cmd/Ctrl+Enter for a new line,** as the idea first said. Changed in Refine to Shift+Enter, which the chat boxes
  already use.
- **Enter makes a new line in Try it's feedback,** and only Cmd/Ctrl+Enter sends, since its button moves the card
  and can't be pulled back. Rejected in Refine, and again after the review: one rule in every box.
- **A key hint** ("Enter sends · Shift+Enter for a new line") on the four boxes whose Enter changes, or on Try it
  alone. Rejected after the review: no hint, as decided in Refine.
- **Stop or Edit while the spec keeper reads Try it's feedback,** so a Send back that went off by mistake can be
  pulled back. Rejected after the review: a second Send back fixes it.
- **Putting the rules in ARCHITECTURE.md.** Rejected in Refine: how the page looks and behaves is its own subject,
  and more rules are coming.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk, in parallel.** The lead builds `ui/TextBox.tsx`, its tests and the source
  check, then moves the seven boxes over. One subagent writes `docs/DESIGN-PRINCIPLES.md` and updates
  `docs/ARCHITECTURE.md`, `CLAUDE.md` and `docs/mockups/README.md`, from this spec's Design alone; the files don't
  overlap.
- **Opus 5.5 lead, Sonnet 5.5 for the docs.** The code is small but sets the pattern every later box follows; the
  docs move existing text and add one short section in the project's voice.
