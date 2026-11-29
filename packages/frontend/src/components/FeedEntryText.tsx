import { FeedEntryBubble, Rich } from "./FeedEntryBubble";

/** What the session wrote, labelled with its role (inside an Agent call, the agent type). */
export function FeedEntryText({ text, label }: { text: string; label: string }) {
  return (
    <FeedEntryBubble label={label}>
      <Rich text={text} />
    </FeedEntryBubble>
  );
}

/** The text block being written: a dashed bubble at the end of the feed, dropped when the next refetch lands. */
export function FeedEntryStreaming({ text, label }: { text: string; label: string }) {
  return (
    <FeedEntryBubble label={label} streaming>
      <Rich text={text} />
    </FeedEntryBubble>
  );
}
