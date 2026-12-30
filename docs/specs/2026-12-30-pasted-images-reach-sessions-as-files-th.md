# Pasted images reach sessions as files they can use

A pasted image reaches a session today only as a picture. When the image is meant for the repo (a sprite sheet, an
app icon), the session has no file to copy, so it digs through Claude Code's temporary `/tmp` copy or asks the person
to copy the file in by hand. That stalled growion's "App icon and splash" and "Wheat". This card gives every image in
a message a path line, as attached files already have, pointing at the hive's own stored copy under its right
extension. When the page shrank the image before upload, the hive keeps the unshrunk original too, and the path points
at that. The talk and build roles learn to treat an image meant as an asset as a file: the spec says where it goes in
the repo and which path it comes from, the planner makes copying it a step, the developer copies it in, and the
designer puts it in the mockup.

## Outcome

**What you get:**

- Every pasted image reaches a session with a line `Attached image: <name> (<size>), at <path>`. The path ends in
  `.png`, `.jpg`, `.gif` or `.webp`, and the file stays as long as the card or chat it belongs to.
- An image the page shrank before upload (over 2000 px or 3.75 MiB) keeps its unshrunk original, up to 30 MB. The
  path line points at the original. The session still sees the shrunk picture. A card's originals are deleted once it
  lands on main, since the asset is in the repo by then.
- An image the page shrank without keeping the original (over 30 MB, or a HEIC or TIFF that it redrew) says so in its
  path line, so no session copies a shrunk copy into the repo as if it were the pasted file.
- A card whose idea carries an asset, such as a sprite sheet, goes from Spec through Build with the file copied into
  the repo where the spec says, and nobody is asked to copy it.

**How to verify:**

- Paste a 4000 × 4000 PNG into a project chat and ask where the file is and how big it is. The chat names a path
  ending in `.png` under the hive's data folder's `images/` (`~/.claude-hive/images/` in a normal install), and reports 4000 × 4000, not 2000 × 2000.
- Paste a small screenshot into a project chat and ask for its path. It names a `.png` path, and the file at that path
  is the same picture.
- By hand, not in a tester's turn, since it takes a card through every lane: start an idea that says "use this as the
  app icon" with an image pasted in. The spec names where the icon goes in the repo and the hive path it's copied from.
  After Build, the icon is in the repo at that place, and no session asked the person to copy anything.
- Paste a PNG just over 30 MB (such as a 3000 × 3000 image of noise, about 35 MB; a much bigger file can crash a
  headless browser) into a project chat and ask whether the file is the
  image as pasted. The chat says it's a shrunk copy and the original wasn't kept.

## Key decisions

- **Images get their extension on disk** (extends). An image's file moves from `<dataDir>/images/<id>` to
  `<dataDir>/images/<id>.<ext>`, the extension read from its stored `media_type`. Existing files are renamed once, at
  the startup sweep. A path with the right extension is what tools and the developer need, and a second copy just to
  carry an extension would double every image on disk.
- **The original is a second file of the same image** (new). `<dataDir>/images/<id>.original.<ext>`, recorded in two
  new nullable columns on `images`: `original_type` and `original_bytes`. It belongs to the same row, so claiming,
  cloning, deleting and the sweep carry it with the picture, with no new owner logic.
- **Originals go when the card lands** (new). Ship's cleanup step deletes the original of every image the card owns.
  The asset is in the repo by then, so only cards in progress carry originals, and a Done card's images cost what they
  did before.
- **A shrunk image with no original says so** (new). A third column, `shrunk`, is set when the page redrew the image
  and kept no original, and when Ship deletes an original. The path line then says the file is a shrunk copy, and the
  roles ask the person to attach the image as a file instead.
- **One upload carries both** (extends). `POST /api/images` takes an optional `original` beside `data`, both base64,
  so the picture and its original are stored together or not at all. The route's own JSON limit grows from 6 MB to
  48 MB.
- **The page decides when an original is worth keeping** (extends). `prepareImage` already knows when it redrew the
  image. It sends the source bytes as `original` only then, and only for a PNG, JPEG, GIF or WebP source of at most
  30 MB. Otherwise, when it redrew the image, it sends `shrunk: true`. The server checks the original's type from its
  bytes, as it does the picture's. The server still never resizes.
- **The path line comes from `toUserContent`** (reuses). It's built beside each image block, in the shape attached
  files already use. It's added to every image whose file is there, including one left out of the message's 20-image
  or 12 MiB budget, since a line costs nothing against either.
- **Roles judge "asset" from your words** (new). There's no toggle in the tray. The product owner, designer, spec
  writer and spec amender read whether an image is meant for the repo, and ask with `AskUserQuestion` when it isn't
  clear. The spec writer's rule "never point at one" now covers only images that are only looked at.
- **The spec names the hive path** (diverges). Until now the spec carried no trace of an image. An asset's entry now
  names its place in the repo and the absolute hive path it's copied from. That's how the planner and developer, who
  never see the Refine chat, find the file. The path stays good while the card exists, and the card outlives its
  landing.

## Goals

