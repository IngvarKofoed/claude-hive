# CPU and memory of the top hive in the header

With several cards running, a machine can run short of CPU or memory, and today nothing in the hive shows it. This
card puts the whole machine's CPU and memory in use, as two plain percentages (CPU over Mem), in the header right of
the usage meter. It shows the same hive the meter does. The backend reads its own machine with a sampler that runs
only while a page asks. The page polls that hive alone every 5 seconds while the tab is visible (in the Mac app,
while its window is shown), and the numbers turn
grey when the read fails or the hive can't be reached. On a phone held upright the readout fits in the gap between the
usage meter and Home, and the meter shrinks by about 10% to make room.

## Outcome

**What you get:**

- A small two-line readout, `CPU 42%` over `Mem 71%`, right of the usage meter on the Mac, and between the meter and
  Home on the phone. It shows the whole machine of the hive the usage meter shows.
- The numbers update every few seconds with no reload. They go grey, keeping the last numbers, while the read fails
  or the hive can't be reached.
- Hovering it, or its spoken label, names the machine, gives the memory total and says how old the read is.
- It works the same for a hive on macOS and on Linux.

**How to verify:**

- Open the hive on the Mac and start something heavy on that machine (`yes > /dev/null` a few times). Within about
  10 s CPU climbs, and it drops again once you stop it. Activity Monitor on macOS, or `htop` on Linux, shows roughly
  the same CPU and memory.
- With two hives in Settings → Hives, drag the other one to the top. The readout's tooltip names that machine within
  about 5 s, and so does the usage meter's. Stop the top hive's backend: once the header's offline icon shows, the
  readout and the meter both move to the other machine.
- With only this hive in Settings → Hives, stop its backend. Once the header's offline icon shows, the readout stays
  on its last numbers in grey, with "can't be reached" in its tooltip. Turn the backend on again and the numbers come
  back in colour.
- On an iPhone held upright (430 pt wide), the header shows the mark, the smaller meter, the readout, Home with its
  count, + and ☰ on one row. Home, + and ☰ are their usual size and nothing overlaps.

## Key decisions

- **The page polls, the backend doesn't push** (diverges). The page reads `GET /api/load` from the top hive every
  5 s. Everything else that changes reaches the page as an SSE event, but an event here would go to every page from
  every backend all the time, even though only one hive's numbers are shown. A poll reads just that hive, and only
  while a tab is visible, or the Mac app's window is shown.
- **The Mac app says when its window is hidden** (extends). The app hides its window rather than closing it
  (`main/windowShell.ts`) and runs with `backgroundThrottling: false`, so a hidden window may still read as
  `visible`. `window.hiveDesktop` gets `onWindowShown(listener)`, fed from the window's `show` and `hide` events on a
  new `hive:window-shown` channel, and the page polls only while the latest value is true. Without it, the app, which
  starts at login, would keep the top hive's sampler running all day.
- **A lazy sampler on the backend** (new). `load/` keeps a sampler that starts on the first request and stops 30 s
  after the last one. Each tick (2 s) it diffs `os.cpus()` times for CPU and reads memory. A request answers the
  latest sample right away and never waits for a tick. If two pages poll at once, they share one sampler and one set
  of numbers. If no page is open, or the only one is the Mac app's hidden window, nothing runs.
- **Memory "in use" means what the OS can't hand back** (new). On Linux it's `1 − MemAvailable / MemTotal`, read from
  `/proc/meminfo`. On macOS it's `1 − (free + inactive pages) / total`, read from `vm_stat` through `execFile`, which
  is how psutil and htop count it. `os.freemem()` is avoided, because on macOS it leaves out the inactive pages and
  would show nearly 100% all the time.
- **Same hive as the usage meter** (reuses). The readout calls the existing `meterBackend(useEveryUsage())`, so its
  pick can't drift from the meter's, a held limit on another hive included. Reach comes from that same entry.
- **A component of its own beside the meter** (extends). A new `MachineLoad` in `components/MachineLoad.tsx` is placed
  in `Header` right after `UsageMeter`, in both layouts. The meter's markup and states stay as they are. On the phone
  only its stacked layout's sizes change.
- **Not a link** (new). The readout is a plain element with `role="img"`, a spoken label and a tooltip. There's no
  page to open for it, so it doesn't take a tap target from the phone's crowded row.

## Goals

