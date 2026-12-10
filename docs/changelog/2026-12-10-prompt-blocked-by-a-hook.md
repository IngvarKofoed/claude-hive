# A message a hook blocks fails the turn with the hook's reason

A turn whose message a UserPromptSubmit hook blocked now fails with the hook's own reason: "A UserPromptSubmit hook
blocked the message to the tester, so the tester never started: Sonar detected secrets in prompt." It used to end as a
"success" with no report, so the card said only "The tester didn't return a report." The seeder no longer writes a key
or token the app generated into its report, which goes into the tester's message as it is.

## Detail
- **What happened, flux card "Served Output", 2026-12-10:** Check's seeder made two Served Outputs and listed their
  keys in `made`, in a `curl -H "Authorization: Bearer …"` line. `testDataBlock` puts `made` in every tester message
  of the start, so the person's Sonar secrets hook (`~/.claude/settings.json`, UserPromptSubmit) blocked the tester
  three times, Retry and a later round included, each in about 3 s with no tokens used. Move on was the only way past.
- **Retry sends the same message,** so a hook block keeps the way out a missing report offers: Back to Spec for the
  planner and developer, Move on for the reviewer and tester. Other roles keep their usual failure actions, which for
  the seeder in Check already include Move on.
- **The blocked message's words never reach the card.** Claude Code's informational line ends with "Original prompt:"
  and the whole message, secret included; only `prompt_submit_outcome.reason` is read, or, without it, the first line
  before "Original prompt:".
- **A block after the turn's report leaves the report standing.** A message pushed into a running turn that a hook
  blocks only fails a turn that has no report yet. In a talk lane, where turns have no report, it fails the turn, so
  you see your message was blocked.
- **Checked on Claude Code 2.1.332 / SDK 0.3.332** with a throwaway project whose hook blocked every prompt, by JSON
  `{"decision":"block"}` and by exit code 2: both give the same `informational` message (`prevent_continuation: true`,
  `prompt_submit_outcome: { kind: "blocked_by_hook", prompt_kept: false, reason }`), then a "success" result with
  `num_turns: 0`, and no model call.
- **Rejected: passing the seeder's list through a file the tester reads.** That routes the secret around the person's
  scanner, and their Sonar hook also checks files read with Read. The seeder says where to read a generated key
  instead: the screen, the setting, or the API call that returns it. A password the seeder chose for a login still goes
  in the report, plain, since the person needs it in Try it.
- **Not covered:** the committer's message and a project chat show the runner's own words, "A UserPromptSubmit hook
  blocked the message: …", without a role. Whether Sonar flags a plain seeded password wasn't checked.
