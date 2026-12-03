import type { Bug, BulletResult, CardWaiting, CheckRound, CheckRun, ReportedIssue, TesterRound } from "@hive/shared";
import { Badge, type BadgeTone } from "./ui/Badge";
import { Chip } from "./ui/Chip";
import { Markdown } from "./ui/Markdown";
import { limitWaitLine } from "./waitWords";
import styles from "./CheckView.module.css";

interface Props {
  check: CheckRound | null;
  /** The number to show; the round's own when not given. */
  round?: number;
  /** The spec issues the reviewer reported in this round; the tester's are in `check.tester.issues`. */
  issues?: ReportedIssue[];
  /** False when a surrounding heading already names the round. */
  heading?: boolean;
  /**
   * The round under way: its reviewer part is shown, and the tester's part says Checking. Given, it replaces `check`'s
   * own reviewer part and tester part.
   */
  run?: CheckRun | null;
  /**
   * Whether the card is ▶ working on the round under way's tester (its run, its turn, or its wait for a setup), and
   * what it waits for: the card's own `state` and `waiting`. Working unless told otherwise.
   */
  runState?: RunState;
  /** Try it: the bullets' results are in the test guide above, so only the counts are shown. */
  bulletsInGuide?: boolean;
}

/** The card's state while its round's tester part is under way. */
export interface RunState {
  working: boolean;
  waiting: CardWaiting;
}

const RESULT: Record<BulletResult["result"], { label: string; tone: BadgeTone }> = {
  pass: { label: "Pass", tone: "done" },
  fail: { label: "Fail", tone: "stopped" },
  "cant-verify": { label: "Can't verify", tone: "neutral" },
};

