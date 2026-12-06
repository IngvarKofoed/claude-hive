import { useRef, useState } from "react";
import { NavLink } from "react-router";
import { resetWords, type UsageInfo, type UsageWindow } from "@hive/shared";
import { api } from "../api/client";
import { Button } from "./ui/Button";
import { ago } from "./ago";
import { useUsage } from "./usage";
import { UsageBar } from "./UsageBar";
import {
  clockResets,
  countdownText,
  errorSentence,
  limitResetShort,
  resetShort,
  retryAt,
  retryText,
  useCountdownNow,
} from "./usageTime";
import styles from "./UsageMeter.module.css";

/** `line` is the Mac's header, `rows` the phone's ☰ sheet, `stacked` the phone's header. */
export type UsageMeterLayout = "line" | "rows" | "stacked";

function Note({ text, title, failed = false, layout }: { text: string; title: string; failed?: boolean; layout: UsageMeterLayout }) {
  return (
    <NavLink to="/usage" className={styles.meter} title={title} aria-label={text} data-layout={layout} data-note>
      <span className={styles.note} data-tone={failed ? "failed" : undefined}>
        {text}
      </span>
    </NavLink>
  );
}

type Limit = NonNullable<UsageInfo["limit"]>;

/**
 * The limit's words, shared by the Mac's line and the phone's red note so the two can't drift: its capitalised name,
 * the line's parts ("Weekly limit hit", "2 cards wait", "resets Sat 12 Dec 03:00"), the full line, and the tooltip.
 */
function limitWords(limit: Limit) {
  const name = limit.name.charAt(0).toUpperCase() + limit.name.slice(1);
  const cards = limit.waiting === 0 ? null : limit.waiting === 1 ? "1 card waits" : `${limit.waiting} cards wait`;
  const resets = limit.resetsAt ? resetWords(limit.resetsAt) : "";
  const parts = [`${name} hit`, cards, resets ? `resets ${resets}` : null].filter((part): part is string => part !== null);
  const title = [
    `${name} hit${resets ? ` · resets ${resets}` : ""}`,
    `${cards ? `${cards} for it. ` : ""}Cards carry on by themselves then, or as soon as a usage read shows the limit has lifted.`,
    "Usage is read every minute while cards wait.",
  ].join("\n");
  return { name, parts, text: parts.join(" · "), title };
}

const RETRY_ALL_TITLE =
  "Start every waiting card's turn now, for example after you switch account. A card that hits the limit again waits again.";

