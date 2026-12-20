# New idea keeps the project of another machine's Ideas page

New idea opened from an Ideas page now keeps that page's project when it's on another machine than the one that
served the page. Before, when the page's own backend answered first with a single project, the form swapped the
Ideas page's project for that one, and Add put the idea on the wrong machine, in the wrong project.

## Detail
- The cause: "a chosen project stays unless it's hidden; the only project is chosen when none was" was applied to
  the lists that had loaded so far. Now neither is decided until every backend has answered or failed.
- A chosen project that no backend's list holds yet (its machine is still reading, or failed to answer) stays
  chosen and is never swapped for another. Add, Add & start, the @ and / lists and Waits for wait until a backend
  holds it, so nothing is read from or added to the page's own backend meanwhile. Until then the select shows
  "Choose a project", rather than its first project.
- A chosen project that a machine that answered holds but the Projects filter now hides still goes at once, without
  waiting for the others, and Add is greyed while the select shows "Choose a project".
- A slower machine's projects arriving don't move the cursor out of a field in the form, and the form starts on the
  Project select, not Title, while the only project so far isn't chosen yet.
- With nothing chosen and a machine that failed to answer, the only project of those that answered is still chosen,
  as before.
- The form reads every backend's list once, when it opens: a machine that comes back while the form is open doesn't
  fill its group until the form is opened again.
- Verified with two-backend tests where one backend answers late or fails, and in a browser on one backend only. The
  page at `localhost` lists no other backend, so the two-machine case wasn't driven in a browser.