/** "4 passed · 1 can't verify": parts with none left out. */
export function bulletCounts(bullets: BulletResult[]): string {
  const count = (result: BulletResult["result"]) => bullets.filter((b) => b.result === result).length;
  const parts = [
    [count("pass"), "passed"],
    [count("fail"), "failed"],
    [count("cant-verify"), "can't verify"],
  ] as const;
  return parts
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`)
    .join(" · ");
}

/** The spec issues one role reported in the round; nothing when it reported none. */
function IssueList({ issues }: { issues: ReportedIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <>
      <h5 className={styles.subheading}>Spec issues reported</h5>
      <ul className={styles.list}>
        {issues.map((issue, index) => (
          <li key={index} className={styles.item}>
            <strong>{issue.where}</strong>
            <p>{issue.problem}</p>
            <p className={styles.detail}>Built as: {issue.guess}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

export function BugList({ bugs }: { bugs: Bug[] }) {
  return (
    <ul className={styles.list}>
      {bugs.map((bug, index) => (
        <li key={index} className={styles.item}>
          <Chip mono>{bug.where}</Chip>
          <p>{bug.problem}</p>
        </li>
      ))}
    </ul>
  );
}

function ReviewerPart({ summary, bugs, smallBugs, issues }: {
  summary: string; bugs: Bug[]; smallBugs: Bug[]; issues: ReportedIssue[];
}) {
  return (
    <>
      <Markdown>{summary}</Markdown>
      {bugs.length === 0 ? <p className={styles.detail}>No bugs.</p> : <BugList bugs={bugs} />}
      {smallBugs.length > 0 ? (
        <>
          <h5 className={styles.subheading}>Small bugs</h5>
          <p className={styles.detail}>
            They don't fail the round. They go to the developer if the card goes back to Build, and Send back can ask
            for them.
          </p>
          <BugList bugs={smallBugs} />
        </>
      ) : null}
      <IssueList issues={issues} />
    </>
  );
}

/** The app's processes that didn't come up for the tester, each a bug, with its reason and last output lines. */
function AppFailures({ app }: { app: TesterRound["app"] }) {
  return (
    <>
      {app.map((entry, index) => (
        <div key={index} className={styles.item}>
          <strong>{entry.what}</strong>
          <p className={styles.detail}>{entry.reason}</p>
          {entry.output.length > 0 ? <pre className={styles.output}>{entry.output.join("\n")}</pre> : null}
        </div>
      ))}
    </>
  );
}

/** The bullets as numbered for the tester, under a label. */
function BulletList({ label, bullets }: { label: string; bullets: string[] }) {
  return (
    <>
      <h6 className={styles.label}>{label}</h6>
      <ol className={styles.bullets}>
        {bullets.map((text, index) => (
          <li key={index}>
            <Markdown>{text}</Markdown>
          </li>
        ))}
      </ol>
    </>
  );
}

/**
 * The round under way's Tester part (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, The page): "Checking" only
 * while the card is ▶ working on the tester, saying when it waits for Claude's API; with nothing running, a tester that
 * began but didn't finish, or one that never began.
 */
function Checking({ run, state }: { run: CheckRun; state: RunState }) {
  const waitLine = limitWaitLine(state.waiting ?? undefined)
    ?? (state.waiting?.kind === "api" ? "Waiting to try Claude's API again" : null);
  if (state.working || state.waiting) {
    return (
      <>
        <h5 className={styles.subheading}>Checking</h5>
        {waitLine ? <p className={styles.detail}>{waitLine}</p> : null}
        {run.bullets === null ? (
          <p className={styles.detail}>The tester hasn&apos;t started yet.</p>
        ) : (
          <>
            {/* The app runs only while the tester does: no link while it waits. */}
            {run.url && !waitLine ? (
              <p>
                <a href={run.url} target="_blank" rel="noreferrer">
                  {run.url}
                </a>
              </p>
            ) : null}
            <BulletList label="To check" bullets={run.bullets} />
          </>
        )}
      </>
    );
  }
  if (run.bullets === null) {
    return (
      <>
        <h5 className={styles.subheading}>Not started</h5>
        <p className={styles.detail}>
          The tester hasn&apos;t started yet. Check&apos;s chat says why, and Retry starts it.
        </p>
      </>
    );
  }
  return (
    <>
      <h5 className={styles.subheading}>Didn&apos;t finish</h5>
      <p className={styles.detail}>Check&apos;s chat says why. Retry starts a new tester for this round.</p>
      <BulletList label="Still to check" bullets={run.bullets} />
    </>
  );
}

function TesterPart({ tester, bulletsInGuide }: { tester: TesterRound; bulletsInGuide: boolean }) {
  if (tester.outcome === "checked") {
    return (
      <>
        <h5 className={styles.subheading}>{bulletCounts(tester.bullets) || "Checked"}</h5>
        {tester.summary ? <Markdown>{tester.summary}</Markdown> : null}
        {bulletsInGuide ? (
          <p className={styles.detail}>Each bullet&apos;s result is in the test guide above.</p>
        ) : (
          <ol className={styles.bullets}>
            {tester.bullets.map((bullet) => (
              <li key={bullet.n} value={bullet.n} className={styles.result}>
                <Badge tone={RESULT[bullet.result].tone}>{RESULT[bullet.result].label}</Badge>
                <Markdown>{bullet.text}</Markdown>
                <p className={styles.detail}>{bullet.evidence}</p>
              </li>
            ))}
          </ol>
        )}
        {tester.app.length > 0 ? (
          <>
            <h6 className={styles.label}>Didn&apos;t come up</h6>
            <AppFailures app={tester.app} />
          </>
        ) : null}
      </>
    );
  }
  if (tester.outcome === "app-failed") {
    return (
      <>
        <h5 className={styles.subheading}>The app didn&apos;t start</h5>
        <p>{tester.reason}</p>
        <AppFailures app={tester.app} />
      </>
    );
  }
  return (
    <>
      <h5 className={styles.subheading}>{tester.outcome === "didnt-finish" ? "Didn't finish" : "Didn't run"}</h5>
      <p>{tester.reason}</p>
    </>
  );
}

export function CheckView({
  check, round = check?.round ?? 0, issues = [], heading = true, run = null, runState = { working: true, waiting: null },
  bulletsInGuide = false,
}: Props) {
  const underWay = run?.reviewer ? run : null;
  const tester = underWay ? null : (check?.tester ?? null);
  const split = underWay !== null || tester !== null;
  const shown = underWay ? underWay.round : round;
  const reviewer = underWay?.reviewer ?? {
    summary: check?.summary ?? "", bugs: check?.bugs ?? [], smallBugs: check?.smallBugs ?? [],
  };
  const reviewerIssues = underWay?.reviewer ? underWay.reviewer.issues : issues;
  return (
    <div className={styles.check}>
      {heading ? <h3 className={styles.heading}>Round {shown}</h3> : null}
      {split ? <h4 className={styles.part}>Reviewer</h4> : null}
      <ReviewerPart summary={reviewer.summary} bugs={reviewer.bugs} smallBugs={reviewer.smallBugs} issues={reviewerIssues} />
      {split ? <h4 className={styles.part}>Tester</h4> : null}
      {underWay ? <Checking run={underWay} state={runState} /> : null}
      {tester ? <TesterPart tester={tester} bulletsInGuide={bulletsInGuide} /> : null}
      {tester?.mockup ? (
        <p>
          <strong>The kept mockup:</strong> {tester.mockup}
        </p>
      ) : null}
      {tester ? <IssueList issues={tester.issues ?? []} /> : null}
      {tester && tester.shared.length > 0 ? (
        <>
          <h5 className={styles.subheading}>Shared with your checkout</h5>
          <ul className={styles.list}>
            {tester.shared.map((item, index) => (
              <li key={index}>
                {item.what} · {item.undone ? "undone" : "still changed"}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
