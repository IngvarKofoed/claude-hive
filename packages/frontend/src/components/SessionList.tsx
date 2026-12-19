import { Link } from "react-router";
import type { SessionSummary } from "@hive/shared";
import { Badge } from "./ui/Badge";
import { sessionName, startedText, turnsLine } from "./sessionWords";
import styles from "./SessionList.module.css";
import { useBackend } from "./backendScope";

/** The card's sessions, oldest first. The open one is marked, and the rest link to their own feeds. */
export function SessionList({
  cardId,
  sessions,
  selectedId,
}: {
  cardId: string;
  sessions: SessionSummary[];
  selectedId: string | undefined;
}) {
  const { path } = useBackend();
  return (
    <nav className={styles.list} aria-label="Sessions">
      {sessions.map((s) => {
        const started = startedText(s.startedAt);
        const gone = s.transcript === "gone";
        const turns = turnsLine(s);
        return (
          <Link
            key={s.id}
            to={path(`/cards/${encodeURIComponent(cardId)}/sessions/${encodeURIComponent(s.id)}`)}
            className={styles.entry}
            aria-current={s.id === selectedId ? "page" : undefined}
          >
            <span className={styles.top}>
              <span className={styles.name}>{sessionName(s)}</span>
              {s.running ? (
                <Badge tone="working" className={styles.small}>
                  ▶ running
                </Badge>
              ) : null}
            </span>
            {s.title ? (
              <span className={styles.title} title={s.title}>
                {s.title}
              </span>
            ) : null}
            <span className={styles.meta} data-gone={gone || undefined}>
              {gone ? `${started} · transcript gone` : turns ? `${started} · ${turns}` : started}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
