# Address test passes on a Linux hive

Ship runs the backend's tests on the squash, and on a hive running on Linux one of them always fails, so no card can land from it. The last assertion of "names its own machine when the interfaces can't be read" (`packages/backend/src/net/addresses.test.ts`) passes no `os`. `AddressSet` then falls back to `hostOs()`, the real OS, so on Linux the log names the machine by its Tailscale label ("mac's") where the test expects "this Mac". The fix is in the test alone: that assertion keeps checking the fallback to the host's OS, and expects the words that host gives, picked from `process.platform` as `routes/devices.test.ts` already does.

## Outcome

**What you get:**

- The backend's tests pass on a Linux hive as they do on a Mac, so Ship can land cards from a hive on Linux. "Quieter "Can't reach …" line", stuck in Ship on this failure, can be retried once this is on main.
- The no-`os` assertion still checks that `AddressSet` falls back to the host's OS, on both systems.

**How to verify:**

- On a Linux machine, run `npm test` in `packages/backend`. The address test passes, and so does the rest of `net/addresses.test.ts`.
- On a Mac, run the same. It passes there too, with the no-`os` case still expecting "Couldn't read this Mac's network interfaces: …".

**Nothing to try:**
A test-only change: nothing in the running app looks or behaves differently.

## Key decisions

- **Expect per host, not pin the OS** (reuses). The no-`os` call stays as it is, and its expected line is chosen from `process.platform`: "this Mac's" on `darwin`, "mac's" otherwise. This is the pattern `routes/devices.test.ts` uses (`process.platform === "darwin" ? "macos" : "linux"`). Passing `os` explicitly would make the line pass everywhere but stop testing the fallback, which the other three assertions don't cover.
- **Only the test changes** (reuses). `AddressSet`, `hostOs()` and `machineWords` stay as they are: they behave as `docs/specs/2026-12-19-run-a-backend-on-linux.md` says, and only the test assumed a Mac.
- **A changelog entry** (reuses). `docs/changelog/2026-12-21-address-test-on-any-host.md` (or a slug naming the same thing) says the test now passes on any host, per CLAUDE.md.

## Goals

- `net/addresses.test.ts` passes on macOS and Linux.
- Keep the fallback to the host's OS under test.

## Non-goals

- Changing how `AddressSet` picks or words the OS.
- Looking for other Mac-only tests beyond this one.
- The ProjectChat test reported to fail only under full-suite load.
- Retrying the stuck card in Ship, which is the person's once this is on main.

## Design

In the test's last assertion, `said(undefined, "mac.tail4a2b.ts.net")`, the expected log line depends on the host:

- `process.platform === "darwin"`: `hostOs()` is `"macos"`, and `machineWords("macos", …).this` is "this Mac", so the line is "Couldn't read this Mac's network interfaces: uv_interface_addresses failed", as today.
- Otherwise (Linux): `hostOs()` is `"linux"`, and the label of `mac.tail4a2b.ts.net` is `mac`, so the line is "Couldn't read mac's network interfaces: uv_interface_addresses failed". This is the same rule the first assertion already checks with `"linux"` and `PC.tail4a2b.ts.net.` ("pc's").

The comment above the line ("On this Mac, with no os given, it reads as it always has.") becomes one that says it follows the host's OS. The test's title already names both systems and stays.

Nothing else in the file or the backend changes.

## Open questions

- **Q:** Should a host that's neither macOS nor Linux get its own branch? **Default:** no. `hostOs()` only knows those two, and anything not `darwin` reads as Linux there, so "otherwise → mac's" matches it.

## Alternatives considered

- **Pass `os` explicitly in the last assertion.** Passes everywhere, but then nothing checks the fallback to `hostOs()`. Rejected in Refine.
- **Run the assertion only on macOS** (`it.skipIf` or a guard). Leaves the fallback untested on Linux, the host that broke. Rejected for the same reason.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One assertion in one test file plus a changelog entry, fully pinned down here; nothing to interpret and nothing to hand off.
