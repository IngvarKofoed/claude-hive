import { useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { Link } from "react-router";
import { cardTotals } from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents } from "../api/events";
import { approxDollars } from "./tokenWords";
import styles from "./CardMenu.module.css";

interface Props {
  cardId: string;
  /** The card's own session count, which the menu starts from. */
  sessionCount: number;
  /** Delete card was chosen; the menu has already closed. */
  onDelete: () => void;
  /**
   * The ☰ page the band sits over, which the open list marks; null on the card's lane view
   * (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md).
   */
  current?: CardMenuPage | null;
}

export type CardMenuPage = "history" | "sessions" | "tokens";

/**
 * The ☰ at the end of the card page's top band: History, Sessions with its count, Tokens with the card's dollars, and
 * Delete card.
 * A disclosure with links in it, like the header's ☰, not an ARIA menu. The session count starts from the card's own and
 * reads the list again when a turn starts, so a new review or round shows, and when a session it doesn't know yet sends
 * an update, since background setup starts no turn on the card. History shows on every card; a card with no session
 * lists only History and Delete card (docs/specs/2026-12-01-a-card-s-lane-history-with-times.md).
 * The open list marks the page you're on, and pressing it only closes the list, so the open visit or session stays;
 * the button itself is never marked (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md).
 */
export function CardMenu({ cardId, sessionCount, onDelete, current = null }: Props) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(sessionCount);
  const [spent, setSpent] = useState<string | null>(null);
  const known = useRef<Set<string> | null>(null);
  const loading = useRef(false);
  useEffect(() => setCount(sessionCount), [sessionCount]);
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

  // The dollars are read each time the menu opens; nothing shows until they arrive, and nothing when the read fails.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setSpent(null);
    api.tokens(cardId).then(
      (tokens) => {
        // Nothing recorded yet shows no figure, never ≈ $0.00.
        const totals = cardTotals(tokens);
        if (alive) setSpent(totals.turns.recorded > 0 ? approxDollars(totals.dollars) : null);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [open, cardId]);

  // A click anywhere outside closes it.
  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const base = `/cards/${encodeURIComponent(cardId)}`;
  // A page's item: a link, unless it's the page you're on, where it stays put and only closes the list.
  const item = (page: CardMenuPage) => ({
    to: `${base}/${page}`,
    className: styles.item,
    "aria-current": current === page ? ("page" as const) : undefined,
    onClick: (event: ReactMouseEvent) => {
      if (current === page) event.preventDefault();
      setOpen(false);
    },
  });
  return (
    <div
      ref={wrapRef}
      className={styles.wrap}
      // Open, it takes Esc before the chat does (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md).
      data-takes-escape={open || undefined}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
        wrapRef.current?.querySelector("button")?.focus();
      }}
    >
      <button
        type="button"
        className={styles.button}
        aria-label="Card menu"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen(!open)}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M3 5h14M3 10h14M3 15h14" />
        </svg>
      </button>
      {open && (
        <ul id={listId} className={styles.list}>
          <li>
            <Link {...item("history")}>
              <span className={styles.itemName}>History</span>
              <span className={styles.itemNote}>Every lane it&apos;s been in, with times</span>
            </Link>
          </li>
          {count > 0 ? (
            <>
              <li>
                <Link {...item("sessions")}>
                  <span className={styles.itemName}>Sessions</span>
                  <span className={styles.itemFigure}>{count}</span>
                  <span className={styles.itemNote}>Every session this card ran</span>
                </Link>
              </li>
              <li>
                <Link {...item("tokens")}>
                  <span className={styles.itemName}>Tokens</span>
                  {spent ? <span className={styles.itemFigure}>{spent}</span> : null}
                  <span className={styles.itemNote}>What they used, by lane and round</span>
                </Link>
              </li>
            </>
          ) : null}
          <li className={styles.rule} role="separator" />
          <li>
            <button
              type="button"
              className={styles.item}
              data-danger
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
            >
              <span className={styles.itemName}>Delete card</span>
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
