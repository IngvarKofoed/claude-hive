# Last known usage per subscription

A usage read today gets only the windows of whoever is signed in, and never says which subscription they belong to,
so after you switch account the other subscriptions' numbers are gone. This card makes each read also call the SDK's
`accountInfo()` on the `/usage` query it already runs. The read is then filed under its organization (e.g. "FOSS
(Corvus)"), together with the subscription type and email. The hive keeps the latest windows of every organization it
has seen, and when they were read, in its database. The Usage page names the subscription you're signed in to and lists
every other one with its last known windows and how old they are, with a Forget button on each. The header meter's
tooltip names the signed-in organization.

## Outcome

**What you get:**

- The Usage page's Plan limits names the subscription you're signed in to: its organization, marked **Signed in**,
  with its subscription type and email.
- Below it, **Other subscriptions** lists every other subscription the hive has seen, each with its last known windows,
  their resets and how old the read is. A window whose reset has passed since that read shows as reset, and each
  subscription has a Forget button.
- The list survives a restart. Right after one, the stored numbers show on the Usage page with their age, while the
  header meter waits for a fresh read as it does today.
- The header meter's tooltip starts with "Signed in to FOSS (Corvus)".

**How to verify:**

- Open Usage. Plan limits names the organization, type and email that Claude Code's `/status` shows, marked Signed in.
  Hover the header meter: its tooltip's first line names the same organization.
- Switch account in a terminal (`/logout`, `/login`), then run a turn on any card, or wait up to 5 minutes. The new
  organization shows as signed in with its own windows. The old one moves to Other subscriptions with the windows it
  last had and "Read today at 13:05 · 2 min ago". After a `/logout` alone, the next read marks nothing as signed in,
  and the old subscription is listed under Other subscriptions.
- Restart the hive. While the header says "Reading usage…", the Usage page already lists every subscription with its
  age, none of them signed in. After the first read, the signed-in one moves back up into Plan limits.
- Leave a subscription signed out past its session reset. Its session row shows an empty bar and "Reset at 15:50, after
  this read", with no percentage. Press Forget on it: it's gone in every open tab. Sign in to it again, and it comes
  back after the next read.

## Key decisions

- **`accountInfo()` on the same `/usage` query** (extends the read in `usage/sdkUsage.ts`). Called right after
  `query()`, and awaited once the messages end. Checked on 2026-12-06: it answered 2.6 s in, before the report (7.8 s),
  with `organization: "FOSS (Corvus)"`, `subscriptionType: "Claude Team"` and the email. A call that rejects or
  doesn't answer counts as unknown, and the read goes on as today. No second query, and no extra cost.
- **A subscription is its organization name** (new). The SDK's `AccountInfo` has no ID, so the key is `organization`
  as sent, trimmed, and an empty one counts as none. The type and email ride along, and each read refreshes them.
  Checked on 2026-12-06: `accountInfo()` on the FOSS (Corvus) Team login sends an organization. On each of the
  person's other subscriptions, Claude Code's `/status`, which reads the same sign-in, shows an organization too, and no
  two of them share one. So every subscription in use is stored, and none overwrites another.
- **Last known usage survives a restart** (diverges). The usage-status spec kept reads in memory only, so old numbers
  could never come back looking current (`docs/changelog/2026-11-29-usage-meter.md`). Now every `ok` read with an
  organization is stored in a `usageSubscriptions` setting, like the limit hold's `usageLimit` (reuses the settings
  row pattern). The principle is kept by the next decision.
- **Stored numbers never pose as current** (extends). The header meter reads only the live read, as today. A stored
  subscription is shown only on the Usage page, always with how old its read is. Until the first read after a restart,
  every stored subscription is listed under Other subscriptions, and none is marked signed in.
- **The held windows follow the signed-in subscription** (extends `UsageService.apply`). Today a failed read keeps the
  last good read's windows, greyed. After a switch, those would show under the new subscription's name. So a failed
  read that names another organization swaps them for that organization's stored windows, or for none. A failed read
  whose `accountInfo()` answered with no organization (after `/logout`, or an API key) clears the signed-in
  subscription. Only a call that didn't answer at all leaves things as they were.
- **A greyed window whose reset has passed since its read shows as reset** (new). This is worked out on the page from
  the read's time and the window's reset: an empty bar, no percentage, and "Reset at 15:50, after this read". The next
  reset is never guessed. It applies to Other subscriptions and to a failed read's greyed windows. A live `ok` window
  keeps "Resetting now" until its next read, which is at most 5 minutes away.
