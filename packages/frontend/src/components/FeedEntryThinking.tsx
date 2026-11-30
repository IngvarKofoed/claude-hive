import { Markdown } from "./ui/Markdown";
import { useFeedToggle } from "./FeedEntryToggles";
import styles from "./FeedEntryThinking.module.css";

/** Thinking: a quiet aside that starts open. */
export function FeedEntryThinking({ id, text }: { id: string; text: string }) {
  const [open, flip] = useFeedToggle(`${id}:thinking`, true);
  return (
    <details className={styles.thinking} open={open}>
      <summary
        onClick={(event) => {
          event.preventDefault();
          flip();
        }}
      >
        Thinking
      </summary>
      <div className={styles.text}>
        <Markdown variant="chat">{text}</Markdown>
      </div>
    </details>
  );
}
