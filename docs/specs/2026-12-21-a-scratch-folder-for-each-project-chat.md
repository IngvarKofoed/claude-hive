# A scratch folder for each project chat

Give every project chat a folder of its own, `~/.claude-hive/chats/<chat>/`, outside the repo, where it may make,
change and delete files: an SVG drawing, what a tool like Codex produces, a quick experiment. Today a chat can only
talk, because it runs in your checkout and is told to change nothing. The hive passes the folder to the chat's
session as an extra working directory and names it in the role's instructions. It serves the files sandboxed, the way
mockup files are served, and shows them in the chat: images inline in the message whose turn made them, other files
as links, and a Files list beside the chat. A scratch image can go with an idea as a pasted image. The folder goes
when the chat does. Your checkout stays read-only, and only the role's instructions keep it that way, as today.

## Outcome

**What you get:**

- A project chat that can make files when you ask: "draw the flow as an SVG", "save Codex's output", "try this in a
  scratch script".
- The files a reply made or changed show under that reply: images (SVG, PNG, JPEG, GIF, WebP) as pictures that open
  full size, and any other file, HTML included, as a link that opens it sandboxed in a new tab.
- A **Files** list beside the chat (a sheet on the phone) shows the whole folder and updates while the chat works.
- In Make it an idea and Make it phases, **Chat's files** adds a scratch image to an idea's images. The chat can do the
  same through `make_idea` / `make_phases` when you ask it to, SVGs included.
- Deleting the chat, or removing its project, deletes the folder. When the folder has files, the question says how
  many go with it.

**How to verify:**

- In a project chat, ask "draw a small SVG of a hive cell and save it". The reply shows the picture, a click opens it
  full size, and the Files list shows it. `~/.claude-hive/chats/<chat>/` holds the file, and `git status` in your
  checkout shows nothing new.
- Ask for an HTML page with a script. Its link opens in a new tab, the script runs, and the page can't call the hive's
  API (a `fetch('/api/projects')` in it fails).
- Make it an idea, pick the SVG under Chat's files, then Add & start. In Refine the idea shows the picture, and the
  product owner describes it.
- Open the same chat from the phone, and from another hive's page: the pictures, links and Files list all work.
  Delete the chat: its question says "Its 1 file is deleted too.", and after it the folder is gone.
- In a chat started before this change, ask for a file: it saves it on that message, and it shows under the reply.

## Key decisions

- **Where the folder lives** (new). It's `<dataDir>/chats/<chatId>/`, beside `images/` and `archive/`, and is made at
  the start of the chat's first turn. There's no table: the folder itself is the list of its files.
- **How the session gets it** (extends). `TurnRequest` gains `addDirs?: string[]`, which `SdkRunner` passes as the
  SDK's `additionalDirectories`. The chat's cwd stays your checkout, so reading the project is unchanged. The scratch
  folder is part of the session's workspace, so auto mode should let edits there through. The folder's path rides in
  `extraInstructions`, before the rulebook block.
- **A permission request inside the folder is allowed** (extends). When auto mode passes a request on to the hive,
  `ProjectChats.canUseTool` allows a file tool (Write, Edit, MultiEdit, NotebookEdit) whose `file_path` resolves inside
  the scratch folder. Everything else is still denied, now with "A project chat writes only in its scratch folder,
  <path>. Run that there, or ask the person." Whether `additionalDirectories` in auto mode lets Write, Edit and Bash
  into the folder without a request is checked first and written up in CONCEPT's Feasibility Notes.
- **Only the instructions keep the checkout safe** (reuses). `roles/project-chat.md` swaps "never create a file" for
  "create, change and delete files only in your scratch folder". It says how to run tools: an agent tool that edits
  the folder it runs in, such as Codex, runs read-only over the checkout (Codex's read-only sandbox, or the tool's
  equivalent), with its output captured into a file in the scratch folder. Everything else that writes (a converter,
  `python`, `npm install`) runs with the scratch folder as its working directory. Nothing else enforces it, as for
  every role today.
- **Which files a reply made: compare the folder before and after** (new). At the start of each chat turn the hive
  lists the folder (path, size, mtime). At the turn's end it lists it again, and every file that's new or changed goes
  on the turn's last chat message as `files`. This catches files made by Write, Edit, Bash and any tool the chat runs,
  which watching tool calls would miss.