/** While the plan's limit holds, on the Mac and in ☰'s sheet: one red line to the Usage page, and Retry all beside it. */
function LimitLine({ limit, layout }: { limit: Limit; layout: UsageMeterLayout }) {
  const [busy, setBusy] = useState(false);
  // A ref as well as state: a second click before the re-render must not send a second request.
  const busyRef = useRef(false);
  const { parts, text, title } = limitWords(limit);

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
    <div className={styles.limit} data-layout={layout}>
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
 * While the plan's limit holds, in the phone's header (docs/specs/2026-12-06-usage-on-the-phone.md): two short red
 * lines, the limit's name with "hit" and "resets" with a short time, that open ☰'s sheet, where the full line, the
 * cards waiting and Retry all are. Its spoken name is the Mac's full line.
 */
function LimitNote({ limit, now, onOpenMenu }: { limit: Limit; now: number; onOpenMenu?: () => void }) {
  const { name, text, title } = limitWords(limit);
  const resets = limitResetShort(limit.resetsAt, now);
  return (
    <button
      type="button"
      className={styles.limitNote}
      data-layout="stacked"
      aria-haspopup="dialog"
      aria-label={text}
      title={title}
      onClick={onOpenMenu}
    >
      <span className={styles.limitNoteLine} data-what>
        {name} hit
      </span>
      {resets ? <span className={styles.limitNoteLine}>resets {resets}</span> : null}
    </button>
  );
}

/**
 * The plan-usage meter: session and week, each a slim bar and its percentage, opening the Usage page. One component in
 * three layouts, so every place reads the same state, clock and colours:
 * - `line`, the Mac's header: one line, the countdowns hidden below 88rem.
 * - `rows`, the phone's ☰ sheet: one row per window, with its countdown, as wide as the sheet, and "Signed in to …"
 *   under it while the read names an account.
 * - `stacked`, the phone's header (docs/specs/2026-12-06-usage-on-the-phone.md): session over week on one grid, each
 *   with a letter, a bar, its percentage and its countdown; while the limit holds, a short red note that calls
 *   `onOpenMenu` to open ☰'s sheet.
 */
export function UsageMeter({ layout = "line", onOpenMenu }: { layout?: UsageMeterLayout; onOpenMenu?: () => void } = {}) {
  const usage = useUsage();
  // Every reset `clockResets` lists, the held windows' and every other subscription's, in every status, exactly as the
  // Usage page's clock gets them, though the meter shows only two countdowns and the failed, reading and no-limits
  // notes none. Same input, so both clocks switch between 30 s and second ticks at the same moment and stay in phase: a
  // Fable week under an hour, or a failed read that keeps the last windows, ticks the meter too. The retry time goes in
  // too, as on the page, so a failed read's countdown switches both clocks to second ticks and reads a fresh now in
  // both at the same moment. Called before the early returns, as hooks must be.
  const now = useCountdownNow(clockResets(usage), retryAt(usage));
  const meter = meterFor(usage, now, layout, onOpenMenu);
  // In ☰'s sheet the account is said in words, since a phone shows no tooltip. Outside the link, so the link's name
  // stays as it is and a tap on the line doesn't close the sheet.
  if (layout === "rows" && usage.account)
    return (
      <>
        {meter}
        <p className={styles.account}>Signed in to {usage.account.organization}</p>
      </>
    );
  return meter;
}

function meterFor(usage: UsageInfo, now: number, layout: UsageMeterLayout, onOpenMenu?: () => void) {
  if (usage.limit)
    return layout === "stacked" ? (
      <LimitNote limit={usage.limit} now={now} onOpenMenu={onOpenMenu} />
    ) : (
      <LimitLine limit={usage.limit} layout={layout} />
    );
  if (usage.status === "reading") return <Note text="Reading usage…" title="Reading usage from Claude Code" layout={layout} />;
  if (usage.status === "no-limits")
    return <Note text="No plan limits" title="Claude Code reported no plan limits, so there is nothing to show." layout={layout} />;
  if (usage.status === "failed") {
    const retry = retryText(retryAt(usage), now);
    const sentence = `Usage unavailable: ${errorSentence(usage.error)}`;
    return <Note text="Usage unavailable" failed title={retry ? `${sentence} ${retry}` : sentence} layout={layout} />;
  }

  const shown: { window: UsageWindow; short: string; letter: string; long: string }[] = [];
  const session = usage.windows.find((w) => w.kind === "session");
  const week = usage.windows.find((w) => w.kind === "weekly_all");
  if (session) shown.push({ window: session, short: "Session", letter: "S", long: "session" });
  if (week) shown.push({ window: week, short: "Week", letter: "W", long: "week" });
  const signedIn = usage.account ? `Signed in to ${usage.account.organization}` : null;
  if (shown.length === 0) return <Note text="Usage" title={signedIn ? `${signedIn}\nPlan usage` : "Plan usage"} layout={layout} />;

  const label = `Usage: ${shown.map((s) => `${s.long} ${s.window.percent}% used`).join(", ")}`;
  const lines = shown.map(
    (s) => `${s.short} ${s.window.percent}% used, resets ${resetShort(s.window.resetsAt, now)}`,
  );
  if (usage.readAt) lines.push(`Updated ${ago(usage.readAt, now)}`);
  if (signedIn) lines.unshift(signedIn);
  const stacked = layout === "stacked";
  return (
    <NavLink to="/usage" className={styles.meter} aria-label={label} title={lines.join("\n")} data-layout={layout}>
      {shown.map((s) => {
        const countdown = countdownText(s.window.resetsAt, now);
        return (
          <span key={s.window.kind} className={styles.window} data-severity={s.window.severity}>
            <span className={styles.label}>{stacked ? s.letter : s.short}</span>
            <UsageBar percent={s.window.percent} severity={s.window.severity} size="meter" />
            <span className={styles.percent}>{s.window.percent}%</span>
            {/* Stacked, the cell is always there, so the next line's letter never slides into the fourth column. */}
            {stacked ? (
              <span className={styles.reset}>{countdown ?? ""}</span>
            ) : countdown ? (
              <span className={styles.reset}>· {countdown}</span>
            ) : null}
          </span>
        );
      })}
    </NavLink>
  );
}
