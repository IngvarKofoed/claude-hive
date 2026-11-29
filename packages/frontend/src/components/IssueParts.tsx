import { LANES, type SpecIssue } from "@hive/shared";
import styles from "./IssueParts.module.css";

/** Whether the keeper's advice on an issue is a recommendation (you are asked, or have answered) or a decision. */
export function askedInList(issue: SpecIssue): boolean {
  return issue.status === "waiting" || issue.answer !== null;
}

const laneName = (lane: string) => LANES.find((l) => l.id === lane)?.name ?? lane;

/** The keeper's plain words for an issue: what the spec says, what was built, and its advice. Plain text, never Markdown. */
export function IssueParts({ issue, asked, repeatOf }: { issue: SpecIssue; asked: boolean; repeatOf?: string }) {
  const plain = issue.judgment?.plain;
  if (!plain) return null;
  return (
    <div className={styles.parts}>
      <div className={styles.part}>
        <p className={styles.label}>What the spec says</p>
        <p className={styles.text}>{plain.spec}</p>
      </div>
      <div className={styles.part}>
        <p className={styles.label}>What was built</p>
        <p className={styles.text}>{plain.built}</p>
      </div>
      <div className={styles.part}>
        <p className={styles.label}>{asked ? "The spec keeper recommends" : "The spec keeper decided"}</p>
        <p className={styles.text}>{plain.advice}</p>
      </div>
      {repeatOf ? <p className={styles.text}>This came back after it was settled once: {repeatOf}.</p> : null}
    </div>
  );
}

/** The issue as the developer or reviewer reported it, with the keeper's own notes. */
export function IssueWriteUp({ issue }: { issue: SpecIssue }) {
  const judgment = issue.judgment;
  return (
    <div className={styles.parts}>
      <p className={styles.note}>Reported in {laneName(issue.foundIn)}</p>
      <p className={styles.title}>{issue.where}</p>
      <p className={styles.text}>{issue.problem}</p>
      <p className={styles.note}>Built as: {issue.guess}</p>
      {judgment ? (
        <div className={styles.part}>
          <p className={styles.label}>The spec keeper's notes:</p>
          <p className={styles.note}>{judgment.reason}</p>
          {judgment.recommendation ? <p className={styles.note}>{judgment.recommendation}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
