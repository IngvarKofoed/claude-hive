import type { FeedEntry, FeedToolStatus, ToolResultView } from "@hive/shared";
import { useFeedToggle } from "./FeedEntryToggles";
import styles from "./FeedEntryTool.module.css";

type Tool = Extract<FeedEntry, { kind: "tool" }>;

/** A result over this many lines is collapsed behind "Show all N lines". */
const COLLAPSE_OVER = 8;

/** The status words: running, error, "N lines", done or "no result". */
export function statusText(status: FeedToolStatus, result: ToolResultView | null): string {
  if (status === "running") return "running";
  if (status === "error") return "error";
  if (status === "no-result") return "no result";
  return result && result.lines > 1 ? `${result.lines} lines` : "done";
}

export function ToolStatus({ status, children }: { status: FeedToolStatus; children: string }) {
  return (
    <span className={styles.status} data-status={status}>
      {children}
    </span>
  );
}

/** A tool's (or an Agent call's) result: long ones collapsed, and a cut one says how much of it there is. */
export function ResultPart({
  id,
  result,
  error,
  label,
}: {
  id: string;
  result: ToolResultView;
  error: boolean;
  label?: string;
}) {
  const long = result.lines > COLLAPSE_OVER;
  const [open, flip] = useFeedToggle(`${id}:result`, false);
  const collapsed = long && !open;
  const shown = result.text.split("\n").length;
  return (
    <div className={styles.part} data-kind="result" data-error={error || undefined} data-collapsed={collapsed || undefined}>
      {label ? <span className={styles.partLabel}>{label}</span> : null}
      <pre>{result.text}</pre>
      {result.cut ? (
        <p className={styles.cut}>
          Showing the first {shown} of {result.lines} lines
        </p>
      ) : null}
      {long ? (
        <button type="button" className={styles.more} onClick={flip}>
          {collapsed ? `Show all ${result.lines} lines` : "Show less"}
        </button>
      ) : null}
    </div>
  );
}

function AskPart({ ask }: { ask: NonNullable<Tool["ask"]> }) {
  return (
    <div className={styles.part} data-kind="result">
      {ask.map((q, i) => (
        <div key={i} className={styles.askQuestion}>
          {q.question}
          <div className={styles.askOptions}>
            {q.options.map((option) => (
              <span key={option} className={styles.askOption} data-picked={option === q.answer || undefined}>
                {option}
              </span>
            ))}
          </div>
          {q.answer !== null && !q.options.includes(q.answer) ? (
            <p className={styles.askAnswer}>Answer: {q.answer}</p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** A tool call: one box, its input on the head line's toggle, its result (or an Edit's lines, or a question) below. */
export function FeedEntryTool({ entry }: { entry: Tool }) {
  const [inputOpen, flipInput] = useFeedToggle(`${entry.id}:input`, false);
  const asked = entry.ask && entry.ask.length > 0 ? entry.ask : null;
  const answered = asked !== null && entry.status === "done";
  return (
    <div className={styles.tool}>
      <div className={styles.head}>
        <span className={styles.name}>{entry.name}</span>
        <span className={styles.arg} title={entry.arg}>
          {asked && !entry.arg ? asked[0]!.question : entry.arg}
        </span>
        <ToolStatus status={entry.status}>{answered ? "answered" : statusText(entry.status, entry.result)}</ToolStatus>
        <button type="button" className={styles.toggle} aria-expanded={inputOpen} onClick={flipInput}>
          {inputOpen ? "Hide input" : "Input"}
        </button>
      </div>
      {inputOpen ? (
        <div className={styles.part} data-kind="input">
          <span className={styles.partLabel}>Input</span>
          <pre>{entry.input}</pre>
        </div>
      ) : null}
      {asked ? (
        <>
          <AskPart ask={asked} />
          {/* What came back instead of an answer: your Chat about this words, or the hive's refusal. */}
          {entry.result && entry.status !== "running" && (entry.status === "error" || asked.some((q) => q.answer === null)) ? (
            <ResultPart id={entry.id} result={entry.result} error={entry.status === "error"} />
          ) : null}
        </>
      ) : entry.edit && entry.status !== "error" ? (
        <div className={styles.part}>
          <pre>
            {entry.edit.removed.map((line, i) => (
              <span key={`r${i}`} className={styles.removed}>
                {`- ${line}`}
              </span>
            ))}
            {entry.edit.added.map((line, i) => (
              <span key={`a${i}`} className={styles.added}>
                {`+ ${line}`}
              </span>
            ))}
          </pre>
        </div>
      ) : entry.result && entry.status !== "running" ? (
        <ResultPart id={entry.id} result={entry.result} error={entry.status === "error"} />
      ) : null}
    </div>
  );
}
