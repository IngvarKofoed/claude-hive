# Any file can be attached wherever images can

Any file can now be pasted, dropped or (on the iPhone) picked into every box that takes images. A small PDF (up to 4 MiB, if it passes the hive's check) or a UTF-8 text file (up to 100 KB) reaches the session as content; any other file, or a bigger one, reaches it as a path under `~/.claude-hive/files/`, which it opens with its own tools. Files are stored with their card or chat and never land on main.

## Detail
- Checked live on 2026-12-27 (Agent SDK 0.3.332): a user message with a `document` block reaches the API through
  the SDK, and the model quoted both pages of a 2-page PDF; a card turn (cwd the worktree) and a project chat turn (cwd
  the checkout), both in auto mode, ran Read and `unzip -l` on files outside their folder with no `canUseTool` call.
  So the files folder is not added to `addDirs`, and the spec's fallback isn't built.
- The PDF check is a byte scan, no library: `%%EOF` in the last 2 KB, no `/Encrypt`, and 1 to 100 `/Type /Page`
  objects, or the largest `/Count` when page objects sit in compressed object streams. A PDF it can't count goes as a
  path, never inline.
- The path line ends "too big to include, open it at that path" only for a PDF or text file over its cap or budget;
  a zip, a binary or a PDF that failed the check gets ", open it at that path".
- A file served for a new tab keeps the hive's `frame-ancestors 'none'`: text and downloads get
  `sandbox; frame-ancestors 'none'`, a PDF only the global header.
- `ImageStoreOptions.filesDir` defaults to `files/` next to `dir`, so test stores and the hive's and chats' own stores
  need no wiring.
- Not walked in a browser by the developer: the chips, the drop refusals and open/download were covered by component
  tests and route tests only.
