import { useEffect, useState } from "react";
import { Link } from "react-router";
import { scratchDeleteLine, type ProjectChatSummary } from "@hive/shared";
import { useBackend } from "./backendScope";
import { ago } from "./ago";
import { Button } from "./ui/Button";
import { Panel } from "./ui/Panel";
import { Sheet } from "./ui/Sheet";
import styles from "./ProjectChatList.module.css";

interface Props {
  projectId: string;
  chats: ProjectChatSummary[];
  /** The open chat; undefined on the new-chat page. */
  currentId: string | undefined;
  onNew: () => void;
  /** A chat was deleted from here. */
  onDeleted: (id: string) => void;
}

/** One chat in the list, on one line: its title, how long ago it was active, ● when it asks, and Delete, which confirms under the line. */
function ChatRow({
  projectId,
  chat,
  current,
  onDeleted,
  onPick,
}: {
  projectId: string;
  chat: ProjectChatSummary;
  current: boolean;
  onDeleted: (id: string) => void;
  /** The chat was opened from here: a sheet closes. */
  onPick?: () => void;
}) {
  const { api, path } = useBackend();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function cancel() {
    setConfirming(false);
    setError(null);
  }

  // Escape cancels the question with nothing done, wherever the focus is, as on the card page's Delete card
  // (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md). While the delete runs, it does nothing.
  useEffect(() => {
    if (!confirming || deleting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming, deleting]);

  async function remove() {
    setDeleting(true);
    setError(null);
    try {
      await api.deleteChat(chat.id);
      onDeleted(chat.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the chat.");
      setDeleting(false);
    }
  }

  return (
    <li className={styles.item} data-current={current || undefined}>
      <div className={styles.line}>
        <Link to={path(`/projects/${projectId}/chat/${chat.id}`)} className={styles.link} aria-current={current ? "page" : undefined} onClick={onPick}>
          <span className={styles.title} title={chat.title}>
            {chat.title}
          </span>
          <span className={styles.ago}>{ago(chat.updatedAt, Date.now())}</span>
        </Link>
        {chat.state === "asking" ? (
          <span className={styles.dot} role="img" aria-label="A question waits" title="A question waits">
            ●
          </span>
        ) : null}
        {chat.state === "asking" ? (
          <span className={styles.dotText} aria-hidden="true">
            A question waits
          </span>
        ) : null}
        {confirming ? null : (
          <Button compact variant="ghost" className={styles.delete} aria-label={`Delete ${chat.title}`} onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )}
      </div>
      {confirming ? (
        <div className={styles.confirm} role="group" aria-label="Delete this chat" data-takes-escape>
          <p>Delete this chat? Ideas made from it keep their copy.{chat.scratchFiles > 0 ? ` ${scratchDeleteLine(chat.scratchFiles)}` : ""}</p>
          <div className={styles.actions}>
            <Button compact variant="primary" disabled={deleting} onClick={() => void remove()}>
              {deleting ? "Deleting…" : "Delete"}
            </Button>
            <Button compact disabled={deleting} onClick={cancel}>
              Cancel
            </Button>
          </div>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/**
 * The page's left column: its title with a small New chat on the right of the same line, then the project's chats,
 * newest first. The title is drawn here rather than by Panel, so the button can share its line without sitting in the
 * heading.
 */
export function ProjectChatList({ projectId, chats, currentId, onNew, onDeleted }: Props) {
  return (
    <Panel className={styles.panel}>
      <div className={styles.head}>
        <h2 className={styles.heading}>Chats</h2>
        <Button compact variant="primary" onClick={onNew} className={styles.new}>
          New chat
        </Button>
      </div>
      {chats.length > 0 ? (
        <ul className={styles.list}>
          {chats.map((chat) => (
            <ChatRow key={chat.id} projectId={projectId} chat={chat} current={chat.id === currentId} onDeleted={onDeleted} />
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>No chats yet.</p>
      )}
    </Panel>
  );
}

/**
 * The phone's chat list (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Project chat): the same rows
 * as the page's left column, in a "<project> · Chats" sheet that the chat's title opens, with New chat at the end.
 */
export function ProjectChatSheet({
  open,
  onClose,
  projectId,
  projectName,
  chats,
  currentId,
  onNew,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
  chats: ProjectChatSummary[];
  currentId: string | undefined;
  onNew: () => void;
  onDeleted: (id: string) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={`${projectName} · Chats`}>
      {chats.length > 0 ? (
        <ul className={styles.list}>
          {chats.map((chat) => (
            <ChatRow key={chat.id} projectId={projectId} chat={chat} current={chat.id === currentId} onDeleted={onDeleted} onPick={onClose} />
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>No chats yet.</p>
      )}
      <Button
        className={styles.sheetNew}
        onClick={() => {
          onClose();
          onNew();
        }}
      >
        New chat
      </Button>
    </Sheet>
  );
}
