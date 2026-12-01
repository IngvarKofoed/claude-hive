# Add project from the header's Projects selector

Today a project can only be added from the Project path field on the Board's toolbar. The Projects selector in the
header, on every page, lists the projects but can't add one, and it's hidden until there are two. This change moves
adding a project into the selector: it always shows, and it ends with an **Add project…** row that opens a small Add
project dialog, like New idea's, holding today's Project path field, its create-folder question and its refusals. The
Board's own field goes, and the texts that sent you to the Board point at the selector instead. Only the frontend
changes: the API, the folder rules and the filter stay as they are.

## Outcome

**What you get:**

- The header's Projects selector, on every page, ends with Add project…. It opens a small dialog under the selector:
  the Project path field with folder completion, Add, the "Create it and make it a git repo?" question, and today's
  refusals.
- The selector shows from the start: with no projects it holds only Add project…, and with one project that project's
  name and Add project….
- A project you add shows at once in the selector, on the Board and on Home, even while a filter is on.
- The Board's toolbar has no Project path field. Home, the Board, the Projects page and New idea each say how to add
  a project when there are none, with an Add project… link that opens the dialog.

**How to verify:**

- On a hive with no projects, open Home: it says "No projects yet. Add a git repository with Add project… to start.",
  and the header shows **Projects ▾**, whose list holds only Add project…. Press the link and add an empty folder's
  path: the dialog closes, Home's line goes and its list is empty, the button says "All projects", the
  list shows the project's name, and it shows on the Board and in Home's left column.
- With three projects and the filter narrowed to one, open the Projects page and add a fourth: it's ticked in the
  selector, the button says "2 projects", and the Board shows its row.
- Type a path that doesn't exist and press Add: the dialog asks to create it. Esc puts the question away and keeps the
  path; Esc again closes the dialog. Create folder adds it. A folder with files that isn't a repo shows today's
  refusal inside the dialog, with the path still in the field. With a path typed, pressing New idea closes the dialog.
- The Board's toolbar holds only the heading and the layout switches. With no projects, the Add project… link in the
  Board's empty text opens the dialog.

## Key decisions

- **The dialog lives in the selector** (extends). `ProjectFilter.tsx` renders a new `components/AddProject.tsx` under
  its button, in place of the list. The selector's wrap already carries `data-takes-escape` while open, so Esc reaches
  the dialog before a chat's Stop (`escToStop.ts`) with nothing new to wire.
- **The dialog's open state is in a small provider** (reuses). `components/addProjectContext.tsx` holds `open`,
  `openAddProject()` and `closeAddProject()`, shaped like `newIdeaContext.tsx` and mounted beside `NewIdeaProvider` in
  `main.tsx`, so a link on the Board, the Projects page or in New idea can open it. Leaving a page closes it, as
  leaving a page closes New idea.
- **The pages learn of the new project from `project.updated`** (reuses). `Hive.insertProject` already sends it, and
  the Board, Home's left column, the For you list, the Projects page and the filter provider already upsert on it.
  That's how a project added from another tab shows today. The dialog ignores the board that `POST /api/projects`
  answers with.
- **Shown while a filter is on needs no change** (reuses). The filter stores the ids you hid
  (`docs/changelog/2026-11-28-project-filter.md`), so a new project is shown and ticked, and the label counts it.
- **Field, folder rules and API unchanged** (reuses). `ProjectPathInput`, `POST /api/projects { path, create? }` with
  its `{ missing }` answer, and every refusal's words stay as they are. The backend doesn't change.
- **One place to add a project** (diverges). The Board's Project path field and its create-folder row are removed.
  Until now the Board has been where projects are added
  (`docs/changelog/2026-11-28-project-folder-completion-and-init.md`). The Refine chat settled on one place, so two
  ways in can't drift apart.
- **Always shown, with its own words for none and one** (extends). Today `ProjectFilter` returns null below two
  projects. Now the button says "Projects" once the list has loaded empty. With one project the list shows its name as
  a plain line, not a checkbox, since a filter can't hide the only project.
