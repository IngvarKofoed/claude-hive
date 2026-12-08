# Settings in three groups, with one switch table

Settings comes in three groups, Look, Notifications and Other devices, in the same order on the Mac and the phone.
Notifications opens with Your Mac and Your iPhone side by side, then one What to notify about table holds every
notification switch, a Mac column beside an iPhone column. Stay quiet and What a notification says show once, marked
Mac and iPhone; Sound shows once, marked Mac. Frontend only: no setting, endpoint or stored value changed.

## Detail

- **One order on every client,** diverging from `2026-12-03-iphone-app-notifications`, which put Your iPhone and Stay
  quiet first on a phone. `Settings.tsx` no longer reads `useClient()`; only the two-column pairs stack below 60rem.
- **What a notification says greys only while both devices' Send notifications are off.** It used to grey with the
  Mac's alone, but the iPhone sends the same texts. Sound still greys with the Mac's, since the iPhone plays its own.
- **A switched-off device says so in its status panel:** "○ Send notifications is off for your Mac." takes the ✓ line's
  place, and the iPhone's off line takes the place of "Your iPhone gets notifications…" only; its ended, another-device
  and no-iPhone lines still show beside it. The Mac's problems and warning tone show whether or not it's off.
- **A native `<table>`, rejected the mockup's CSS grid with ARIA table roles.** Row and column headers give each switch
  its context for free. The switches use `Switch`'s new `labelHidden`, named "Questions on your iPhone" and so on, since
  the row header shows the label once for both columns. Kinds and Projects head their own `<tbody>` with
  `scope="rowgroup"`.
- **The sticky Mac / iPhone row** sits at `top: 0` above 40rem, where the header scrolls away, and at
  `top: var(--header-height, 0px)` in the 40rem block, under the pinned header. It needs `border-collapse: separate`,
  and no ancestor of the table may set `overflow`, or it stops sticking: `NotifyTable.test.tsx` fails on an `overflow`
  in its module.
- **`Panel` takes `level`** (2 by default): Settings' panels are h3s under the groups' h2s. `DevicesPanel` is now three
  level-3 panels, and the trust panel keeps its old condition.
- **Not verified:** a real iPhone (its Turn on notifications, and the sticky row under iOS's own toolbar). Checked in
  headless Chrome at 1280 and 390 px wide: the order, the greying, saves kept across a reload, no sideways scroll, and
  the Mac / iPhone row's top on the pinned header's bottom while scrolling through the table. terminal-notifier missing
  or blocked is left to the unit tests, since the hive finds it at fixed Homebrew paths.
