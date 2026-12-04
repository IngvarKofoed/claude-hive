import type { CardDetail, Landed, ShipPlan } from "@hive/shared";
import { Chip } from "./ui/Chip";
import { Panel } from "./ui/Panel";
import { ShipPlanView } from "./ShipPlanView";
import { testGuide } from "./testGuide";
import { Markdown } from "./ui/Markdown";
import styles from "./ShipPanel.module.css";

interface Props {
  /** What Land on main would do now, from `useShipPlan`; null until it's read. */
  plan: ShipPlan | null;
  /** Why it couldn't be read. */
  error: string | null;
  /** The card, for the Try it skipped section; without `skippedTryIt` the panel is only the plan. */
  detail?: Pick<CardDetail, "skippedTryIt" | "spec" | "check">;
}

/** Why Try it was skipped, and the How-to-verify bullets the tester passed and the ones nobody tried. */
function TryItSkipped({ detail }: { detail: Pick<CardDetail, "skippedTryIt" | "spec" | "check"> }) {
  const skipped = detail.skippedTryIt!;
  const guide = testGuide(detail.spec?.text ?? null, detail.check);
  return (
    <section className={styles.skipped} aria-label="Try it skipped">
      <h3 className={styles.heading}>Try it skipped</h3>
      <p>{skipped.reason}</p>
      <p>Back to Try it opens it with the app, the test data and Send back.</p>
      {skipped.movedOn !== null ? <p>Check didn&apos;t pass: you moved the card on past “{skipped.movedOn}”.</p> : null}
      {guide.why ? <p className={styles.muted}>{guide.why}</p> : null}
      {guide.passed.length > 0 ? (
        <>
          <h4 className={styles.subheading}>
            The tester passed {guide.passed.length}, in Check round {guide.round}
          </h4>
          <ul className={styles.bullets}>
            {guide.passed.map((text, index) => (
              <li key={index}>
                <Markdown>{text}</Markdown>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {guide.yours.length > 0 ? (
        <>
          <h4 className={styles.subheading}>Not tried</h4>
          <ul className={styles.bullets}>
            {guide.yours.map((bullet, index) => (
              <li key={index}>
                <Markdown>{bullet.text}</Markdown>
                {bullet.reason ? <p className={styles.muted}>{bullet.reason}</p> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/**
 * Ship's panel, under the lane bar: what Land on main will do. Its buttons are in the lane bar, whose reason line says
 * when the card is queued or landing (docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md, Ship).
 */
export function ShipPanel({ plan, error, detail }: Props) {
  return (
    <Panel title="Ship">
      <div className={styles.section}>
        {detail?.skippedTryIt ? <TryItSkipped detail={detail} /> : null}
        {plan ? <ShipPlanView plan={plan} /> : error ? null : <p className={styles.muted}>Reading what landing will do…</p>}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Panel>
  );
}

export function DonePanel({ landed }: { landed: Landed | null }) {
  return (
    <Panel title="Done">
      {landed ? (
        <div className={styles.section}>
          <p>
            Landed on main as <Chip mono>{landed.commit.slice(0, 7)}</Chip> {landed.subject}
          </p>
          <p>{landed.remote ? "Pushed to origin/main" : "Moved your local main"}</p>
          <p>
            {landed.checkout === "updated"
              ? "Your checkout's main: up to date"
              : `Your checkout's main: ${landed.checkout}`}
          </p>
        </div>
      ) : (
        <p className={styles.muted}>No landing was recorded for this card.</p>
      )}
    </Panel>
  );
}
