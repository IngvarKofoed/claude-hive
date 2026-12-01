# Each project has a rulebook in its repo, with rules per role

A project's rules live in `docs/hive/rulebook.md` in its own repo, for every role or for one role. Each new session of
the project gets the every-role rules and its own role's rules after its role's instructions, read from main. You edit
them in the project's panel on Projects, and Save commits only that file to main and pushes it, without touching your
uncommitted changes. A project with no rulebook works exactly as before. Spec: `docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md`.

## Detail
- **Rejected: project rules in SQLite** (the `Rule` table): nobody else on the repo would see them, and they'd have no
  history. The `Rule` row stays planned for the shared rulebook and suggested rules only.
- **Rejected: reading the rulebook from the card's branch:** a new rule would reach a card only after its next merge of
  main. Sessions read the base (`origin/main` as last fetched, or `main`), so a Save reaches cards already under way.
- **Rejected: an async `startTurn` that reads git at each turn start:** it has two dozen callers, each handling a broken role
  file its own way. An in-memory cache (`Rulebooks`), read at startup, after a Save, on every GET and once a minute,
  keeps turn starts synchronous.
- **Binds: a rule never lifts a role's limits.** The session block says a rule wins on how the work is done, but not
  over which files the role may change, its report, or asking through `AskUserQuestion`. The rider line for the spec
  keeper, feedback reader, spec amender and idea draft repeats that after the rules, which the spec's rider wording left
  out: those roles' limits matter as much, and anyone with push access can write a rule.
- **Gap: a push from elsewhere waits for a fetch.** The cache never fetches; a hand edit pushed to origin reaches
  sessions once some fetch (a card's, Ship's, a Save's) brings it in, then within a minute.
- **Subagents don't get the block itself.** A developer's chunk agents get Claude Code's own subagent prompt, not the
  session's appended instructions, so the block tells the session to put the rules that bear on a subagent's work in
  its brief. Whether it does is up to the session; nothing checks it.
- **Gap: the keeper's `answers` turn carries no rider,** since it carries no instructions at all today.
- **A resumed turn passes the block again,** which Claude Code ignores: the session keeps the system prompt of its first
  turn. So a session keeps the rules it started with.
- **Save's errors are bare reasons** (git's, or "A Save of this rulebook is already under way."); the page adds "Not
  saved: … Nothing reached main, and your edits are still here." `moveLocalMain`'s "the landed one" reads "the saved
  one" in Save's checkout line.
- **Your checkout's main follows as after a landing,** with Ship's `moveLocalMain`: a clean checkout on main is
  fast-forwarded with `merge --ff-only` and gains `docs/hive/rulebook.md`, while uncommitted changes are never touched.
  The note under Save first said "Your checkout isn't touched.", which Check found false; it now says "Uncommitted
  changes in your checkout are never touched."
- **Rejected: never moving a checked-out main** (only its ref, by compare-and-swap, while no checkout has main checked
  out). It kept the old note true, but left a clean checkout behind origin after every Save, and without a remote it
  refused Save whenever main was checked out at all, which is the usual layout for a project the hive made with
  `git init`. Without a remote, Save refuses only a dirty checkout on main, and checks that local main is still the
  commit it built on before moving it.
- **Verification didn't cover a live designer session** quoting the rule (How to verify, bullet 2): the hive-level test
  checks the designer's request holds the rule and the product owner's and another project's designer's don't.
