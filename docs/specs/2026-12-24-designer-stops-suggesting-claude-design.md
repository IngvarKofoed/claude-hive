# Designer stops suggesting Claude Design

Every Mockup today opens with the designer offering Claude Design instead, because the hive's first Mockup message
tells it to. That pushes the weaker path: Check's tester never compares against a link, the spec writer gets only a
summary, and a Claude Design mockup doesn't start from the app's own styles. This card drops that line from the first
message, so Claude Design becomes something you choose, not something you're offered. It keeps Claude Design working
when you bring it up. And after a pasted link the designer asks for screenshots or exported files instead of a path,
so that step also works from the phone.

## Outcome

**What you get:**

- The designer's first Mockup reply makes its mockup and doesn't mention Claude Design.
- When you ask for Claude Design, the designer still writes a starting prompt, and a link you paste still becomes the
  mockup, kept as `README.md` on Keep.
- After you paste a link, the designer asks for screenshots (paste them, or use the photo button on the phone),
  exported files, or a description of the screens. Then it sums up the look in the chat.
- CONCEPT.md's Mockups section says Claude Design is your choice.

**How to verify:**

- Move a card from Refine to Mockup. The designer's first reply has no line about Claude Design.
- In that chat, ask for a Claude Design prompt: you get one fenced block. Paste an https link: the card's mockup
  becomes that link, and the designer asks for screenshots, exported files or a description, with no request for a path
  only.
- Answer its question with a pasted screenshot. The designer's next reply sums up the screens, layout, controls and
  wording, and nothing from the screenshot is written into `docs/mockups/<card>/`.

**Nothing to try:**
The change is in the designer's instructions and the hive's first message to it, with no screen or control in the app
that changes.

## Key decisions

- **Remove the line, not override it** (reuses). The sentence in `Hive.designerFirstMessage`
  (`packages/backend/src/hive.ts`, the last line of the returned array) is the only thing that makes every designer
  offer Claude Design, so it's deleted. "Open with a first mockup … set_mockup" stays as it is. A project rulebook rule
  against it was considered and left out of scope in Refine: the default itself is wrong.
- **Claude Design only on the person's word** (extends). `roles/designer.md`'s Claude Design paragraph is reworded to
  start "When the person brings up Claude Design …", and says plainly not to suggest it. The steps under it (a starting
  prompt on request, `set_mockup` with a link, removing pages that aren't current any more) don't change.
- **Screenshots in the chat, not files** (reuses). After a link, the designer asks with `AskUserQuestion` for
  screenshots, exported files, or a description of the screens. Screenshots come through the existing image path: a
  question's own words take pasted images and the photo button, and `imagesFollowUp` brings them to the waiting turn.
  They stay chat images, owned by the card, and never land on main. Exported files the person has a path to are still
  copied into the folder, as today.
- **The summary stays the spec writer's source** (reuses). The designer still writes the look into the chat. The spec
  writer reads the Mockup chat (`chatTranscript(cardId, "mockup", "designer")`), which carries the screenshots' markers
  with your words, and `mockupParagraph`'s link wording doesn't change.
- **The test flips** (extends). `mockup.test.ts`'s `expect(designer.request.message).toContain("Claude Design")`
  becomes `not.toContain`, so the line can't come back unnoticed.

## Goals

- The designer starts from the app's own styles on every card, with no detour offered.
- Claude Design still works whenever the person brings it up, on the Mac and on the phone.

## Non-goals

- Removing Claude Design support, or changing how a link is kept on Keep (`README.md` via the commit at Good).
- Having Check's tester compare a Claude Design mockup.
- Saving pasted screenshots as files in the mockup folder, or landing them on main.
- A designer rule in the project rulebook instead of the code change.

## Design

Four files change, plus the changelog entry every change gets.

**`packages/backend/src/hive.ts`, `designerFirstMessage`.** The last string becomes only "Open with a first mockup:
write its HTML pages in that folder, then name the page to open with set_mockup." The sentence after it, "In your
first reply, say in one line that the person can make the mockup in Claude Design instead and paste its link here.",
goes. Nothing else in the message changes.

**`roles/designer.md`.** The paragraph that begins "The person may prefer Claude Design" is rewritten along these
lines:

- Claude Design, on claude.ai, is something the person may choose themselves. Don't suggest it: work from the app's
  own styles unless they bring it up. You can't open it, and the hive never talks to it.
- When they ask, write a starting prompt from the brief and the chats, in one fenced block they can copy. (Unchanged.)
- When they paste a link to use, call `set_mockup` with it. (Unchanged.)
- No session can open claude.ai, so close the gap a link leaves. Ask with `AskUserQuestion` for screenshots of the
  screens, which they can paste into their answer or add with the photo button on the phone, or for exported files,
  or for a description. Screenshots stay in the chat: don't write them into the folder. Copy any exported files they
  give a path to into the card's folder. Then write the short summary of the look, as today.
- Keep the folder current. (Unchanged.)

Its front matter and `description` don't change.

**`docs/CONCEPT.md`, Mockups.** The "Or you use Claude Design" bullet is reworded: Claude Design is something you
choose. The designer doesn't offer it, writes a starting prompt when you ask, and makes your pasted link the mockup.
Since no session can open it, the designer asks for screenshots, which you paste or add with the photo button, or for
exported files or a description of the screens. Then it sums up the look in the chat for the spec writer. The
Board table's Mockup row already says "a mockup you make yourself in Claude Design", so it stays.

**`packages/backend/src/mockup.test.ts`.** The one assertion flips to `not.toContain("Claude Design")`. The Claude
Design link tests (README.md on Keep) are untouched.

**`docs/changelog/2026-12-24-designer-stops-offering-claude-design.md`.** A lead saying the designer no longer offers
Claude Design and asks for screenshots after a link. Its Detail names the rejected rulebook route.

The architecture docs don't quote the removed line (`docs/architecture/card-moves.md` mentions only the Keep README),
so none change.

## Open questions

- **Q:** Should the designer's first message also tell it, positively, not to bring up Claude Design, in case a model
  does so on its own? **Default:** no. The role file's "Don't suggest it" covers every turn, and the first message
  stays about the card.

## Alternatives considered

- **A project rulebook rule for the designer.** It fixes only this project, and leaves a default that's wrong for
  every project. Left out of scope in Refine.
- **Saving pasted screenshots into `docs/mockups/<card>/`** so Keep commits them. It would put chat images on main,
  which pasted images never do. The person chose chat images in Refine.
- **Sending the card through Try it, or rewriting How to verify for no live designer.** The blind review raised it,
  since the bullets need a real designer session. The person kept Nothing to try: the change only touches the
  designer, and the bullets get tried on the next real Mockup card.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One deleted sentence, one flipped assertion and two prose rewrites with their wording
  given here. There's no design to interpret and nothing to split off.
