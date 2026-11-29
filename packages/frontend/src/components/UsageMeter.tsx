import { NavLink } from "react-router";
import type { UsageWindow } from "@hive/shared";
import { ago } from "./ago";
import { useUsage } from "./usage";
import { UsageBar } from "./UsageBar";
import { countdownText, errorSentence, nextReadText, resetShort, useCountdownNow } from "./usageTime";
import styles from "./UsageMeter.module.css";

function Note({ text, title, failed = false }: { text: string; title: string; failed?: boolean }) {
  return (
    <NavLink to="/usage" className={styles.meter} title={title} aria-label={text}>
      <span className={styles.note} data-tone={failed ? "failed" : undefined}>
        {text}
      </span>
    </NavLink>
  );
}

/** The plan-usage meter in the header: session and week, each a slim bar and its percentage. Opens the Usage page. */
export function UsageMeter() {
  const usage = useUsage();
  // Every window's reset in every status, exactly as the Usage page's clock gets them, though the meter shows only
  // two countdowns and the failed, reading and no-limits notes none. Same input, so both clocks switch between 30 s
  // and second ticks at the same moment and stay in phase: a Fable week under an hour, or a failed read that keeps
  // the last windows, ticks the meter too. Called before the early returns, as hooks must be.
  const now = useCountdownNow(usage.windows.map((w) => w.resetsAt));

  if (usage.status === "reading") return <Note text="Reading usage…" title="Reading usage from Claude Code" />;
  if (usage.status === "no-limits")
    return <Note text="No plan limits" title="Claude Code reported no plan limits, so there is nothing to show." />;
  if (usage.status === "failed") {
    const again = nextReadText(usage.nextReadAt, now);
    return (
      <Note
        text="Usage unavailable"
        failed
        title={`Usage unavailable: ${errorSentence(usage.error)}${again ? ` The hive tries again ${again}.` : ""}`}
      />
    );
  }

  const shown: { window: UsageWindow; short: string; long: string }[] = [];
  const session = usage.windows.find((w) => w.kind === "session");
  const week = usage.windows.find((w) => w.kind === "weekly_all");
  if (session) shown.push({ window: session, short: "Session", long: "session" });
  if (week) shown.push({ window: week, short: "Week", long: "week" });
  if (shown.length === 0) return <Note text="Usage" title="Plan usage" />;

  const label = `Usage: ${shown.map((s) => `${s.long} ${s.window.percent}% used`).join(", ")}`;
  const lines = shown.map(
    (s) => `${s.short} ${s.window.percent}% used, resets ${resetShort(s.window.resetsAt, now)}`,
  );
  if (usage.readAt) lines.push(`Updated ${ago(usage.readAt, now)}`);
  return (
    <NavLink to="/usage" className={styles.meter} aria-label={label} title={lines.join("\n")}>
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
