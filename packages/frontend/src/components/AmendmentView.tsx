import type { AmendmentInfo } from "@hive/shared";
import { YourWords } from "./YourWords";
import styles from "./AmendmentView.module.css";

/** How an amendment left Spec, in words: who signed it off, and whether a review read it. */
export function amendmentSignoff(amendment: AmendmentInfo): string | null {
  if (!amendment.signedOff) return null;
  const who = amendment.signedOff === "auto" ? "signed off on its own" : "signed off by you";
  return `${who}, ${amendment.reviewed ? "reviewed" : "review skipped"}`;
}

/**
 * Your Send back words and what the spec writer changed because of them. The heading is the caller's, when it has one.
 * `words={false}` leaves your words out, for Try it's look-back, which shows them on the left.
 */
export function AmendmentView({
  amendment,
  heading = true,
  words = true,
}: {
  amendment: AmendmentInfo;
  heading?: boolean;
  words?: boolean;
}) {
  const signoff = amendmentSignoff(amendment);
  return (
    <div className={styles.amendment}>
      {heading ? <h4 className={styles.heading}>Amendment {amendment.n}</h4> : null}
      {words ? (
        <YourWords text={amendment.words} caption={{ who: "You", lane: "tryit" }}>
          {(w) => <p className={styles.words}>{w}</p>}
        </YourWords>
      ) : null}
      {amendment.summary ? <p className={styles.words}>{amendment.summary}</p> : null}
      {signoff ? <p className={styles.muted}>{signoff}</p> : null}
    </div>
  );
}

/** A modest band above the spec while the card carries an amendment. */
export function AmendmentBand({ amendment }: { amendment: AmendmentInfo | null }) {
  if (!amendment) return null;
  return (
    <div className={styles.band} role="note">
      <AmendmentView amendment={amendment} />
    </div>
  );
}
