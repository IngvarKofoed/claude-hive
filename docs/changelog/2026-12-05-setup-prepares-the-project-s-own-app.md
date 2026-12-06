# Setup prepares the project's own app, whatever the card is about

Setup's role now says what "the app" is: the project's own, as the person runs it from their checkout, with every
process it needs. The worktree's folder and branch names don't narrow it, and a separate tool in the repo isn't it.

## Detail
- **What prompted it:** a flux card about Flux's built-in simulators. Setup isn't told what the card is about, so it
  went by the worktree's folder name, `simulators-keep-their-setup-and-come-up-…`. It set up only the standalone
  `src/simulators/HttpEndpointSimulator` and `tools/FossInstrumentSimulator`, left out Flux's `.env` and database, and
  said so under Shared ("The card is about the simulators, so I only checked the two simulators"). The seeder, the
  tester and Try it all used those commands.
- **Built files come from the worktree.** The first run on the new wording set up Flux's backend, but served a
  `wwwroot` copied from the checkout, an SPA built two months earlier, since Flux's Vite dev server has its port and
  backend fixed in the tracked `vite.config.ts`. The role now says a build's output in the checkout is never copied,
  and a start command builds what the app serves from the worktree first, as Flux's `npm run prod` does. The app's
  2-minute ready limit (`readyMs` in `preview/apps.ts`), unchanged, counts from the process's start, so it has to
  cover that build too.
- **Ports opened later count too.** The next run left Flux's share and printer simulators on their fixed
  defaults, 4445 and 4631, because they are off at boot. Switched on, the share simulator would have met another
  card's Try it app already holding 4445. The role now says every port the app opens, also later, goes on the
  card's ports where a variable or flag allows.
- **Rejected sending setup the card's idea or brief:** it would pull setup further towards what the card touches, and
  setup's job is to make the worktree run like the checkout.
- **Known limit:** a card that is about a separate tool, such as a change to a standalone simulator, gets the
  project's app in Try it, not the tool. Its developer and tester start the tool themselves.
- **Gaps that let the wrong app through, not closed here:**
  - Check passes when the tester couldn't open the app the spec describes. On that card the seeder said Flux was never
    set up, and the tester ran against the two simulators.
  - Try it feedback about which app runs is read as a bug or a spec change and goes to Build or Spec. Neither can
    change setup's commands. Only Try it's Prepare it again re-runs setup.
- **Verification:** `roles.test.ts` checks each new rule's wording. The two runs above were live setups on the new
  wording, both before the ports rule; none is recorded since.
- Role files are read for each new session, so the change reaches the next setup without restarting the hive.
