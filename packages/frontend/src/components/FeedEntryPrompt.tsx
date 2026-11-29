import type { FeedEntry } from "@hive/shared";
import { FeedEntryBubble, Rich } from "./FeedEntryBubble";
import { useFeedToggle } from "./FeedEntryToggles";
import styles from "./FeedEntryPrompt.module.css";

type Prompt = Extract<FeedEntry, { kind: "prompt" }>;

/** A prompt is clamped to five lines behind Show all. */
const isLong = (text: string) => text.split("\n").length > 5 || text.length > 360;

/**
 * A message sent to the session: "Hive" or "You". A subagent's prompt is labelled with `label`, the parent session's
 * role, since the Agent call wrote it.
 */
export function FeedEntryPrompt({ entry, label }: { entry: Prompt; label?: string }) {
  const long = isLong(entry.text);
  const [expanded, flip] = useFeedToggle(`${entry.id}:clamp`, false);
  const clamped = long && !expanded;
  return (
    <FeedEntryBubble label={entry.from === "you" ? "You" : (label ?? "Hive")} from={entry.from}>
      <div className={styles.body} data-clamped={clamped || undefined}>
        <Rich text={entry.text} />
      </div>
      {long ? (
        <button type="button" className={styles.more} onClick={flip}>
          {clamped ? "Show all" : "Show less"}
        </button>
      ) : null}
    </FeedEntryBubble>
  );
}
