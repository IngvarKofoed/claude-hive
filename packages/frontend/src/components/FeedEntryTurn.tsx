import type { FeedEntry } from "@hive/shared";
import { durationText, startedText } from "./sessionWords";
import styles from "./FeedEntryTurn.module.css";

/** `Turn <n> · <time>`, and which role's instructions a turn that rode in this session carried. */
export function FeedEntryTurn({ entry }: { entry: Extract<FeedEntry, { kind: "turn" }> }) {
  const at = startedText(entry.at);
  return (
    <div className={styles.turn}>
      <span>{at ? `Turn ${entry.n} · ${at}` : `Turn ${entry.n}`}</span>
      {entry.label ? <span className={styles.tag}>{entry.label}</span> : null}
    </div>
  );
}

/** The words of a turn's end: `Turn 2 ended after 22 s · report: done`. */
export function turnEndText(entry: Extract<FeedEntry, { kind: "turn-end" }>): string {
  return (
    `Turn ${entry.n} ended` +
    (entry.durationMs !== null ? ` after ${durationText(entry.durationMs)}` : "") +
    (entry.outcome !== null ? ` · ${entry.outcome}` : "")
  );
}

export function FeedEntryTurnEnd({ entry }: { entry: Extract<FeedEntry, { kind: "turn-end" }> }) {
  const bad = entry.outcome !== null && /^(failed|no report)/.test(entry.outcome);
  return (
    <p className={styles.end} data-tone={bad ? "error" : undefined}>
      {turnEndText(entry)}
    </p>
  );
}

export function FeedEntryCompacted() {
  return <p className={styles.end}>Context compacted</p>;
}
