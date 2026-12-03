# The spec keeper weighs a code fix against the trip it costs

The keeper now judges `code-wrong` only for a problem you'd hit in normal use, one that loses data, work, money or
access, or one that breaks the Outcome. A rare path, a cosmetic difference or a test- or doc-only gap is written into
the spec as built, and a question about one recommends Keep it as built. Only `roles/spec-keeper.md` and CONCEPT
changed: no code.

## Detail
- **Why:** a review of the 64 extra rounds on the 75 cards landed 2026-11-30 to 2026-12-03 rated the keeper's own minor
  fixes lowest of any trigger (average 2.4 of 5; 9 of 14 rated 2). They closed restarts mid-request, Esc after Back to
  Spec, a browser that blocks localStorage and a few-second window while a request runs. The keeper often called the
  case rare itself and still chose `code-wrong`. Each trip cost about $8 recorded, more with cut-off turns uncounted.
- **The role file names the cost,** "about $10–15 of tokens and half an hour or more", rather than the measured $8,
  since the Tokens page undercounts turns a restart cuts off.
- **A repeat of a small problem whose first fix didn't take is a reason to stop.** Six rounds in the same review only
  existed because the previous fix was incomplete; the loop guard still sends a repeat to you, but the keeper now
  recommends Keep it as built for a small one.
- **Nothing in code enforces it:** the verdict is still the keeper's, and `fateOf` and the loop guard route as before.
  Whether it holds back enough is untested; a rulebook rule for `spec-keeper` can tune it per project.
- Related: the reviewer's side of the same review is `2026-12-03-small-bugs-in-check`.
