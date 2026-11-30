# Notification sounds and texts

Every macOS notification the hive sends today plays macOS's default sound, or none, and reads the same way: the
project's name, the card's title, then For you's line. This card lets you choose both in Settings. Sound's switch
becomes a picker with a tile per sound: None, macOS default, or one of the sounds in `/System/Library/Sounds`. Each
of those sounds can be played before you pick it. A new panel, **What a notification says**, holds one set of templates for the
title, subtitle and message, with five placeholders. It shows example notifications built from what you type. The
default templates give today's text, and a saved choice that's missing or broken falls back to today's sound and
text.

## Outcome

**What you get:**

- **A Sound picker in Settings › How**, replacing the Sound switch: a tile each for None, macOS default and every macOS
  system sound. Picking a tile saves it at once, and every notification plays that sound. Each macOS sound's tile has a
  ▶ that plays it on your Mac without picking it. macOS default has none: it plays macOS's own notification sound.
- **What a notification says**: Title, Subtitle and Message fields that take `{project}`, `{card}`, `{what}`, `{lane}`
  and `{kind}`. The panel lists the placeholders, and clicking one puts it where you were typing. It shows two example
  notifications, a card's and a project chat's, built from what you've typed. Save applies the texts to every
  notification, and Reset to defaults brings back today's text.
- **Send a test notification** uses the saved sound and texts, so it reads like the card example.
- **Nothing changes until you choose.** A hive with Sound off reads it as None, and one with Sound on as macOS default.
  Untouched templates give today's text.

**How to verify:**

- Open Settings: the tile picked under Sound matches the old switch, macOS default if it was on. The fields read
  `{project}`, `{card}` and `{what}`. Press ▶ on Glass: Glass plays, and macOS default stays picked.
- Pick Glass, change Title to `{project} · {lane}`, press Save, then Send a test notification. The notification plays
  Glass and its title reads "flux · Build". The next real notification also plays Glass, and its title has its own
  project and lane.
- Type `{nope}` in Message: a line under it says it isn't a placeholder, and the examples show it as typed. Clear
  Subtitle and save: the examples and the next notification have no subtitle. Clear Title: the examples read "Claude
  Hive".
- Press Reset to defaults, then Save: the examples read as today's notifications again.

## Key decisions

- **`sound` becomes a string** (breaking, inside the repo). `NotificationSettings.sound` changes from `boolean` to
  `"none" | "default" | <sound name>`. `readNotificationSettings` reads a stored `false` as `"none"` and `true` as
  `"default"`, so nothing is migrated. The next save writes the string. Its callers (the notifier, the sender, the page)
  all live here.
- **The sounds are read from `/System/Library/Sounds`** (new). Each `.aiff` file's name, without the extension, is a
  sound. The folder is read afresh each time the settings are read, and served as `SettingsResponse.sounds`. A saved
  name that isn't in the folder plays and shows as `"default"`, but stays stored, so a save of another setting never
  overwrites it. `PATCH` refuses a new name that isn't in the folder. This follows what terminal-notifier's
  `-sound` accepts ("The names are listed in /System/Library/Sounds") and keeps up with macOS updates without a list in
  the code. `~/Library/Sounds` isn't read, since your own sound files are out of scope.
