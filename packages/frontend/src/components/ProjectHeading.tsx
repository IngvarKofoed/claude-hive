import type { BoardResponse, ProjectChatSummary, ProjectSummary } from "@hive/shared";
import { useLastChat } from "./lastChat";
import { TrustWarning } from "./TrustWarning";
import { Button } from "./ui/Button";
import { ProjectMark } from "./ui/ProjectMark";
import styles from "./ProjectHeading.module.css";
import { useBackend } from "./backendScope";

interface Props {
  project: ProjectSummary;
  onBoard: (board: BoardResponse) => void;
  /** Board's Compact By lane: the path on one line, cut short, with the full path as its title. */
  compact?: boolean;
  /** This project's chats: the Chat button shows ● while one of them asks, and opens one of them (see chatPath). */
  chats?: ProjectChatSummary[];
  /** Open a path: the Chat button's page. */
  onChat?: (path: string) => void;
}

/** The most recently active chat. Compares `updatedAt` itself, never list order: upserts keep each chat's place. */
function latest(chats: ProjectChatSummary[]): ProjectChatSummary | undefined {
  let best: ProjectChatSummary | undefined;
  for (const chat of chats) if (!best || chat.updatedAt > best.updatedAt) best = chat;
  return best;
}

/**
 * What Chat opens (docs/specs/2026-12-01-chat-opens-the-last-chat.md), the first that applies: a chat that asks (the
 * remembered one if it asks, else the latest that does), the remembered chat if it's still in the list, the most
 * recently active chat, and a new chat.
 */
export function chatPath(projectId: string, chats: ProjectChatSummary[], lastId: string | null): string {
  const open = (id: string) => `/projects/${projectId}/chat/${id}`;
  const asking = chats.filter((chat) => chat.state === "asking");
  if (asking.length > 0) {
    const last = asking.find((chat) => chat.id === lastId);
    return open((last ?? latest(asking)!).id);
  }
  const last = chats.find((chat) => chat.id === lastId);
  if (last) return open(last.id);
  const newest = latest(chats);
  return newest ? open(newest.id) : `/projects/${projectId}/chat`;
}

/** What Chat is called while one of the project's chats asks: on the Board's heading and on Home's. */
export const ASKING_LABEL = "Chat, a question waits";

/**
 * A project's color dot, name and path, its Chat button, and the trust warning when its folder isn't trusted. Both
 * board layouts use it.
 */
export function ProjectHeading({ project, onBoard, compact = false, chats = [], onChat }: Props) {
  const { path } = useBackend();
  const asking = chats.some((chat) => chat.state === "asking");
  const lastId = useLastChat(project.id);

  return (
    <div className={styles.heading} data-compact={compact || undefined}>
      <div className={styles.top}>
        <h2 className={styles.name}>
          <ProjectMark color={project.color} icon={project.icon} size="md" />
          <span className={styles.nameText}>{project.name}</span>
        </h2>
        <Button
          compact
          variant="ghost"
          aria-label={asking ? ASKING_LABEL : undefined}
          title={asking ? ASKING_LABEL : undefined}
          onClick={() => onChat?.(path(chatPath(project.id, chats, lastId)))}
        >
          Chat{asking ? <span className={styles.dot}> ●</span> : null}
        </Button>
      </div>
      <p className={styles.path} title={compact ? project.path : undefined}>{project.path}</p>
      <TrustWarning project={project} onBoard={onBoard} />
    </div>
  );
}
