# Reference files with @ and autocomplete

Typing `@` in the boxes where you write to a session, or write an idea, opens a list of the repo's files and folders
that match what you type after it, as in Claude Code. A file pick replaces the @ word with the path in backticks,
`` `docs/CONCEPT.md` ``, without the @, so the session gets only the path and reads the file itself: checked on
2026-12-14, Claude Code attaches a whole file to a message that names it as `@docs/CONCEPT.md`, and nothing once the @
is gone. The list comes from the backend, which lists the files in the card's worktree, the project's checkout for a
project chat, or the project's main for an idea, and searches them on each keystroke, the way the Add project folder
field (`ProjectPathInput`, `GET /api/folders`) already works. The box side is one optional prop on the shared
`TextBox`, so Enter's meaning stays in one place.

## Outcome

**What you get:**

- In a card's reply box (Refine, Mockup, Spec), Chat about this, a project chat, Try it's feedback and every box where
  an idea's text is written, `@` opens a list of the repo's files and folders, best match first, with the matched
  letters in bold and the folder each sits in.
- Arrow keys and Enter or Tab pick, a click picks, Esc closes the list; while the list is open or still looking,
  Enter never sends.
- A file pick replaces the @ word with `` `docs/CONCEPT.md` ``; a folder pick puts `@docs/` and lists what's inside it.
- On the phone, the list opens above the dock's box over the keyboard, with finger-sized rows, and a tap picks.

**How to verify:**

- In a Refine card's reply box, type `Look at @conc`: `CONCEPT.md` is first, under `docs/`. Enter makes the box read
  ``Look at `docs/CONCEPT.md` `` and sends nothing; a second Enter sends. On the card's Sessions page, your message
  carries no attached file, and the product owner reads it with a Read call.
- In the same box, `@node_mod` and `@.hive-data` list nothing from `node_modules/` or `.hive-data/`, though both are
  in the worktree and git ignores both (a `.env` the same way, in a project whose ignores list it);
  `mail me@example.com` opens no list.
- In a project chat, type `@` alone: the repo's top folder is listed, folders first. Pick `docs/`: the box reads
  `@docs/` and the list shows `docs/`'s files. Esc closes it, and a running reply goes on until a second Esc.
- On a phone, in a card's dock, type `@spec`: the list sits above the box, over the keyboard; tapping an entry puts
  its path in the box. In the Rulebook editor and any title field, `@` opens nothing.

## Key decisions

- **The list is searched on the backend, per keystroke** (reuses). `GET /api/cards/:id/files?q=` and
  `GET /api/projects/:id/files?from=&q=` answer the best matches, as `GET /api/folders` answers the Add project field,
  and the page drops stale answers with the same ticket counter as `ProjectPathInput`. The page never holds the repo's
  whole file list, which runs to megabytes in a big repo and would cross Tailscale to the phone for every box.
- **A folder's files are what `git ls-files -z --cached --others --exclude-standard` lists** (new). Tracked files,
  plus new files git doesn't ignore, so the spec being written and the designer's mockup pages show in the lanes where
  you'd point at them, while `.env`, `node_modules/`, build output and `.hive-data/` never do. Folders are every folder
  that holds a listed file. The brief says "files git tracks"; this reads it as "files git doesn't ignore" (see Open
  questions).
- **Which files: the card's worktree, the project's checkout, or the project's main** (new). A card with a worktree
  lists its worktree. A project chat lists your checkout, which is what it reads. An idea (New idea, Make it an idea,
  Make it phases, an idea's Edit, the Ideas card's panel) lists the project's main as last fetched, with
  `git ls-tree`, since the card's worktree is cut from that base: every path you pick exists where the card starts,
  never a file only your checkout's branch or unpushed work has. One rule, in one backend method, so the page only
  says which card or project, and for a project which of the two.
- **`TextBox` gains an optional `files` prop** (extends). `files?: { source: { cardId } | { projectId; from:
  "checkout" | "base" } | null; place: "above" | "below" | "dock"; className?: string; reveal?: boolean }` turns the
  @ list on; a box without it is as it was, with no wrapper, which keeps the Rulebook editor out. A `null` source
  keeps the wrapper and lists nothing, for a box whose files aren't known yet, so the textarea isn't mounted again,
  and keeps its focus and undo history, once they are. `reveal` keeps a `"below"` list in view on every width, not
  only on the phone. With it, `TextBox` wraps the textarea in one
  element of its own, which takes the caller's layout class (`files.className`), since the wrapper, not the textarea,
  is now what sits in the caller's row or column. The list's keys run first inside `TextBox`'s own `keyDown`, so Enter
  picks and can't also send, with no second key handler to drift from the first.