- No card waits on the person to copy a pasted asset into the repo.
- The file a session copies is the image as the person pasted it, not the page's shrunk copy, up to 30 MB.
- What Claude sees, and the image budgets, stay as they are.

## Non-goals

- Resizing or converting images on the server.
- A per-image "asset" toggle in the paste tray, or any other change on screen.
- Images landing on main by any route other than the card's own change.
- Changing how attached non-image files work.
- Keeping an original the browser can't send as one of the four types: an iPhone HEIC stays the JPEG the page draws
  from it. See Open questions.
- An original for scratch images the project chat attaches through `make_idea`/`make_phases`. Those are read on the
  server from the chat's folder, which already holds the original.
- Serving the original to the page. Thumbnails and the full-size viewer keep showing the picture.

## Design

### Storing

`ImageStore` (`packages/backend/src/images/store.ts`):

- `path(id)` becomes `images/<id>.<ext>`, from the row's `mediaType` (`png`, `jpg`, `gif`, `webp`). A new
  `originalPath(id)` gives `images/<id>.original.<ext>` from `original_type`.
- `add(bytes, original?)` stores the picture as today. When `original` is given, it must sniff as one of the four
  types (`sniffImage`, else 415 "The original isn't a PNG, JPEG, GIF or WebP image.") and be at most `FILE_MAX_BYTES`
  (else 413). It's written beside the picture, and both go in one `insertImage` with `original_type` and
  `original_bytes` set. With `shrunk` and no original, it stores `shrunk = 1`.
- `read(id)` is unchanged in what it returns, so `GET /api/images/:id` and the runner's picture stay the same.
- A new `readPath(id)` answers what the path line needs: `{ path, mediaType, bytes, original: boolean, shrunk: boolean }`.
  The path and size are the original's when there is one, and the picture's otherwise. If the row has an original but
  its file is missing while the picture is there, it falls back to the picture's path and size, with `shrunk` true. It
  answers null when the row is gone, is a file, or the picture's file is missing. It also answers null for an image
  still under its legacy extensionless name, after a failed rename: that image gets no path line, and its picture is
  still sent.
- `cloneInto` copies both files under the new id (`COPYFILE_FICLONE`), and `insertOwnedImage` carries the three
  columns. If the picture copies but the original's copy fails, the clone is kept and inserted with the original
  columns null and `shrunk = 1`, and the failure is logged.
- A new `dropOriginals(owner)` deletes the original file of every image the owner has, and sets their original columns
  to null and `shrunk = 1`. Ship calls it for the card in its cleanup step, beside removing the worktree and branches.
  A failed unlink is logged, and the startup sweep's orphan pass takes the file, since no row names it any more.
- `unlink(ids)` removes `images/<id>*`: the legacy extensionless name, the picture and the original.
- `sweep(true)` at startup first renames each legacy `images/<id>` to `images/<id>.<ext>`, once. Its orphan pass reads
  the id from a name with or without `.ext` or `.original.ext`. `read` falls back to the legacy name, so an image whose
  rename failed still reads; the next startup tries the rename again.

`db/index.ts` adds `original_type TEXT`, `original_bytes INTEGER` and `shrunk INTEGER` to `ADDED_COLUMNS`. `ImageRow`
gains `original: { mediaType, bytes } | null` and `shrunk: boolean`.

### Upload

`routes/images.ts` takes `{ data, original?, shrunk? }`. `data` and `original` are checked as base64 the same way, and
`original` is optional. `shrunk` is a boolean, ignored when `original` is given.
`app.ts` mounts the route's parser at `48mb`: 30 MiB in base64 is 40 MiB, plus the 3.75 MiB picture's 5 MiB.

On the page, `prepareImage` (`components/images.ts`) answers `{ data, original?, shrunk? }`. `original` is the source
file's base64, set only on the redraw path, when `file.type` is one of `KEPT_TYPES` and `file.size <= FILE_MAX_BYTES`.
On the redraw path without an original, `shrunk` is true. A kept-as-is image has neither: its picture is the original.
`useImageTray`'s upload and `uploadImageFile` pass them to `api.uploadImage(data, original, shrunk)`. Nothing in the tray changes, and Send still waits for the one upload.

### To the session

`toUserContent` (`sessions/userContent.ts`) gets the new reader through `AttachmentReader`, as
`{ image, file, imagePath }`. For each image marker, in the text's order:

- The file is there: the line `Attached image: <id>.<ext> (<size>), at <path>`. When the path is the original, it's
  `Attached image: <id>.original.<ext> (<size>, the original; you see it shrunk), at <path>`. When `shrunk` is set, it's
  `Attached image: <id>.<ext> (<size>, shrunk from the pasted image; the original wasn't kept), at <path>`. The picture
  block follows the line when the image is kept, and `(an earlier image, left out)` replaces only the picture.
- The image is gone: `(an image that's no longer in the hive)`, as today, with no path line.

The picture budgets and `MESSAGE_IMAGES_MAX` don't change. A message with images is already a block list, so the lines
join its text blocks. `imagesLater` and `imagesFollowUp` need nothing: the follow-up's markers go through the same
function. The trust probe and the usage read still pass no reader.

