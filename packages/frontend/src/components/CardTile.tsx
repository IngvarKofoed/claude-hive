import { useEffect, useState, type DragEvent, type MouseEvent } from "react";
import { LANES, startWaitReason, stillWaits, type BinEntry, type CardSummary, type ChainEntry, type ProjectColor, type ProjectIcon } from "@hive/shared";
import { useBackend } from "./backendScope";
import { cardBadge, queueLabel } from "./cardBadge";
import { deleteQuestion } from "./deleteText";
import { limitWaitLine } from "./waitWords";
import { LaneSteps } from "./LaneSteps";
import { ChainList, WaitsForLine } from "./WaitsForLine";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { ProjectMark } from "./ui/ProjectMark";
import styles from "./CardTile.module.css";

interface Props {
  card: CardSummary;
  /** Its project's color: the stripe down the tile's left edge. */
  projectColor: ProjectColor;
  /** Its project's icon, drawn before the title; null keeps the stripe alone. */
  projectIcon: ProjectIcon | null;
  onOpen?: (card: CardSummary) => void;
  /** Given only where an idea can be dropped on Refine (By lane): without it, no tile is draggable. */
  onDragStart?: (card: CardSummary, event: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  /** The card went to the bin from this tile. */
  onDeleted?: (card: CardSummary, entry: BinEntry) => void;
  /** Show the lane's name and strip, where no column names the lane (By project). */
  showLane?: boolean;
  /** Start an idea: the same move to Refine as the drag. Shown on ideas only. */
  onStart?: (card: CardSummary) => Promise<void>;
  /** The smaller tile of Board's Compact By lane: the badge as its symbol, the title clamped to two lines. */
  compact?: boolean;
  /** The ideas that wait for this card, directly or through others: the delete question names them and sends their ids. */
  chain?: ChainEntry[];
}

export function CardTile({ card, projectColor, projectIcon, onOpen, onDragStart, onDragEnd, onDeleted, showLane = false, onStart, compact = false, chain = [] }: Props) {
  const { api } = useBackend();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  // An idea that waits for another card can't start, so it can't be dragged to Refine either.
  const waits = card.lane === "ideas" && stillWaits(card.waitsFor);
  const waitReason = waits && card.waitsFor?.title ? startWaitReason(card.waitsFor.title) : undefined;
  const draggable = card.lane === "ideas" && !waits && !confirming && onDragStart !== undefined;
  const startable = card.lane === "ideas" && onStart !== undefined;
  const badge = cardBadge(card);
  const queued = queueLabel(card);
  const waitLine = limitWaitLine(card.waiting);
  const laneName = LANES.find((lane) => lane.id === card.lane)?.name ?? card.lane;

  async function start() {
    if (!onStart) return;
    setStarting(true);
    try {
      await onStart(card);
    } finally {
      setStarting(false);
    }
  }

  async function remove() {
    setDeleting(true);
    setDeleteError(null);
    try {
      const { entry } = await api.deleteCard(card.id, chain.map((e) => e.id));
      onDeleted?.(card, entry);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Could not delete the card.");
      setDeleting(false);
    }
  }

  // A click on the tile opens the card unless it is on a control (the title opens it itself) or ends a
  // text selection made on this tile (docs/specs/2026-11-29-open-a-card-from-its-title-in-for-you-an.md).
  function openFromTile(event: MouseEvent<HTMLElement>) {
    if (!onOpen) return;
    const control = (event.target as Element).closest("button, a, input, textarea, select, [data-tile-keep]");
    if (control && event.currentTarget.contains(control)) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
    onOpen(card);
  }

  // Escape closes the question with nothing done, wherever the focus is.
  useEffect(() => {
    if (!confirming || deleting) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setConfirming(false);
      setDeleteError(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming, deleting]);

  return (
    <article
      className={styles.tile}
      data-project-color={projectColor}
      data-compact={compact || undefined}
      data-draggable={draggable || undefined}
      data-opens={onOpen ? true : undefined}
      onClick={openFromTile}
      draggable={draggable}
      onDragStart={draggable ? (event) => onDragStart?.(card, event) : undefined}
      onDragEnd={draggable ? () => onDragEnd?.() : undefined}
    >
      {/* Every card opens, an idea too: its page is where its title and text are edited
          (docs/specs/2026-11-27-card-lane-artifacts.md). */}
      <button
        type="button"
        className={styles.title}
        title={compact ? card.title : undefined}
        data-icon={projectIcon ? "" : undefined}
        onClick={() => onOpen?.(card)}
      >
        {projectIcon ? <ProjectMark color={projectColor} icon={projectIcon} size="sm" className={styles.titleIcon} /> : null}
        {compact ? (
          <span className={styles.titleText}>{card.title}</span>
        ) : projectIcon ? (
          <span className={styles.titleLabel}>{card.title}</span>
        ) : (
          card.title
        )}
      </button>
      {card.lane === "ideas" && card.waitsFor ? <WaitsForLine link={card.waitsFor} /> : null}
      {showLane ? (
        <div className={styles.lane}>
          <span className={styles.laneName}>{laneName}</span>
          <LaneSteps current={card.lane} compact />
        </div>
      ) : null}
      {confirming ? (
        <div className={styles.confirm} data-tile-keep data-takes-escape role="group" aria-label="Delete this card">
          <p className={styles.question}>{deleteQuestion(card, "tile", chain)}</p>
          <ChainList chain={chain} />
          <div className={styles.actions}>
            <Button compact variant="primary" disabled={deleting} onClick={() => void remove()}>
              {deleting ? "Deleting…" : "Delete"}
            </Button>
            <Button compact disabled={deleting} onClick={() => { setConfirming(false); setDeleteError(null); }}>
              Cancel
            </Button>
          </div>
          {deleteError ? (
            <p className={styles.error} role="alert">
              {deleteError}
            </p>
          ) : null}
        </div>
      ) : (
        <div className={styles.meta}>
          {/* Start sits at the left and Delete at the far right, so aiming for one doesn't hit the other. */}
          {startable ? (
            <Button
              compact
              variant="primary"
              className={styles.start}
              disabled={starting || waits}
              title={waitReason}
              onClick={() => void start()}
            >
              Start
            </Button>
          ) : null}
          {badge ? (
            compact && badge.symbol ? (
              <Badge
                compact
                tone={badge.tone}
                role="img"
                aria-label={queued ? `${badge.text} · ${queued}` : badge.text}
                title={queued ? `${badge.text} · ${queued}` : badge.text}
              >
                {badge.symbol}
              </Badge>
            ) : (
              <>
                <Badge compact={compact} tone={badge.tone}>
                  {badge.label}
                </Badge>
                {queued ? <span className={styles.queued}>{queued}</span> : null}
              </>
            )
          ) : null}
          <button type="button" className={styles.delete} onClick={() => setConfirming(true)}>
            Delete
          </button>
        </div>
      )}
      {waitLine ? <p className={styles.waiting}>{waitLine}</p> : null}
      {card.moveError ? (
        <p className={styles.error} role="alert">
          {card.moveError}
        </p>
      ) : null}
    </article>
  );
}