- **The Keys rule gets an exception** (extends). DESIGN-PRINCIPLES' Keys says Enter presses the box's button; while
  the @ list is open, Enter and Tab pick instead, while it's still looking they do nothing, and Esc closes the list
  before anything else takes it, through the existing `data-takes-escape` convention.
- **A pick goes through the box's own `onChange`** (reuses). The pick replaces the @ word with `insertText`, so Cmd+Z
  undoes it and React's `onChange` fires as for typing; callers keep their own `value` and `onChange` as they are.
- **A file pick is written as `` `path` ``, without the @** (new). Claude Code's own `@path` would have the session
  attach the whole file to the message (checked with an SDK turn in streaming input, as the hive sends: a `file`
  attachment of all of `docs/CONCEPT.md`), which the brief keeps out. A bare or backticked path attaches nothing.
  Backticks are how the hive's docs and chats write a path, so it reads as one in the chat and to the session. The
  hive adds nothing else to the message: no contents, no list of references.
- **Where the list opens is the caller's `place`** (reuses). `"above"` for a chat's box (reply boxes, Try it's
  feedback, Chat about this on Home), `"below"` for a form's box (New idea, drafts, Edit, the Ideas card's panel), as
  wide as the box. `"dock"`, passed by a box in the phone's dock, puts it above the box spanning the dock. A `"below"`
  list on the phone, in a sheet, reuses `ProjectPathInput`'s reveal, which scrolls the list, then the box, into view
  above the keyboard. Chat about this inside a chat's history (a card page, a project chat) is `"below"` with
  `reveal`: its box sits in the log's own scroll box, where an `"above"` list was cut off by the log's top edge on a
  short chat, so the list opens under the box and the log scrolls to show it, on every width. Other `"below"` lists
  aren't revealed on a wide window: in Make it phases, whose phases scroll in their own box
  capped at half the column, the box's bottom edge cuts the list off after its first row or two, the best matches,
  and the rest, its "and N more" line and its key line show only once you scroll the phases by hand. ↑ and ↓ scroll
  only the list itself, so the highlighted row can sit out of sight.

## Goals

- Point a session at a file without typing its path from memory.
- One behaviour in every box where you write to a session or write an idea, on the Mac and the phone.

## Non-goals

- Sending a file's contents with the message, or attaching anything.
- An @ word still in the text when you send, typed and never picked or a folder you went into, goes as typed; Claude
  Code then does with it what it does (checked: a file it names is attached whole, a folder gets a short listing).