- **Serving: the mockup route's sandbox, shared** (extends). `GET /api/chats/:id/files/*path` serves through the same
  helper as `/cards/:id/mockup/*path`, moved into `routes/sandboxed.ts`. It sends the same CSP sandbox, `ACAO: *`,
  `no-store`, no `X-Frame-Options`, and `dotfiles: deny`. The guard's `MOCKUP_FILE` becomes `SANDBOXED_FILE` and
  covers both routes, so `Origin: null` may read only these two.
- **Symlinks stay inside** (reuses). The served path is `realpath`ed and must stay under the folder's realpath, as
  `mockupFile` already checks. The listing skips symlinks and dotfiles. A chat that links to `~/.ssh` gets a 404.
- **A scratch image into an idea goes through the pasted-image pipeline** (reuses). In the forms, the page fetches the
  file and uploads it with `POST /api/images`, just as a pasted image goes up. An SVG is drawn to a canvas first and
  sent as a PNG, through the page's existing downscale path, because the API takes only the four raster types. Through
  the tools, the backend reads the file into `ImageStore.add` and claims it for the card.
- **`@resvg/resvg-wasm` turns an SVG into a PNG on the backend** (new). When you ask the chat to attach an SVG to an
  idea, no browser is involved, so the backend does the conversion. resvg's WebAssembly build is one new dependency in
  `packages/backend`, pinned to an exact version as `lucide-static` is. It runs the same on macOS and Linux, needs no
  native binary or browser, and loads its `.wasm` once on first use. It can't read system fonts, so the hive hands it
  Inter's font files from `@fontsource/inter`, already a dependency of the page, as font buffers, with Inter as the
  fallback for every generic family. Text in an SVG is then drawn, in Inter where its own font isn't one of them.

## Goals

- Let a project chat answer with files, and let you see them wherever you open the hive.
- Carry a picture from a chat into an idea, so the product owner sees it.

## Non-goals

- Writing anywhere else (the checkout, a worktree, `/tmp`), and enforcing the rule by anything but the role's
  instructions.
- The hive making raster images itself, on the server.
- Previewing HTML or other non-image files inline.
- Carrying non-image files into an idea.
- Scratch folders for card sessions.
- Size limits or quotas.

## Design

### The folder

`ProjectChats` gets `scratchDir(chatId)`, which is `join(dataDir, "chats", chatId)`. `server.ts` passes `dataDir` in
`ProjectChatsDeps`. Without it, tests get a temp folder, as `images` does. `startTurn` makes the folder with
`mkdirSync(..., { recursive: true })` and passes `addDirs: [dir]`, and on a chat turn adds this to `extraInstructions`:

```
# Your scratch folder
<absolute path>: this chat's own folder. Make, change and delete files here, and only here.
```

A draft turn (Make it an idea / phases) gets no scratch folder in its instructions and no `addDirs`. It changes
nothing, as now.

### Files per reply

The new `chats/scratch.ts` has `listScratch(dir)`. It walks the folder, skipping symlinks, dotfiles and the usual
dependency folders (`node_modules`, `.venv`, `venv`, `__pycache__`, `target`), which never show anywhere, so an
`npm install` or a venv in an experiment doesn't flood the list. It returns
`ScratchFile { path, bytes, modifiedAt, image: boolean }`, sorted by path. The before and after diff runs on the full
walk, stopped at 5,000 files. The Files list shows the first 500 by path, and `more` counts the rest up to that bound
("and 4,500+ more" once the walk stopped). `image` comes from the extension
(`.svg .png .jpg .jpeg .gif .webp`). `startTurn` keeps the list from before the turn, and `onTurnEnded` (also on a
stopped or failed turn, but not on a draft or a deleted chat) diffs it against a new list. A path that's new, or whose
size or mtime changed, counts as changed. The changed paths are written onto the last `project-chat` message added in
this turn as `files: string[]`. When the turn wrote no message, a message from the hive is added, "Made or changed 2
files.", carrying the same `files` and shown the same way as under a reply. A deleted file is never in `files`, and the
Files list just loses it. A reply that changed more than 20 files shows the first 20 and "and N more". A turn cut off
by a hive restart has lost its before-list, so it attributes nothing, and its files show only under Files.

