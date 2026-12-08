# Organize settings

Settings is one column of eleven panels. Eight of them are about notifications, and the iPhone's switches sit in a
panel of their own while the Mac's are spread over five. This card regroups the page under three headings (Look,
Notifications, Other devices) in the same order on the Mac and the phone. Notifications opens with each device's status
side by side. Then one table holds every on/off switch, with a Mac column and an iPhone column. The settings both
devices share show once, marked as shared. It's a frontend-only change: every setting, endpoint and stored value stays
as it is.

## Outcome

**What you get:**

- Settings under three headings, Look, Notifications and Other devices, in that order on the Mac and on the phone.
- Notifications opens with a Your Mac and a Your iPhone panel, side by side on a wide window. Each says whether
  notifications reach that device, with Send a test notification and Check again, and Turn on notifications on the
  iPhone.
- One "What to notify about" table: Send notifications, the six kinds and each project as rows, each with a Mac switch
  and an iPhone switch.
- Stay quiet and What a notification says show once, marked "Mac and iPhone"; Sound shows once, marked "Mac".

**How to verify:**

- Open Settings on the Mac: the three headings come in order, every switch, button and field that exists today is
  there, and none shows twice.
- In the table, turn the iPhone's Send notifications off: only the iPhone column greys, Your iPhone says
  "Send notifications is off for your iPhone.", and a reload keeps it off.
  What a notification says stays editable until the Mac's Send notifications is off too. Flip a project's Mac and
  iPhone switches: a reload shows each saved on its own.
- With terminal-notifier missing, or macOS blocking it, Your Mac shows the problem in its warning tone and ☰ carries
  its warning mark, as today.
- Open Settings on the phone: the same groups come in the same order, with Theme first. The table fits the width with
  no sideways scroll, and its Mac / iPhone heading row stays under the pinned header while you scroll through it.

## Key decisions

- **Groups on one page** (extends). A new `SettingsGroup` (`components/settings/SettingsGroup.tsx`) gives each group an
  `h2` heading and a one-line description. `Panel` gets an optional `level` (2 by default) so Settings' panels become
  `h3`. There are no tabs and no extra pages, as the brief rules out.
- **One switch table owns both devices' switches** (new). `NotifyTable` (`components/settings/NotifyTable.tsx`) replaces
  the Mac's Notifications, What to notify about and Projects panels and the switch sections of `YourIphonePanel`. It
  calls the same four endpoints the two places call today.
- **A native `<table>`** (reuses). Tokens already draws its rows as a native table. Row and column headers then give
  each switch its context for free, and the mockup's grid with ARIA roles would have to rebuild that.
- **`Switch` can hide its label** (extends). A `labelHidden` prop keeps the label as the switch's accessible name
  ("Questions on your iPhone") but hides it visually, since in the table the row header shows it once for both
  columns.
- **One order on every client** (diverges). `docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md` put
  Your iPhone first on a phone, and the person chose the Mac's order for both. `Settings.tsx` no longer reads
  `useClient()` to order the page.
- **What a notification says greys only when both devices are off** (diverges). Today it greys when the Mac's Send
  notifications is off. The iPhone sends the same texts, so they stay editable while either device is on, the way Stay
  quiet already behaves. The mockup showed this, and the person said Good to it.
- **Nothing outside the page changes** (reuses). No backend, API or stored-data change. The ☰ warning mark still comes
  from `cantReach()`, untouched.

## Goals

- Show at a glance which device each setting is for, and make any setting quick to find.
- Show each switch once per device, in one place.
- Keep the phone's layout the same as the Mac's, fitted to its width.

## Non-goals

- New settings, or changes to when or how notifications are sent.
- Moving settings off the page (to Projects, or the header).
- Tabs, a page per group, or a phone-only order.

## Design

### The page

`pages/Settings.tsx` keeps its title, with a new subtitle: "How the hive looks, notifications when a card needs you, and
opening the hive on other devices." Below it come three groups, in this order on every client:

