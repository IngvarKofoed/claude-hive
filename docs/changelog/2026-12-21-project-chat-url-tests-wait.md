# Project chat's URL tests wait for the navigation

`ProjectChat.test.tsx`'s five checks of the URL after an awaited API call (a new chat's first Send, Delete of the
open chat) now wait for it with `waitFor`. They read it at once, so under the full suite's load one of them failed on
almost every run, and Ship's tests on the squash refused every card of this repo.

## Detail
- Passed alone and failed only in the full `vitest run`: the navigation runs after the mocked `newProjectChat` or
  `deleteChat` resolves, which can land a tick after `userEvent.click` returns.
- The checks after a plain link or New chat click navigate synchronously and stay immediate.
