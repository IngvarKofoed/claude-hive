import type { HTMLAttributes, ReactNode } from "react";
import styles from "./Panel.module.css";

interface Props extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title?: ReactNode;
  tone?: "default" | "warning";
  /** The title's heading level: 2 by default, 3 for a panel under a page's own h2, as on Settings. */
  level?: 2 | 3;
}

export function Panel({ title, tone = "default", level = 2, children, className, ...rest }: Props) {
  const Heading = level === 3 ? "h3" : "h2";
  return (
    <section {...rest} className={[styles.panel, className].filter(Boolean).join(" ")} data-tone={tone}>
      {title ? <Heading className={styles.title}>{title}</Heading> : null}
      {children}
    </section>
  );
}
