import type { FeedEntry } from "@hive/shared";
import { FeedEntryAgent } from "./FeedEntryAgent";
import { FeedEntryNotice } from "./FeedEntryNotice";
import { FeedEntryPrompt } from "./FeedEntryPrompt";
import { FeedEntryText } from "./FeedEntryText";
import { FeedEntryThinking } from "./FeedEntryThinking";
import { FeedEntryTool } from "./FeedEntryTool";
import { FeedEntryCompacted, FeedEntryTurn, FeedEntryTurnEnd } from "./FeedEntryTurn";

/**
 * A run of entries. `who` labels the text bubbles (the role's name, or the agent type inside an Agent call);
 * `parentRole` labels a subagent's prompt.
 */
export function FeedEntryList({ entries, who, parentRole }: { entries: FeedEntry[]; who: string; parentRole: string }) {
  return (
    <>
      {entries.map((entry) => {
        switch (entry.kind) {
          case "turn":
            return <FeedEntryTurn key={entry.id} entry={entry} />;
          case "turn-end":
            return <FeedEntryTurnEnd key={entry.id} entry={entry} />;
          case "prompt":
            return <FeedEntryPrompt key={entry.id} entry={entry} />;
          case "text":
            return <FeedEntryText key={entry.id} text={entry.text} label={who} />;
          case "thinking":
            return <FeedEntryThinking key={entry.id} id={entry.id} text={entry.text} />;
          case "tool":
            return <FeedEntryTool key={entry.id} entry={entry} />;
          case "agent":
            return <FeedEntryAgent key={entry.id} entry={entry} parentRole={parentRole} />;
          case "compacted":
            return <FeedEntryCompacted key={entry.id} />;
          case "notice":
            return <FeedEntryNotice key={entry.id} entry={entry} />;
        }
      })}
    </>
  );
}
