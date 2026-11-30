import type { Landed, ShipPlan } from "@hive/shared";
import { Chip } from "./ui/Chip";
import { Panel } from "./ui/Panel";
import { ShipPlanView } from "./ShipPlanView";
import styles from "./ShipPanel.module.css";

interface Props {
  /** What Land on main would do now, from `useShipPlan`; null until it's read. */
  plan: ShipPlan | null;
  /** Why it couldn't be read. */
  error: string | null;
}

/**
 * Ship's panel, under the lane bar: what Land on main will do. Its buttons are in the lane bar, whose reason line says
 * when the card is queued or landing (docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md, Ship).
 */
export function ShipPanel({ plan, error }: Props) {
  return (
    <Panel title="Ship">
      <div className={styles.section}>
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
