import type { ProjectColor } from "@hive/shared";
import styles from "./ProjectDot.module.css";

/** A project's color as a small dot. Decorative: the project's name is always beside it. */
export function ProjectDot({ color, className }: { color: ProjectColor; className?: string }) {
  return (
    <span
      className={[styles.dot, className].filter(Boolean).join(" ")}
      data-project-color={color}
      aria-hidden="true"
    />
  );
}
