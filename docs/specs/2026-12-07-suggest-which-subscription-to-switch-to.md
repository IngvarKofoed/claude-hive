# Suggest which subscription to switch to

The Usage page already shows every subscription's last known windows
(`docs/specs/2026-12-06-last-known-usage-per-subscription.md`), but you still work out in your head which one to switch
to. This card adds a **Suggested subscription** panel at the top of the Usage page. It names one subscription to switch
to, or says to stay on the signed-in one, with a short reason and how old the numbers behind it are. The pick is the
subscription with the most room per day left in its all-models week, among those with room in their 5-hour session.
It says stay unless another one is at least 5 points a day ahead, or the signed-in one has no room, which includes the
hive holding on a usage limit. It's worked out on
the page from the `UsageInfo` the page already has, with the page's own clock, so the backend and the API don't
change.

## Outcome

**What you get:**

- The Usage page opens with a **Suggested subscription** panel: "Switch to FOSS (Phoenix)", "Stay on FOSS (Corvus)",
  "Best right now: FOSS (Phoenix)" when the hive doesn't know which one is signed in, or "No subscription has room
  right now" with which one frees up first, and when.
- While the hive holds on a usage limit, the signed-in subscription counts as full: the panel never says stay on it,
  and names the limit it hit.
- Under the headline, the reason in words ("90% of the week left, resets Sat 10:00 · 18% a day"), the signed-in or
  next-best subscription's room per day to compare with, and how old the reads behind it are.
- It changes as soon as a read comes in, and on the second a stored window's reset passes. It shows only on the Usage
  page, and only once the hive knows two or more subscriptions.

**How to verify:**

- With three subscriptions known, open Usage: the panel names one of them, and its room per day matches the all-models
  week's room left divided by the days until that week resets, as the rows below show.
- On a test hive whose fixed usage file has the signed-in subscription at 15% a day and another at 18% a day, the panel
  says "Stay on …" and names the other as next best. Change the other to 21% a day: it says "Switch to …".
- In the same file, put the signed-in subscription's session at 85% used, or give the file a `limit` (a weekly Opus
  limit, say) with its session low: the panel says to switch, and why. Put every
  subscription's session at 85% with future resets: it says none has room, and names the one whose session resets
  first, with its time.
- With every session at 85% used, give one other subscription's session a reset a minute from now: the panel changes
  from none has room to "Switch to" that one on the second the reset passes, with no read in between.

## Key decisions

- **Worked out on the page** (reuses). A pure `suggestSubscription(usage, nowMs)` in
  `frontend/src/components/subscriptionPick.ts`, run on every render of the Usage page from the `UsageInfo` it already
  holds. `usage.updated` brings each read, and `useCountdownNow(clockResets(usage))` already ticks on the second any
  window's reset passes, others' included. So both of the brief's triggers come for free, with no new field, route or
  event. The backend isn't touched: the brief keeps the hint to this page, and automatic switching will choose in its
  own way.
- **Room per day, floored at one day** (new). Room per day is the all-models week's room left (100 − percent) divided
  by the days until it resets, with the days counted as at least 1. Without the floor, a sliver of room hours before
  its reset outranks everything (5% with 2 hours left would be 60% a day). With it, the last day still favours room
  that would reset unused, as the brief asks, but in proportion.
