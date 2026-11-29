# Spec keeper questions in plain words

The spec keeper now writes each judgment a second time, in plain words for you: a headline, what the spec says, what
was built, its advice, and what each of the two choices means for this issue. A keeper question opens with the
headline, shows those parts under labels, marks the recommended button, and folds the original write-up under
Details. The Spec issues list does the same. Questions and issues judged before this change look as they did. Built
to `docs/specs/2026-11-29-readable-spec-keeper-questions.md`.

## Detail
- **Builds on `2026-11-28-spec-keeper` and `2026-11-28-keeper-questions-in-check`.** How the keeper judges, the loop
  guard, and where your answer moves the card don't change. Answers are still keyed by question text and routed by
  `answerKeeper`. The recommended option is still first, so a blank answer still falls back to it.
- **`reason` and `recommendation` stay the developer's,** word for word in "The spec stands: …", the severe line and
  the keeper fix messages. `plain` is only for you.
- **A bad `plain` never fails a turn.** `parseKeeperReport` keeps it only when it has six strings and a headline that
  isn't blank. Anything else becomes `plain: null`, the judgment still counts, and that issue shows as it did before.
- **The page reads the question item, never the issues.** `explained` on the pending item holds a copy of each issue
  as it stood when asked, because For you's entries carry no issues. An item with no plain words leaves `explained`
  out entirely, so it looks byte for byte as before.
- **Recommended is marked with an outline, not a fill.** In `Button`, a filled button already means picked
  (`aria-pressed`), so a filled recommended button would look picked before you pick it. The Recommended badge sits
  beside the button, outside it, and is linked with `aria-describedby`, so the button's name stays its label. The page
  reads `explained[n].recommended`, never the old "The spec keeper recommends this." prefix, which new questions drop.
- **The advice label depends on the issue.** It reads "The spec keeper recommends" on a question, and in the list for
  an issue that was put to you (`waiting`, or one you answered). Every other issue reads "The spec keeper decided".
- **The keeper is told which buttons it's writing for:** Change the spec and Keep the spec on a blocked build, Keep it
  as built and Change the code otherwise. The role file's instructions come with every keeper message, so cards
  already past sign-off get plain words on their next batch.
- **Rejected:**
  - Code reshaping the existing fields, by splitting the write-up or stripping ids with a pattern. The jargon is in
    the reporter's own text.
  - The page looking up the card's issues by `issueIds`. For you would need a second fetch for each entry.
  - Rewriting `reason` and `recommendation` in plain words. The developer and the severe line need the detail.
  - A separate turn that explains the judgments. It would add a turn to every batch.
- **Left as they were:** the per-round "Spec issues reported" lists in Check's and Build's rounds, a session's own
  `AskUserQuestion` questions, and the severe error line. Older questions and issues aren't rewritten.
- **Verified:** typecheck 0 errors. Tests: shared 36, backend 728, frontend 758, all passing. In a browser, on a
  scratch hive (port 5210, seeded through the real keeper code with the fake runner), four checks passed:
  - Check's chat, Build's blocked-build question and For you each showed the headline, the three parts, a line per
    choice, Recommended on one button, and a closed Details holding the original text and the keeper's notes. No
    issue id showed outside Details.
  - Answering Keep it as built from For you moved the card to Try it with no turn.
  - The Spec issues list showed headlines with Details closed: "recommends" for a kept issue, "decided" for a
    spec-fixed one.
  - An open issue, an issue judged without plain words, and an old-format question all looked as before. The
    console showed no errors.
- **Not covered:** no real Opus keeper session wrote `plain`, so whether the words come out plain, short and free of
  ids rests on `roles/spec-keeper.md` and the schema descriptions.
