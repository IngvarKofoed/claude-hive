# Add project lives in the header's Projects selector

A project is added only from **Add project…** at the end of the header's Projects selector, on every page: it opens a
small Add project dialog with the Project path field, its create-folder question and the hive's refusals. The selector
shows from the start ("Projects" with none, the project's name as a plain line with one), the Board's Project path field
is gone, and the "no projects" texts on Home, the Board, the Projects page and New idea link to the dialog. Spec:
`docs/specs/2026-12-01-add-project-from-the-header-s-projects-s.md`.

## Detail
- Revisits `2026-11-28-project-folder-completion-and-init`, where the Board's toolbar was the place to add a project,
  and `2026-11-28-project-filter`, where the selector was hidden below two projects. Folder rules, `ProjectPathInput`
  and `POST /api/projects { path, create? }` are unchanged; the backend didn't change.
- Rejected: keeping the Board's field beside the selector's row (two ways in drift apart); a path field inside the
  dropdown itself (it would fight the list's keys and its close-on-click-outside); the dialog's open state in
  `projectFilterContext` (every filtered view would re-render on each open and close); applying the board the POST
  answers with (the pages learn of the project from `project.updated`, and catch up through `useStreamOpen` if the
  stream was down).
- The open state is `components/addProjectContext.tsx`, mounted inside `NewIdeaProvider` in `main.tsx`. Rules that
  still bind:
  - One header popover at a time, except while a request runs: opening the dialog closes New idea, and any way of
    opening New idea closes the dialog, but neither closes the other while its add, start or create runs. New idea
    tells `NewIdeaProvider` through `setBusy`, from `begin()` to `settle()`, and `openAddProject` reads `isBusy()`.
  - `closeAddProject()` does nothing while Add or Create folder runs (the provider's busy flag is a ref), so a late
    answer can't land in a dialog closed and opened again. The dialog guards every call after its `await` with a
    mounted ref.
  - `leave()` closes it whatever runs: `ProjectFilter` calls it on unmount, so leaving a page closes the dialog, as
    `NewIdea` closes on unmount.
- Esc goes to the first that's open: the folder list, then the question, then the dialog (`ProjectFilter`'s wrap). The
  dialog's form carries `data-takes-escape` itself, since it handles the question's Esc.
- `useProjectFilter()` now exposes `loaded`; Home reads it to show its "No projects yet" line, and the label reads
  "Projects" once the list has loaded empty. Before the first load it still says "All projects".
- Merged with `silent-empty-home`, which dropped "Nothing is waiting for you…": with nothing waiting, Home's list now
  says nothing, except "No projects yet. Add a git repository with Add project… to start." while the hive has no
  projects (`.noProjects` in `ForYou.module.css`). Before the project list loads, and once a project exists, it's
  empty.
- `NewIdea` clears its error each time it opens, since the dialog can now close it from outside while an error shows.
- New idea's answer moves the cursor (to its button when it closes, to the held form's first button when a start
  fails) only if the cursor is in New idea or nowhere, so an answer that arrives while you type in the dialog's
  Project path leaves you there. Leaving the page still closes a busy New idea, and clears its busy flag.
- Still open, from before this change: a New idea whose page was left mid-request still calls `closeNewIdea()` when
  its answer arrives, so it can close a New idea opened on the next page.
- While the question shows, Enter in the Project path field does nothing: Create folder and Cancel are the answers.
- **Add and Cancel sit beside the field, not under it,** as Add sat on the Board. Under it, the open folder list
  covered them, and a click meant for Add landed on a folder and completed it. The row needs the dialog a little
  wider than New idea's, so it has its own token, `--add-project-width` (440px), and the placeholder isn't clipped.
- **The refusal line sits above the field.** The cursor goes back to the field after a refusal, its folder list opens
  again for the path still typed, and it covered a line below the field.
- The browser run (a scratch hive on the card's ports) covered the spec's four How-to-verify checks, the one-project
  list, the links in New idea and on the Projects page, leaving a page with the dialog open, and the dark theme. It
  didn't cover the Adding… and Creating… states, a late answer after leaving a page, or a narrow window: the tests
  cover the first two, and nothing the last.