- **An unknown next reset counts as a full week** (extends the per-subscription spec's reset rule). A week whose reset
  has passed since its read counts as 0% used with 7 days left. The next reset is never guessed, as that spec settled.
  A week with no reset time counts as its percent with 7 days left.
- **Room means session, week and the hold** (extends the brief). A subscription has room when its session is under
  80% used, or its session's reset has passed since its read, **and** its week isn't used up (under 100%, or reset
  since its read). The signed-in one also has no room while the hive holds on a limit (`usage.limit`), whichever
  window the hold is for, a per-model week included. The brief named only the session. Without the week and the hold,
  the panel could say stay on a subscription that can't run, under a header that says "limit hit".
- **Stay unless clearly ahead, on the numbers shown** (new). It says switch when the best other subscription's whole
  percent a day is at least 5 above the signed-in one's, or when the signed-in one has no room. It compares the rounded
  numbers the panel prints, so the words never show a 5-point gap with a stay, or the reverse. The signed-in
  subscription is the reference, so right after a switch the old one has to be 5 points ahead to be suggested back.
- **Stored reads as they are, with their age** (reuses). The signed-in subscription is read from `account`, `windows`
  and `readAt`, greyed or not. The others come from `others`. Every read compared is named in one age line, as the
  per-subscription spec requires of stored numbers.
- **A panel at the top of the page, and nowhere else** (new). It's the answer the page is opened for, and Plan limits
  and Other subscriptions below it are its evidence. No badge on the subscriptions, nothing in the meter, its tooltip,
  the limit line, the notification or the phone's sheet.

## Goals

- Say which subscription to switch to, so weekly room is used evenly and none goes to waste at its reset.
- Never send you to a subscription with no room in its session.
- Don't flip back and forth on small differences.

## Non-goals

- Switching accounts from the hive, by hand or automatically.
- The suggestion anywhere but the Usage page.
- Per-model weeks, such as Fable, in the ranking or for the other subscriptions: only the all-models week counts. The
  one place a per-model limit shows is through the hive's own hold, against the signed-in subscription.
- Weighing subscriptions by their size (Team, Max 5x, Max 20x). The SDK doesn't report it, so percentages are compared
  as they are.
- Pacing the hive near a limit (CONCEPT.md's Open question 5), and any change to the usage reads or the limit hold.

## Design

### What is compared

`suggestSubscription` builds one entry per subscription from `UsageInfo`:

- **The signed-in one,** when `account` is set: its `windows` and `readAt`.
- **Every other one** in `others`: its own `windows` and `readAt`.

An entry needs a `weekly_all` window in its windows. One without, such as a signed-in subscription in `no-limits`, or
a failed read with nothing stored for it, isn't compared. It returns `null`, and the panel isn't drawn, while
`status` is `reading` (no subscription is marked signed in until the first read ends), and when fewer than two
subscriptions are compared.

For each compared entry, with `resetSinceRead` from `usageTime.ts` and `days = ms / 86 400 000`:

| The all-models week | Room left | Days left |
| --- | --- | --- |
| reset ahead | 100 − percent | days until the reset, at least 1 |
| reset passed since the read | 100 | 7 |
| no reset time | 100 − percent | 7 |

`perDay = room / daysLeft`, shown and compared as a whole number (`Math.round`). A week reset that has passed with no
read in between counts as passed: for a live `ok` read too, which the page still shows as "Resetting now" until its
next read.

**Room.** The session is free when there's no `session` window, it's under 80% used, or its reset has passed since the
read. The week is free when its room left is above 0. An entry has room when both are free, and, for the signed-in
entry, while `usage.limit` is null. The hold is the hive's, not a subscription's: it counts against the signed-in
entry only, and isn't applied when none is known. After a switch, the next read lifts it within a minute, as the hold
already does.

### The pick

1. **Candidates** are the compared entries with room. The best other is the candidate with the highest `perDay` that
   isn't the signed-in one; a tie goes to the first by organization name, the order `others` already has.
2. **Signed in and compared:**
   - with room, and no best other, or the best other's `perDay` less than 5 above its own: **stay**;
   - with room, and the best other at least 5 above it: **switch** to it, by pace;
   - without room, and a best other: **switch** to it, because the signed-in one is full or held;
   - without room, and no candidate: **none has room**.
3. **The signed-in one not known, or not compared:** the best candidate, or **none has room**. When `account` is null
   it's **best right now**, in neutral words: the page can't tell signed out from an `accountInfo()` that didn't
   answer (a failed first read after a restart, or an `ok` read without a name), so it never says "Sign in to". When
   `account` is set but has no all-models week, it's **switch to**.

**None has room** names the entry that frees up first. Its time is the later of the resets it needs: the session's,
when the session isn't free, and the week's, when the week is used up. An entry with a needed reset that's unknown is
skipped. The earliest time wins; when none is known, it says so.

The result is a plain object the panel renders: the kind (`stay`, `switch`, `best`, `none`), the entry it names
with its room, `perDay` and week reset, the entry to compare with (the signed-in one, or the next best on a stay), why
a full signed-in one is full (its session, its week, or the limit the hive holds on), and the oldest and newest
`readAt` compared.

### The panel

`pages/Usage.tsx` draws a `Suggestion` panel first, above the failed-read line and Plan limits, with the title
"Suggested subscription". Its headline is one bold line, then the reason, then the age in `panelNote`'s style. A
worked example, on Mon 7 Dec at 10:00:

- FOSS (Corvus), signed in: 30% used, resets Sat 02:59, 4.7 days off: 70 / 4.7 = 15% a day.
- FOSS (Phoenix): 10% used, resets Sat 10:00, 5 days off: 18% a day. Its session was 96% at its read, but that
  session's reset has passed since, so it has room.
- FOSS (Lyra): week used up, resets today at 12:59. No room until then; after it, 100 / 7 = 14% a day.

That's a stay. The other kinds below change one thing each: FOSS (Corvus) at 12% a day, its session at 85%, no
subscription known to be signed in, and every session full.

| Kind | Headline | Reason |
| --- | --- | --- |
| stay | Stay on FOSS (Corvus) | 70% of the week left, resets Sat 02:59 · 15% a day. Next best: FOSS (Phoenix), 18% a day. |
| switch, by pace | Switch to FOSS (Phoenix) | 90% of the week left, resets Sat 10:00 · 18% a day. FOSS (Corvus), signed in: 12% a day. |
| switch, signed-in full | Switch to FOSS (Phoenix) | FOSS (Corvus)'s session is 85% used. FOSS (Phoenix): 90% of the week left, resets Sat 10:00 · 18% a day. |
| best, signed-in unknown | Best right now: FOSS (Phoenix) | The hive doesn't know which subscription is signed in. 90% of the week left, resets Sat 10:00 · 18% a day. |
| none | No subscription has room right now | FOSS (Lyra) frees up first, today at 12:59. |

- A stay with no other candidate ends "No other subscription has room." A full signed-in week reads "FOSS (Corvus)'s
  week is used up.", and a hold "FOSS (Corvus) hit its weekly Opus limit.", with the hold's own name (`limit.name`).
  A signed-in subscription that isn't compared reads "No usage is known for FOSS (Corvus)."
- A week reset since the read reads "100% of the week left, reset since its last read", and one with no reset time
  "…, reset time unknown". A reset ahead uses `limitResetShort` ("12:59" today, "Sat 10:00" on another day), and the
  none line adds "today at" or the weekday the same way.
- The age line reads "Read 2 min ago to 18 h ago.", or "Read 2 min ago." when both ends read the same, with `ago`.
- The panel uses `Panel`, the page's `panelTitle` and `panelNote`, and new classes for the headline and reason in
  `Usage.module.css`, on existing tokens only. No colour says good or bad: the words do.

It works the same on a fixed usage file, which is how a test hive checks each kind.

### Docs

The same change adds a sentence to CONCEPT.md's Usage bullet in The Page (the panel, what it picks, the 5-point margin
and that it's only a hint) and a changelog entry, `suggested-subscription`, citing
`2026-12-06-last-known-usage-per-subscription`.

## Open questions

- **Q:** Is a floor of one day right for the days left, or should the pick divide by the true days left, however few?
  **Default:** one day. A few hours from its reset, a sliver of room would otherwise beat a subscription with most of
  its week ahead.
- **Q:** Top of the page, or between Plan limits and Other subscriptions? **Default:** the top, so it's the first thing
  you read, also on a phone.

## Alternatives considered

- **Picking in the backend and sending it on `UsageInfo`.** Rejected: only this page reads it, the page already has
  every input and a clock that ticks on each reset, and a backend pick would need its own timer for resets.
- **Closest to pace** (room left against the share of the week still to come). Rejected in Refine: it never favours
  room that is about to reset unused.
- **Comparing the unrounded numbers.** Rejected: "15% a day" against "20% a day" could then say stay, which reads as
  wrong.
- **Ignoring the limit hold,** judging the signed-in subscription on its session and all-models week alone. Rejected
  by the person: the panel could say stay under a header that says "limit hit".
- **Also counting another subscription's stored per-model week at 100% as no room.** Rejected by the person: only the
  all-models week counts for the other subscriptions.
- **"Sign in to" when no subscription is marked signed in,** or no panel then, or a new `UsageInfo` field telling signed
  out from unknown. Rejected by the person for neutral words: the page can't tell the two apart, and the backend stays
  as it is.
- **Guessing the next weekly reset as the passed one plus 7 days.** Rejected: the per-subscription spec settled that
  the next reset is never guessed, and a full week is the cautious count.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One pure function with its tests, one panel in `pages/Usage.tsx` and its CSS, a
  CONCEPT.md sentence and a changelog entry. The rules are pinned down in the tables above, so nothing needs
  interpreting, and nothing splits off: the panel renders exactly what the function returns.
