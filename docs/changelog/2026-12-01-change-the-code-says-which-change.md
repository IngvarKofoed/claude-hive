# Change the code says which change

A keeper fix now tells the developer, and Check's next reviewer, which change to make: a `code-wrong` verdict's
recommendation, and for a Change the code answer, the option's text as you read it. Before, they got only "The person
chose to change the code.", so an issue where the spec contradicted itself could be fixed the other way round.

## Detail
- **Seen on "Project rulebook, with rules per role"** (2026-12-01). The keeper recommended keeping the fast-forward of
  a clean checkout and rewording the note under Save. You chose Change the code, and the developer stopped the
  fast-forward instead. The loop guard caught it as a repeat. It cost two more Build and Check trips and two more
  answers from you.
- **Builds on `2026-11-29-keeper-questions-in-plain-words`,** which says `reason` and `recommendation` stay the
  developer's in the keeper fix messages. The recommendation wasn't in them until now.
- **A `spec-wrong` verdict's recommendation is left out:** it says to keep the code, the opposite of a Change the code
  answer. A `severe` one's is left out as well: it names a way out (redesign, rethink, narrow, drop), not a code
  change, and Move on can still bring a severe `code-wrong` issue to Change the code. Your own words leave it out too,
  since they win. A judgment from before plain words has no option text.
- **Rejected: changing how Build and Check trade a card back and forth.** Of the 12 claude-hive cards in Build or
  Check on 2026-12-01, 7 passed Check the first time. The trips back cost about 17% of their spend, and nearly every
  one found something real. The outliers were this card and "Esc stops a chat's reply", whose spec guesses from chat
  lines which message a reply answers and kept turning up new edge cases.
- **Every message that carries the list says to follow it:** Check's fix message, Try it's, and the "They also asked
  for these code changes" lines of a Send back and an amendment.
- **Not covered: a blocked build's Keep the spec.** The developer is resumed with only "The spec stands:" and the
  keeper's reason, without the option's text or the recommendation.
- **Verified:** typecheck clean, `keeper.test.ts` 44 passing, and the new test fails on the old code. In the full
  backend suite, 9 files timed out under a load average near 25; all 301 of their tests pass when run alone. No real
  developer session has read the new lines yet.
