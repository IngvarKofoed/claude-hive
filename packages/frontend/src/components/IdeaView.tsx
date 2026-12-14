import { YourWords } from "./YourWords";
import styles from "./IdeaView.module.css";

/** An idea, read-only: the title as a heading and the text as paragraphs. */
export function IdeaView({ title, text }: { title: string; text: string }) {
  return (
    <div className={styles.idea}>
      <h2 className={styles.title}>{title}</h2>
      <YourWords text={text} caption={{ who: "You", lane: "ideas" }}>
        {(words) => <p className={styles.text}>{words}</p>}
      </YourWords>
    </div>
  );
}
