# What you get on Home

Every Spec entry on Home shows the spec's **What you get** from its Outcome, and every Refine entry the brief's **What
done looks like**, open in a grey panel above its buttons, so you can judge it without opening the card. Until there's
anything to show, a muted line says "No spec yet", "No brief yet", or "Nothing under …".
Spec: `docs/specs/2026-12-01-what-you-get-on-home-s-refine-and-spec-e.md`.

## Detail
- **It sits beside the Mockup entry's line** (`2026-11-30-mockup-link-on-for-you`), after it and before the error line
  and the buttons, and the muted line reuses that entry's `.appLine`.
- **The server cuts the text, unlike the mockup link.** `ForYouItem.whatYouGet` is server-worded like `app`:
  `{ from: "spec", markdown }`, `{ from: "brief", bullets }` or `{ line }`, from `entryWhatYouGet` in
  `backend/src/board/forYou.ts`, filled in Refine and Spec whatever the entry's kind and null elsewhere. Rejected:
  sending the spec text and cutting it on the page, since the whole spec would travel for every Spec entry on every Home
  reload, which follows any card's `card.updated`. `Hive.forYou()` reuses the spec it already reads through
  `refreshSpec`, so there's no new read and no new event: `ForYouProvider` already reloads on `spec.updated` and
  `card.updated`.
- **`specChapters` moved to the shared package** (`packages/shared/src/specChapters.ts`, with its test), so Home and the
  card page's Spec view read the Outcome the same way: the same chapter, case and code fences. `whatYouGet()` sits beside
  it.
- **The end rule:** What you get starts after the line that is only `**What you get:**` (any case, colon inside or
  outside the bold) and runs to the next bold label, a heading, or the chapter's end. A bold label is an *unindented*
  line, outside a code fence, that is only bold text ending in a colon. So an indented all-bold continuation line of a
  hard-wrapped bullet (`  **Send & sign off**`), a bold line with no colon, and a label inside a fence never end it.
  Checked against all 67 specs on main with a `**What you get:**` line: each gives non-empty text with neither
  How to verify nor a `## ` heading in it.
- **Drawn in `Markdown`'s page look, not the chat variant.** Rejected: the chat variant, whose remark-breaks would turn
  each hard-wrapped line of a bullet into a line break. The brief's bullets are plain text, as `BriefPanel` lists them,
  in a list styled like `Markdown`'s.
- **Left alone:** `outcomeSection` in `frontend/src/components/outcome.ts` (Try it's test guide) and the committer's
  fallback message in `Hive.commitMessage`, which splits on `**What you get:**` itself. Both still read the Outcome
  their own way.
- **Verified in the browser** with the built page on port 5250, on a scratch database with a throwaway repo and eight
  cards put in place by hand as needs-you. No Claude session ran. Seen in Light and Dark: a Spec card's panel with bold,
  inline code and a hard-wrapped bullet as one item; No spec yet for a spec file not written; Nothing under What you get
  yet for a spec with no Outcome; a Refine card's panel with blanks left out and `**` kept as typed; No brief yet; and
  Mockup, Try it and Ship entries as before. The Spec view on the card page rendered the same list markup as Home's
  panel. Editing a bullet in the spec file in place changed the entry without a reload. No console errors. **Not driven
  in the browser:** `write_brief` from a live product owner turn and a question entry's panel. The backend `Hive.forYou`
  tests and the `ForYouEntry` tests cover them.
