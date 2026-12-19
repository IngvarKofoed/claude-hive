import { useId } from "react";
import { Link } from "react-router";
import { usePhone } from "./phone";
import styles from "./CardTitle.module.css";
import { useBackend } from "./backendScope";

interface Props {
  cardId: string;
  title: string;
  projectName: string;
  branch: string | null;
  worktreePath: string | null;
  /** The page's location state, passed on so the card's lane view still knows it was opened from Home. */
  linkState?: unknown;
}

/**
 * The card's title, at the top of every page of the card. It opens the card on its current lane, from History,
 * Sessions, Tokens and a look-back alike; on the lane view itself it links to the page you're on
 * (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md). Its project, branch and worktree path sit in a
 * hover card that also opens on keyboard focus (docs/specs/2026-11-28-more-room-for-the-card-page-s-columns.md). The
 * title is one line, cut with "…", and the hover card's first line is the whole title
 * (docs/specs/2026-11-29-one-line-title-on-the-card-page.md). On the phone the title wraps and reads in full, and its
 * details live in the card's ☰ (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Touch).
 */
export function CardTitle({ cardId, title, projectName, branch, worktreePath, linkState }: Props) {
  const { path } = useBackend();
  const id = useId();
  const phone = usePhone();
  if (phone) {
    return (
      <h1 className={styles.phoneTitle}>
        <Link className={styles.link} to={path(`/cards/${encodeURIComponent(cardId)}`)} state={linkState}>
          {title}
        </Link>
      </h1>
    );
  }
  return (
    <div className={styles.wrap}>
      <h1 className={styles.title}>
        <Link
          className={`${styles.link} ${styles.line}`}
          to={path(`/cards/${encodeURIComponent(cardId)}`)}
          state={linkState}
          aria-describedby={id}
        >
          {title}
        </Link>
      </h1>
      <div className={styles.box} role="tooltip" id={id}>
        <div className={styles.card}>
          <p className={styles.boxTitle} aria-hidden="true">
            {title}
          </p>
          <p>{projectName}</p>
          {branch !== null ? <p className={styles.mono}>{branch}</p> : null}
          {worktreePath !== null ? <p className={`${styles.mono} ${styles.path}`}>{worktreePath}</p> : null}
        </div>
      </div>
    </div>
  );
}
