import { useId } from "react";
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
 * (docs/specs/2026-12-02-project-sorting-order.md): the column folds to its headings while a move is on.
 */
export function InProgressColumn() {
  const { groups, count, loaded, error, reorder, saveError } = useCardsInProgress();
  const move = useProjectReorder(groups, reorder);
  const id = useId();
  // Projects are moved on a wide window: the phone shows no grip.
  const phone = usePhone();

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
      ) : move.groups.length === 0 ? (
        <p className={styles.note}>No cards in progress.</p>
      ) : (
        move.groups.map(({ project, cards, ideas, chats }) => (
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
        ))
      )}
      {move.copy ? (
        <div ref={move.copyRef} className={styles.lifted} aria-hidden="true" inert>
          <HomeProjectHeading
            project={move.copy.project}
            chats={move.copy.chats}
            ideas={move.copy.ideas}
            grip={{ lifted: true }}
          />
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
