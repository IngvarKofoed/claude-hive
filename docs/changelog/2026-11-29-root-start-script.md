# `npm start` at the repo root builds the page and runs the backend

`npm start` at the root builds the page, then runs `npm start -w packages/backend`: the hive without `tsx watch`,
serving that fresh build from `packages/frontend/dist` on 4317. Editing the hive's own code doesn't reload it and cut
off running turns. The page and the backend are both as they were when it started.

## Detail
- The first version ran only the backend, which served whatever `dist` held: a build two days old, so the page lacked
  everything since. Building first is what fixed it.
- Rejected: the Vite dev page on 5173 beside an unwatched backend. A card landing a page change would reload the page
  against a backend that's still the old code.
- A type error in the frontend fails `npm start`, since the page's `build` script typechecks before `vite build`.
