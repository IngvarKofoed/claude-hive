import { useCallback, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { LANES, canPark, type CardDetail, type Lane } from "@hive/shared";
import { BACKENDS } from "../api/backend";
import { useBackend } from "./backendScope";
import { CardMenu } from "./CardMenu";
import { CardTitle } from "./CardTitle";
import { DeleteCard } from "./DeleteCard";
import { LaneSteps, laneStatus } from "./LaneSteps";
import { ParkCard } from "./ParkCard";
import { queueLabel } from "./cardBadge";
import type { CardPage } from "./cardFrame";
import { usePhone } from "./phone";
import { skippedLanes } from "./skippedLanes";
import { Badge } from "./ui/Badge";
import { ProjectMark } from "./ui/ProjectMark";
import { Sheet } from "./ui/Sheet";
import styles from "./CardBand.module.css";

interface Props {
  detail: CardDetail;
  /** The card was deleted, here or in another tab. */
  gone: boolean;
  /** Read the card again, after a refused delete or a park. */
  reload: () => Promise<void>;
  /** The card was parked from ☰ and read again: the frame goes back to Home when the card was opened from there. */
  onParked: () => void;
  /** The page the band sits over. */
  page: CardPage;
  /** The finished lane being looked back at, or null. */
  viewing: Lane | null;
  /** The page's location state, passed on by the title's and the strip's links. */
  linkState: unknown;
}

/** The card's machine, after its project's name, only while the page has more than one backend. */
function MachineName() {
  const { backend, machine } = useBackend();
  if (BACKENDS.length < 2 || !backend.label) return null;
  return <span className={styles.machine}>{machine}</span>;
}

/**
 * The card's top band, the same on its lane view, History, Sessions and Tokens: the project, the title, the badge, the
 * lane strip and the ☰ with Park and Delete card (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md).
 * It asks one question at a time: choosing Park closes an idle Delete question and the other way round, and while
 * either's call runs ☰ greys both, so the running question stays up
 * (docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md, The band).
 */
export function CardBand({ detail, gone, reload, onParked, page, viewing, linkState }: Props) {
  // The question ☰ opened: Delete card's or Park's.
  const [asking, setAsking] = useState<"delete" | "park" | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [parking, setParking] = useState(false);
  const busy = deleting || parking;
  const ask = (which: "delete" | "park") => {
    if (!busy) setAsking(which);
  };
  // Each closes only its own question, so a late close never drops the other one.
  const closeDelete = useCallback(() => setAsking((now) => (now === "delete" ? null : now)), []);
  const closePark = useCallback(() => setAsking((now) => (now === "park" ? null : now)), []);
  const onPark = canPark(detail.lane) ? () => ask("park") : undefined;
  const questions = (
    <>
      <DeleteCard
        detail={detail} gone={gone} confirming={asking === "delete"} onClose={closeDelete}
        onRefresh={() => void reload()} onBusy={setDeleting}
      />
      <ParkCard
        detail={detail} open={asking === "park"} onClose={closePark} onBusy={setParking} reload={reload}
        onParked={onParked}
      />
    </>
  );
  const phone = usePhone();
  if (phone) {
    return (
      <PhoneBand
        detail={detail} page={page} viewing={viewing} linkState={linkState} onDelete={() => ask("delete")}
        onPark={onPark} busy={busy}
      >
        {questions}
      </PhoneBand>
    );
  }
  return (
    <div className={styles.top}>
      <div className={styles.titleGroup}>
        <span className={styles.project} title={detail.projectName} data-icon={detail.projectIcon ? "" : undefined}>
          <ProjectMark color={detail.projectColor} icon={detail.projectIcon} size="sm" />
          <span className={styles.projectName}>{detail.projectName}</span>
          <MachineName />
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
          onDelete={() => ask("delete")}
          onPark={onPark}
          busy={busy}
          current={page === "lane" ? null : page}
        />
        {questions}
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
  detail, page, viewing, linkState, onDelete, onPark, busy, children,
}: {
  detail: CardDetail;
  page: CardPage;
  viewing: Lane | null;
  linkState: unknown;
  onDelete: () => void;
  onPark: (() => void) | undefined;
  busy: boolean;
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
          <ProjectMark color={detail.projectColor} icon={detail.projectIcon} size="sm" />
          <span>{detail.projectName}</span>
          <MachineName />
        </span>
        <CardMenu
          cardId={detail.id}
          sessionCount={detail.sessionCount}
          onDelete={onDelete}
          onPark={onPark}
          busy={busy}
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
  const { path } = useBackend();
  const base = path(`/cards/${encodeURIComponent(detail.id)}`);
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