`ChatItem`'s message variant gains `files?: string[]`. It's stored in the message's row in `chat_events`, inside the
row's `data` JSON, so no migration is needed. It's written at the turn's end, and then a `projectChat.updated` goes out,
so an open page shows the files under the reply it has already rendered. A path that's since gone shows struck through
with "deleted". Whether it's gone comes from the file itself, not the capped Files list: `detail()` checks each
message's `files` against the folder and sends the gone ones as `filesGone: string[]` beside them, and every
`projectChat.files` event makes the page fetch the chat's detail again.

### Keeping Files current

`GET /api/chats/:id/files` returns `{ files: ScratchFile[], more: number }`. While a turn runs, every SDK message
(`onMessage`, which is a no-op today) schedules a new list, at most once a second. When the list differs from the last
one, `projectChat.files { chatId }` goes out, and the page fetches again. The turn's end always sends one. The event is
one of the notifier's `QUIET_EVENTS`.

### Serving

`routes/sandboxed.ts` exports `sendSandboxed(res, root, file, notFound)` with the mockup route's headers, and both
routes use it. `ProjectChats.scratchFile(chatId, path)` returns `{ root, file }` after the realpath check, or throws
404. A chat that's being deleted is already a 404 through `chatRoutes`' middleware. In `security.ts`, the opaque-origin
read rule widens from `/api/cards/:id/mockup/…` to that or `/api/chats/:id/files/…`, and both stay read-only.

On the page, `client.ts` gets `scratchHref(chatId, path, base)` next to `mockupHref`, so another backend's chat points
at its own origin. An image is an `<img src>` (an SVG in `<img>` runs no script) and opens in `ui/ImageViewer`. Any
other file is a link with `target="_blank" rel="noopener"`.

### In the chat

`ChatLog`'s message renders `files` under the text, as a row of `ScratchThumb`s for images, then links for the rest,
each with its path. The Files panel (`components/ScratchFiles.tsx`) sits in the project chat's side column, under the
chat list. It shows images as a thumbnail grid and other files as a list, each with its size, plus "No files yet." when
there are none and "and N more" when the list is cut off. On the phone, a **Files** button in the chat's band opens it
as a `Sheet`. A card's copy of the chat drops `files` from its messages: the folder belongs to the chat, and its
pictures reach the card only by going with an idea.

### Into an idea

**From the forms.** `IdeaDraftForm` and each phase's box in `PhaseListForm` get a **Chat's files** button beside the
photo/paste affordances. It opens a popover (a sheet on the phone) of the folder's images, each with a checkbox, and
Add puts the ticked ones in that box's `ImageTray`. The new `images.ts` helper `imageFromUrl(url)` fetches the file.
For an SVG it draws it on a canvas, at most `IMAGE_MAX_EDGE` on its longest side, and makes it a PNG `Blob`. Then the
tray's normal upload takes over. Fetching across backends works because the route sends `ACAO: *`. The SVG is drawn
from a blob URL of the fetched bytes, so the canvas isn't tainted.

**From the tools.** `makeIdeaShape` and each phase in `makePhasesShape` gain `images?: string[]`, paths relative to the
scratch folder, at most `IMAGES_PER_BOX`. `chatMakeIdea` / `createPhases` read each file through `scratchFile`, check
it with `ImageStore.add` (size and sniffed type), and append the markers to the idea's text with `joinImages`. The
existing claim at card creation then claims them. `refuseRepeat` compares the tool's title and text with each made
card's `ideaText` with the markers taken off both sides (`splitImages`), so a repeated `make_idea` or `make_phases`
with images still answers "that idea was already added". An SVG first goes through `images/svgToPng.ts`, which renders it
with resvg at most `IMAGE_MAX_EDGE` on its longest side and returns PNG bytes for `ImageStore.add`. resvg loads no
external files and runs no script, and draws text only in the fonts the hive hands it. When a path is missing, an SVG resvg can't render,
a file over 3.75 MiB after conversion, or a file that isn't an image, the whole call is refused before anything is
made, with the reason.

### Deleting

`ProjectChats.delete` runs `rmSync(dir, { recursive: true, force: true })` after the rows go, and `onTurnEnded` does it
again for a deleted chat, since a late tool call may have written more. `removeProject` already deletes each chat
through `chats.delete`. The files can be work that exists nowhere else, so you're told before they go. `ChatSummary`
gains `scratchFiles: number`, counted from the folder itself with `listScratch`'s walk when summaries are built, so it
holds across a restart and for a chat whose turn hasn't run since. When it's above 0, the chat list's Delete question adds "Its
4 files are deleted too." Remove project's question adds "N of its chats have files, deleted with them." At startup, `ProjectChats` removes every folder under `chats/` whose id has no row, as
`ImageStore.sweep(true)` does for images. A failed `rm` is logged and left for that sweep.