```
Look            How the hive looks. Kept in this browser.
  Theme · Animation                          side by side above 60rem
Notifications   When a card needs you, on your Mac and your iPhone. Saved in the hive.
  Your Mac · Your iPhone                     side by side above 60rem
  What to notify about                       the switch table
  Stay quiet                  [Mac and iPhone]
  What a notification says    [Mac and iPhone]
  Sound                       [Mac]
Other devices   Open the hive from your phone, over Tailscale.
  Open the hive on your phone
  Trust the certificate once                 only when it shows today
  Add the hive to your home screen
```

- **A group's heading** is `SettingsGroup`: a `<section aria-labelledby>` with the `h2`, the muted line beside it, a
  rule under them, and its panels. It takes an `id`, and Other devices gets `other-devices` so a link can scroll there.
  The page root's `scroll-padding-top` already keeps the pinned header from covering it.
- **The tags** "Mac and iPhone" and "Mac" are the existing `Chip`, placed in the panel's title.
- **Loading.** Look needs nothing from the server and shows at once, as today. Notifications shows "Loading the
  settings…" under its heading until the settings arrive. Other devices loads on its own, as today.
- **The pairs** (Theme and Animation, Your Mac and Your iPhone) sit in a two-column grid that becomes one column below
  60rem, the page's existing breakpoint.

### Each device's status

- **Your Mac** is today's "Can notifications reach you?" panel, renamed. It keeps its problems with their fixes, the
  warning tone while there's one, Send a test notification with its test line (and that line's note about unsaved
  texts), Check again, and the macOS note. "Notifications reach you." becomes "Notifications reach your Mac.", with a
  ✓ before it in `--color-done-text`.
- **Your iPhone** is `YourIphonePanel` without its switches. Its `projects`, `projectsError` and `onProject` props move
  to the table. It keeps this device's state lines, Turn on notifications (shown only on the phone, through
  `usePhonePush()` as today), the hive's view of the iPhone, the last failure, Send a test notification and Check
  again. It doesn't turn warning-toned, as today.
- **Your iPhone's words.** The no-iPhone-yet line gets a ○ mark. On the Mac (`push.state === "mac"`) it ends "…turn
  notifications on in its Settings. Other devices says how.", with Other devices a link to `#other-devices`, since
  "turn them on here" can't be done from a Mac. The panel's note becomes "Your iPhone plays its own sound, not the one
  picked for the Mac.", because the texts panel now says the texts are shared.
- **A device that's switched off says so.** While a device's Send notifications is off, its panel shows "○ Send
  notifications is off for your Mac." (or "…for your iPhone."). That line takes the place of the one that would say
  notifications reach it: the Mac's ✓ line, or the iPhone's "Your iPhone gets notifications…". It reads the stored
  `notifications.enabled` and `phone.notifications.enabled`. Everything else stays: the Mac's problems and their
  warning tone, the iPhone's other lines, Send a test notification and Check again. Without it, a panel at the top of
  the group would read "all good" for a device the table below has switched off.

### The switch table

`NotifyTable` takes `projects`, `projectsError` and `onProject(project)` from Settings, which keeps the one project list
and its SSE updates. It reads `useNotifySettings()` itself.

- **Above the table,** a note: "Each device has its own switches. A new project starts on for both."
- **Columns:** a row-header column, then Mac and iPhone (`<th scope="col">` in a `<thead>`).
- **Rows:** Send notifications first, with "Off sends nothing to that device, whatever the switches below say." Then a
  Kinds section with `NOTIFY_KINDS` in order, each with its label and description. Then a Projects section, in the
  project list's order, each with its `ProjectDot` and name. "No projects yet." or the projects error takes the place of
  project rows, as today. The section labels are small uppercase muted rows (`<th colspan="3">`).
- **The switches** are `Switch` with `labelHidden`. They're named "Send notifications to your Mac" and "Send
  notifications to your iPhone" (the iPhone's name today), and "<row> on your Mac" or "<row> on your iPhone" for the
  rest. Each cell is its switch's tap target, at least `--target-min` tall.
- **Saving** is the same as today:
  - The Mac's master switch and kinds go through `api.patchSettings`, the iPhone's through `api.patchPhoneSettings`.
  - Projects go through `api.setProjectNotify` or `api.setProjectNotifyPhone`, then `onProject` with the answer.
  - One pending map, keyed `mac:…` and `phone:…`, shows a flipped switch's new state while its save runs. A failure
    puts the stored state back, with one error line under the table.