A unit test of `toUserContent` covers the left-out case, which a box's 10-image limit keeps out of reach by hand: a
text with 21 markers, where the first gets its path line and `(an earlier image, left out)`.

### The roles

Short additions in plain words, each in the role's own file under `roles/`:

- **product-owner:** an image the person means for the repo is an asset. Say so in the brief's What done looks like,
  naming what it's for. Ask with `AskUserQuestion` when it isn't clear whether an image is to look at or to use.
- **designer:** an asset goes into the mockup as a file. Copy it from its `Attached image` path into the card's folder
  and use it there. Screenshots still stay in the chat.
- **spec-writer:** replaces "never point at one" with this. An image that's only looked at goes into the spec in
  words, without its path. An asset gets an entry in the Design that names where it goes in the repo, under which name,
  and the hive path from its `Attached image` line that it's copied from, so the planner and developer can copy it.
  Ask when unsure. Never ask the person to copy a file in. When an asset's line says it's a shrunk copy, ask the person
  with `AskUserQuestion` to attach the image as a file instead, and use that file's path.
- **spec-amender:** the same rule, for images in Try it feedback.
- **planner:** copying each asset the spec names is a step of its own, with the hive path and the place in the repo.
- **developer:** copy an asset in from the hive path the spec, plan or feedback names, with `cp`. Never ask the person
  to copy it. If the path is gone, report `blocked`, naming the file. When an asset's line says it's a shrunk copy, ask
  with `AskUserQuestion` for the image as an attached file before copying it in.

### Docs

The same change updates `docs/CONCEPT.md` (Pasted images and files: an image's path line, and the original),
`docs/architecture/sessions.md` (Pasted images), `data-model.md` (the Image row's file names and three columns),
`git.md` (Ship's cleanup deletes the card's originals),
`api.md` (`POST /api/images`' `original` and its 48 MB limit, and the JSON-body rule's line), and a changelog entry,
`docs/changelog/2026-12-30-pasted-image-paths-and-originals.md`.

## Open questions

- **Q:** Should an iPhone HEIC keep its original `.heic` too, beside the JPEG the page draws? **Default:** no. It isn't
  one of the four types the hive takes, and a Linux hive can't convert it. The drawn JPEG, kept at its full size when
  that fits 3.75 MiB, is the file the path names.
- **Q:** Should the path line also carry the pasted file's own name, for example `wheat-sprites.png`, to suggest a name
  in the repo? **Default:** no. Images carry no name today, and a screenshot's name is just "image.png". The spec names
  the asset's file in the repo.
- **Q:** Should the path line give the image's pixel size? **Default:** no. A session can read it from the file, and the
  server would have to parse headers it doesn't parse today.

## Alternatives considered

- **Store each image as an attached file** (`files/<id>/<name>`). That reuses the file path line, but it would split
  one pasted thing into two rows and two markers, and change every place that renders `[[image:]]`. Rejected.
- **A symlink with the extension beside the extensionless file.** It avoids the rename, but leaves two names for one
  file and a link for `unlink` and the sweep to track. The one-time rename is simpler.
- **Copy assets into the worktree when the card enters Refine.** That puts files in the repo before anyone has decided
  they belong there, and the out-of-scope line forbids images landing by any other route. Rejected.
- **A second upload request for the original.** That's two requests whose failures have to be matched up. One body is
  atomic.
- **A tighter cap on originals, such as 10 MB.** Raised by the review to bound upload time and disk. Rejected for
  deleting originals once the card lands, which keeps the brief's 30 MB.
- **Keeping the hive path out of the spec.** The review suggested handing the planner and developer the card's
  `Attached image` lines, naming only the file name, or swapping the path for the repo path before landing. The person
  kept the absolute path in the spec.
- **A line in the tray when an image is too big to keep as pasted.** Rejected: the path line says so, and the screen
  stays as it is.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead builds the backend core: `images/store.ts` (extensions, rename,
  original, `shrunk`, `readPath`, `dropOriginals` and Ship's call to it), the `images` columns in `db/index.ts`, `routes/images.ts` and `app.ts`'s limit, and the path
  line in `sessions/userContent.ts`, with their tests. Two chunks run in parallel once the upload body `{ data,
  original?, shrunk? }` is fixed, which the spec already does. One does the page side: `components/images.ts`,
  `useImageTray.ts`, `api/client.ts` and their tests. The other does the role files under `roles/` and the docs and
  changelog listed in Design.
- **Opus 5.5 lead, Sonnet 5.5 for both chunks.** The store migration and the budgets are where a mistake loses
  images. The page change and the role and doc wording follow settled decisions.

## Amendments

- 2026-12-30: How to verify's first bullet names the hive's data folder, with `~/.claude-hive` as the normal install. A test hive keeps its data elsewhere, such as a worktree's `.hive-data`.
- 2026-12-30: How to verify's third bullet is marked as a check by hand. It needs a card to go through Refine, Spec and Build, which a tester's turn can't do.
- 2026-12-30: How to verify's fourth bullet asks for a PNG just over 30 MB. The 190 MB file the tester tried crashed its headless browser, and the app wasn't at fault.
