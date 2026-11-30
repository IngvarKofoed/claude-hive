# Enter presses the button in every multi-line text box

Enter and Cmd/Ctrl+Enter now press the box's button in all seven multi-line boxes: the card's reply box, the project
chat, Chat about this, New idea (Add), the Ideas editor (Save), Make it an idea (Add) and Try it's feedback (Send
back). Shift+Enter makes a new line, and while the button is greyed out Enter does nothing. The rule lives in one
building block, `components/ui/TextBox.tsx`, and is written down in `docs/DESIGN-PRINCIPLES.md`, a third
source-of-truth doc that also takes over ARCHITECTURE.md's Frontend styling rules. Spec:
`docs/specs/2026-11-29-same-keys-in-every-text-box.md`.

## Detail
- **Each box has one `canSend`,** passed to both its button's `disabled` and its `TextBox`, so Enter and the button
  can't disagree. Enter calls the button's own action, never `form.requestSubmit()`, which ignores a disabled submit
  button and doesn't reach the four boxes outside a form. Try it's Enter goes through the same `run` as Send back, so
  it reports the lane action and goes back to For you as a click does.
- **The only enforcement is a source check** in `ui/TextBox.test.tsx`: it fails on any `<textarea` in a non-test
  `.tsx` other than `ui/TextBox.tsx`, naming the file. The repo has no linter. A `<textarea` built some other way
  (`createElement`, a string) would slip past it.
- **The IME guard also checks `keyCode === 229`,** for Safari, which ends the composition before the Enter's keydown
  arrives. Tested only in jsdom; no Japanese input source was driven in a real browser.
- **Shift is the only new-line modifier:** Alt+Enter sends, like Cmd and Ctrl.
- **Rejected:** a key handler helper (`sendOnEnter`) in place of a component, since a box that forgets it looks like
  one that uses it and nothing can check for it; Cmd/Ctrl+Enter for a new line, as the idea first said; Enter making
  a new line in Try it's feedback, where Send back can't be pulled back; a key hint under the boxes; Stop or Edit
  while the keeper reads a Send back that went off by mistake (a second Send back fixes it).
- **Known gaps, left as they are:** one-line fields outside a form still do nothing on Enter (the Ideas editor's
  Title, Make it an idea's Title, the own-words field on a question). The card reply box and the project chat have
  no sending state, so two fast Enters can send a message twice, as two fast clicks already could.
- **Verified in a browser** on a scratch hive: New idea (Enter, Cmd+Enter, Enter with no title), the Ideas editor
  (Enter saves without Start; Enter with nothing changed), the project chat, Make it an idea, a Refine card's reply
  box (Cmd+Enter, empty Enter) and Chat about this on the card page. Try it's feedback and For you's Chat about this
  rest on the component tests.
