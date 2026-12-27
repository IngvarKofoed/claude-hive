# Attach files that aren't images

Every box that takes pasted images today takes any other file too: a PDF, a log, a CSV, a spreadsheet, a zip. A file
rides in your words as a marker line, the way an image does (`docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md`),
is stored in the hive with the card or chat that owns it, and reaches every session that gets those words: a small PDF
or text file as content it reads at once, anything else (and any big one) as a path on disk it opens with its own tools.
It shows under your words as a chip with the name and size. The image store grows into an attachment store with a
second marker kind, so ownership, cloning, deletion and the sweep are the ones images already have.

## Outcome

**What you get:**

- Paste, drop or (on the phone) pick any file into New idea, an idea's Edit, Make it an idea / Make it phases, a card's
  chat, a project chat, a question's own words, the talk box and Send back. It waits beside the image thumbnails as a
  chip until you send; a file over 30 MB is refused with a line saying so.
- The session that gets your words reads the file: a PDF up to 4 MiB that passes the hive's check (it parses, isn't
  encrypted, has at most 100 pages) or a text file up to 100 KB as content in the message, anything else as a named path under `~/.claude-hive/files/` that it opens with Read, Bash and the rest.
  Later roles that get those words (the spec writer reading the Refine chat, say) get the same.
- Sent files show under your words as a chip (icon, name, size). A PDF or text file opens in a new tab; anything else
  downloads under its own name.
- Files go when their card or chat is deleted, are cloned into a card's copy of a chat, and never land on main.

**How to verify:**

- Drop a 2-page PDF and a `.log` into a Refine reply and send: the chips show under your message, and the product owner's
  reply quotes something from inside each.
- Drop a `.zip` into a project chat and ask what's in it: the chat answers with the zip's contents, having opened it at
  the path it was given.
- Drop a 40 MB file: no chip appears, and the red line says it's over 30 MB.
- Click each chip: the PDF and the log open in a new tab, the zip downloads as its own name. Delete the card or chat, and
  `~/.claude-hive/files/` no longer holds its files.

## Key decisions

- **One store for images and files** (extends). `ImageStore` and its `images` table hold both, a file row marked by a new
  `name` column (null for an image). `claim`, `cloneInto`, owner deletion and the 24-hour sweep of pending uploads then
  cover files with no second copy of that code. The table keeps its name: a rename is a migration for no behaviour.
- **A second marker, self-describing** (extends). `[[file:<id>|<bytes>|<name>]]`, name `encodeURIComponent`-ed, beside
  `[[image:<id>]]`. The page draws a chip (name and size) straight from the stored words, with no metadata fetch per
  message; the server trusts only the id, and reads name and type from the row. Images' marker and handling don't change.
- **Files stored under their own name** (new). On disk at `<dataDir>/files/<id>/<name>`, not `<dataDir>/images/<id>`, so
  the path a session is given carries the real name and extension, and `unzip`, `pandas` or `Read` work on it as is.
- **The runner picks content or path per file** (extends). `toUserContent` turns a file marker into a `document` block (PDF
  ≤ 4 MiB that passed the upload's check), a text block with the file's contents (UTF-8 text ≤ 100 KB), or a line naming the path; every file's line
  carries the path, inlined or not. Inlined PDFs take what images leave of their 12 MiB per-message budget; one that
  doesn't fit falls back to its path instead of being left out, so a file is never lost to a cap.
- **PDFs are checked before they're inlined** (new). A PDF the API would refuse sits in a resumed session's history and
  fails every later turn, so the upload checks it once: it parses, isn't encrypted, and has at most 100 pages. One that
  fails is stored as a PDF but always given as a path.
- **Sessions read the path through auto mode, not `addDirs`** (reuses). The folder isn't added to `additionalDirectories`,
  which would make every file writable by every session. A read of an absolute path is a plain read in auto mode; see
  Open questions for the fallback.
- **Uploads stay base64 JSON** (reuses). `POST /api/files` takes `{ name, data }`, with its own `express.json` limit of
  41 MB mounted before the global 1 MB one, so the guard's every-body-is-JSON rule stands unchanged.
- **Served sandboxed, inline only for PDF and text** (new). `GET /api/files/:id` sends a PDF as `application/pdf` and text
  as `text/plain; charset=utf-8` inline, everything else as `application/octet-stream` with `Content-Disposition:
  attachment`, all with `nosniff`. Text and downloads also get `Content-Security-Policy: sandbox`, so a dropped HTML file
  can never run as the hive. A file sniffed as PDF goes without it, since Chrome doesn't load its PDF viewer in a
  sandboxed document; `nosniff` and the sniffed type keep it a PDF.
- **The phone picks through the photo button** (extends). `PhotoButton`'s input loses `accept="image/*"`, so iOS offers
  Photo Library, Take Photo and Choose Files from the same button, now "Add a photo or file". No new button.

## Goals

- Let a session read the file you mean instead of your retelling of it.
- Reuse the image path end to end, so files behave like images wherever your words go.

## Non-goals

- Any change to how images are prepared, capped, stored or shown.
- A project chat's scratch files (`make_idea`'s attachments stay images).
- Converting files (a spreadsheet to CSV, a zip unpacked) before the session sees them.
- Editing an attached file, or a file picker button on the Mac (it pastes and drops, as for images).

