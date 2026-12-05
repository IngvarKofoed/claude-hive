# ARCHITECTURE.md's longer sections are files read on demand

Sessions, Card Moves, Questions and Permissions, Restarts and Long Waits, Spec Keeper and Review Gate,
Data Model, API and Frontend now live in `docs/architecture/`, one file each, moved word for word.
The core that every session loads keeps their headings, each with a line naming its file, so a citation
like "ARCHITECTURE.md, Card Moves" still leads there. CLAUDE.md says to read the file before touching its area.

## Detail
- **Two limits bind, both from Claude Code's `large-memory-files` warning (checked in 2.1.336):** one
  instruction file over 5% of the model's context window in chars (150k here), and all of them together
  over the larger of 120k and that. The total leaves out a file already over the per-file limit, which is
  why ARCHITECTURE.md at 162.5k warned alone: cut to just under 150k, it would have tripped the total at
  about 230k instead. Both are warnings only: the file still loaded in full. A smaller context window
  lowers both, to no less than 40k and 120k.
- **The budget now:** CLAUDE.md 2.7k, CONCEPT 64.5k, DESIGN-PRINCIPLES 14.5k and the core 44.4k, 126k of
  150k. ARCHITECTURE grew 28k over its last 8 commits and CONCEPT 8k, so the room lasts a handful of
  features; CLAUDE.md says to move another section out when it runs out.
- **A session has the moved sections only once it reads them.** `2026-11-26-root-claude-md-trimmed` dropped
  the changelog reading ritual partly because decisions are written back into ARCHITECTURE, "which every
  session loads"; that now holds for the core only.
- **Rejected: not loading ARCHITECTURE.md at all,** every section read on demand; **cutting it to about
  65k,** moving spec-level detail (exact messages, the case-by-case Card Moves rows) into the specs it
  cites, the biggest job and outgrown again within about 10 features; and **leaving the warning.**
- **No spec or changelog entry was edited:** 80 specs and 13 entries cite ARCHITECTURE sections by name, and
  the headings left in the core keep those working. Code comments that cited a moved section now name its
  file; those citing Roles and Tech Stack, still in the core, are unchanged.
- **Verified by a round trip:** the core with each part put back under its heading, its new opening line taken
  out and the three reworded cross-references undone, is byte for byte the ARCHITECTURE.md it was split from.
