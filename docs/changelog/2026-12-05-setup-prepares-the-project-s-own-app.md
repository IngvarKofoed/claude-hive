# Setup prepares the project's own app, whatever the card is about

Setup's role now says what "the app" is: the project's own, as the person runs it from their checkout, with every
process it needs. The worktree's folder and branch names don't narrow it, and a separate tool in the repo isn't it.

## Detail
- **What prompted it:** a flux card about Flux's built-in simulators. Setup isn't told what the card is about, so it
  went by the worktree's folder name, `simulators-keep-their-setup-and-come-up-…`. It set up only the standalone
  `src/simulators/HttpEndpointSimulator` and `tools/FossInstrumentSimulator`, left out Flux's `.env` and database, and
  said so under Shared ("The card is about the simulators, so I only checked the two simulators"). The seeder, the
  tester and Try it all used those commands.
- **Rejected sending setup the card's idea or brief:** it would pull setup further towards what the card touches, and
  setup's job is to make the worktree run like the checkout.
- **Known limit:** a card that is about a separate tool, such as a change to a standalone simulator, gets the
  project's app in Try it, not the tool. Its developer and tester start the tool themselves.
- **Gaps that let the wrong app through, not closed here:**
  - Check passes when the tester couldn't open the app the spec describes. On that card the seeder said Flux was never
    set up, and the tester ran against the two simulators.
  - Try it feedback about which app runs is read as a bug or a spec change and goes to Build or Spec. Neither can
    change setup's commands. Only Try it's Prepare it again re-runs setup.
- **Verification:** `roles.test.ts` checks the new bullet's wording. No live setup has run on the new wording yet.
- Role files are read for each new session, so the change reaches the next setup without restarting the hive.