## Design

### The marker and shared helpers (`packages/shared/src/images.ts`)

- `FILE_MAX_BYTES = 31_457_280` (30 MiB), `FILES_PER_BOX = 10`, counted apart from `IMAGES_PER_BOX`.
- `FILE_MARKER` matches `[[file:<uuid>|<digits>|<encoded name>]]`; `fileMarker({ id, bytes, name })` writes one.
- `splitImages` also strips file markers and returns `files: { id, bytes, name }[]` beside `ids`, so a caller that only
  knew images stops showing raw markers. `joinImages(words, ids, files = [])` puts image lines first, then file lines.
- `imagesAsWords` turns a file marker into `(file: report.pdf)`, so Home's lines, notes, titles and `read_card` read well.
- `hasImages` is true for either kind (it gates `COMMAND_WITHOUT_IMAGES` and the "images alone" send).

### In an answer (`backend/src/hive.ts`)

A question's answer reaches the session as a tool result, which is text only, so `imagesLater` strips its markers and
`imagesFollowUp` sends them in a follow-up message. Both learn files: `imagesLater`'s note counts them ("with an image and
a file, in my next message"), and `imagesFollowUp` carries the file markers beside the image markers, each file once.
Without this, a file in an answer or in Chat about this's words would be stripped and never sent.

### Storing (`backend/src/images/store.ts`, `db/index.ts`)

