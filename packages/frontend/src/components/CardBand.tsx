import { useCallback, useState } from "react";
import type { CardDetail, Lane } from "@hive/shared";
import { CardMenu } from "./CardMenu";
import { CardTitle } from "./CardTitle";
import { DeleteCard } from "./DeleteCard";
import { LaneSteps } from "./LaneSteps";
import { queueLabel } from "./cardBadge";
import type { CardPage } from "./cardFrame";
import { skippedLanes } from "./skippedLanes";
import { Badge } from "./ui/Badge";
import { ProjectDot } from "./ui/ProjectDot";
import styles from "./CardBand.module.css";

interface Props {
  detail: CardDetail;
  /** The card was deleted, here or in another tab. */
  gone: boolean;
  /** Read the card again, after a refused delete. */
  reload: () => Promise<void>;
  /** The page the band sits over. */
  page: CardPage;
  /** The finished lane being looked back at, or null. */
  viewing: Lane | null;
  /** The page's location state, passed on by the title's and the strip's links. */
  linkState: unknown;
}

/**
 * The card's top band, the same on its lane view, History, Sessions and Tokens: the project, the title, the badge, the
 * lane strip and the ☰ with Delete card (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md).
 */
export function CardBand({ detail, gone, reload, page, viewing, linkState }: Props) {
  // The delete confirm row, opened by the ☰ menu's Delete card.
  const [confirming, setConfirming] = useState(false);
  const closeConfirm = useCallback(() => setConfirming(false), []);
  return (
    <div className={styles.top}>
      <div className={styles.titleGroup}>
        <span className={styles.project} title={detail.projectName}>
          <ProjectDot color={detail.projectColor} />
          <span className={styles.projectName}>{detail.projectName}</span>
        </span>
        <CardTitle
          cardId={detail.id}
          title={detail.title}
          projectName={detail.projectName}
          branch={detail.branch}
          worktreePath={detail.worktreePath}
          linkState={linkState}
        />
        {/* An idea waits for Start, and a landed card needs nothing from you: no badge, as on the board. */}
        {detail.lane === "ideas" || detail.lane === "done" ? null : detail.state === "working" ? (
          <>
            <Badge tone="working">▶ working</Badge>
            {queueLabel(detail) ? <span className={styles.queued}>{queueLabel(detail)}</span> : null}
          </>
        ) : (
          <Badge tone="needs-you">● needs you</Badge>
        )}
      </div>
      <div className={styles.endGroup}>
        <LaneSteps
          current={detail.lane}
          viewing={viewing}
          navigable
          cardId={detail.id}
          onLaneView={page === "lane"}
          skipped={skippedLanes(detail)}
          linkState={linkState}
        />
        <CardMenu
          cardId={detail.id}
          sessionCount={detail.sessionCount}
          onDelete={() => setConfirming(true)}
          current={page === "lane" ? null : page}
        />
        <DeleteCard
          detail={detail} gone={gone} confirming={confirming} onClose={closeConfirm}
          onRefresh={() => void reload()}
        />
      </div>
    </div>
  );
}
