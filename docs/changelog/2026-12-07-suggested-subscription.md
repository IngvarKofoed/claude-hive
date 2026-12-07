# Suggested subscription panel on the Usage page

The Usage page opens with a **Suggested subscription** panel: it says which subscription to switch to, or to stay on
the signed-in one, with the reason and how old the reads behind it are. Spec:
`docs/specs/2026-12-07-suggest-which-subscription-to-switch-to.md`.

## Detail
- Worked out on the page by `suggestSubscription` in `components/subscriptionPick.ts`, from the `UsageInfo` and clock the
  page already has; no backend, API or `@hive/shared` change.
- Room per day is floored at 1 day: 5% with 2 hours left is 5% a day, not 60%.
- An unknown next reset counts as a full week and is never guessed (`2026-12-06-last-known-usage-per-subscription`): a
  week reset since its read is 100% over 7 days, one with no reset time is its percent over 7 days.
- The hive's limit hold counts only against the signed-in subscription, and isn't applied when none is known.
- The 5-point margin is compared on the rounded numbers the panel prints.
- "Best right now" is neutral because signed out can't be told from unknown.
- Gaps the spec left, decided here: a full signed-in subscription is explained in the order hold, week, session; a held
  entry's free time includes the hold's reset; the none words are "today at 12:59" on the same local day and "Sat at
  10:00" on another, and "The hive doesn't know when any of them frees up." when no time is known.
