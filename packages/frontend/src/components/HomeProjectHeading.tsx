import type { FocusEvent, KeyboardEvent, PointerEvent } from "react";
import type { ProjectChatSummary, ProjectSummary } from "@hive/shared";
import { Link } from "react-router";
import { useLastChat } from "./lastChat";
import { ASKING_LABEL, chatPath } from "./ProjectHeading";
import { ProjectMark } from "./ui/ProjectMark";
import styles from "./HomeProjectHeading.module.css";
import { useBackend } from "./backendScope";

interface Props {
  project: ProjectSummary;
  /** The project's chats: Chat shows ● while one asks, and opens the chat that asks or the one last opened (see chatPath). */
  chats: ProjectChatSummary[];
  /** How many of the project's cards are in Ideas. */
  ideas: number;
  /** The grip that moves the project; left out while the column shows fewer than two projects. */
  grip?: HeadingGrip;
}

/** What the column hands the heading's grip (docs/specs/2026-12-02-project-sorting-order.md, Home: the grip). */
export interface HeadingGrip {
  ref?: (element: HTMLButtonElement | null) => void;
  onPointerDown?: (event: PointerEvent<HTMLButtonElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onBlur?: (event: FocusEvent<HTMLButtonElement>) => void;
  /** The id of the line that says how to move a project with the keys. */
  describedBy?: string;
  /** The project is picked up or dragged: the grip stays shown. */
  lifted?: boolean;
}

// Six dots in two columns, drawn in the grip's text color.
const GRIP_DOTS = [4, 8, 12].flatMap((y) => [3, 7].map((x) => ({ x, y })));

/** The grip's six dots, shared with Settings → Hives' rows (components/settings/BackendPanel.tsx). */
export function GripDots({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 10 16" aria-hidden="true" focusable="false">
      {GRIP_DOTS.map(({ x, y }) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.25" />
      ))}
    </svg>
  );
}

/**
 * A project's heading in Home's In progress column (docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md):
 * its dot and name, then Chat and Ideas as links, so Cmd-click opens a new tab as the mini tiles under it do. With a
 * `grip`, a six-dot button sits in the gutter left of the dot, and moves the project (docs/specs/2026-12-02-project-sorting-order.md).
 */
export function HomeProjectHeading({ project, chats, ideas, grip }: Props) {
  const { path } = useBackend();
  const asking = chats.some((chat) => chat.state === "asking");
  const lastId = useLastChat(project.id);

  return (
    <div className={styles.heading}>
      {grip ? (
        <button
          type="button"
          ref={grip.ref}
          className={styles.grip}
          aria-label={`Move ${project.name}`}
          title="Drag to change the order of projects"
          aria-describedby={grip.describedBy}
          data-lifted={grip.lifted || undefined}
          onPointerDown={grip.onPointerDown}
          onKeyDown={grip.onKeyDown}
          onBlur={grip.onBlur}
        >
          <GripDots className={styles.dots} />
        </button>
      ) : null}
      <h3 className={styles.name}>
        <ProjectMark color={project.color} icon={project.icon} size="md" />
        <span>{project.name}</span>
      </h3>
      <Link
        className={styles.link}
        to={path(chatPath(project.id, chats, lastId))}
        data-asks={asking || undefined}
        aria-label={asking ? ASKING_LABEL : undefined}
        title={asking ? ASKING_LABEL : undefined}
      >
        Chat{asking ? <span aria-hidden="true"> ●</span> : null}
      </Link>
      <Link
        className={styles.link}
        to={path(`/projects/${project.id}/ideas`)}
        aria-label={ideas > 0 ? `Ideas, ${ideas}` : undefined}
      >
        Ideas{ideas > 0 ? <span className={styles.count}>{ideas}</span> : null}
      </Link>
    </div>
  );
}
