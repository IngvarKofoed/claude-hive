import { useCallback, useEffect, useState } from "react";
import type { CardDetail, ShipPlan } from "@hive/shared";
import { useBackend } from "./backendScope";

/**
 * What Land on main would do now, read from `GET /api/cards/:id/ship`. The Ship view reads it once and gives it to the
 * lane bar's actions and the Ship panel. It's read again whenever landing starts or ends, the card's state or place in
 * the queue changes, or a chat line arrives (a refused landing writes one).
 */
export function useShipPlan(detail: CardDetail): { plan: ShipPlan | null; error: string | null; reload: () => Promise<ShipPlan | null> } {
  const { api } = useBackend();
  const [plan, setPlan] = useState<ShipPlan | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api
      .shipPlan(detail.id)
      .then((next) => {
        if (current) {
          setPlan(next);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (current) setError(err instanceof Error ? err.message : "Could not read what landing will do.");
      });
    return () => {
      current = false;
    };
  }, [detail.id, detail.landing, detail.state, detail.queuePlace, detail.chat.length, api]);

  /** Reads the plan again now, stores it and returns it; null when the read failed. */
  const reload = useCallback(async (): Promise<ShipPlan | null> => {
    try {
      const next = await api.shipPlan(detail.id);
      setPlan(next);
      setError(null);
      return next;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read what landing will do.");
      return null;
    }
  }, [detail.id, api]);

  return { plan, error, reload };
}
