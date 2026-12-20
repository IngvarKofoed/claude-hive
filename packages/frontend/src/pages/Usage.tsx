import { useRef, useState } from "react";
import { resetWords, type SubscriptionUsage, type UsageAccount, type UsageInfo, type UsagePeriod, type UsageTips, type UsageWindow } from "@hive/shared";
import { BackendScope, useBackend } from "../components/backendScope";
import { useBackendNames } from "../components/backendNames";
import { Header } from "../components/Header";
import { ago } from "../components/ago";
import { suggestionWords, suggestSubscription } from "../components/subscriptionPick";
import { useEveryUsage, useUsage } from "../components/usage";
import { UsageBar } from "../components/UsageBar";
import {
  clockResets,
  clockTime,
  errorSentence,
  readWhen,
  resetSinceRead,
  resetText,
  retryAt,
  retryText,
  typeWords,
  useCountdownNow,
} from "../components/usageTime";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { Panel } from "../components/ui/Panel";
import styles from "./Usage.module.css";

const REFRESH_TITLE = "Read Claude Code’s /usage now. The hive also reads it every 5 minutes.";
const READING_TITLE = "Reading Claude Code’s /usage…";

function Spinner({ children }: { children: string }) {
  return (
    <p className={styles.gathering}>
      <span className={styles.spinner} aria-hidden="true" />
      {children}
    </p>
  );
}

/** A subscription's type and email, missing parts left out: "Claude Team · you@example.com". */
function accountDetail(account: UsageAccount): string {
  return [account.subscriptionType ? typeWords(account.subscriptionType) : null, account.email].filter(Boolean).join(" · ");
}

