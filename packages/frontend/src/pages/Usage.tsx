import type { UsageInfo, UsagePeriod, UsageTips } from "@hive/shared";
import { Header } from "../components/Header";
import { ago } from "../components/ago";
import { useUsage } from "../components/usage";
import { UsageBar } from "../components/UsageBar";
import { clockTime, errorSentence, resetText, retryAt, retryText, useCountdownNow } from "../components/usageTime";
import { Chip } from "../components/ui/Chip";
import { Panel } from "../components/ui/Panel";
import styles from "./Usage.module.css";

function Spinner({ children }: { children: string }) {
  return (
    <p className={styles.gathering}>
      <span className={styles.spinner} aria-hidden="true" />
      {children}
    </p>
  );
}

function Limits({ usage, now }: { usage: UsageInfo; now: number }) {
  const stale = usage.status === "failed";
  const retry = retryText(retryAt(usage), now);
  return (
    <>
      {stale ? (
        <p className={styles.error}>
          <span role="alert">{errorSentence(usage.error)}</span>
          {retry ? (
            <>
              {" "}
              <span>{retry}</span>
            </>
          ) : null}
        </p>
      ) : null}
      <Panel aria-label="Plan limits">
        {usage.status === "reading" ? (
          <>
            <h2 className={styles.panelTitle}>Plan limits</h2>
            <Spinner>Reading usage from Claude Code…</Spinner>
          </>
        ) : usage.status === "no-limits" ? (
          <>
            <h2 className={styles.panelTitle}>Plan limits</h2>
            <div className={styles.message}>
              <p>
                <strong>No plan limits could be shown.</strong>
              </p>
              <p>Claude Code may not be on a plan with usage limits, for example when it is signed in with an API key.</p>
            </div>
          </>
        ) : usage.windows.length > 0 ? (
          <>
            <div className={styles.panelHead}>
              <h2 className={styles.panelTitle}>Plan limits</h2>
              {stale && usage.readAt ? (
                <span className={styles.panelNote}>
                  Last read at {clockTime(usage.readAt)}, {ago(usage.readAt, now)}. These may be out of date.
                </span>
              ) : null}
            </div>
            <div className={styles.limits} data-stale={stale || undefined}>
              {usage.windows.map((w) => (
                <div key={`${w.kind}-${w.label}`} className={styles.limit} data-severity={w.severity}>
                  <div className={styles.limitTop}>
                    <span className={styles.limitName}>{w.label}</span>
                    <span className={styles.limitPercent}>{w.percent}% used</span>
                  </div>
                  <UsageBar percent={w.percent} severity={w.severity} stale={stale} label={w.label} />
                  <p className={styles.limitReset}>{resetText(w.resetsAt, now)}</p>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2 className={styles.panelTitle}>Plan limits</h2>
            <p className={styles.message}>No usage has been read since the hive started.</p>
          </>
        )}
      </Panel>
    </>
  );
}

function Period({ period }: { period: UsagePeriod }) {
  return (
    <section className={styles.period} aria-label={period.name}>
      <div className={styles.periodHead}>
        <h3 className={styles.periodName}>{period.name}</h3>
        <span className={styles.periodCount}>
          {period.requests.toLocaleString("en-US")} requests · {period.sessions.toLocaleString("en-US")} sessions
        </span>
      </div>
      <ul className={styles.tips}>
        {period.tips.map((tip, i) => (
          <li key={i} className={styles.tip}>
            <span className={styles.tipShare}>{tip.share}%</span>
            <span className={styles.tipBody}>
              <span className={styles.tipTitle}>{tip.title}</span>
              {tip.detail ? <span className={styles.tipDetail}>{tip.detail}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {period.tops.length > 0 ? (
        <div className={styles.tops}>
          {period.tops.map((top) => (
            <div key={top.name} className={styles.top}>
              <span className={styles.legend}>Top {top.name}</span>
              <span className={styles.topChips}>
                {top.items.map((item) => (
                  <Chip key={item.name} mono>
                    {item.name} {item.share}%
                  </Chip>
                ))}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function TipsBody({ tips }: { tips: UsageTips }) {
  if (tips.kind === "raw") return <pre className={styles.raw}>{tips.text}</pre>;
  if (tips.periods.length === 0) return <p className={styles.message}>Claude Code listed nothing.</p>;
  return (
    <div className={styles.periods}>
      {tips.periods.map((period) => (
        <Period key={period.name} period={period} />
      ))}
    </div>
  );
}

function Tips({ usage }: { usage: UsageInfo }) {
  const note = usage.tips?.kind === "parsed" ? usage.tips.note : null;
  return (
    <Panel aria-label="What's contributing to your usage?">
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>What’s contributing to your usage?</h2>
        {note ? <span className={styles.panelNote}>{note}</span> : null}
      </div>
      {usage.tips === null && usage.status !== "reading" ? (
        <p className={styles.message}>No tips have been read since the hive started.</p>
      ) : usage.tips === null ? (
        <>
          <Spinner>Gathering tips from this machine’s sessions. This takes a few seconds.</Spinner>
          <div className={styles.periods} aria-hidden="true" data-testid="tips-skeleton">
            {[0, 1].map((i) => (
              <div key={i} className={styles.skeleton}>
                <div className={styles.skeletonLine} data-width="short" />
                <div className={styles.skeletonLine} data-width="long" />
                <div className={styles.skeletonLine} data-width="medium" />
                <div className={styles.skeletonLine} data-width="long" />
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className={styles.tipsBody} data-stale={usage.status === "failed" || undefined}>
          <TipsBody tips={usage.tips} />
        </div>
      )}
    </Panel>
  );
}

export function Usage() {
  const usage = useUsage();
  // Every status: a failed read still shows the last windows' reset lines, and counts down to its retry.
  const now = useCountdownNow(usage.windows.map((w) => w.resetsAt), retryAt(usage));
  return (
    <>
      <Header />
      <main className={styles.main}>
        <div>
          <h1 className={styles.title}>Usage</h1>
          <p className={styles.subtitle}>
            Read from Claude Code’s /usage{usage.readAt ? `, updated ${ago(usage.readAt, now)}` : ""}.
          </p>
        </div>
        <Limits usage={usage} now={now} />
        <Tips usage={usage} />
      </main>
    </>
  );
}
