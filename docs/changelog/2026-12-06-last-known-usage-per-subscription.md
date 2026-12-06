# Last known usage per subscription

Each usage read now names the subscription signed in, from `accountInfo()` on the same `/usage` query, and the hive
keeps every subscription's last `ok` windows, with when they were read, across restarts. The Usage page names the
signed-in one and lists the others with their age and a Forget button; the header's tooltip names the signed-in one.
Spec: `docs/specs/2026-12-06-last-known-usage-per-subscription.md`.

## Detail
- Revisits `2026-11-29-usage-meter`, which rejected keeping the last read in SQLite so old numbers could never come
  back looking current. The held read still starts empty after a restart and the header meter still waits for a fresh
  read; the stored numbers show only under Other subscriptions on the Usage page, always with "Read … · N ago".
- The key is the organization as `accountInfo()` sends it, trimmed: `AccountInfo` has no ID. An empty one counts as no
  subscription (after `/logout`, an API key, a third-party provider), so nothing is stored for it. Two subscriptions
  with the same organization name would overwrite each other; none of the person's do. Keying on organization and
  email, or falling back to the email, was rejected by the person.
- The held windows follow the signed-in subscription: a failed read whose `accountInfo()` names another organization
  swaps in that organization's stored windows, or none, and one that answered with no organization clears the signed-in
  subscription. Only a call that didn't answer (rejected, or not settled by the read's 30 s deadline) leaves things as
  they were. The deadline is shared with the read, and a read that already ended is never turned into the timeout error
  while the account is awaited.
- Rejected reading `~/.claude.json`'s `oauthAccount`: it would tell Max 5x from 20x and has an organization UUID, but
  it's Claude Code's private file, and it wouldn't follow a per-turn token, which planned automatic switching would use.
- Rejected a `usage_subscriptions` table: a handful of entries, read and written whole, sit in the `usageSubscriptions`
  setting like the limit hold's `usageLimit`. A damaged entry is dropped when the store is built.
- A greyed window whose reset has passed since its read shows as reset, worked out on the page; the next reset is never
  guessed. A live `ok` window keeps "Resetting now", since its next read is at most 5 minutes away.
- The limit hold still reads every `ok` read's windows, whoever is signed in.
- Not verified: a real account switch (`/logout`, `/login`) against the running hive. The service's table is covered by
  tests with scripted reads. On the running app, the first read's organization, type and email matched what
  `claude auth status` reports for the same sign-in, and a made-up second subscription in the worktree's own database
  showed under Other subscriptions after a restart, with its passed reset as reset, and went on Forget.