- Show at a glance whether the top hive's machine is under strain, on the Mac and the phone.
- Cost nothing while no page is in view (the Mac app's hidden window included), and close to nothing while one is.

## Non-goals

- Bars, warning colours, alerts or notifications for high load.
- Other hives' numbers, the hive's own share, per-session numbers, history, disk, network or GPU.
- Pacing turns because of load.
- Fitting 375 pt phones without clipping (the meter didn't target them either).

## Design

### Backend: `packages/backend/src/load/`

`LoadSampler` (`load/index.ts`) holds the latest sample and a timer:

- **CPU.** Each tick it sums `user + nice + sys + irq` and `idle` over every entry of `os.cpus()`, and diffs them
  against the previous tick: `busy / (busy + idle)`, rounded to a whole percent. On a start it takes its first CPU
  reading at once and its second after 250 ms, then ticks every 2 s, so `cpuPercent` is null only for that first
  quarter second.
- **Memory.** `readMemory(os)` takes the reading for the host's OS, using `hostOs()` from `machine.ts`. On Linux it
  parses `MemTotal` and `MemAvailable` from `/proc/meminfo`. On macOS it runs `/usr/bin/vm_stat` (with a 2 s timeout),
  reads the page size from its first line and the `Pages free` and `Pages inactive` counts, and takes the total from
  `os.totalmem()`. Both parsers are pure functions of the text, so fixtures can test them.
- **Lifetime.** `sample()` is called by the route. It starts the sampler if it isn't running, pushes the stop
  deadline 30 s out, and returns `{ cpuPercent, memPercent, memTotalBytes, readAt, error }`. A stopped sampler drops
  its sample, so a start never answers an old one. On a start it reads memory at once. `cpuPercent`, `memPercent`,
  `memTotalBytes` and `readAt` are all nullable, null until their first read. A failed memory read keeps the last
  memory numbers and sets `error` to a sentence ("vm_stat timed out."). The next good read clears it.

Route: `GET /api/load` → `MachineLoad`, which is added to `packages/shared`. It sits behind the same guard as every
other route, and `docs/architecture/api.md` lists it. No SSE event is added.

### Page: `components/machineLoad.ts` and `components/MachineLoad.tsx`

`useMachineLoad()` takes the meter's backend (`meterBackend(useEveryUsage())`). While `document.visibilityState` is
`visible`, the Mac app's window is shown (`window.hiveDesktop?.onWindowShown`, taken as shown where there's no bridge),
and that backend's reach isn't `unreachable`, it polls `apiFor(backend).load()` every 5 s, and once at
once whenever the backend changes or the tab comes back into view. It keeps the last good reading per backend base,
so switching back to a hive shows its old numbers grey until a fresh read arrives instead of a blank. The readout is
**stale** (grey) when:

- the backend's reach is `unreachable`,
- the last poll failed, or more than 15 s have passed since one succeeded,
- the answer carries an `error`, or its `readAt` is older than 15 s.

An answer whose values are null (a sampler that has just started) doesn't overwrite the last good numbers: the page
keeps that hive's last good reading, grey, until a full one arrives, and shows dashes only when it has none.

A 404 means a hive on an older version without the route. The readout then shows nothing at all for that hive
(see Open questions).

`MachineLoad` renders a two-column grid, label and percentage, CPU over Mem, at `--text-xs`, with
`--leading-tight` lines in a `--target-min` tall box. The label is muted and semibold. The percentage uses the meter's
percent style (`--color-usage-normal-text`, tabular numbers, semibold) and keeps a minimum width of 3ch, so the box
doesn't jump between 9% and 10%. A null value reads `—`. Stale, both columns turn `--color-text-muted` at regular
weight. The tooltip and the spoken label carry the details; the boxes themselves don't:

- **Tooltip (`title`):** the machine's shown name (`useBackendNames().nameOf`, always, even with one hive), then
  `CPU 42% · Memory 71% of 32 GB, whole machine`, then `Updated just now` or `Updated 2 min ago` (`ago()`, which has no seconds). Stale: `Couldn't read CPU and
  memory: <error>` or `<machine> can't be reached.`, then `Showing the read from 2 min ago.` (or `from just now.`)
- **Spoken (`aria-label`):** `CPU 42%, memory 71% on <machine>`, starting with `Last read, ` when stale.

On the phone, which shows no tooltip, the readout is numbers only: grey numbers come with no reason, and nothing on
screen names the machine. That's accepted, and DESIGN-PRINCIPLES' Phone section records it as the one exception to
"nothing is shown only on hover".

Before the first answer it shows `CPU —` over `Mem —`, not stale, so the header doesn't shift when the numbers
arrive.

### Header placement

- **Mac:** in `Header.tsx`, `<MachineLoad />` goes right after `<UsageMeter />`, before `<NewIdea />`. It doesn't
  shrink (`flex: none`) and has `--space-3` side padding. While the limit holds it still sits beside the red line and
  Retry all.
- **Phone:** after `<UsageMeter layout="stacked" />`, before `<OfflineIcon />`, it has `--space-1` padding and gap
  and `flex: none`. The stacked meter gets about 10% smaller through new tokens in `tokens.css`:
  `--text-usage-phone` (10px, in place of `--text-xs` in the stacked grid and the red note), and the values of
  `--usage-phone-bar-min` and `--usage-phone-bar-max` change from 16/40px to 14/36px (only the stacked grid reads
  them). Its column gap and side padding drop one step. The stacked root's `min-width` goes from 6.5rem to 5.25rem,
  so the meter still clips its own end before anything spills onto Home. The readout itself is set at
  `--text-usage-phone` too. Home, + and ☰ keep their size and their 44px targets. All of this sits in the existing
  `@media (max-width: 40rem)` blocks or under the `stacked` selectors, so the Mac is untouched apart from the new
  readout.

The mockup measured it: at 430 pt everything fits. At 390 pt (iPhone 15 and 16) the meter clips its countdown
column, and the bars, percentages and readout stay whole.

### Docs

The change brings its own `docs/changelog/2026-12-23-machine-load-in-the-header.md`. The Usage bullet in
`CONCEPT.md`'s The Page gets one sentence on the readout. `ARCHITECTURE.md`'s project structure gets a `load/` line,
and `api.md` gets the route. `ARCHITECTURE.md`'s Overview, after "SSE pushes everything that happens", gets one
sentence: the header's machine load is the one thing the page polls, from the top hive alone, and why.
DESIGN-PRINCIPLES' Phone section gets a line on the readout's place in the header (between the meter and Home), the
smaller stacked meter and its `--text-usage-phone` token, and the readout as the hover-only exception above.

## Open questions

- **Q:** A top hive on an older version, with no `/api/load`: hide the readout, or show it grey with "update this
  hive"? **Default:** hide it. The version line under the header already says that hive is behind.
- **Q:** At 390 pt the meter's countdowns are clipped. Should they drop out cleanly instead? **Default:** accept the
  clip, as the meter already does at narrow widths. The countdowns are in ☰'s sheet.
- **Q:** Should CPU count `iowait` as busy on Linux? **Default:** no, because `os.cpus()` doesn't report it. Its
  `idle` is idle as `htop`'s bar shows it.

## Alternatives considered

- **Push `load.updated` over SSE** from each backend. This fits the event convention, but every backend would sample
  all the time and every page would get every hive's numbers to show one. Rejected for the poll.
- **Add the numbers to `UsageInfo`.** Usage is read every 5 minutes and stands for the plan, not the machine.
  Mixing the two would tie a 5 s cadence to the usage service. Rejected.
- **`os.loadavg()` instead of a CPU percentage.** It isn't a percentage, it's meaningless relative to core count at
  a glance, and the brief asked for percentages.
- **`os.freemem()` for memory.** It reads near 100% on macOS, where inactive pages count as used.
- **The readout's details in ☰'s sheet, or a tap that opens it, on the phone.** Rejected by the person: the phone
  shows the numbers only.
- **Poll only while the window has focus.** Simpler than the Mac app's bridge, but the numbers would freeze whenever
  the window isn't in front. Rejected for the bridge.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds the backend sampler, `load/`, the route and the shared
  `MachineLoad` type, which settle the contract. A Sonnet 5.5 subagent then builds `useMachineLoad`, `MachineLoad.tsx`,
  the header placement, the phone's token changes and the Mac app's `onWindowShown` bridge (`packages/desktop`,
  `packages/shared/src/desktop.ts`) against it. The lead finishes with the docs and changelog, and
  checks the phone fit in Chrome at 430 and 390 px.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The OS-specific memory reading is the part where a wrong guess is
  quiet. The page is a settled layout from the mockup.

## Amendments

- 2026-12-23: The tooltip's age examples now read "Updated just now" or "Updated 2 min ago", not "2 s ago". The spec already names `ago()`, which has no seconds, and the build follows it.
