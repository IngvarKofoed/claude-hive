import { Link } from "react-router";
import { LANES, type Lane, type LaneInfo } from "@hive/shared";
import { useBackend } from "./backendScope";
import styles from "./LaneSteps.module.css";

export type LaneStatus = "past" | "current" | "future" | "skipped";
type Status = LaneStatus;

/** Where the lane at `index` stands for a card in `current`: a lane before it is past, or skipped when the card passed it. */
export function laneStatus(current: Lane, index: number, skipped: Lane[] = []): LaneStatus {
  const currentIndex = LANES.findIndex((lane) => lane.id === current);
  if (index < currentIndex) return skipped.includes(LANES[index]!.id) ? "skipped" : "past";
  return index === currentIndex ? "current" : "future";
}

const MARKER: Record<Status, string> = { past: "✓ ", current: "● ", future: "", skipped: "– " };

/** Plan, Build, Check and Ship: the lanes that run without you. Done is withYou: false too, but stays grey. */
const handsOff = (lane: LaneInfo) => !lane.withYou && lane.id !== "done";

interface Props {
  current: Lane;
  /** A thin strip without names, for a tile on the Board By project. */
  compact?: boolean;
  /**
   * On the card's band: finished lanes link to themselves, and the lane being looked back at is `viewing`
   * (docs/specs/2026-11-27-card-lane-artifacts.md). Without it, the strip only shows where the card is.
   */
  viewing?: Lane | null;
  navigable?: boolean;
  /** The card a navigable strip links into: its links go to `/cards/<id>` and `/cards/<id>?lane=<lane>`. */
  cardId?: string;
  /**
   * The band sits over the card's lane view, not History, Sessions or Tokens: the current lane links only from a
   * look-back there (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md).
   */
  onLaneView?: boolean;
  /** Lanes the card passed without entering (see skippedLanes): drawn as "– Mockup", never a link. */
  skipped?: Lane[];
  /**
   * The card page's location state, passed along by the strip's links so looking back at a lane keeps it
   * (docs/specs/2026-11-28-back-to-for-you-after-a-lane-action.md). A prop, not useLocation(): a tile renders the
   * strip outside any router.
   */
  linkState?: unknown;
}

/**
 * The lanes, with the card's own marked. A past lane in `skipped` is drawn as skipped.
 * `compact` draws the lanes as a thin strip without names; the lane's name sits beside it there, so screen readers
 * skip the strip.
 */
export function LaneSteps({
  current,
  compact = false,
  viewing = null,
  navigable = false,
  cardId,
  onLaneView = true,
  skipped = [],
  linkState,
}: Props) {
  const { path } = useBackend();
  const statusOf = (index: number): Status => laneStatus(current, index, skipped);

  if (compact) {
    return (
      <ol className={styles.strip} aria-hidden="true">
        {LANES.map((lane, index) => {
          // The thin strip stays as it was: a skipped lane is drawn as a passed one.
          const status = statusOf(index);
          return (
            <li
              key={lane.id}
              className={styles.segment}
              data-status={status === "skipped" ? "past" : status}
              data-hands-off={handsOff(lane) || undefined}
            />
          );
        })}
      </ol>
    );
  }

  const base = cardId === undefined ? null : path(`/cards/${encodeURIComponent(cardId)}`);
  return (
    <ol className={styles.steps} aria-label="Lanes">
      {LANES.map((lane, index) => {
        const status = statusOf(index);
        const label = `${MARKER[status]}${lane.name}`;
        const isViewing = viewing === lane.id;
        // Past lanes always link; the current lane links whenever the lane view isn't what you see: from a look-back,
        // and from History, Sessions and Tokens.
        const target =
          !navigable || base === null || isViewing
            ? null
            : status === "past"
              ? `${base}?lane=${lane.id}`
              : status === "current" && !(onLaneView && viewing === null)
                ? base
                : null;
        return (
          <li
            key={lane.id}
            className={styles.step}
            data-status={status}
            data-viewing={isViewing || undefined}
            aria-current={status === "current" ? "step" : undefined}
          >
            {target ? (
              <Link className={styles.link} to={target} state={linkState}>
                {label}
              </Link>
            ) : isViewing ? (
              <span aria-current="page">{label}</span>
            ) : (
              label
            )}
          </li>
        );
      })}
    </ol>
  );
}