- **Add project… links in the "no projects" texts** (new). Home gets such a text of its own, in its otherwise empty
  list, since the hive opens there. A small shared `AddProjectLink`: a button that looks like a
  link (`--color-link`, `--decoration-link`, as DESIGN-PRINCIPLES asks of borderless link buttons) and calls
  `openAddProject()`.

## Goals

- Add a project from any page, the very first one included.
- One place to add a project, in the selector where the projects are listed.

## Non-goals

- Changing how a folder is judged: repo top only, git init for empty folders, the refusals.
- Removing a project, or changing its color, from the selector. Both stay on the Projects page.
- Any change to how the filter ticks, stores or narrows the board.

## Design

### The selector

`ProjectFilter` always renders. The button's label is as today, with one addition in `projectFilterContext`'s
`label`: "Projects" when the list has loaded and is empty. Before the first load it still says "All projects".

The panel under the button depends on how many projects there are:

- **Two or more:** as today (All projects, a divider, a checkbox per project), then a divider and Add project….
- **One:** the project's name with its color dot, as a plain line that isn't a control, then a divider and Add
  project…. There's no All projects row.
- **None:** Add project… alone.

The checkboxes stay in their "Show projects" `<fieldset>`, which is only drawn when there are checkboxes. Add project…
comes after it in the panel. It's a `<button>` that reads as a row of the list: the rows' height and padding, a muted
"+" where a checkbox sits, and the words "Add project…". Pressing it closes the list and opens the dialog. The
selector's button keeps `aria-expanded` true while either the list or the dialog is open, and `aria-controls` names the
one that's open.

### The Add project dialog

`AddProject.tsx` is a form named "Add project", drawn under the selector in New idea's popover box, anchored to the
selector's left edge. It holds:

- a heading, "Add project", since it opens from a row and not from a button that names it;
- the "Project path" label and `ProjectPathInput` with today's placeholder, "~/path/to/a/repo or an empty folder",
  which takes the cursor when the dialog opens;
- Add (primary, greyed while the field is empty) and Cancel.

It does what `Board.addProject` does today:

- **Add** posts the trimmed path. Once it's added, the dialog closes and the cursor goes back to the selector's button.
- **A missing folder** (`{ missing }`) swaps the buttons for the question "<path> doesn't exist. Create it and make it
  a git repo?", with Create folder (primary, which takes the cursor) and Cancel. Create folder posts the same path with
  `create: true`. Cancel goes back to the form with the path kept and the cursor at its end.
- **A refusal** shows the hive's message as an alert line in the dialog. The path stays, and the cursor goes back to
  the field. Without a message, it says "Could not add the project."
- **Typing in the field** puts away the question and the error line, as the Board's field does today.
- **While Add or Create folder runs,** its button says Adding… or Creating…, the buttons are greyed, and the field
  can't change. Cancel, Esc and the selector's button don't close the dialog until the answer arrives, so a late
  answer can't land in a dialog that was closed and opened again (New idea's `close()` has the same rule).
- **A click outside** leaves the dialog open, as New idea does, so a typed path isn't lost. New idea's button is the
  exception (below). The list still closes on a click outside.
- **The selector's button** closes the dialog, as Cancel does.
- **One header popover at a time.** Opening the dialog closes New idea, since one way in is the link inside New idea's
  note. Opening New idea closes the dialog, and a typed path is lost, as Cancel loses it. While Add or Create folder
  runs, the dialog stays open anyway: the provider knows a request runs, and `closeAddProject()` does nothing until
  it ends.
- **Each opening starts fresh:** an empty path, with no error and no question. Leaving the page closes the dialog
  through the provider, as `NewIdea` closes on unmount.

