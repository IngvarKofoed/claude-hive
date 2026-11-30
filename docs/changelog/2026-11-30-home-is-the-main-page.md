# Home is the main page

The hive opens on Home at `/`: the page that was For you, renamed. The Board is at `/board`, and an old `/for-you` link is replaced by `/`.
Home has no heading and no count line, so its In progress column starts level with the first entry.

## Detail
- Builds on `2026-11-27-for-you` and `2026-11-28-back-to-for-you`; the card page now goes back to `/` after a lane action.
- Code names are kept: `ForYou.tsx`, `ForYouProvider`, `Hive.forYou()`, `FROM_FOR_YOU`, `--for-you-width`, `/api/for-you` and the "for-you" location-state value.
- A bookmark to `/` now opens Home and nothing redirects it.
- Home has no h1 and no hidden one; the header's current Home link and the column's h2 name it. The In progress heading's min-height is gone.
- Rejected: keeping `/for-you` live, or redirecting `/` to it; shared route constants; renaming the code.
- Verified in the built page against a scratch database, with throwaway cards put in Build, Plan and Try it by hand. Home at `/`, Board at `/board` with its layouts and Compact switch, "Claude Hive" back to `/`, and `/for-you` replaced by `/` so that Back skips it. Accept from a card opened on Home goes back to `/`, a clean Delete card lands on `/board`, Projects' empty link goes to `/board`, and Settings' `{what}` line reads correctly. The In progress heading and the first entry, or the empty line, both start at the same height.
- Not driven in the browser: lane actions that need a live session (Good, Review, Retry and the rest) and a delete that leaves something behind. `Card.test.tsx` and `DeleteCard.test.tsx` cover them.
