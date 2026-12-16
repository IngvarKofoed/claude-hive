import type { ProjectColor, ProjectIcon } from "@hive/shared";
import { LucideIcon } from "./LucideIcon";
import { ProjectDot } from "./ProjectDot";
import styles from "./ProjectMark.module.css";

export type ProjectMarkSize = "sm" | "md" | "lg";

/**
 * A project's mark (docs/specs/2026-12-15-icons-for-projects.md): its Lucide icon in the project's color when it has
 * one, its dot otherwise. Every place that marks a project draws it through here, never by hand. `size` is the icon's
 * (`--project-icon-size-sm`, `--project-icon-size`, `--project-icon-size-lg`); `boxed` puts a dot in a box as wide as
 * that icon, so names line up in a list where some projects have one and some don't. Decorative, like the dot: the
 * project's name is always beside it.
 */
export function ProjectMark({
  color,
  icon,
  size = "md",
  boxed = false,
  className,
}: {
  color: ProjectColor;
  icon: ProjectIcon | null;
  size?: ProjectMarkSize;
  boxed?: boolean;
  className?: string;
}) {
  const classes = (...names: (string | undefined)[]) => names.filter(Boolean).join(" ");
  if (icon) {
    return (
      <span className={classes(styles.icon, styles[size], className)} data-project-color={color} aria-hidden="true">
        <LucideIcon node={icon.node} />
      </span>
    );
  }
  if (!boxed) return <ProjectDot color={color} className={className} />;
  return (
    <span className={classes(styles.box, styles[size], className)} aria-hidden="true">
      <ProjectDot color={color} />
    </span>
  );
}
