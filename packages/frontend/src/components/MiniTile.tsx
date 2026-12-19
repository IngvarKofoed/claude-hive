import { Link } from "react-router";
import { LANES, ordinal, type CardSummary, type ProjectColor, type ProjectIcon } from "@hive/shared";
import { cardBadge, queueLabel } from "./cardBadge";
import { FROM_FOR_YOU } from "./fromForYou";
import { limitWaitLine } from "./waitWords";
import { LaneSteps } from "./LaneSteps";
import { Badge } from "./ui/Badge";
import { ProjectMark } from "./ui/ProjectMark";
import styles from "./MiniTile.module.css";
import { useBackend } from "./backendScope";

interface Props {
  card: CardSummary;
  projectColor: ProjectColor;
  projectIcon: ProjectIcon | null;
}

/**
 * A card in progress in For you's In progress column (docs/specs/2026-11-29-cards-in-progress-beside-for-you.md).
 * The whole tile is one link with For you's location state, so the card page goes back to For you after a lane action
 * as it does from an entry. With nothing to press inside it, it's one Tab stop, and Cmd-click opens a new tab.
 */
export function MiniTile({ card, projectColor, projectIcon }: Props) {
  const { path } = useBackend();
  const laneName = LANES.find((lane) => lane.id === card.lane)?.name ?? card.lane;
  const badge = cardBadge(card);
  const queued = queueLabel(card);
  const waitLine = limitWaitLine(card.waiting);
  // Read as one sentence: "Title, Ship, working, queued 2nd". The strip is aria-hidden.
  const label = [card.title, laneName, badge?.text, card.queuePlace == null ? null : `queued ${ordinal(card.queuePlace)}`, waitLine]
    .filter(Boolean)
    .join(", ");

  return (
    <Link
      to={path(`/cards/${card.id}`)}
      state={FROM_FOR_YOU}
      className={styles.tile}
      data-project-color={projectColor}
      aria-label={label}
    >
      {projectIcon ? (
        <span className={styles.title} data-icon title={card.title}>
          <ProjectMark color={projectColor} icon={projectIcon} size="sm" className={styles.titleIcon} />
          <span className={styles.titleText}>{card.title}</span>
        </span>
      ) : (
        <span className={styles.title} title={card.title}>
          {card.title}
        </span>
      )}
      <span className={styles.meta}>
        <span className={styles.lane}>{laneName}</span>
        <LaneSteps current={card.lane} compact />
        {badge ? (
          <Badge tone={badge.tone} className={styles.badge}>
            {badge.label}
          </Badge>
        ) : null}
      </span>
      {queued ? <span className={styles.queued}>{queued}</span> : null}
      {waitLine ? <span className={styles.waiting}>{waitLine}</span> : null}
    </Link>
  );
}
