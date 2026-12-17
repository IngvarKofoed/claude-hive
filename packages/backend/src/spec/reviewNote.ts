// The blind review's Spec note, written when a review ends and read back by the Stats page
// (docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md, The blind review's note). The review's report
// isn't stored, only this note, so `reviewNote.test.ts` pins the lines as they're stored: a reworded builder still has
// to read the old rows.

export interface ReviewFindings {
  fixes: number;
  decisions: number;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The note a finished review leaves in Spec. With nothing found, a Review & sign off request (`signoff`) gets the
 * sign-off note after it instead of "You can sign off.".
 */
export function reviewNote({ fixes, decisions, signoff }: ReviewFindings & { signoff: boolean }): string {
  if (fixes + decisions === 0) {
    return signoff ? "The review found nothing to change." : "The review found nothing to change. You can sign off.";
  }
  return `The review found ${count(fixes, "fix", "fixes")} and ${count(decisions, "decision", "decisions")}. ` +
    "The spec writer is applying them.";
}

const NOTHING = /^The review found nothing to change\.( You can sign off\.)?$/;
const FOUND = /^The review found (\d+) (?:fix|fixes) and (\d+) (?:decision|decisions)\. The spec writer is applying them\.$/;

/** A review note's numbers; null for any other Spec note ("The review is applied.", "The review was stopped. …"). */
export function readReviewNote(text: string): ReviewFindings | null {
  if (NOTHING.test(text)) return { fixes: 0, decisions: 0 };
  const m = FOUND.exec(text);
  return m ? { fixes: Number(m[1]), decisions: Number(m[2]) } : null;
}
