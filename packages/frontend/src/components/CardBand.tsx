import { useCallback, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { LANES, type CardDetail, type Lane } from "@hive/shared";
import { CardMenu } from "./CardMenu";
import { CardTitle } from "./CardTitle";
import { DeleteCard } from "./DeleteCard";
import { LaneSteps, laneStatus } from "./LaneSteps";
import { queueLabel } from "./cardBadge";
import type { CardPage } from "./cardFrame";
import { usePhone } from "./phone";
import { skippedLanes } from "./skippedLanes";
import { Badge } from "./ui/Badge";
import { ProjectDot } from "./ui/ProjectDot";
import { Sheet } from "./ui/Sheet";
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
  const phone = usePhone();
  if (phone) {
    return (
      <PhoneBand detail={detail} page={page} viewing={viewing} linkState={linkState} onDelete={() => setConfirming(true)}>
        <DeleteCard
          detail={detail} gone={gone} confirming={confirming} onClose={closeConfirm}
          onRefresh={() => void reload()}
        />
      </PhoneBand>
    );
  }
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
        <CardBadge detail={detail} />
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

/** An idea waits for Start, and a landed card needs nothing from you: no badge, as on the board. */
function CardBadge({ detail }: { detail: CardDetail }) {
  if (detail.lane === "ideas" || detail.lane === "done") return null;
  if (detail.state === "working") {
    return (
      <>
        <Badge tone="working">▶ working</Badge>
        {queueLabel(detail) ? <span className={styles.queued}>{queueLabel(detail)}</span> : null}
      </>
    );
  }
  return <Badge tone="needs-you">● needs you</Badge>;
}

/**
 * The band on the phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Card page): the project and
 * the card's ☰, then the title in full, wrapping, then the thin lane strip with the lane's name as a button and the
 * badge. The name opens the Lanes sheet. It scrolls away with the page.
 */
function PhoneBand({
  detail, page, viewing, linkState, onDelete, children,
}: {
  detail: CardDetail;
  page: CardPage;
  viewing: Lane | null;
  linkState: unknown;
  onDelete: () => void;
  children: ReactNode;
}) {
  const [lanesOpen, setLanesOpen] = useState(false);
  const skipped = skippedLanes(detail);
  const shown = viewing ?? detail.lane;
  const name = LANES.find((lane) => lane.id === shown)?.name ?? shown;
  return (
    <div className={styles.phone} data-project-color={detail.projectColor}>
      <div className={styles.phoneTop}>
        <span className={styles.phoneProject}>
          <ProjectDot color={detail.projectColor} />
          <span>{detail.projectName}</span>
        </span>
        <CardMenu
          cardId={detail.id}
          sessionCount={detail.sessionCount}
          onDelete={onDelete}
          current={page === "lane" ? null : page}
          details={{ projectName: detail.projectName, branch: detail.branch, worktreePath: detail.worktreePath }}
        />
      </div>
      <CardTitle
        cardId={detail.id}
        title={detail.title}
        projectName={detail.projectName}
        branch={detail.branch}
        worktreePath={detail.worktreePath}
        linkState={linkState}
      />
      <div className={styles.phoneLane}>
        <LaneSteps current={detail.lane} compact skipped={skipped} />
        <button
          type="button"
          className={styles.laneButton}
          aria-haspopup="dialog"
          aria-label={viewing ? `Lanes: looking back at ${name}` : `Lanes: ${name}`}
          onClick={() => setLanesOpen(true)}
        >
          {name} <span aria-hidden="true">▾</span>
        </button>
        <CardBadge detail={detail} />
      </div>
      {children}
      <Sheet open={lanesOpen} onClose={() => setLanesOpen(false)} title="Lanes">
        <LaneList
          detail={detail}
          viewing={viewing}
          onLaneView={page === "lane"}
          linkState={linkState}
          onDone={() => setLanesOpen(false)}
        />
      </Sheet>
    </div>
  );
}

/**
 * The Lanes sheet's list: a finished lane opens its look-back, the current one closes the sheet, or goes back to it from
 * a look-back or another of the card's pages; lanes still to come and skipped ones are only words.
 */
function LaneList({
  detail, viewing, onLaneView, linkState, onDone,
}: {
  detail: CardDetail;
  viewing: Lane | null;
  onLaneView: boolean;
  linkState: unknown;
  onDone: () => void;
}) {
  const base = `/cards/${encodeURIComponent(detail.id)}`;
  const skipped = skippedLanes(detail);
  return (
    <ol className={styles.laneList}>
      {LANES.map((lane, index) => {
        const status = laneStatus(detail.lane, index, skipped);
        const isViewing = viewing === lane.id;
        const note = status === "current" ? <span className={styles.laneNote}>Now</span> : isViewing ? <span className={styles.laneNote}>Looking back</span> : null;
        if (status === "past" && !isViewing) {
          return (
            <li key={lane.id}>
              <Link className={styles.laneItem} data-status="past" to={`${base}?lane=${lane.id}`} state={linkState} onClick={onDone}>
                {lane.name}
              </Link>
            </li>
          );
        }
        if (status === "current") {
          return (
            <li key={lane.id}>
              {onLaneView && viewing === null ? (
                <button type="button" className={styles.laneItem} data-status="current" aria-current="step" onClick={onDone}>
                  {lane.name}
                  {note}
                </button>
              ) : (
                <Link className={styles.laneItem} data-status="current" aria-current="step" to={base} state={linkState} onClick={onDone}>
                  {lane.name}
                  {note}
                </Link>
              )}
            </li>
          );
        }
        return (
          <li key={lane.id} className={styles.laneItem} data-status={status} data-viewing={isViewing || undefined}>
            {lane.name}
            {note}
          </li>
        );
      })}
    </ol>
  );
}
