import { useId } from "react";
import { useCardsInProgress } from "./cardsInProgress";
import { HomeProjectHeading } from "./HomeProjectHeading";
import { MiniTile } from "./MiniTile";
import styles from "./InProgressColumn.module.css";

/**
 * Home's In progress column (docs/specs/2026-11-29-cards-in-progress-beside-for-you.md): every project shown, each under
 * a heading with Chat and Ideas (docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md), with its cards from
 * Refine through Ship in lane order. It loads its own data, so the board is read only while Home is open, and keeps
 * loading while a narrow window hides it.
 */
export function InProgressColumn() {
  const { groups, count, loaded, error } = useCardsInProgress();
  const id = useId();

  return (
    <aside className={styles.column} aria-labelledby={id}>
      <div className={styles.heading}>
        <h2 id={id} className={styles.title}>
          In progress
        </h2>
        {loaded && !error && count > 0 ? <span className={styles.count}>{count}</span> : null}
      </div>
      {!loaded ? null : error ? (
        <p className={styles.note}>Couldn't load the cards in progress.</p>
      ) : groups.length === 0 ? (
        <p className={styles.note}>No cards in progress.</p>
      ) : (
        groups.map(({ project, cards, ideas, chats }) => (
          <section key={project.id} className={styles.project} aria-label={project.name}>
            <HomeProjectHeading project={project} chats={chats} ideas={ideas} />
            {cards.length === 0 ? (
              <p className={styles.none}>Nothing in progress.</p>
            ) : (
              <ul className={styles.tiles}>
                {cards.map((card) => (
                  <li key={card.id}>
                    <MiniTile card={card} projectColor={project.color} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))
      )}
    </aside>
  );
}
