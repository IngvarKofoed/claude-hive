# Review & sign off: a review that asks you nothing signs off by itself

Spec has a third lane action, **Review & sign off**, between Review and Sign off, on the card page and For you. It
runs the same blind review and stores a request on the card, `Card.signoffAfterReview`. If the review then asks you
nothing, the card signs off through `Hive.signoff`'s auto path and goes to Plan, so you don't come back just to press
Sign off. A question, a Stop or a failure ends the request. Spec: `docs/specs/2026-11-29-review-sign-off.md`.

## Detail
- **"Asked you" means a pending item opened.** `canUseTool` clears the request once `insertPending` has run, for a
  question or a permission, whichever session on the card asks. The findings message gets one extra line telling the
  spec writer the card signs off on its own, so it asks with `AskUserQuestion` rather than in prose, and lists the
  decisions it treated as settled.
- **Rejected: deciding from the findings' kinds** (sign off when the review has no `decision` findings). A decision
  you already settled counts as asking you nothing, and only the spec writer knows what you settled.
- **Rejected: a separate `/review-signoff` route.** It's a `{ signoff? }` body flag on `/review`, the way `good`
  carries `skipMockup`, so it has the same guards as Review.
- **Rejected: keeping the request in memory beside `reviews`.** It has to outlive a restart, and every other piece of
  review state is already on the card.
- **A restart that cuts off the apply turn keeps the request; a Stop or a failure ends it.** A failed apply turn's
  Retry finishes the review, but you press Sign off (the spec's open question, default taken). That Retry sends the
  findings without the sign-off line (`withoutSignoffLine`), so the spec writer isn't told the card will move by
  itself when it won't. A Retry after a restart still sends the line.
- **A restart that cuts off the review itself ends the request** once its line ("Press Review & sign off again.") is
  written. A review can't be resumed, so the kept flag could only do harm. A question in a later chat would write a
  false "Sign off is yours" note. A spec brought back to the previous review's reviewed text (`reviewedSpecHash` still
  holds it) would sign off at the next startup with nobody having pressed. Rejected: clearing it only when you write
  in the Spec chat, which leaves a hand edit of the spec file followed by a restart open.
- **During an amendment you took over,** Review & sign off records `signedOff: "auto"` and writes the amendment's own
  note, not "Signed off by itself" (the spec's open question, default taken). For you's Spec line text is unchanged.
- **During an open amendment you haven't taken over** (its own review stopped or failed, and you pressed Review &
  sign off), a question still ends the request but writes no "Sign off is yours" note: the amendment's own rule signs
  off once the review is fresh, since answering questions doesn't take an amendment over. The Review bar's "signs off
  by itself if it asks you nothing" still shows there while the review runs.
- **The Review & sign off error action** is carried only by the line for a review cut off by a restart. Like Review,
  the button is offered whether or not an error line lists it.
