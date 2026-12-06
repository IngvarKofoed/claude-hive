import { useRef, useState } from "react";
import { NavLink } from "react-router";
import { resetWords, type UsageInfo, type UsageWindow } from "@hive/shared";
import { api } from "../api/client";
import { Button } from "./ui/Button";
import { ago } from "./ago";
import { useUsage } from "./usage";
import { UsageBar } from "./UsageBar";
import { clockResets, countdownText, errorSentence, resetShort, retryAt, retryText, useCountdownNow } from "./usageTime";
import styles from "./UsageMeter.module.css";

function Note({ text, title, failed = false, rows = false }: { text: string; title: string; failed?: boolean; rows?: boolean }) {
  return (
    <NavLink to="/usage" className={styles.meter} title={title} aria-label={text} data-rows={rows || undefined}>
      <span className={styles.note} data-tone={failed ? "failed" : undefined}>
        {text}
      </span>
    </NavLink>
  );
}

const RETRY_ALL_TITLE =
  "Start every waiting card's turn now, for example after you switch account. A card that hits the limit again waits again.";

/** While the plan's limit holds: one red line to the Usage page, and Retry all beside it. */
function LimitLine({ limit, rows = false }: { limit: NonNullable<UsageInfo["limit"]>; rows?: boolean }) {
  const [busy, setBusy] = useState(false);
  // A ref as well as state: a second click before the re-render must not send a second request.
  const busyRef = useRef(false);
  const name = limit.name.charAt(0).toUpperCase() + limit.name.slice(1);
  const cards = limit.waiting === 0 ? null : limit.waiting === 1 ? "1 card waits" : `${limit.waiting} cards wait`;
  const resets = limit.resetsAt ? resetWords(limit.resetsAt) : "";
  const parts = [`${name} hit`, cards, resets ? `resets ${resets}` : null].filter((part): part is string => part !== null);
  const text = parts.join(" · ");
  const title = [
    `${name} hit${resets ? ` · resets ${resets}` : ""}`,
    `${cards ? `${cards} for it. ` : ""}Cards carry on by themselves then, or as soon as a usage read shows the limit has lifted.`,
    "Usage is read every minute while cards wait.",
  ].join("\n");

  async function retryAll() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await api.retryAll();
    } catch {
      // The meter keeps its line; usage.updated brings the state.
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className={styles.limit} data-rows={rows || undefined}>
      <NavLink to="/usage" className={styles.limitMeter} title={title} aria-label={text}>
        <span className={styles.limitWhat}>{parts[0]}</span>
        {parts.slice(1).map((part) => ` · ${part}`).join("")}
      </NavLink>
      <Button compact disabled={busy} title={RETRY_ALL_TITLE} onClick={() => void retryAll()}>
        Retry all
      </Button>
    </div>
  );
}

/**
 * The plan-usage meter in the header: session and week, each a slim bar and its percentage. Opens the Usage page.
 * `rows` is the phone's ☰ sheet: one row per window, with its countdown, as wide as the sheet.
 */
export function UsageMeter({ rows = false }: { rows?: boolean } = {}) {
  const usage = useUsage();
  // Every reset `clockResets` lists, the held windows' and every other subscription's, in every status, exactly as the
  // Usage page's clock gets them, though the meter shows only two countdowns and the failed, reading and no-limits
  // notes none. Same input, so both clocks switch between 30 s and second ticks at the same moment and stay in phase: a
  // Fable week under an hour, or a failed read that keeps the last windows, ticks the meter too. The retry time goes in
  // too, as on the page, so a failed read's countdown switches both clocks to second ticks and reads a fresh now in
  // both at the same moment. Called before the early returns, as hooks must be.
  const now = useCountdownNow(clockResets(usage), retryAt(usage));

  if (usage.limit) return <LimitLine limit={usage.limit} rows={rows} />;
  if (usage.status === "reading") return <Note text="Reading usage…" title="Reading usage from Claude Code" rows={rows} />;
  if (usage.status === "no-limits")
    return <Note text="No plan limits" title="Claude Code reported no plan limits, so there is nothing to show." rows={rows} />;
  if (usage.status === "failed") {
    const retry = retryText(retryAt(usage), now);
    const sentence = `Usage unavailable: ${errorSentence(usage.error)}`;
    return <Note text="Usage unavailable" failed title={retry ? `${sentence} ${retry}` : sentence} rows={rows} />;
  }

  const shown: { window: UsageWindow; short: string; long: string }[] = [];
  const session = usage.windows.find((w) => w.kind === "session");
  const week = usage.windows.find((w) => w.kind === "weekly_all");
  if (session) shown.push({ window: session, short: "Session", long: "session" });
  if (week) shown.push({ window: week, short: "Week", long: "week" });
  const signedIn = usage.account ? `Signed in to ${usage.account.organization}` : null;
  if (shown.length === 0) return <Note text="Usage" title={signedIn ? `${signedIn}\nPlan usage` : "Plan usage"} rows={rows} />;

  const label = `Usage: ${shown.map((s) => `${s.long} ${s.window.percent}% used`).join(", ")}`;
  const lines = shown.map(
    (s) => `${s.short} ${s.window.percent}% used, resets ${resetShort(s.window.resetsAt, now)}`,
  );
  if (usage.readAt) lines.push(`Updated ${ago(usage.readAt, now)}`);
  if (signedIn) lines.unshift(signedIn);
  return (
    <NavLink to="/usage" className={styles.meter} aria-label={label} title={lines.join("\n")} data-rows={rows || undefined}>
      {shown.map((s) => {
        const countdown = countdownText(s.window.resetsAt, now);
        return (
          <span key={s.window.kind} className={styles.window} data-severity={s.window.severity}>
            <span className={styles.label}>{s.short}</span>
            <UsageBar percent={s.window.percent} severity={s.window.severity} size="meter" />
            <span className={styles.percent}>{s.window.percent}%</span>
            {countdown ? <span className={styles.reset}>· {countdown}</span> : null}
          </span>
        );
      })}
    </NavLink>
  );
}