- **Greying:** a column's kind and project switches grey while that device's Send notifications is off. The master
  switches never grey.
- **Sticky heading row:** `position: sticky` with a solid surface fill, z-index 2 (under the header's 5).
  - It sits at `top: 0` above 40rem, where the header scrolls away.
  - It sits at `top: var(--header-height, 0px)` in the 40rem block, where the header is pinned and `Header` already
    measures itself.
- **Sizes,** as new tokens:
  - `--notify-table-label-max` (560px) caps the label column on a wide window, so the switches stay near their labels.
  - `--notify-table-col` (88px) and `--notify-table-col-phone` (60px) are the switch columns.
  - On the phone the label column takes what's left. Descriptions wrap under their labels, and project names wrap
    anywhere.

### Shared settings and the Mac's sound

- **Stay quiet** is `StayQuietPanel` as it is, with the "Mac and iPhone" chip.
- **What a notification says** is `TextsPanel` with the chip. Its note reads "One set of texts for every notification,
  on your Mac and your iPhone. The placeholders are filled in when it's sent." Settings passes `disabled` only when
  both devices' Send notifications are off.
- **Sound** replaces the "How" panel: titled Sound, with the "Mac" chip and the note "Played with every notification on
  your Mac. Your iPhone plays its own." `SoundPicker` drops its own Sound heading and line, and its radio group is named
  "Sound". It greys while the Mac's Send notifications is off, as today.
- **Save errors** for the sound and the texts keep Settings' one error line, at the end of the Notifications group.

### Other devices

`DevicesPanel` renders its three sections as panels at level 3, not as sub-sections of one "Other devices" panel. The
certificate section keeps its condition. While the address info loads or fails, one panel shows Loading… or the error.
Settings wraps it in the Other devices group. The home-screen steps' last line reads "In its Settings, under
Notifications › Your iPhone, tap Turn on notifications and allow them."

### The phone

The 40rem block keeps what it does today: the phone's gutter, whole tap targets, and fields that fit. It adds the table's
phone columns and the sticky row's offset. Nothing is ordered or shown differently on the phone. Only the two-column
pairs stack, and they already do below 60rem.

### Docs

The card rewrites CONCEPT.md's Settings bullet to the three groups and the table, dropping "first after Theme and
Animation on the phone".

## Open questions

- **Q:** Should Sound sit right after the table, closer to the Mac's column, instead of last? **Default:** last, as the
  mockup had it. The shared settings come first because they cover both devices.
- **Q:** Should the table's kind descriptions show on the phone, where they make each row taller? **Default:** yes.
  They're what tells Stuck from Ready for you, and the table is short enough to scroll.

## Alternatives considered

- **Keep a panel per device, each with its own switches.** That duplication is the problem the brief names, so it was
  rejected.
- **A CSS grid with ARIA table roles,** as the mockup drew it. Rejected for a native `<table>`: same look, with the
  semantics built in.
- **Keep the texts greying on the Mac's switch alone.** Rejected, since the iPhone sends the same texts.
- **Status panels that ignore Send notifications, or that add a muted "nothing is sent" line under the ✓.** The person
  chose to replace the ✓ line with the off line, so a switched-off device never shows a ✓.

## Implementation strategy

*Not part of the design: a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead pins `NotifyTable`'s props, then builds the page:
  - `SettingsGroup`, `Panel`'s `level`, `Switch`'s `labelHidden`
  - the two status panels and the `DevicesPanel` split
  - the CSS, `Settings.test.tsx`, CONCEPT.md and a browser check at Mac and phone widths
- **In parallel, one subagent builds `NotifyTable`** with its module CSS and tests, against those props. It moves the
  switch tests out of `Settings.test.tsx` and `YourIphonePanel.test.tsx`.
- **Opus 5.5 lead, Sonnet 5.5 for the table.** The table is transcription against settled endpoints. The page carries
  the layout judgment: the sticky row under the pinned header, and the two `(diverges)` decisions.