### Docs

- **CONCEPT.md:** Project chat says it has a scratch folder outside the repo, which it may change, with its files shown
  in the chat and under Files, deleted with the chat. Pasted images mention Chat's files.
- **ARCHITECTURE.md:** the Project chats row mentions the folder and `addDirs`; the runtime-data tree adds
  `chats/<chat>/`; the Roles table's `project-chat` row reads "Only its scratch folder". In Roles, the sentence that
  instructions "are recorded at a session's first turn, so a changed role file reaches only new sessions" is corrected:
  project chats get their role file, and now the scratch folder's lines, on every turn, as `chats/index.ts`'s
  `startTurn` already does. The doc and the code disagree today, and this spec settles it for the code's side.
- **docs/architecture/api.md:** adds the two routes and the guard's widened rule. **sessions.md** adds `addDirs`.
- A changelog entry, `project-chat-scratch-folder`.

## Open questions

- **Q:** Should the Files list let you delete a file, or download the whole folder? **Default:** no. You ask the chat
  to delete, and a link opens one file. This keeps the page read-only over the folder.
- **Q:** Should existing chats get the folder too? **Default:** yes. A project chat's role and the folder's lines are
  sent on every turn (`startTurn` loads the role each time, unlike what ARCHITECTURE.md's Roles says; see Docs), so an
  old chat gets them on its next message. Its history may still hold its own "I can't create files" replies, so the
  folder's lines say plainly that this is new: "You can now make files here, whatever you said earlier."
- **Q:** A turn with Codex running for minutes: is a refresh once a second while the turn runs enough for "stays
  current"? **Default:** yes. A file written between SDK messages shows at the next message or at the turn's end.

## Alternatives considered

- **Track Write/Edit tool calls for per-message files.** Rejected: files made by Bash or by an external tool would
  never show, and those are half the point.
- **Run the chat with the scratch folder as its cwd.** Rejected: reading the project would mean absolute paths
  everywhere, and Claude Code would look for the project's CLAUDE.md in the wrong place.
- **Refuse SVGs in the chat's tools and point to the form.** Rejected: the most natural request, "make that an idea
  with the drawing", would fail on its first try.
- **Convert SVGs with the installed Chrome the tester uses.** Rejected: it starts a browser for every conversion, and a
  Linux hive without Chrome would still refuse SVGs.
- **Scratch files as throwaway, with Delete's question unchanged,** or **an hour's grace for a deleted chat's
  folder.** Rejected: the question counting the files says enough, and it adds no bin.
- **Listing only two levels, with deeper folders folded.** Rejected in favour of skipping dependency folders.
- **Show a passed-on permission request to you as a question,** or **keep the blanket deny with a new message.**
  Rejected: a request inside the folder is allowed, and anything else is still denied.
- **Native `@resvg/resvg-js` for system fonts,** or **one backend converter for the form too.** Rejected: the bundled
  Inter keeps resvg-wasm free of native binaries, and the form keeps drawing in the browser.
- **Run any writing tool only from the scratch folder, on copies,** or **leave tools to the role's general
  sentence.** Rejected in favour of agent tools read-only over the checkout, with their output captured.
- **Store scratch files in `ImageStore`.** Rejected: that store holds only images, keyed by id, and the chat needs real
  paths and any file type.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead (Opus 5.5) builds the backend core first: `chats/scratch.ts`, the
  folder and `addDirs` in `chats/index.ts` and `sessions/sdkRunner.ts`, `routes/sandboxed.ts` with the chat files
  route, the guard change, the `images` field on the two tools with `svgToPng` on resvg, deletion and the sweep, the role file. It settles the
  `ScratchFile` and `ChatItem.files` shapes in `@hive/shared`.
- Then in parallel: **a Sonnet 5.5 chunk for the page** (`ScratchFiles.tsx`, the files row in `ChatLog`,
  `scratchHref`, the phone sheet, Chat's files in `IdeaDraftForm`/`PhaseListForm` with `imageFromUrl`'s SVG-to-PNG),
  and **a Sonnet 5.5 chunk for the docs** (CONCEPT, ARCHITECTURE, `api.md`, `sessions.md`, the changelog). The lead
  then integrates and runs the How-to-verify bullets.
