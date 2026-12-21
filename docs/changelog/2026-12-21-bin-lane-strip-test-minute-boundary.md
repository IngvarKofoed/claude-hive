# Bin's lane-strip test reuses one entry

`Bin.test.tsx`'s "lists the entries as the hive sent them" test checks the badge's title against the entry it rendered.
It used to build a second entry for the check, whose `goesAt` read the clock again, so the two titles could fall on
either side of a minute boundary on a busy machine and fail a landing.

## Detail
- The same test also read the project's name, which the page loads on its own, without waiting for it; under the full
  suite's load that failed a landing too. It now waits with `findByText`.
