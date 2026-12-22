# New idea remembers its last project

New idea from the header opens on the project of the last idea added in this browser, with the cursor in Title, so
several ideas in a row to one project need no pick each time. A preset project (Ideas cell, panel, Add an idea)
still wins, and adding from one makes it the remembered project too.

## Detail
- Per browser, in `localStorage` `hive.lastIdeaProject` as `{ backend, projectId }`; nothing on the hive, nothing
  shared between the Mac and the phone.
- Written only when an add succeeds (Add & start held in Ideas counts, and so does `addAgain` finding the card);
  never on picking in the select or on Close, so an abandoned pick doesn't steer the next idea.
- A remembered project that's hidden, removed or on a hive that's down is skipped, not forgotten: it comes back once
  it's shown again. It's only taken from its own backend's list, so a same-id project on another machine is never
  used.
- With several hives, the form waits for the remembered one's answer alone, and places no cursor until then, so the
  cursor never jumps from Project to Title.
- Rejected: remembering on pick (decided in Refine); passing it in as a preset from the header, since presets apply
  before the lists load and are kept even when hidden, which would choose a hidden or down project.
- Within one page, a project picked and left in the closed form still wins over the remembered one, as before.
- The cursor follows what the form shows: a project kept from an earlier open on the same page that the filter hides
  since no longer counts as chosen, so the form opens on Choose a project with the cursor in Project, not Title.
