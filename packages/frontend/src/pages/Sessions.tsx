import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import type { CardDetail } from "@hive/shared";
import { api } from "../api/client";
import { Header } from "../components/Header";
import { SessionFeed } from "../components/SessionFeed";
import { SessionHeading } from "../components/SessionHeading";
import { SessionList } from "../components/SessionList";
import { sessionName } from "../components/sessionWords";
import { useSessionFeedLive, useSessionList } from "../components/useSessionFeedLive";
import { Panel } from "../components/ui/Panel";
import { ProjectDot } from "../components/ui/ProjectDot";
import styles from "./Sessions.module.css";

/** Every session a card ran: the list on the left, the open session's heading and feed on the right. */
export function Sessions() {
  const { id, sessionId } = useParams();
  const { sessions, error: listError } = useSessionList(id);
  const { feed, error: feedError, streaming, activity } = useSessionFeedLive(id, sessionId);
  // The card is read once, for the back link's title and dot.
  const [card, setCard] = useState<Pick<CardDetail, "title" | "projectColor"> | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    setCard(null);
    api.card(id).then(
      (detail) => alive && setCard({ title: detail.title, projectColor: detail.projectColor }),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const selected = sessions?.find((s) => s.id === sessionId);
  const name = feed ? sessionName(feed.session) : selected ? sessionName(selected) : null;
  useEffect(() => {
    document.title = name ? `${name} · Sessions · Claude Hive` : "Sessions · Claude Hive";
  }, [name]);

  // /cards/:id/sessions opens the running session, or else the newest.
  if (id && !sessionId && sessions && sessions.length > 0) {
    const pick = sessions.find((s) => s.running) ?? sessions[sessions.length - 1]!;
    return <Navigate replace to={`/cards/${encodeURIComponent(id)}/sessions/${encodeURIComponent(pick.id)}`} />;
  }

  const error = listError ?? (sessions && sessions.length > 0 ? feedError : null);
  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>
        <Link className={styles.back} to={`/cards/${id}`}>
          <span aria-hidden="true">←</span>
          {card ? <ProjectDot color={card.projectColor} /> : null}
          <span className={styles.backTitle}>{card?.title ?? "Back to the card"}</span>
        </Link>
        <div>
          <h1 className={styles.title}>Sessions</h1>
          <p className={styles.subtitle}>
            Every session this card ran, oldest first, read from Claude Code&apos;s own transcripts.
          </p>
        </div>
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
      </main>
    </div>
  );
}
