# Draft forms keep an early edit

Make it an idea's form and Make it phases' form now fill their fields from a draft while rendering, only when the
draft's words change. Before, an effect that also ran once after mount filled them again: an edit made before React
ran that first effect was undone. On a busy Mac a test could get the field that soon, and Ship's landing of "One Stay
quiet for the Mac and the iPhone" failed on `ProjectChat.test.tsx`'s "adds the idea on Enter in the draft form's
Idea", whose cleared Idea came back as the draft's text before it typed.

## Detail
- **Reproduced without load** in `components/draftFormEarlyEdit.test.tsx`: the form is rendered outside `act()`, so
  React keeps its effects for later, and a field is cleared the moment it's in the DOM, as Testing Library's `findBy`
  can do. Both forms failed it before the change, and pass after. The page test it broke passed 3 of 3 runs alone.
- **The fill is React's "adjust state when a prop changes" pattern:** the draft's status and words are kept as
  `filledFrom`, and a render that sees new ones sets the fields. A refetch with the same words still leaves your edits
  alone, as before.
- **A person never hit it:** the gap is the moment between the form's first paint and React's next task.
