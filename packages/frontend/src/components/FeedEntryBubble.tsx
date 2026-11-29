import type { ReactNode } from "react";
import styles from "./FeedEntryBubble.module.css";

/** Text the way the chat shows it: plain, with `code` and **bold**. */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((part, i) =>
        part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
          <code key={i}>{part.slice(1, -1)}</code>
        ) : part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : (
          part
        ),
      )}
    </>
  );
}

interface Props {
  label: string;
  /** `you` and `hive` sit on the right, as your own messages do. */
  from?: "you" | "hive";
  streaming?: boolean;
  children: ReactNode;
}

/** A labelled bubble of the feed: a session's text, a prompt it got, or the text being written. */
export function FeedEntryBubble({ label, from, streaming = false, children }: Props) {
  return (
    <div className={styles.row} data-from={from}>
      <span className={styles.label}>{label}</span>
      <div className={styles.bubble} data-from={from} data-streaming={streaming || undefined}>
        {children}
      </div>
    </div>
  );
}
