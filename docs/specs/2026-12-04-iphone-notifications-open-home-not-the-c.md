# iPhone notifications open Home, not the card

Tapping a hive notification on the iPhone opens that card's page, or the chat, so you see one thing in isolation. You
get notifications on the iPhone when you're away from the Mac, and that's when you want the overview: everything
waiting for you, on Home. This makes every tapped iPhone notification open Home in the app: a card's, the usage
limit's and a project chat's question. The backend already tells the app which page a tap opens (the push's `path`),
and the app's worker and page already open whatever that says. So the change is one value: the Notifier sends Home's
path, `/`, to the iPhone for every wait, and keeps the card's or chat's path for the Mac. The iPhone's test
notification keeps `/settings`.

## Outcome

**What you get:**

- Tapping any hive notification on the iPhone opens Home in the app, as Home always looks, oldest first, with nothing
  highlighted. That holds for a card's notification, the usage limit's and a project chat's question. A chat's question
  has no Home entry: it shows as the ● on its project's Chat, under the entries. Nor does the usage limit, which ☰'s
  usage line shows.
- With the app already open on another page, a tap takes it to Home.
- The Mac is unchanged: a click opens the card or the chat in the browser. The iPhone's test notification in Settings
  still opens Settings.
- `CONCEPT.md` and `ARCHITECTURE.md` say the iPhone opens Home and the Mac opens the card or chat, and a changelog entry
  records it.

**How to verify:**

- Close the app on the iPhone. Make a card ask a question, and tap its notification on the iPhone: the app opens on
  Home, with the card's entry in its usual place.
- Open a card's page, or Settings, in the app. Make another card need you and tap its notification: the app moves to
  Home.
- Make a project chat ask you something and tap its notification: Home opens, not the chat, with a ● on the
  project's Chat under the entries.
- On the Mac, click the notification for the same card: the card's page opens, as before.
- In the app, press Settings' **Send a test notification** under Your iPhone, and tap it: Settings opens.

## Key decisions

- **The backend picks Home for the iPhone** (diverges). Both channels used to open the same page, `Wait.path`. Now
  `Notifier.toPhone` builds its note with `/` and the Mac's `toMac` keeps `wait.path`. It's deliberate: the two devices
  are used differently, and the brief keeps the Mac as it is. The path is chosen where the note is built, on the
  backend, so the worker stays generic and the test notification's `/settings` keeps working through the same field.
- **Every kind opens Home, entry or not** (diverges). Home lists only cards that wait for you. A project chat's
  question never becomes a Home entry: on the phone its only trace is the ● on Chat in the project's heading, in the In
  progress column under the entries. Cards waiting on the usage limit are ▶ working and off Home, and the phone shows
  the limit in ☰'s usage line. So for those two kinds the tap opens a Home that says nothing about the notification
  until you look under the entries or in ☰. Today they open the chat that asks and the card that hit the limit. You
  chose Home for all three anyway: one place to land, whatever the notification was.
- **The worker and the page don't change** (reuses). `sw.js`'s `notificationclick` already posts `hive-open` with the
  path to an open window and focuses it, or opens a window at it when none is open. `PhonePushStartup` already
  navigates to a posted path with the router. Only `sw.js`'s top comment, which says a click "opens the card", changes.
- **Each notification keeps its tag** (reuses). The iPhone's tag is still `wait.group` (`hive-<card>`, `hive-<chat>`,
  `hive-usage-limit`), so a newer notification for the same card still replaces the older one in Notification Center,
  although both now open the same page.
- **Home is opened as it is** (reuses). The tap carries no card id and no location state, so Home looks as it does
  from any other link: no highlighted entry, no scrolling to one, and the Projects filter kept in the app as it stands.

## Goals

- Every tapped hive notification on the iPhone lands on the overview of everything waiting.
- The docs say which device opens what.

## Non-goals

- The Mac. Its click still opens the card or chat, in a new tab as today.
- Pointing Home at the entry the notification was about: highlighting, scrolling or filtering to it.
- What a notification says, its switches, sounds, tags and when it's sent.
- Answering from the notification itself.
- Notifications already on the iPhone when this lands: they carry the card's path and still open the card. They're
  replaced or cleared as new ones arrive, so nothing migrates them.
