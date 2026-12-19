import { useEffect } from "react";
import { Navigate, useParams } from "react-router";
import { useBackend } from "../components/backendScope";
import { SessionFeed } from "../components/SessionFeed";
import { SessionHeading } from "../components/SessionHeading";
import { SessionList } from "../components/SessionList";
import { sessionName } from "../components/sessionWords";
import { useSessionFeedLive, useSessionList } from "../components/useSessionFeedLive";
import { Panel } from "../components/ui/Panel";
import styles from "./Sessions.module.css";

/** Every session a card ran: the list on the left, the open session's heading and feed on the right. */
export function Sessions() {
  const { path } = useBackend();
  const { id, sessionId } = useParams();
  const { sessions, error: listError } = useSessionList(id);
  const { feed, error: feedError, streaming, activity } = useSessionFeedLive(id, sessionId);
  const selected = sessions?.find((s) => s.id === sessionId);
  const name = feed ? sessionName(feed.session) : selected ? sessionName(selected) : null;
  useEffect(() => {
    document.title = name ? `${name} · Sessions · Claude Hive` : "Sessions · Claude Hive";
  }, [name]);

  // /cards/:id/sessions opens the running session, or else the newest.
  if (id && !sessionId && sessions && sessions.length > 0) {
    const pick = sessions.find((s) => s.running) ?? sessions[sessions.length - 1]!;
    return <Navigate replace to={path(`/cards/${encodeURIComponent(id)}/sessions/${encodeURIComponent(pick.id)}`)} />;
  }

  const error = listError ?? (sessions && sessions.length > 0 ? feedError : null);
  return (
    <>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {!sessions && !error ? <p className={styles.muted}>Loading the sessions…</p> : null}
      {sessions && sessions.length === 0 ? <p className={styles.muted}>This card has run no sessions yet.</p> : null}
      {id && sessions && sessions.length > 0 ? (
        <div className={styles.layout}>
          <SessionList cardId={id} sessions={sessions} selectedId={sessionId} />
          <Panel className={styles.feed} aria-label="Feed">
            {feed ? (
              <>
                <SessionHeading feed={feed} />
                <SessionFeed key={feed.session.id} feed={feed} streaming={streaming} activity={activity} />
              </>
            ) : !feedError ? (
              <p className={styles.muted}>Loading the feed…</p>
            ) : null}
          </Panel>
        </div>
      ) : null}
    </>
  );
}