- **Forget is one route on the usage API** (new). `DELETE /api/usage/subscriptions/:organization` drops the entry and
  sends `usage.updated`, as every other change to the usage state does. Only Other subscriptions offer it: the
  signed-in one would be written again by the next read.
- **Two fields on `UsageInfo`** (extends the shared type). `account` says who the held windows belong to, and `others`
  lists every other stored subscription. Both arrive through the existing `GET /api/usage` and `usage.updated`, so the
  page needs no new fetch.

## Goals

- See which subscription has room before you switch to it.
- Never attribute one subscription's numbers to another, and never show stored numbers without their age.

## Non-goals

- Switching accounts from the hive, by hand or automatically. This card is groundwork for that, nothing more.
- Tips per subscription. They come from this Mac's sessions, not from an account, and stay as today.
- A history of usage over time. Only the latest read per subscription is kept.
- Telling Max 5x from Max 20x. The SDK sends only the plan's name.
- Pacing near a limit (CONCEPT.md's Open question 5), and any change to the limit hold. The hold still reads every
  `ok` read's windows, whoever is signed in.

## Design

### Reading the account

`SdkUsageSource.read()` calls `q.accountInfo()` straight after `query()`, with the rejection handler attached at the
call (`q.accountInfo().then(toAccount, () => null)`). A failure while the messages are read is then never an unhandled
rejection. After `collectUsageRead` returns, the read awaits that promise raced against its own 30 s timeout. A call
that never settles, for example because the process exited after `input.end()`, counts as `null`, and `read()` still
returns. Otherwise `UsageService.inFlight` would stay set, and no read would ever run again.

`UsageRead` gains `account` on both its kinds, and it tells two cases apart:

- a `UsageAccount` when the call answered with an organization;
- `"none"` when it answered without one: after `/logout`, an API key, a third-party provider;
- `null` when it rejected or didn't answer in time.

`accountInfo()` answers from Claude Code's own sign-in, so it can name the organization, or say there is none, even
when the usage fetch itself fails, for example offline.

### What the hive keeps

`usage/subscriptions.ts` holds a `SubscriptionStore` over the `usageSubscriptions` setting: a record keyed by
organization, each entry `{ subscriptionType, email, windows, readAt }`. It's read once when the store is built and
written whole on each change. It holds a handful of entries of a few hundred bytes each, written at most once a minute.
It has `get`, `put`, `forget` and `list`. `server.ts` builds it with the db and gives it to `UsageService`.

### The service

`UsageService` now tracks the organization its held windows belong to. `apply()` follows this table. The tips and
the timer work as today.

| The read | `account` | Held windows and `readAt` | Stored |
| --- | --- | --- | --- |
| `ok`, with an organization | the read's | the read's | written under the organization |
| `ok`, with `"none"`, or the call didn't answer | `null` | the read's | nothing |
| `no-limits` | the read's organization, or `null` | none, as today | nothing |
| `failed`, the call didn't answer | unchanged | unchanged, greyed, as today | nothing |
| `failed`, naming the held windows' subscription, or `"none"` while they belong to none | unchanged | unchanged, greyed, as today | nothing |
| `failed`, naming another organization | the read's | that organization's stored windows and time, or none | nothing |
| `failed`, `"none"` while the held windows belong to an organization | `null` | none | nothing |

The last row covers `/logout`, and a switch to an API key, followed by a failed read. The old subscription isn't kept
marked signed in: it moves to Other subscriptions with its stored windows, and Plan limits shows the error with no
name. Only a call that didn't answer leaves `account` as it was.

`info()` adds `account` and `others`: every stored subscription except `account`'s, sorted by organization name, so a
subscription keeps its place when you switch. Before the first read ends, `account` is `null` and `others` holds every
stored subscription. `forget(organization)` removes the entry, emits `usage.updated` and returns the new state. It
returns nothing when there was no such entry.

### Shared types

```ts
/** A subscription, as the SDK's accountInfo() names it. `organization` is the key. */
export interface UsageAccount {
  organization: string;            // "FOSS (Corvus)"
  subscriptionType: string | null; // "Claude Team", "max", … as sent
  email: string | null;
}
/** Another subscription's last known usage. */
export interface SubscriptionUsage extends UsageAccount {
  windows: UsageWindow[];
  readAt: string;                  // ISO
}
// UsageInfo gains:
//   account: UsageAccount | null;  // whose `windows` these are; null when unknown or not a subscription
//   others: SubscriptionUsage[];   // every other subscription the hive has seen, by organization name
```

The frontend's `QUIET` state in `components/usage.tsx` gets `account: null, others: []`.

### Forget

`routes/api.ts` adds `DELETE /usage/subscriptions/:organization`, URL-encoded. It answers the `UsageInfo`, or 404
"No such subscription." when the entry isn't stored. `api/client.ts` adds `forgetSubscription(organization)`. Nothing
asks for confirmation: a forgotten subscription comes back the next time you sign in to it.

### The page

`pages/Usage.tsx` keeps its order: Plan limits, then the new Other subscriptions, then the tips.

- **Plan limits.** When `account` is set, a line under the panel title gives the organization in bold, a neutral
  `Badge` "Signed in", and "Claude Team · you@example.com". The type is shown with its first letter capitalised ("max" becomes
  "Max"). A failed read that names another organization, with nothing stored for it, has no windows. It shows "No usage
  has been read for this subscription yet." instead of today's "No usage has been read since the hive started.".
- **Other subscriptions**, a `Panel` shown only when `others` isn't empty. Its note reads "Last known usage, read while
  you were signed in to each." Each subscription is a section labelled with its organization. The section starts with
  the organization, the type and email, "Read today at 13:05 · 3 h ago" (`resetShort`'s day form and `ago`), and a
  compact **Forget** button. Below come its windows, laid out like Plan limits' rows and greyed (`stale`).
- **The reset rule.** `usageTime.ts` gains `resetSinceRead(resetsAt, readAt, nowMs)`. It's true when both times are
  readable and `readAt < resetsAt ≤ now`. Such a greyed row drops "N% used", draws `UsageBar` at 0 with no severity,
  and reads "Reset at {resetWords(resetsAt)}, after this read". `resetWords` is in shared, and gives "15:50" today and
  "Sat 6 Dec 03:00" on another day. Every other row keeps `resetText`.
- **The clock.** The page and the header meter both pass the others' resets to `useCountdownNow`. A row then flips
  to reset on the second its reset passes, and the two clocks keep the same input, as `UsageMeter.tsx` requires to
  stay in phase.

### The header meter

On `ok` with an `account`, `UsageMeter`'s tooltip gets a first line, "Signed in to FOSS (Corvus)", above the reset
lines it already has. Its notes (reading, unavailable, no plan limits) and the limit line stay as they are.

### Docs

The same change updates `docs/architecture/data-model.md` (the `usageSubscriptions` setting), `docs/architecture/api.md`
(the DELETE route, and `GET /api/usage` naming the subscriptions), and CONCEPT.md's Usage bullet in The Page (the
signed-in subscription, the others with their age, Forget). It also updates the comment at the top of `usage/index.ts`
that says the last read isn't stored. A changelog entry, `last-known-usage-per-subscription`, cites
`2026-11-29-usage-meter` for the choice it revisits.

## Open questions

- **Q:** Should Other subscriptions' windows be greyed, or keep the server's severity colours? **Default:** greyed,
  like a failed read's windows. The numbers and the age line are enough to see which subscription has room.

## Alternatives considered

- **Reading `~/.claude.json`'s `oauthAccount`.** It has an organization UUID and a rate-limit tier, which would tell
  Max 5x from 20x. Rejected: it's Claude Code's private file, not the SDK's API. It also wouldn't follow a per-turn
  token, which the planned automatic switching would use.
- **A `usage_subscriptions` table.** Rejected for a setting row: a handful of entries, read and written whole, like
  `usageLimit`.
- **Showing stored numbers in the meter right after a restart.** Rejected: the meter must never show old numbers as
  current, as the usage-status spec settled. The Usage page shows them, with their age.
- **The reset rule on the live `ok` read too.** Rejected: its next read is at most 5 minutes away (1 minute while the
  hold stands), and "Resetting now" says that honestly.
- **Keying on organization and email together, or falling back to the email when no organization is sent.** Rejected
  by the person: every subscription they use sends its own organization, so the organization alone is enough.
- **Keeping the signed-in subscription after a read that answered with no organization,** with or without its Signed
  in badge. Rejected by the person: after `/logout` it would still show as signed in, which is the misattribution the
  second Goal rules out.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead first settles the shared types (`UsageAccount`,
  `SubscriptionUsage`, the two `UsageInfo` fields). It then builds the backend: `usage/sdkUsage.ts`,
  `usage/subscriptions.ts`, `usage/index.ts`, the route, `server.ts`, the docs and the changelog. In parallel, a
  subagent builds the frontend against those types: `pages/Usage.tsx` and its CSS, `UsageMeter.tsx`'s tooltip and
  clock input, `usageTime.ts`, `api/client.ts`, `components/usage.tsx`, and their tests.
- **Opus 5.5 lead, Sonnet 5.5 for the frontend.** The `apply()` table and the account read carry the `(new)` and
  `(diverges)` decisions. The page is settled layout on settled types.