- Replacing the history entry instead of pushing one when the app is already on Home. A tap pushes `/` as it pushes
  any path today.

## Design

### The backend

`packages/backend/src/notifications/index.ts`:

- A constant beside `PHONE_RETRY_MS`: `PHONE_OPENS = "/"`, with a comment that the iPhone always opens Home and the Mac
  opens the wait's own page (`docs/specs/2026-12-04-iphone-notifications-open-home-not-the-c.md`).
- `toPhone` builds its note with `phoneNote(fillNotification(texts, wait.values), PHONE_OPENS, wait.group)`, in place
  of `wait.path`.
- `Wait.path`'s comment becomes "The page the Mac's notification opens, without the origin. The iPhone's opens Home."
  The field keeps its name: the Mac is now its only reader, and `current()` still fills it for cards, the usage limit
  and chats as today.
- `testPhone` is unchanged: it passes `/settings` itself and never goes through `toPhone`.

`phoneNote` and `PhoneNote.path` in `notifications/phone.ts` don't change. The payload keeps its `path`, so the worker
needs no special case for the test.

### The app

Nothing changes in behaviour. With a window open, `sw.js` posts `{ type: "hive-open", path: "/" }` and focuses it, and
`PhonePushStartup` calls `navigate("/")`, which shows Home from any page the app is on. With no window open,
`openWindow` opens the hive's origin at `/`, the manifest's `start_url` too. The worker's top comment becomes: "shows
each push and opens the page it names on a click: Home for a wait, Settings for the test." Changing `sw.js`'s bytes
makes the iPhone fetch the worker again; it already takes over at once (`skipWaiting`, `clients.claim`).

### Docs

- **`docs/CONCEPT.md`**, Hands Off: What Still Reaches You: "and a click opens the card or the chat: on the Mac in the
  page, on the iPhone in the hive's app on its home screen, once you turn its notifications on there" becomes a click
  on the Mac that opens the card or the chat in the page, and a tap on the iPhone that opens Home in the hive's app on
  its home screen, once you turn its notifications on there.
- **`docs/ARCHITECTURE.md`**, the Notifier row: "the path to open" becomes Home's path, `/`, for every wait (the Mac's
  opens the card or chat), and the test's `/settings`.
- **`docs/changelog/2026-12-04-iphone-notifications-open-home.md`**: the lead says a tapped iPhone notification opens
  Home while the Mac's still opens the card or chat. The Detail cites
  `2026-12-03-iphone-app-notifications`, whose spec said a tap opens the card, and says notifications already on the
  iPhone keep their old target.

## Open questions

- **Q:** When the app's Projects filter hides the notification's project, Home won't list its entry. Should a tap clear
  the filter? **Default:** no. The brief asks for Home as it always looks, and the iPhone's per-project switch is the
  way not to hear about a project you've hidden.
- **Q:** Should this card skip Try it? Checking it by hand means installing the card's Try it app on the iPhone from its
  own address (port + 1000) and turning notifications on there, and Check's tester can't tap a notification.
  **Default:** no. Tapping is the whole change and only you can check it; on the main hive after landing is the
  fallback if the Try it app is too fiddly.

## Alternatives considered

- **Have the worker always open `/`.** One line in `sw.js`, but it would need a special case for the test notification,
  which must open Settings, and would split the decision between the backend and the worker. Rejected.
- **Have the page ignore the posted path.** The same special case, and a closed app's `openWindow` would still open the
  card. Rejected.
- **Home only for card notifications** (review). A chat's question would still open the chat and the usage limit's its
  card, since Home has no entry for either. Rejected by you: every tap opens Home.
- **A chat's question still opens the chat** (review), with the usage limit's opening Home. Rejected by you for the
  same reason.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One value in `notifications/index.ts`, a comment in `sw.js`, the existing iPhone test in
  `packages/backend/src/notifications.test.ts` that expects `/cards/<id>` (plus the usage limit and a chat question),
  two doc lines and a changelog entry. Nothing in it needs interpreting, and it's too small to split.