/** Windows as rows. A greyed row whose reset passed since its read shows as reset; a live row never does. */
function WindowRows({ windows, now, stale, readAt }: { windows: UsageWindow[]; now: number; stale: boolean; readAt: string | null }) {
  return (
    <div className={styles.limits} data-stale={stale || undefined}>
      {windows.map((w) => {
        const reset = stale && resetSinceRead(w.resetsAt, readAt, now);
        return (
          <div key={`${w.kind}-${w.label}`} className={styles.limit} data-severity={reset ? undefined : w.severity}>
            <div className={styles.limitTop}>
              <span className={styles.limitName}>{w.label}</span>
              {reset ? null : <span className={styles.limitPercent}>{w.percent}% used</span>}
            </div>
            <UsageBar percent={reset ? 0 : w.percent} severity={reset ? "" : w.severity} stale={stale} label={w.label} />
            <p className={styles.limitReset}>
              {reset ? `Reset at ${resetWords(w.resetsAt ?? "", new Date(now))}, after this read` : resetText(w.resetsAt, now)}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function AccountLine({ account }: { account: UsageAccount | null }) {
  if (!account) return null;
  const detail = accountDetail(account);
  return (
    <p className={styles.account}>
      <strong>{account.organization}</strong>
      <Badge tone="neutral">Signed in</Badge>
      {detail ? <span>{detail}</span> : null}
    </p>
  );
}

function Suggestion({ usage, now }: { usage: UsageInfo; now: number }) {
  const suggestion = suggestSubscription(usage, now);
  if (!suggestion) return null;
  const { headline, reason } = suggestionWords(suggestion, now);
  return (
    <Panel className={styles.panel} aria-label="Suggested subscription">
      <h2 className={styles.panelTitle}>Suggested subscription</h2>
      <p className={styles.suggestionHeadline}>{headline}</p>
      {suggestion.kind === "none" ? <p className={styles.suggestionReason}>{reason}</p> : null}
    </Panel>
  );
}

/** Several backends: one Suggested subscription part, a line per machine that has a suggestion. */
function Suggestions() {
  const { nameOf } = useBackendNames();
  const all = useEveryUsage();
  const now = useCountdownNow(all.flatMap(({ usage }) => clockResets(usage)));
  const lines = all.flatMap(({ backend, usage }) => {
    const suggestion = suggestSubscription(usage, now);
    return suggestion ? [{ backend, suggestion }] : [];
  });
  if (lines.length === 0) return null;
  return (
    <Panel className={styles.panel} aria-label="Suggested subscription">
      <h2 className={styles.panelTitle}>Suggested subscription</h2>
      <div className={styles.lines}>
        {lines.map(({ backend, suggestion }) => {
          const { headline, reason } = suggestionWords(suggestion, now);
          return (
            <BackendScope key={backend.base} backend={backend} rows>
              <div className={styles.line}>
                <span className={styles.lineMachine}>{nameOf(backend)}</span>
                <div className={styles.lineWords}>
                  <p className={styles.suggestionHeadline}>{headline}</p>
                  {suggestion.kind === "none" ? <p className={styles.suggestionReason}>{reason}</p> : null}
                </div>
              </div>
            </BackendScope>
          );
        })}
      </div>
    </Panel>
  );
}

function Limits({ usage, now, busy }: { usage: UsageInfo; now: number; busy: boolean }) {
  const stale = usage.status === "failed";
  // While this page's refresh runs, the old retry time no longer says anything.
  const retry = busy && stale ? "Trying again…" : retryText(retryAt(usage), now);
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
      <Panel className={styles.panel} aria-label="Plan limits">
        {usage.status === "reading" ? (
          <>
            <h2 className={styles.panelTitle}>Plan limits</h2>
            <AccountLine account={usage.account} />
            <Spinner>Reading usage from Claude Code…</Spinner>
          </>
        ) : usage.status === "no-limits" ? (
          <>
            <h2 className={styles.panelTitle}>Plan limits</h2>
            <AccountLine account={usage.account} />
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
            <AccountLine account={usage.account} />
            <WindowRows windows={usage.windows} now={now} stale={stale} readAt={usage.readAt} />
          </>
        ) : (
          <>
            <h2 className={styles.panelTitle}>Plan limits</h2>
            <AccountLine account={usage.account} />
            <p className={styles.message}>
              {usage.account ? "No usage has been read for this subscription yet." : "No usage has been read since the hive started."}
            </p>
          </>
        )}
      </Panel>
    </>
  );
}

function Subscription({ sub, now }: { sub: SubscriptionUsage; now: number }) {
  const { api } = useBackend();
  const [busy, setBusy] = useState(false);
  // A ref as well as state: a second click before the re-render must not send a second request.
  const busyRef = useRef(false);
  const detail = accountDetail(sub);

  async function forget() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await api.forgetSubscription(sub.organization);
    } catch {
      // The section stays; usage.updated brings the state.
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section className={styles.subscription} aria-label={sub.organization}>
      <div className={styles.subscriptionHead}>
        <div className={styles.subscriptionWho}>
          <h3 className={styles.subscriptionName}>{sub.organization}</h3>
          {detail ? <span className={styles.panelNote}>{detail}</span> : null}
          <span className={styles.panelNote}>
            Read {readWhen(sub.readAt, now)} · {ago(sub.readAt, now)}
          </span>
        </div>
        <Button compact disabled={busy} onClick={() => void forget()}>
          Forget
        </Button>
      </div>
      <WindowRows windows={sub.windows} now={now} stale readAt={sub.readAt} />
    </section>
  );
}

function Others({ others, now }: { others: SubscriptionUsage[]; now: number }) {
  if (others.length === 0) return null;
  return (
    <Panel className={styles.panel} aria-label="Other subscriptions">
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>Other subscriptions</h2>
        <span className={styles.panelNote}>Last known usage, read while you were signed in to each.</span>
      </div>
      <div className={styles.subscriptions}>
        {others.map((sub) => (
          <Subscription key={sub.organization} sub={sub} now={now} />
        ))}
      </div>
    </Panel>
  );
}

function Period({ period, level }: { period: UsagePeriod; level: 3 | 4 }) {
  const Name = level === 3 ? "h3" : "h4";
  return (
    <section className={styles.period} aria-label={period.name}>
      <div className={styles.periodHead}>
        <Name className={styles.periodName}>{period.name}</Name>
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

function TipsBody({ tips, level }: { tips: UsageTips; level: 3 | 4 }) {
  if (tips.kind === "raw") return <pre className={styles.raw}>{tips.text}</pre>;
  if (tips.periods.length === 0) return <p className={styles.message}>Claude Code listed nothing.</p>;
  return (
    <div className={styles.periods}>
      {tips.periods.map((period) => (
        <Period key={period.name} period={period} level={level} />
      ))}
    </div>
  );
}

/** What sits below a tips head: the reading state, or the body, greyed after a failed read. */
function TipsState({ usage, level }: { usage: UsageInfo; level: 3 | 4 }) {
  if (usage.tips === null && usage.status !== "reading") {
    return <p className={styles.message}>No tips have been read since the hive started.</p>;
  }
  if (usage.tips === null) {
    return (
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
    );
  }
  return (
    <div className={styles.tipsBody} data-stale={usage.status === "failed" || undefined}>
      <TipsBody tips={usage.tips} level={level} />
    </div>
  );
}

const tipsNote = (usage: UsageInfo) => (usage.tips?.kind === "parsed" ? usage.tips.note : null);

function Tips({ usage }: { usage: UsageInfo }) {
  const note = tipsNote(usage);
  return (
    <Panel className={styles.panel} aria-label="What's contributing to your usage?">
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>What’s contributing to your usage?</h2>
        {note ? <span className={styles.panelNote}>{note}</span> : null}
      </div>
      <TipsState usage={usage} level={3} />
    </Panel>
  );
}

/** One machine's tips under its name, inside its scope, so `useUsage()` is that machine's. */
function MachineTips({ label }: { label: string }) {
  const usage = useUsage();
  const note = tipsNote(usage);
  return (
    <div className={styles.tipsBlock}>
      <div className={styles.tipsHead}>
        <h3 className={styles.tipsMachine}>{label}</h3>
        {note ? <span className={styles.panelNote}>{note}</span> : null}
      </div>
      <TipsState usage={usage} level={4} />
    </div>
  );
}

/** Several backends: one tips part, each machine's tips under its name. */
function AllTips() {
  const { nameOf } = useBackendNames();
  const all = useEveryUsage();
  return (
    <Panel className={styles.panel} aria-label="What's contributing to your usage?">
      <h2 className={styles.panelTitle}>What’s contributing to your usage?</h2>
      <div className={styles.tipsBlocks}>
        {all.map(({ backend }) => (
          <BackendScope key={backend.base} backend={backend} rows>
            <MachineTips label={nameOf(backend)} />
          </BackendScope>
        ))}
      </div>
    </Panel>
  );
}

/**
 * One backend's usage: what the page shows, read through the enclosing scope. `label` names its machine, when there are
 * several. `whole` adds its Suggested subscription and tips, which several backends draw as parts of their own.
 */
function UsageSection({ label, whole }: { label: string | null; whole: boolean }) {
  const { api } = useBackend();
  const usage = useUsage();
  const [busy, setBusy] = useState(false);
  // A ref as well as state: a second click before the re-render must not send a second request.
  const busyRef = useRef(false);
  // Every status: a failed read still shows the last windows' reset lines, and counts down to its retry.
  const now = useCountdownNow(clockResets(usage), retryAt(usage));
  const reading = busy || usage.status === "reading";

  async function refresh() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await api.refreshUsage();
    } catch {
      // usage.updated brings the state.
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <div>
        {label === null ? <h1 className={styles.title}>Usage</h1> : <h2 className={styles.machine}>{label}</h2>}
        {usage.fixedFrom ? (
          <p className={styles.subtitle}>Fixed usage from {usage.fixedFrom}, not read from Claude Code.</p>
        ) : (
          <div className={styles.subtitleRow}>
            <p className={styles.subtitle}>
              Read from Claude Code’s /usage{usage.readAt ? `, updated ${ago(usage.readAt, now)}` : ""}.
            </p>
            <Button compact disabled={reading} title={reading ? READING_TITLE : REFRESH_TITLE} onClick={() => void refresh()}>
              {reading ? "Reading…" : "Refresh"}
            </Button>
          </div>
        )}
      </div>
      {whole ? <Suggestion usage={usage} now={now} /> : null}
      <Limits usage={usage} now={now} busy={busy} />
      <Others others={usage.others} now={now} />
      {whole ? <Tips usage={usage} /> : null}
    </>
  );
}

export function Usage() {
  const { nameOf } = useBackendNames();
  const all = useEveryUsage();
  const several = all.length > 1;
  return (
    <>
      <Header />
      <main className={styles.main}>
        {several ? (
          <>
            <h1 className={styles.title}>Usage</h1>
            <Suggestions />
            {all.map(({ backend }) => (
              <BackendScope key={backend.base} backend={backend} rows>
                <section className={styles.section} aria-label={nameOf(backend)}>
                  <UsageSection label={nameOf(backend)} whole={false} />
                </section>
              </BackendScope>
            ))}
            <AllTips />
          </>
        ) : (
          <UsageSection label={null} whole />
        )}
      </main>
    </>
  );
}
