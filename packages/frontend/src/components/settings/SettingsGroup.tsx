import { useId, type ReactNode } from "react";
import styles from "./SettingsGroup.module.css";

interface Props {
  /** Set where a link scrolls to the group, as Your iPhone's to Other devices. */
  id?: string;
  title: string;
  /** One line, beside the title. */
  description: string;
  children: ReactNode;
}

/**
 * One of Settings' groups (docs/specs/2026-12-08-organize-settings.md, The page): an h2 with a muted line beside it
 * and a rule under them, then the group's level-3 panels.
 */
export function SettingsGroup({ id, title, description, children }: Props) {
  const headingId = useId();
  return (
    <section id={id} aria-labelledby={headingId} className={styles.group}>
      <div className={styles.head}>
        <h2 id={headingId} className={styles.title}>
          {title}
        </h2>
        <p className={styles.description}>{description}</p>
      </div>
      {children}
    </section>
  );
}
