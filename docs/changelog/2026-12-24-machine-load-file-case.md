# The page builds on macOS again

The machine load's hook file is now `components/useMachineLoad.ts`. As `machineLoad.ts` it differed from
`MachineLoad.tsx` only in case, so on macOS `./MachineLoad` resolved to the hook and the page's build failed.

## Detail
- Two files in one folder must not have names that differ only in case, extension aside: Linux builds them fine, so
  only a Mac shows the failure. No test checks this.
- `docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md` still names the file `machineLoad.ts`.
- Revisits `2026-12-23-machine-load-in-the-header`.
