import { useId } from "react";
import { useCardsInProgress } from "./cardsInProgress";
import { MiniTile } from "./MiniTile";
import { ProjectDot } from "./ui/ProjectDot";
import styles from "./InProgressColumn.module.css";

/**
 * For you's In progress column (docs/specs/2026-11-29-cards-in-progress-beside-for-you.md): every card from Refine
 * through Ship in the projects shown, by project and in lane order. It loads its own data, so the board is read only
 * while For you is open, and keeps loading while a narrow window hides it.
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
      ) : count === 0 ? (
        <p className={styles.note}>No cards in progress.</p>
      ) : (
        groups.map(({ project, cards }) => (
          <section key={project.id} className={styles.project} aria-label={project.name}>
            <h3 className={styles.projectName} data-project-color={project.color}>
              <ProjectDot color={project.color} className={styles.dot} />
              {project.name}
            </h3>
            <ul className={styles.tiles}>
              {cards.map((card) => (
                <li key={card.id}>
                  <MiniTile card={card} projectColor={project.color} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </aside>
  );
}
