import type { BoardResponse, ProjectChatSummary, ProjectSummary } from "@hive/shared";
import { TrustWarning } from "./TrustWarning";
import { Button } from "./ui/Button";
import { ProjectDot } from "./ui/ProjectDot";
import styles from "./ProjectHeading.module.css";

interface Props {
  project: ProjectSummary;
  onBoard: (board: BoardResponse) => void;
  /** Board's Compact By lane: the path on one line, cut short, with the full path as its title. */
  compact?: boolean;
  /** This project's chats: the Chat button shows ● while one of them asks. */
  chats?: ProjectChatSummary[];
  /** Open a path: the Chat button's page. */
  onChat?: (path: string) => void;
}

/** What Chat opens: the chat that asks, if there is one, and otherwise a new chat. */
export function chatPath(projectId: string, chats: ProjectChatSummary[]): string {
  const asking = chats.find((chat) => chat.state === "asking");
  return asking ? `/projects/${projectId}/chat/${asking.id}` : `/projects/${projectId}/chat`;
}

/** What Chat is called while one of the project's chats asks: on the Board's heading and on Home's. */
export const ASKING_LABEL = "Chat, a question waits";

/**
 * A project's color dot, name and path, its Chat button, and the trust warning when its folder isn't trusted. Both
 * board layouts use it.
 */
export function ProjectHeading({ project, onBoard, compact = false, chats = [], onChat }: Props) {
  const asking = chats.some((chat) => chat.state === "asking");

  return (
    <div className={styles.heading} data-compact={compact || undefined}>
      <div className={styles.top}>
        <h2 className={styles.name}>
          <ProjectDot color={project.color} />
          <span className={styles.nameText}>{project.name}</span>
        </h2>
        <Button
          compact
          variant="ghost"
          aria-label={asking ? ASKING_LABEL : undefined}
          title={asking ? ASKING_LABEL : undefined}
          onClick={() => onChat?.(chatPath(project.id, chats))}
        >
          Chat{asking ? <span className={styles.dot}> ●</span> : null}
        </Button>
      </div>
      <p className={styles.path} title={compact ? project.path : undefined}>{project.path}</p>
      <TrustWarning project={project} onBoard={onBoard} />
    </div>
  );
}
