# Frontend test timeouts that a busy Mac doesn't trip

The frontend's Vitest hooks may take 60 s and its tests 20 s, up from Vitest's 10 s and 5 s. Ship runs the suite while
other cards' sessions and tests share the Mac, and a slow moment there failed a landing whose code passed.

## Detail
- **The failing test is unknown.** Ship stored only the output's tail. With npm workspaces that's npm's error lines
  for `@hive/frontend` and then the shared package's run, so the frontend's own failure was cut off.
- **It didn't reproduce from the code.** The squash's tree was the same as one that had passed. It passed 7 more
  runs at rest, and one with the clock moved to Ship's time (22:05 CET), which ruled out a test tied to the time of
  day.
- **Load reproduced a failure.** With every CPU busy, `main.test.tsx`'s `beforeAll` took 21.5 s to import the whole
  app against the 10 s hook timeout. At rest it takes 1–3 s, and the slowest test (Settings' picked sound) about 2 s.
- **Not covered:** under that full load Vitest also failed to start some workers ("Timeout waiting for worker to
  respond"). No timeout here changes that, and only an extreme load caused it.
- **Rejected:** fewer workers (`maxWorkers`), which slows every run, and a timeout on `main.test.tsx` alone, since
  the test that failed on Ship isn't known.
