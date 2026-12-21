# Project chats get a scratch folder outside the repo

A project chat now has a scratch folder of its own, `~/.claude-hive/chats/<chat>/`, which it may write.
Files a reply made or changed show under that reply and in a Files list beside the chat.
A scratch image, an SVG included, can go with an idea as one of its images.
The folder is deleted with the chat, or with its project.

## Detail
- Rejected tracking Write and Edit calls to find a reply's files: a file made by Bash or an external tool like Codex would never show. Each reply's files come from a before and after listing of the folder.
- Rejected running the chat with the folder as its cwd: reading the project would need absolute paths, and Claude Code would look for the project's CLAUDE.md in the wrong place.
- Rejected refusing SVGs in `make_idea` and `make_phases` and pointing to the form: "make that an idea with the drawing" would fail on its first try. `svgToPng` draws them.
- Rejected converting SVGs with the tester's Chrome (a browser per conversion, and a Linux hive may have none) and native resvg-js (system fonts, native binaries). resvg-wasm 2.6.2 with Inter's `.woff2` files is the converter; `.woff` files draw nothing.
- Rejected storing scratch files in ImageStore: they aren't images you pasted, and they live and die with the folder.
- The checkout is protected only by the chat's instructions. In auto mode a Write in the cwd goes through without reaching `canUseTool` (see CONCEPT.md, Feasibility Notes, 2026-12-21).
- `ProjectChats.canUseTool` allows permission requests for Write, Edit, MultiEdit and NotebookEdit inside the folder and denies everything else with "A project chat writes only in its scratch folder, <path>. Run that there, or ask the person."
- Known gap: a turn cut off by a hive restart attributes no files, since its before-list is lost. Those files show only under Files.
- Known gap: a file written between SDK messages shows at the next message or at the turn's end.
- Known gap: no size limits or quotas on the folder.
- A deleted chat's late write is removed at the turn's end. A failed `rm` is logged and left for the startup sweep of folders with no chat row.