- Git-ignored files: `.env`, `node_modules/`, local databases, `.hive-data/`.
- Referencing URLs, other cards or MCP resources.
- Uploading or dragging files in from the Mac.
- `@` in one-line fields (titles, a question's own words) and in the Rulebook editor.
- Checking, when a message is sent, that a referenced path still exists.

## Design

### The @ word

A pure function, `mentionAt(value, caret)` in `components/ui/fileMention.ts`, says whether the cursor is in an @ word
and returns `{ start, end, query }`. An @ word starts with `@` at the start of the text or right after whitespace or
an opening `(`, `[`, `"`, `'` or `` ` ``, and runs to the next whitespace; the query is what lies between the `@` and
the cursor. So `me@example.com` and `a@b` open nothing. A selection that isn't empty opens nothing. The list is open
while the box has focus, the cursor is in an @ word, and the box isn't disabled; it closes on blur, on whitespace,
and on Esc. Esc closes it for that @ word only: moving to another @ word, or typing a new `@`, opens it again.

**While it looks.** Until the answer for the query as typed comes back, the list is looking: an earlier query's
entries stay in it greyed, or a "Looking…" row shows on the word's first query, and Enter and Tab neither pick nor
send. So a quick Enter after `@conc` never sends a half-typed message, nor Try it's Send back, and never picks a file
that matched an earlier query. An answer with entries shows them, and Enter picks. An answer with none, or a request
that fails, closes the list, and Enter sends again: the @ word is then plain text, such as a name.

### The search (backend)

`projects/files.ts` next to `projects/folders.ts`:

- **`ProjectFiles`** lists a source's paths and keeps each list for 10 s, with one git run in flight per source shared
  by concurrent requests, so a word typed quickly runs git once. A worktree or the checkout lists what
  `git ls-files --cached --others --exclude-standard` would, as two runs started together and merged:
  `git ls-files -z --cached --format=%(objectmode)%x09%(path)` for tracked files, and
  `git ls-files -z --others --exclude-standard` for new ones, since git refuses `--format` with `--others` or
  `--deduplicate`, and only the mode shows a submodule. The project's main runs
  `git ls-tree -r -z --format=%(objecttype)%x09%(path) <base>` in the project's repo, where the base is resolved as
  `Rulebooks` resolves it: `origin/main` as last fetched, or `main` without a remote, never fetching. Entries whose
  mode is a gitlink (160000) or whose object type is `commit` (a submodule) count as folders. A missing folder, a missing base or a failing git gives an empty list, never an error,
  as `completeFolders` does.
- **`searchFiles(paths, query, limit)`** is pure and does the matching, case-insensitively, over the files and the
  folders derived from them. The part of the query up to its last `/` narrows the search to that folder. With nothing
  after that `/` (or a bare `@`), it lists the folder's direct children, folders first, then by name. Otherwise each
  entry scores, best first: name without extension equals the rest (0), name starts with it (0.5), name contains it
  (1), path under the folder contains it (2), its letters appear in order in that path (3); ties go to the shorter
  name, then the shallower path, then the shorter path, then by path. A name match carries the matched span as `hit`,
  for the bold.
- **`Hive.filesFor(source, query)`** picks the list: for `{ cardId }`, the card's `worktreePath` while it's set, else
  its project's main (a card in Ideas, or a parked one, is an idea); for `{ projectId, from: "checkout" }`, the
  project's `path`; for `{ projectId, from: "base" }`, its main. It answers:

```ts
interface FileMatch { path: string; folder: boolean; hit: [number, number] | null } // folders end in "/"
interface FileMatches { entries: FileMatch[]; more: number; from: "worktree" | "checkout" | "base"; projectName: string }
```

`FILE_MATCH_LIMIT` is 15; `more` counts the rest. The query is only ever matched in memory, never joined to a path,
so it can't reach outside the folder. The routes sit behind the existing guard and the card and project removal
guards, so a card being deleted answers 404.

### The list (frontend)

`TextBox` with `files` wraps its `<textarea>` in a positioned element with the list (`components/ui/FileMentions.tsx`)
and asks `api.files(files.source, query)` whenever the @ word's query changes, keeping only the latest answer. The
textarea keeps the caller's `className`, as today; the wrapper gets `files.className`, so a caller whose box sits in a
flex row or grid (the dock's row, a form's field) moves the layout rules for that slot (`flex: 1`, `min-width: 0`,
`width`) onto the wrapper's class in its own module. `FileMentions.module.css` owns only the wrapper's
`position: relative` and the list's look and its placement for each `place`: `"above"` and `"below"` against the
wrapper, `"dock"` against the dock, with the wrapper left unpositioned.

- **Each row:** a file or folder sign, the name with `hit` in bold, and the folder it's in, muted and cut at its start
  so the nearest folders stay. Then "and N more — keep typing" when `more` is above 0, and on a wide window a key
  line: "↑ ↓ to move · Enter or Tab to pick · Esc to close", ending in "Files in git · this card's worktree",
  "Files in git · <project name>" for the checkout, or "Files in git · <project name>'s main", from `from`. The look
  follows `ProjectPathInput`'s list, in tokens; the list is 8 rows tall on a wide window and 5 on the phone, and
  scrolls.
- **Keys while open:** ↑ and ↓ move the highlight, which starts on the first entry and wraps; Enter (without Shift)
  or Tab picks; Esc closes. While the list is looking, Enter and Tab do nothing (see While it looks). Shift+Enter
  makes a new line, which ends the @ word. On touch (`useTouch()`) the keyboard's Return keeps making a new line, as
  `TextBox` already rules there, and a tap picks. An input method's Enter only picks its word.
- **Mouse and touch:** pressing a row picks it without taking the focus from the box; hovering moves the highlight.
  A greyed row, from an earlier query, can't be picked.
- **The pick** selects the @ word, from `start` to `end` (so text typed after the cursor inside the word goes too).
  A file replaces it with `` `<path>` `` plus a space, unless a space already follows. A folder replaces it with
  `@<folder>/` and no space, and the list stays open on that folder. The cursor lands after it.
- **Accessibility:** the textarea is a combobox (`role`, `aria-autocomplete="list"`, `aria-expanded`,
  `aria-controls`, `aria-activedescendant`), the list a `listbox` of `option`s, as `ProjectPathInput` does.
- **Esc:** the list's wrapper carries `data-takes-escape` while open, and its Esc is prevented and stopped, so it
  stops no reply (`useEscToStop`), and closes no sheet, New idea, Edit or confirm row.

### Where `files` is passed

| Box | `source` | `place` |
| --- | --- | --- |
| Card reply box (`Chat.tsx`) | `{ cardId }` | `"above"`; `"dock"` when docked |
| Chat about this (`PendingCard.tsx`), on a card page, on Home and in a project chat | the card's `{ cardId }`, or the chat's `{ projectId, from: "checkout" }`, passed down by `ChatLog`, `ForYouEntry` and `ProjectChatPane` | `"below"` with `reveal` in a chat's history (`ChatLog` passes `inHistory`); `"above"` on Home |
| Try it's feedback (`TryItFeedback.tsx`) | `{ cardId }` | `"above"`; `"dock"` when docked |
| Project chat reply box (`ProjectChatPane.tsx`) | `{ projectId, from: "checkout" }` | `"above"`; `"dock"` on the phone |
| New idea's Idea (`NewIdea.tsx`) | `{ projectId, from: "base" }` of the chosen project; a `null` source, listing nothing, until one is chosen | `"below"` |
| Make it an idea (`IdeaDraftForm.tsx`), Make it phases' each Idea (`PhaseListForm.tsx`) | the chat's `{ projectId, from: "base" }` | `"below"`, with no `reveal`: on a wide window a phase's list is cut off by the phase list's own scroll |
| An idea's Edit on the Ideas page (`IdeaItem.tsx`), the Ideas card's Idea panel (`IdeaPanel.tsx`) | `{ cardId }`, which has no worktree, so the project's main | `"below"` |

The Rulebook editor's `TextBox` gets no `files`.

## Open questions

- **Q:** Should new files git doesn't ignore, but doesn't track yet, be listed in a worktree and the checkout?
  **Default:** yes. The brief says "files git tracks"; its point was keeping out `.env`, `node_modules` and build
  output, which `--exclude-standard` still does, and the spec draft and mockup pages are untracked until the lane's
  checkpoint commit. An idea's list, from main, has only committed files anyway.
- **Q:** Should a folder be pickable as a reference in its own right, written as `` `docs/` ``? **Default:** no. A
  folder pick goes into the folder, as in the mockup; `@docs/` left as it is goes as typed, which brings a short
  listing of the folder, not file contents.
- **Q:** Chat about this also shows on Plan, Build and Check questions and on Home: should @ work there too?
  **Default:** yes. It's the same box, and its message goes to a session that can read the file.

## Alternatives considered

- **Send the whole file list to the page and search there,** as the mockup does: instant, but megabytes per box in a
  big repo, paid again over Tailscale on the phone. Rejected for the folder field's per-keystroke search.
- **A separate `MentionBox` wrapping `TextBox`:** Enter's meaning would live in two key handlers that must agree.
- **Walking the folder and parsing `.gitignore`:** git already knows which files it ignores.
- **Opening the list at the @ itself,** under the caret: a textarea can't tell where its caret is without a mirror
  element, and the designer chose box-wide.
- **Keeping `@path` in the text, as Claude Code and the mockup write it:** Claude Code attaches the whole file.
  Rejected, since only the path goes to the session.
- **Listing your checkout for an idea too:** its branch, new or unpushed files can name paths the card's worktree,
  cut from main, doesn't have.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk, in parallel.** The lead first adds `FileMatch`/`FileMatches` and the source
  type to `packages/shared` and `api.files` to the client, then builds `ui/fileMention.ts`, `ui/FileMentions.tsx`,
  the `TextBox` change, the call sites in the table and the phone layout. A subagent builds the backend:
  `projects/files.ts` (`ProjectFiles` for the worktree, checkout and main lists, `searchFiles`), `Hive.filesFor`, the
  two routes, and their tests.
- **Opus 5.5 lead, Sonnet 5.5 for the backend.** The search and routes transcribe a settled shape; the keys, Esc, the
  looking state and the dock interplay on the page are where judgment lives.

## Amendments

- 2026-12-14: How to verify's second check names `@.hive-data` beside `@node_mod`, with `.env` only where a project's ignores list it. This repo's `.gitignore` doesn't list `.env`, so the old example failed here while the behaviour, following git's ignores, was right.
- 2026-12-14: The search's git commands are the two `ls-files` runs merged, with `--format` for the mode, and `ls-tree --format` for the object type. Git refuses `--format` with `--others` or `--deduplicate`, and the plain commands couldn't tell a submodule from a file.
- 2026-12-14: On a wide window, Make it phases' @ list is cut off by the phase list's own scroll after its first row or two, and isn't scrolled into view; the spec now says so. You chose to keep it as built: the rows that show are the best matches, and Enter picks the top one.
- 2026-12-14: Chat about this in a chat's history (a card page, a project chat) is written as `"below"` with `reveal`, and stays `"above"` on Home; `files` gains `reveal` and a `null` source. This is the code fix you chose for the list cut off on a short chat, which the spec hadn't caught up with.
- 2026-12-14: New idea's box gets `files` from the start, with a `null` source listing nothing until a project is chosen. So choosing a project doesn't mount the box again and lose its focus and undo history.
