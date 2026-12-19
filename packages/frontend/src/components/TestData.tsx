import { useState } from "react";
import type { CardDetail } from "@hive/shared";
import { useBackend } from "./backendScope";
import { clockTime } from "./usageTime";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import styles from "./TestData.module.css";

/** "today 14:05" style is overkill here: the day only when it isn't today, then the clock. Empty for no or an unreadable time. */
function when(iso: string | null): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const now = new Date();
  const sameDay = at.toDateString() === now.toDateString();
  return sameDay ? clockTime(iso) : `${at.getDate()}/${at.getMonth() + 1} ${clockTime(iso)}`;
}

function Made({ items }: { items: string[] }) {
  return (
    <ul className={styles.list}>
      {items.map((item, i) => (
        <li key={`${i}:${item}`}>{item}</li>
      ))}
    </ul>
  );
}

function Where({ where }: { where: string }) {
  return (
    <p className={styles.muted}>
      In <code className={styles.mono}>{where}</code> in the worktree, which git ignores. The app reads its data from there,
      and the seeder is told to leave your own data, repos and services alone.
    </p>
  );
}

/**
 * A Try it card with no seed yet: one already in Try it when the seeder came, or one whose wait for a running setup a
 * restart lost. It reads as None prepared, so Prepare test data again is on offer on any visit.
 */
const NOT_RUN: NonNullable<CardDetail["seed"]> = {
  state: "none", reason: "the seeder hasn't run for this card.", summary: null, made: [], where: null, rules: [],
  startedAt: null, endedAt: null, laterVisit: false, lane: "tryit", changed: [],
};

/**
 * Try it's Test data section, between The app and the Test guide: the seeder's run for this start
 * (docs/specs/2026-12-03-test-data-for-try-it.md, Try it's Test data section). Shown whenever the card has a seed, and
 * in Try it without one, as None prepared.
 */
export function TestData({ detail }: { detail: CardDetail }) {
  const { api } = useBackend();
  const seed = detail.seed ?? (detail.lane === "tryit" ? NOT_RUN : null);
  const [error, setError] = useState<string | null>(null);
  // Greyed while its own call runs too, so a second press can't start a second run before the seed says running.
  const [pressing, setPressing] = useState(false);
  if (!seed) return null;
  const busy = pressing || detail.turnRunning || detail.setup?.status === "running";

  async function again() {
    setError(null);
    setPressing(true);
    try {
      await api.seed(detail.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setPressing(false);
    }
  }

  return (
    <div className={styles.section}>
      <h3 className={styles.heading}>Test data</h3>
      {seed.state === "running" ? (
        <>
          <div className={styles.head}>
            <Badge tone="working">▶ Preparing</Badge>
            {seed.startedAt ? <span className={styles.when}>Started {when(seed.startedAt)}</span> : null}
          </div>
          <p className={styles.muted}>
            The seeder puts the app&apos;s data in the state the How-to-verify checks start from. It runs once per start:
            before Check&apos;s tester, or as the card first enters Try it when the tester didn&apos;t run.
          </p>
        </>
      ) : null}
      {seed.state === "ready" ? (
        <>
          <div className={styles.head}>
            <Badge tone="done">✓ Ready</Badge>
            {seed.endedAt ? (
              <span className={styles.when}>
                {seed.lane === "check" ? "Prepared before Check's tester" : "Prepared"} {when(seed.endedAt)}
              </span>
            ) : null}
          </div>
          {seed.made.length > 0 ? <Made items={seed.made} /> : null}
          {seed.where ? <Where where={seed.where} /> : null}
          {seed.laterVisit ? (
            <p className={styles.muted}>The app opens on the data as it is now, with anything you changed while trying it.</p>
          ) : null}
        </>
      ) : null}
      {seed.state === "didnt-finish" ? (
        <>
          {seed.reason ? (
            <p className={styles.reason}>
              {seed.lane === "check" ? "Before Check's tester: " : ""}
              {seed.reason}
            </p>
          ) : null}
          {seed.made.length > 0 ? (
            <>
              <h4 className={styles.subheading}>What it made before it stopped</h4>
              <Made items={seed.made} />
            </>
          ) : null}
          {seed.where ? <Where where={seed.where} /> : null}
        </>
      ) : null}
      {seed.state === "none" ? <p className={styles.muted}>None prepared: {seed.reason}</p> : null}
      {seed.rules.length > 0 ? (
        <blockquote className={styles.quote}>
          <span className={styles.quoteHead}>
            Following {detail.projectName}&apos;s {seed.rules.length === 1 ? "rule" : "rules"} for the seeder
          </span>
          {seed.rules.map((rule, i) => (
            <p key={`${i}:${rule}`}>{rule}</p>
          ))}
        </blockquote>
      ) : null}
      {seed.state !== "running" ? (
        <>
          <div className={styles.actions}>
            <Button compact disabled={busy} onClick={again}>
              Prepare test data again
            </Button>
            <span className={styles.muted}>Stops the app, runs the seeder on the data as it is now, and starts the app after.</span>
          </div>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