- `images` gains `name TEXT` and `inline INTEGER` (the PDF check's result, null for anything else), added on open like the other late columns. `insertImage` and `insertOwnedImage` take an
  optional name.
- `ImageStore.addFile(name, bytes)`: 413 over `FILE_MAX_BYTES` ("report.zip is over 30 MB. Attach a smaller one."). The
  name is cut to its last path segment, stripped of control characters and leading dots, capped at 200 UTF-8 bytes (ext4 and APFS
  limit a name to 255 bytes, not characters), cut on a character boundary with the extension kept, and "file" when nothing
  is left. The type is sniffed, never taken from the page: `%PDF-` is `application/pdf`; no NUL in
  the first 64 KB and valid UTF-8 (`TextDecoder` with `fatal`) is `text/plain`; anything else `application/octet-stream`.
  A PDF of at most `PDF_INLINE_MAX` is then checked once: it parses, has no `/Encrypt` entry, and counts at most 100
  pages, read by scanning the bytes (a `%%EOF` trailer, an `/Encrypt` key, `/Type /Page` objects) with no PDF library.
  The result is stored on the row as `inline`, and the runner never inlines a PDF without it. A PDF the scan misjudges
  is still possible; the check only has to catch the common refusals.
  It writes `<dataDir>/files/<id>/<name>` and inserts a pending row.
- `claim` and `cloneInto` match both markers. A file's clone copies its folder (copy-on-write where the disk can) under the
  new id and rewrites the marker with the same size and name.
- `readFile(id)` returns `{ name, mediaType, bytes, path }` or null; `read(id)` keeps answering images only, so
  `GET /api/images/:id` never serves a file.
- `unlink` removes `images/<id>` or `files/<id>/` (recursive), whichever exists; the orphan sweep walks both folders.
  Owner deletion already returns every row's id, so card and chat deletion need no change.

### To the session (`backend/src/sessions/userContent.ts`)

`toUserContent` takes a reader that knows both kinds. Each file marker becomes, in the message's order:

- always a text line: `Attached file: report.pdf (1.2 MB), at /home/…/.claude-hive/files/<id>/report.pdf`;
- for a PDF ≤ `PDF_INLINE_MAX` (4 MiB) whose row says `inline` and that still fits the message's 12 MiB budget, a
  `document` block, base64 `application/pdf`, titled with the name;
- for `text/plain` ≤ `TEXT_INLINE_MAX` (100 KB), while the message's text from files stays ≤ 300 KB (newest first), a
  text block:
  `<file name="app.log">` … `</file>`;
- otherwise nothing more, and the line ends "too big to include, open it at that path";
- a gone file: `(a file that's no longer in the hive: report.pdf)`.

Images take the budget first, by today's unchanged loop: once an image doesn't fit, it and every earlier image are left
out. PDFs then take what's left, newest first; one that doesn't fit is skipped, given as its path, and the loop goes on.
The 300 KB text budget is filled the same way, newest first, each file over it given as its path. The 4 MiB cap keeps a resumed session's history, which carries every
inlined PDF again on each turn, well under the API's ~32 MB request limit. Large or long PDFs go through Claude Code's
own Read, which pages through them.

### Upload and serving (`backend/src/routes/files.ts`, `app.ts`)

- `POST /api/files` `{ name, data }` → `{ id, bytes, name }` (the stored name, which the page writes into the marker).
  `app.post("/api/files", express.json({ limit: "41mb" }))` sits beside the images line. No DELETE: ✕ only drops it from
  the box, and the sweep takes it after 24 hours, as for images.
- `GET /api/files/:id` with the headers in Key decisions, `Content-Disposition` carrying the name (RFC 5987 `filename*`),
  and `Cache-Control: private, max-age=31536000, immutable`. Another hive's page links to it as a plain navigation, so no
  CORS change is needed. `makeApi` gains `uploadFile(name, data)` and `fileUrl(id)`.

### In the boxes (`frontend/src/components/useImageTray.ts`, `ImageTray.tsx`, `PhotoButton.tsx`)

- `add` sends `image/*` files the way it does today, and every other file to a new `kind: "file"` tray entry with
  `name` and `bytes`. One over 30 MB is refused in the page before any upload: "big.mov is over 30 MB." Over ten files:
  "Ten files at most." A folder from a drop (`webkitGetAsEntry().isDirectory`) is refused: "Folders don't go in. Zip it
  first." An `image/*` file that `prepareImage` can't decode (a HEIC in Chrome, a TIFF, a PSD) is attached as a file
  instead of refused, and reaches the session as a path. The tray keeps the `File` so a change of backend (New idea) uploads it again, as it does for images.
- The tray exposes `files` (ready ones, `{ id, bytes, name }`) beside `ids`; `set(ids, files)` refills both. Every send
  site moves from `joinImages(text, tray.ids)` to `joinImages(text, tray.ids, tray.files)`, and every refill (Edit, Esc
  putting a message back) passes `splitImages(text).files`. `busy` covers both kinds, so Send waits with the same line,
  reworded "Wait for the attachments to finish."
- `onPaste` takes any files, still giving way to text when the clipboard also holds plain text and HTML.
- `ImageTray` draws a file as a chip after the thumbnails: a document icon, the name (cut with a `title` on a wide
  window, wrapped on the phone), the size in KB/MB, dimmed while uploading, with the same ✕. The hint reads "Paste or
  drop images or files", and the drag line "Drop to add it".
- `PhotoButton`'s input drops `accept`; the form variant says "Add a photo or file", the icon variant's label the same.

### Showing them (`frontend/src/components/YourWords.tsx`)

Below the image row, a row of chips, one per file: icon, name, size, as a link to `fileUrl(id)` with
`target="_blank" rel="noopener"`, and `download` set for anything not ending `.pdf` or a text extension the page
recognises (the server's headers decide in the end). New tokens only for the chip's fill and border, by role.

### Docs

CONCEPT's Pasted images section becomes "Pasted images and files"; ARCHITECTURE's Images row, `data-model.md` (the
`name` column, the files folder), `api.md` (the two routes) and DESIGN-PRINCIPLES' Keys bullet on images name files too.
`~/.claude-hive/files/<id>/` joins the runtime data tree.

## Open questions

- **Q:** Does auto mode let every role (the tester runs with `strictMcpConfig`, a project chat in the checkout) Read and
  `unzip` a file under `~/.claude-hive/files/` without asking? **Default:** yes; the build checks it on one card turn and
  one chat turn, and if not, each turn's `addDirs` gets the folders of every file that turn's message names. Those
  folders, one file each, then become writable to that session, which is accepted for the fallback.
- **Q:** Should a CSV or JSON over 100 KB be cut to its first 100 KB inline, rather than only given as a path?
  **Default:** no: a cut file reads as the whole file to the model; the path lets it read the rest.
- **Q:** Should a file count against a box's ten images? **Default:** no, ten of each; files are the rarer case and
  much smaller per message once over their inline caps.

## Alternatives considered

- **A separate `files` table and `FileStore`.** Clean naming, but a second copy of claim, clone, owner deletion and the
  sweep, which must stay in step forever. Rejected for one table with a `name` column.
- **Every file as a path only.** Simplest, and Claude Code's Read handles PDFs, but the brief asks for small PDFs and text
  to arrive as content; the path line is kept for all of them anyway.
- **Raw `application/octet-stream` uploads.** Saves base64's third, but bends the guard's JSON rule, which every route
  relies on; 41 MB of JSON once per file is cheap on a local backend.
- **Retry a refused turn with every file as a path.** Rejected for checking each PDF once at upload, so a refused block
  never reaches a session's history.
- **Copying files into the worktree.** Would put them in reach of `git add`, the seeder's resets and Check's set-aside,
  and project chats have no worktree. Rejected for the hive's own data folder.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead (Opus 5.5) settles the shared marker helpers in
  `shared/src/images.ts`, then builds the backend: `images/store.ts`, `db/index.ts`, `sessions/userContent.ts`,
  `routes/files.ts`, `app.ts`. Once the helpers are in, in parallel: one Sonnet 5.5 subagent builds the page side
  (`useImageTray.ts`, `ImageTray.tsx`, `YourWords.tsx`, `PhotoButton.tsx`, `api/client.ts`, their CSS and tokens), and
  one Haiku 5.5 subagent sweeps every `joinImages` / `tray.set` call site to pass files and updates the docs listed above.
- The lead keeps the auto-mode check from Open questions, a first-turn check that the Agent SDK passes a `document` block
  in a user message through to the API (if not, every PDF goes as a path), and the final integration pass.
