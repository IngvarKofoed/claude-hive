import type { FeedEntry } from "@hive/shared";
import { FeedEntryList } from "./FeedEntryList";
import { FeedEntryPrompt } from "./FeedEntryPrompt";
import { useFeedToggle } from "./FeedEntryToggles";
import { ResultPart, ToolStatus } from "./FeedEntryTool";
import { durationText, modelName } from "./sessionWords";
import tool from "./FeedEntryTool.module.css";
import styles from "./FeedEntryAgent.module.css";

type Agent = Extract<FeedEntry, { kind: "agent" }>;

/**
 * An Agent call: its type, description and stats on the head line, then the subagent's own prompt and steps nested
 * under it (hideable), and its result. `parentRole` labels the subagent's prompt, since the parent session wrote it.
 */
export function FeedEntryAgent({ entry, parentRole }: { entry: Agent; parentRole: string }) {
  const [stepsOpen, flipSteps] = useFeedToggle(`${entry.id}:steps`, true);
  const model = modelName(entry.model);
  const stats =
    `${entry.toolCalls} tool ${entry.toolCalls === 1 ? "call" : "calls"}` +
    (entry.durationMs !== null ? ` · ${durationText(entry.durationMs)}` : "");
  return (
    <div className={tool.tool}>
      <div className={tool.head}>
        <span className={tool.name}>Agent</span>
        <span className={tool.arg} title={entry.description}>
          {entry.agentType} · {entry.description}
        </span>
        <ToolStatus status={entry.status}>{stats}</ToolStatus>
        <button type="button" className={tool.toggle} aria-expanded={stepsOpen} onClick={flipSteps}>
          {stepsOpen ? "Hide steps" : "Show steps"}
        </button>
      </div>
      {stepsOpen ? (
        <div className={styles.subagent}>
          <span className={styles.label}>
            Subagent · {entry.agentType}
            {model ? ` · ${model}` : ""}
          </span>
          <FeedEntryPrompt entry={{ kind: "prompt", id: `${entry.id}:prompt`, from: "hive", text: entry.prompt }} label={parentRole} />
          <FeedEntryList entries={entry.children} who={entry.agentType} parentRole={parentRole} />
        </div>
      ) : null}
      {entry.result ? (
        <ResultPart id={entry.id} result={entry.result} error={entry.status === "error"} label="Result" />
      ) : null}
    </div>
  );
}