**Esc** is taken by the first of these that's open: the folder list (`ProjectPathInput` already takes it), then the
question (back to the form, as Cancel does), then the dialog (closed, with the cursor on the selector's button). It's
handled in the selector wrap's `onKeyDown` with `stopPropagation`, as the list's Esc is today.

### The Board

The toolbar keeps its heading and switches, and the form goes. Board loses `path`, `projectError`, `missing`,
`creating`, `addProject`, the window Esc listener for the create-folder row, the row itself, and the CSS that only they
used (`.addProject`, `.label`, `.confirm`, `.confirmActions`). `applyBoard` stays for the rows' own callbacks. A new
project's row comes from `project.updated`.

### Texts that point at the selector

| Where | Today | Now |
| --- | --- | --- |
| Home, no projects | (nothing: an empty list) | No projects yet. Add a git repository with [Add project…] to start. |
| Board, no projects | No projects yet. Add a git repository by its path to start. | No projects yet. Add a git repository with [Add project…] in the header's Projects selector to start. |
| Projects page, subtitle | Every repo on the board. Add one from the Board. | Every repo on the board. Add one with [Add project…] in the header's Projects selector. |
| Projects page, no projects | No projects yet. Add one on the Board. | No projects yet. Add one with [Add project…] in the header's Projects selector. |
| New idea, no projects | There are no projects yet. Add one on the Board first. | There are no projects yet. Add one with [Add project…] in the header's Projects selector first. |

[Add project…] is `AddProjectLink`. Home's line shows in its empty list once the project list has loaded with no
projects, and the comb still plays behind it. Otherwise Home's empty list stays without words, as
`docs/specs/2026-12-01-drop-home-s-nothing-is-waiting-for-you-l.md` made it: this line is the one exception, since it
says what to do. `useProjectFilter()` gains the `loaded` its provider
already tracks, which the button's "Projects" label reads too. New idea's text wasn't in the brief, but it points at the Board's field, which is
gone, so it changes too. Settings' "No projects yet." never pointed at the Board and stays.

### Docs

`docs/CONCEPT.md` follows. Its Project paragraph says a project is added with Add project… in the header's Projects
selector, whose Project path field completes folder names. Its The Page bullet for Projects says the selector shows
from the start and ends with Add project….

## Open questions

- **Q:** With one project, should the list show its name as a plain line, or today's checkboxes with All projects?
  **Default:** the plain line, as the mockup drew it. A tick there can't change anything, since a filter can't hide
  the only project.
- **Q:** The docs call it "Projects, a filter in the header", while the brief and the new words say "Projects
  selector". Should the docs follow? **Default:** yes. The page's words and CONCEPT.md's bullet say "Projects
  selector", and the code keeps its names (`ProjectFilter`, `projectFilterContext`).
- **Q:** Should the dialog apply the board that the POST answers with, in case the event stream is down when it
  answers? **Default:** no. The pages catch up when the stream reopens (`useStreamOpen`), as they do for any other
  change.

## Alternatives considered

- **Keep the Board's field beside the selector's row.** Rejected in Refine: with one place to add, there's nothing to
  keep in step.
- **The path field inside the dropdown itself, with no dialog.** Rejected in Refine: the row opens a dialog. A text
  field inside a list of checkboxes would also fight the list's own keys and its close-on-click-outside.
- **Plain words in the "no projects" texts, with no link.** The mockup offered both. The link stays: on a new hive the
  empty texts, Home's first, are where you look for what to do.
- **Keep Home as it is, with the always-shown selector as the only hint.** Rejected after the review: the hive opens
  on Home, and nothing there said how to add the first project.
- **New idea and the dialog open at once, Esc closing the one with the cursor.** Rejected after the review: two
  popovers under one header can overlap.
- **New idea hides the dialog but keeps its path.** Rejected after the review: each opening of the dialog starts
  fresh, with no exception.
- **The dialog's open state in `projectFilterContext`.** Rejected: every filtered view reads that context's value, so
  each open and close would re-render them all. A separate provider keeps the two apart, as New idea's does.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** It's all frontend, on one thread: the provider, the dialog, the selector's panel, then
  the four texts and the Board's removal each build on the dialog. The Board's add-project tests move to the dialog
  with it. No part can be handed off before the dialog is settled, and once it is, what's left is small.

## Amendments

- 2026-12-01: Home's no-projects line now shows in an otherwise empty list, and adding the first project leaves the list empty instead of bringing back "Nothing is waiting for you…". Main's drop-home-s-nothing-is-waiting-for-you-l spec removed that line after this spec was signed off.
