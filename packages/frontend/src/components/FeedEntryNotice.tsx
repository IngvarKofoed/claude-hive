import type { FeedEntry } from "@hive/shared";
import { useFeedToggle } from "./FeedEntryToggles";
import styles from "./FeedEntryNotice.module.css";

/**
 * A notice Claude Code added to the turn itself, such as a background task finishing: a quiet line, never a prompt
 * from you or the hive. Its text as written opens on demand.
 */
export function FeedEntryNotice({ entry }: { entry: Extract<FeedEntry, { kind: "notice" }> }) {
  const [open, flip] = useFeedToggle(`${entry.id}:notice`, false);
  return (
    <details className={styles.notice} open={open}>
      <summary
        onClick={(event) => {
          event.preventDefault();
          flip();
        }}
      >
        <span className={styles.who}>Claude Code</span> · {entry.title}
        {entry.summary ? <span className={styles.summary}>: {entry.summary}</span> : null}
      </summary>
      <pre className={styles.text}>{entry.text}</pre>
    </details>
  );
}
