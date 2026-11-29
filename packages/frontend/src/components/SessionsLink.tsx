import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import { useHiveEvents } from "../api/events";
import styles from "./SessionsLink.module.css";

/**
 * `Sessions <count>` on the card page: one link to every session the card ran. It starts from the card's own count and
 * reads the list again when a turn starts, so a new review or round shows, and when a session it doesn't know yet sends
 * an update, since background setup starts no turn on the card. Hidden at 0.
 */
export function SessionsLink({ cardId, count: initial }: { cardId: string; count: number }) {
  const [count, setCount] = useState(initial);
  const known = useRef<Set<string> | null>(null);
  const loading = useRef(false);
  useEffect(() => setCount(initial), [initial]);
  useEffect(() => {
    known.current = null;
  }, [cardId]);

  const reload = () => {
    if (loading.current) return;
    loading.current = true;
    api.sessions(cardId).then(
      (list) => {
        known.current = new Set(list.map((s) => s.id));
        setCount(list.length);
      },
      () => {},
    ).finally(() => {
      loading.current = false;
    });
  };

  useHiveEvents((event) => {
    if (event.type === "turn.started" && event.cardId === cardId) reload();
    else if (event.type === "session.updated" && event.cardId === cardId && !known.current?.has(event.sessionId)) reload();
  });
  if (count === 0) return null;
  return (
    <Link className={styles.link} data-sessions-link to={`/cards/${encodeURIComponent(cardId)}/sessions`}>
      Sessions <span className={styles.count}>{count}</span>
    </Link>
  );
}
