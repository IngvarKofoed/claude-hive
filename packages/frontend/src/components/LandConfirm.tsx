import { useEffect, useState } from "react";
import { ACCEPT_LAND_FILES_QUESTION, type LaneActionState, type ShipPlan } from "@hive/shared";
import { useBackend } from "./backendScope";
import { LAND_FIRST, landActions } from "./laneActions";
import { ShipPlanView } from "./ShipPlanView";
import { Button } from "./ui/Button";
import styles from "./LandConfirm.module.css";

interface Props {
  card: { id: string; title: string };
  onClose: () => void;
  onLanded: () => void;
  /** "accept-land" is Try it's Accept & land on main: one button, which accepts the card and lands it. */
  mode?: "land" | "accept-land";
}

/**
 * For you's confirm row for Land on main: what landing will do, then Land on main, or Discard them and land, and what
 * Ship's last line offers: Prepare again & land, or Commit them and land. In
 * `accept-land` mode it asks before Try it's Accept & land on main, with the same buttons, the first named for it; its
 * Discard them and land accepts too (docs/changelog/2026-12-13-discard-them-and-land-from-try-it.md).
 */
export function LandConfirm({ card, onClose, onLanded, mode = "land" }: Props) {
  const { api } = useBackend();
  const accepting = mode === "accept-land";
  const [plan, setPlan] = useState<ShipPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [landing, setLanding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.shipPlan(card.id).then(
      (p) => live && setPlan(p),
      (err) => live && setPlanError(err instanceof Error ? err.message : "Could not read what landing will do."),
    );
    return () => {
      live = false;
    };
  }, [card.id]);

  useEffect(() => {
    if (landing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [landing, onClose]);

  async function land(action: LaneActionState) {
    // This row lists the files, and the button is named for discarding them.
    const first = action.files ? { ...LAND_FIRST[action.id], discard: true } : LAND_FIRST[action.id];
    setLanding(true);
    setError(null);
    try {
      if (accepting) {
        await api.accept(
          card.id,
          first?.discard ? { land: true, discard: true } : first?.commit ? { land: true, commit: true } : { land: true },
        );
      }
      else await (first ? api.land(card.id, first) : api.land(card.id));
      onLanded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not land the card.");
      setLanding(false);
    }
  }

  let actions = plan ? landActions(plan) : [];
  if (accepting) {
    // Land on main's buttons and reasons; the press that also accepts is named for it.
    actions = actions.map((action) => (action.id === "land" ? { ...action, label: "Accept & land on main" } : action));
  }
  return (
    <div
      className={styles.panel}
      role="group"
      aria-label={accepting ? `Accept ${card.title} and land it on main` : `Land ${card.title} on main`}
      data-takes-escape
    >
      <p className={styles.heading}>
        {accepting ? "Accept" : "Land"} <em>{card.title}</em> {accepting ? "and land it on main?" : "on main?"}
      </p>
      {planError ? (
        <p className={styles.error} role="alert">
          {planError}
        </p>
      ) : plan ? (
        <>
          {accepting && plan.uncommitted.length > 0 ? <p className={styles.muted}>{ACCEPT_LAND_FILES_QUESTION}</p> : null}
          <ShipPlanView plan={plan} />
        </>
      ) : (
        <p className={styles.muted}>Reading what landing will do…</p>
      )}
      <div className={styles.actions}>
        {actions.map((action) => (
          <Button
            key={action.id}
            compact
            variant={action.primary ? "primary" : "secondary"}
            disabled={landing || !action.enabled}
            title={action.reason ?? undefined}
            onClick={() => void land(action)}
          >
            {action.label}
          </Button>
        ))}
        <Button compact disabled={landing} onClick={onClose}>
          Cancel
        </Button>
      </div>
      {actions
        .filter((action) => !action.enabled && action.reason)
        .map((action) => (
          <p key={action.id} className={styles.muted}>
            {action.label}: {action.reason}
          </p>
        ))}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