- **Playing a sound is the backend's job** (new). `POST /api/settings/sound { sound }` plays it on the Mac with `afplay
  /System/Library/Sounds/<name>.aiff`, through `execFile` with no shell. The page can't play it itself: Chrome doesn't
  play `.aiff`. Only a named sound can be played. macOS default is the notification sound macOS picks (terminal-notifier's
  help: "the default notification sound"), and no command plays that sound by itself. So its tile has no ▶, and a line
  on the tile says what it plays.
- **One shared fill function** (new). `fillNotification(texts, values)` in `shared/notifications.ts` builds the title,
  subtitle and message. The notifier, the test send and the page's examples all call it, so the example always reads
  as the real notification will.
- **An empty title reads "Claude Hive"** (extends today's message fallback). terminal-notifier shows "Terminal" when
  `-title` is missing, so an empty title can't simply be left out. An empty subtitle leaves `-subtitle` out, and an
  empty message reads "Open the hive to see what it needs." as it does today.
- **The texts save with a Save button** (diverges from Settings' save-on-flip). Every switch, and now every sound tile,
  saves the moment you change it. The texts wait for Save, because saving while you type would send notifications
  with half-typed templates.
- **The texts live in the `notifications` row** (extends). They're a `texts: { title, subtitle, message }` field beside
  the switches, with a default for each field that's missing or isn't a string. There's no new table and no new event:
  `settings.updated` carries them.

## Goals

- Pick the sound every notification plays, after hearing it.
- Word notifications the way you like, and see the result before saving.
- Change nothing for anyone who doesn't open the new controls.

## Non-goals

- A sound or text per kind, or per project.
- Sound files you add yourself.
- Any sender besides terminal-notifier, and any device besides this Mac.
- Changing which events notify: the five kinds and their switches stay as they are.
- Changing For you's own wording.

## Design

### Settings, stored and served

`shared/notifications.ts` gains:

- `type NotifySound = "none" | "default" | string`, and `sound: NotifySound` on `NotificationSettings` and its patch.
- `interface NotifyTexts { title: string; subtitle: string; message: string }`, and `texts: NotifyTexts` on
  `NotificationSettings`. The patch takes `texts?: Partial<NotifyTexts>`.
- `DEFAULT_NOTIFY_TEXTS = { title: "{project}", subtitle: "{card}", message: "{what}" }`.
- `NOTIFY_PLACEHOLDERS`, in the page's order, each with its key and description:
  - `project`: the project's name;
  - `card`: the card's title, or "Chat: " and the chat's title for a project chat;
  - `what`: what it wants, in For you's words;
  - `lane`: the card's lane as the board names it (`LANES[].name`, such as "Build" or "Try it"), empty for a project
    chat;
  - `kind`: the switch it falls under, as `NOTIFY_KINDS` labels it, such as "Questions".
- `NOTIFY_EXAMPLES`: the two examples' captions and values. The card's is "A card's question in Build": flux,
  "Adjustable printer font size", "Round the font size up or down?", Build, Questions. The chat's is "A project chat's
  question": flux, "Chat: Printer settings cleanup", "Should the old print dialog stay for now?", no lane, "Project
  chat questions".
- `SettingsResponse.sounds: string[]`: the system sounds, sorted, empty off macOS or when the folder can't be read.

In `notifications/settings.ts`:

- **Reading.** `readNotificationSettings(db)` reads `sound` as follows: `false` is `"none"`, `true` is `"default"`,
  any other non-empty string stays as stored, and anything else is `"default"`. It doesn't check names against the
  folder. `patchSettings` saves the whole object it read, so a fallback written here would overwrite your choice for
  good: a folder that can't be read for a moment would turn a saved Glass into macOS default.
- **The fallback for a missing sound** is applied only when the sound is used. `effectiveSound(sound, sounds)` maps a
  name that isn't in `sounds` to `"default"`. The notifier calls it before each send, and before it builds the
  response, so Settings shows the tile that will actually play. The stored name stays, and comes back if the sound
  does.
- **Texts.** Each field of `texts` that isn't a string reads as its default. An empty string is kept: it's a choice,
  handled when the notification is filled.
- **Patching.** `applyPatch` accepts `sound` when it's `"none"`, `"default"` or a name in `sounds`. It accepts
  `texts` as an object whose keys are among the three, each a string of at most 500 characters. Anything else refuses
  the whole patch with 400, as today.
- **The sound list.** A new `notifications/sounds.ts` has `listSystemSounds()`, which reads the `.aiff` names, and
  `playSound(sound)`. The notifier takes both as dependencies, so tests never touch the folder or the speakers.

### Filling a notification

`fillNotification(texts, values)` is pure and lives in shared:

1. **Placeholders.** Each `{key}` whose key is in `NOTIFY_PLACEHOLDERS` is replaced by its value, in one pass. A card
   title that itself reads `{lane}` stays as it is. Keys are case-sensitive, and an unknown `{…}` stays as typed.
2. **Trimming.** Each result is trimmed at its ends. A gap an empty placeholder leaves inside the text stays.
3. **Empty fields.** An empty title becomes "Claude Hive", an empty subtitle stays empty, and an empty message becomes
   "Open the hive to see what it needs."
4. **Capping.** Each field is capped at 200 characters with an ellipsis, as `capMessage` does today for the message.

It also exports `unknownPlaceholders(template)`, which the page uses for its hints.

### The notifier and the sender

- **A wait carries values, not text.** `Wait` holds `{ project, card, what, lane, kind }` in place of title, subtitle
  and message. `deliver` reads the settings when it sends and fills them, so templates saved during the 3 s settle
  delay apply.
- **The test** fills the saved texts with the card example's values and plays the saved sound. Its group stays
  `hive-test`, and its click still opens `/settings`.
- **The note.** `Note.sound` becomes a `NotifySound`, and the sender maps it to `-sound`: nothing for `"none"`, `-sound
  default`, or `-sound <name>`. An empty `subtitle` leaves `-subtitle` out. Every value still goes through `literal()`,
  since a template can start with `[` or `-`.
- **Playing a sound.** `POST /api/settings/sound { sound }` refuses anything but a name in `sounds` with 400,
  `"none"` and `"default"` included. Off macOS it answers `{ ok: false, message: "Sounds need macOS." }`. Otherwise
  it runs `afplay` with a 10 s timeout and answers `{ ok: true }` or the failure. A new play stops one still
  running. It ignores the switches: it's not a notification.

### The Settings page

**How**, top to bottom:

1. **Sound** replaces the switch. A line, "Played with every notification.", sits beside its label. Below them is a
   grid of tiles, one radio group: None, macOS default, then a "macOS sounds" label and a tile for each of `sounds`.
   - **Picking.** A tile saves the moment you pick it, as a switch does. It shows as picked while the save runs, and
     the old tile comes back if the save fails.
   - **Playing.** Each macOS sound's tile has a ▶ button, labelled "Play <name>", that calls the play route without
     picking the tile. None and macOS default have no ▶. macOS default's tile carries the line "macOS's own
     notification sound". It's marked while the sound plays, and a failure shows in the panel's error line.
2. **Stay quiet while the hive's page is in front of you**, as today.

**What a notification says**, a new panel below How:

- **The note.** "One set of texts for every notification. The placeholders are filled in when it's sent."
- **The fields.** Title, Subtitle and Message are one-line fields in a form whose submit is Save, so Enter saves
  (the browser's own Enter). A field holding an unknown placeholder gets a hint under it: "{nope} isn't a placeholder,
  so it shows as typed." Under the fields, a note gives the empty-field rules.
- **The placeholders.** A list of each placeholder as a button, styled as a mono `Chip`, with its description beside
  it. A click inserts it at the cursor of the field you were last in, Message before you've been in any.
- **Save and Reset.** Save is enabled while the fields differ from the saved texts. Reset to defaults puts the
  defaults in the fields, and is enabled while they differ from them. It doesn't save by itself. While the fields
  differ from the saved texts, "Not saved yet. The examples show what you typed." shows beside the buttons.
- **The example.** On the right: the two `NOTIFY_EXAMPLES` drawn as macOS banners, a title row with "now", the
  subtitle row only when it isn't empty, then the message. They update as you type. On a window under 960 px wide
  they move below the fields.
- **When notifications are off,** the panel is greyed, like the switches, and keeps its values.
- **Another tab's save.** A `settings.updated` replaces every field you haven't changed since the last save. A field
  you're editing keeps your text.

**The test line.** After a good test, it reads "Test notification sent, with the Glass sound." (or "with no
sound"), then "It reads as the card example under What a notification says." While the fields aren't saved, it adds
"It used the saved texts, not what you typed."

New sizes (the tile's least width, the example column's width, the field label's width) are tokens in
`tokens.css`.

### Docs

- **CONCEPT.md:** The Page's Settings bullet lists the Sound picker and What a notification says, in place of Sound.
  Hands Off notes that the sound and the words can be changed in Settings.
- **ARCHITECTURE.md:** the Notifier row says it fills the saved templates. The API gains `POST /api/settings/sound`.
  The `notifications` setting holds the sound and the texts. The Tech Stack names `afplay` for playing a
  sound.
- **Changelog:** `docs/changelog/2026-11-30-notification-sounds-and-texts.md`, citing
  `2026-11-29-macos-notifications`.

## Open questions

- **Q:** Do named sounds play through terminal-notifier 3.1.0? Its `-help` says they do, but macOS denies it on the
  build Mac, so no notification has been heard there. **Default:** trust the help text. If a named sound turns out
  silent, it's a severe issue, since the picker would lie.
- **Q:** Should the test notification say it's a test? **Default:** no. It reads exactly as the card example, so you
  see what a real one looks like, and its click opens Settings.

## Alternatives considered

- **A dropdown for the sound.** The mockup tried one, and you picked a tile per sound, each with its own ▶.
- **Leaving an empty title out, as the brief said.** terminal-notifier then shows "Terminal". You picked "Claude Hive".
- **Saving the texts as you type, or when a field loses focus.** Half-typed templates would reach real notifications.
- **A fixed list of sound names in the code.** It would drift from macOS. Reading the folder follows what
  terminal-notifier itself accepts.
- **A ▶ on macOS default, through `osascript -e beep` or a real notification with `-sound default`.** `beep` plays
  the alert sound, which may not be the notification sound. A real notification shows a banner, and fails where macOS
  blocks terminal-notifier. You picked no ▶ on that tile.
- **Playing the sound in the browser.** Chrome can't play `.aiff`, and macOS default has no file to serve.
- **Rewriting the stored boolean at startup.** Reading it as None or macOS default needs no migration, like every
  other default in `readNotificationSettings`.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead first adds the shared pieces (`NotifySound`, `NotifyTexts`,
  `DEFAULT_NOTIFY_TEXTS`, `NOTIFY_PLACEHOLDERS`, `NOTIFY_EXAMPLES`, `fillNotification`, `SettingsResponse.sounds`),
  which settle the API. It then builds the backend (`notifications/settings.ts`, `sender.ts`, `index.ts`, the new
  `sounds.ts`, the play route), the docs and the changelog. Once the shared pieces are in, a subagent builds the page
  in parallel: the Sound tiles and the texts panel in `pages/Settings.tsx`, its CSS and tokens, and the client's play
  call.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The fill rules and the old-boolean fallback are where the decisions get
  interpreted. The page is a form over a settled API, and the shared fill function does its examples.
