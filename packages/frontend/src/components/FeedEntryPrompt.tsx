import { useLayoutEffect, useRef, useState } from "react";
import type { FeedEntry } from "@hive/shared";
import { FeedEntryBubble } from "./FeedEntryBubble";
import { useFeedToggle } from "./FeedEntryToggles";
import { Markdown } from "./ui/Markdown";
import styles from "./FeedEntryPrompt.module.css";

type Prompt = Extract<FeedEntry, { kind: "prompt" }>;

/** The cheap first test: a short prompt is never measured. A long one is clamped by height, only if it overflows. */
const isLong = (text: string) => text.split("\n").length > 5 || text.length > 360;

/**
 * A message sent to the session: "Hive" or "You". A subagent's prompt is labelled with `label`, the parent session's
 * role, since the Agent call wrote it.
 */
export function FeedEntryPrompt({ entry, label }: { entry: Prompt; label?: string }) {
  const long = isLong(entry.text);
  const [expanded, flip] = useFeedToggle(`${entry.id}:clamp`, false);
  const [fits, setFits] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  // While expanded the body can't be measured, so the last result stands.
  const measuring = long && !expanded && !fits;
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!measuring || !body) return;
    const measure = () => {
      if (body.scrollHeight <= body.clientHeight) {
        setFits(true);
        return true;
      }
      return false;
    };
    if (measure() || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (measure()) observer.disconnect();
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, [measuring, entry.text]);
  const clamped = long && !fits && !expanded;
  return (
    <FeedEntryBubble label={entry.from === "you" ? "You" : (label ?? "Hive")} from={entry.from}>
      <div ref={bodyRef} className={styles.body} data-clamped={clamped || undefined}>
        <Markdown variant="chat">{entry.text}</Markdown>
      </div>
      {long && !fits ? (
        <button type="button" className={styles.more} onClick={flip}>
          {clamped ? "Show all" : "Show less"}
        </button>
      ) : null}
    </FeedEntryBubble>
  );
}
