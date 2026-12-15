# A stop the session never answers can't end the hive

A stop the session never answers can no longer end the hive: `SdkRunner`'s `interrupt` never rejects and logs it
instead. A stray promise rejection anywhere in the backend is now printed with its stack while the hive keeps running.
Spec: `docs/specs/2026-12-15-a-turn-s-late-stop-crashes-the-hive.md`.

## Detail
- Rejected a `.catch` at each of the nine callers of `interrupt()`: the guarantee would live in nine places.
- Rejected `--unhandled-rejections=warn` in the `dev` and `start` scripts: it's lost when `server.ts` runs any other
  way, and no test can check it.
- The leftover `.catch`es in hive.ts and chats/index.ts can no longer fire and were left in place.
- Synchronous exceptions (`uncaughtException`) still end the process.
- A top-level `await` in server.ts that fails still exits 1 with the listener installed (checked on Node 26.10, plain
  and under tsx, and pinned by strayRejections.test.ts).
- A timed-out turn whose session ignores the stop still runs until it ends by itself (a separate card).
- A flow that threw is left half done, and a card can stay ▶ working with no turn until a restart's recovery.
