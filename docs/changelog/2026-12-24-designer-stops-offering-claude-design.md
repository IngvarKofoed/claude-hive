# Designer stops offering Claude Design

The designer's first Mockup reply no longer offers Claude Design: it makes its mockup from the app's own styles, and
brings up Claude Design only when the person does. After a pasted link it asks for screenshots, exported files or a
description of the screens, instead of a path only, so that step works from the phone too.

## Detail
- The offer came from one sentence in `Hive.designerFirstMessage`, now deleted; `roles/designer.md` says "Don't
  suggest it". `mockup.test.ts` asserts the first message has no "Claude Design", so the line can't come back unnoticed.
  Revisits `2026-11-28-mockup-lane-and-designer-role`.
- Rejected: a designer rule in the project rulebook. It fixes one project and leaves a default that's wrong for all.
- Pasted screenshots stay chat images, owned by the card, and never land on main or in `docs/mockups/<card>/`.
  Exported files the person gives a path to are still copied into the folder.
- Not verified: the live-designer bullets of the spec's How to verify (no Claude Design mention in a real first reply,
  the screenshot question, the summary). The card has nothing to try; they get tried on the next real Mockup card.
- Left as is: `MockupPanel`'s link hint (`packages/frontend/src/components/MockupPanel.tsx`, "Give the designer a path
  to exported screens…") still speaks of a path, since the spec changes no screen.
