import { useId, type ReactNode } from "react";
import type { ProgressGroup } from "./cardsInProgress";
import type { Backend } from "../api/backend";
import { BackendScope } from "./backendScope";
import { useBackendNames } from "./backendNames";
import { useBackendReach } from "./backendReach";
import { useHiveUpdating } from "./hiveUpdates";
import { usePhone } from "./phone";
import { useCardsInProgress } from "./cardsInProgress";
import { HomeProjectHeading } from "./HomeProjectHeading";
import { MiniTile } from "./MiniTile";
import { useProjectReorder } from "./useProjectReorder";
import styles from "./InProgressColumn.module.css";

/**
 * Home's In progress column (docs/specs/2026-11-29-cards-in-progress-beside-for-you.md): every project shown, each under
 * a heading with Chat and Ideas (docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md), with its cards from
 * Refine through Ship in lane order. It loads its own data, so the board is read only while Home is open, and keeps
 * loading while a narrow window hides it. A heading's grip moves its project, with the pointer or the keys
 * (docs/specs/2026-12-02-project-sorting-order.md): the column folds to its headings while a move is on. With more than
 * one backend the projects sit in machine groups, each under its machine's shown name and in its backend's scope, and a
 * project moves only within its group (docs/specs/2026-12-19-several-backends-in-one-page.md, Home).
 */
export function InProgressColumn() {
  const { groups, machines, count, loaded, error, reorder, saveError } = useCardsInProgress();
  const move = useProjectReorder(groups, reorder);
  const id = useId();
  const { nameOf } = useBackendNames();
  // Projects are moved on a wide window: the phone shows no grip.
  const phone = usePhone();

  const section = ({ project, cards, ideas, chats }: ProgressGroup) => (
    <section
      key={project.id}
      ref={move.sectionRef(project.id)}
      className={styles.project}
      aria-label={project.name}
      data-slot={move.slotId === project.id || undefined}
      data-lifted={move.liftedId === project.id || undefined}
    >
      <HomeProjectHeading project={project} chats={chats} ideas={ideas} grip={phone ? undefined : move.grip(project.id)} />
      {cards.length === 0 ? (
        <p className={styles.none}>Nothing in progress.</p>
      ) : (
        <ul className={styles.tiles}>
          {cards.map((card) => (
            <li key={card.id}>
              <MiniTile card={card} projectColor={project.color} projectIcon={project.icon} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <aside {...move.columnProps} className={styles.column} aria-labelledby={id}>
      <div className={styles.heading}>
        <h2 id={id} className={styles.title}>
          In progress
        </h2>
        {loaded && !error && count > 0 ? <span className={styles.count}>{count}</span> : null}
      </div>
      {saveError ? (
        <p role="alert" className={styles.saveError}>
          Couldn't save the order: {saveError}. The projects are back where they were.
        </p>
      ) : null}
      {!loaded ? null : error ? (
        <p className={styles.note}>Couldn't load the cards in progress.</p>
      ) : machines.length === 1 ? (
        move.groups.length === 0 ? (
          <p className={styles.note}>No cards in progress.</p>
        ) : (
          <BackendScope backend={machines[0]!.backend} rows>
            {move.groups.map((group) => section(group))}
          </BackendScope>
        )
      ) : (
        machines.map(({ backend, answered, loading }) => (
          <MachineProgressBlock
            key={backend.base}
            backend={backend}
            label={nameOf(backend)}
            answered={answered}
            loading={loading}
            drawn={move.groups.filter((group) => group.backend.base === backend.base)}
            section={section}
          />
        ))
      )}
      {move.copy ? (
        <div ref={move.copyRef} className={styles.lifted} aria-hidden="true" inert>
          <BackendScope backend={move.copy.backend}>
            <HomeProjectHeading
              project={move.copy.project}
              chats={move.copy.chats}
              ideas={move.copy.ideas}
              grip={{ lifted: true }}
            />
          </BackendScope>
        </div>
      ) : null}
      {move.groups.length > 1 && !phone ? (
        <>
          <p id={move.helpId} className={styles.hidden}>
            {move.help}
          </p>
          <p className={styles.hidden} aria-live="polite">
            {move.announcement}
          </p>
        </>
      ) : null}
    </aside>
  );
}

/**
 * One machine's heading and body while the page has several backends. A machine that can't be reached and isn't
 * updating reads "<name> offline" on its heading, with no sentence under it when it never answered
 * (docs/specs/2026-12-21-quieter-can-t-reach-line.md).
 */
function MachineProgressBlock({
  backend,
  label,
  answered,
  loading,
  drawn,
  section,
}: {
  backend: Backend;
  label: string;
  answered: boolean;
  loading: boolean;
  drawn: ProgressGroup[];
  section: (group: ProgressGroup) => ReactNode;
}) {
  const reach = useBackendReach(backend);
  const updating = useHiveUpdating(backend);
  const offline = reach.reach === "unreachable" && !updating;
  return (
    <BackendScope backend={backend} rows>
      <h3 className={styles.machine}>
        {label}
        {offline ? (
          <>
            {" "}
            <span className={styles.offline}>offline</span>
          </>
        ) : null}
      </h3>
      {loading ? null : !answered ? (
        offline ? null : <p className={styles.note}>Couldn't load {label}'s cards.</p>
      ) : drawn.length === 0 ? (
        <p className={styles.note}>No cards in progress.</p>
      ) : (
        drawn.map((group) => section(group))
      )}
    </BackendScope>
  );
}
