import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { ProjectChatSummary } from "@hive/shared";
import { useBackend } from "../components/backendScope";
import { Header } from "../components/Header";
import { rememberChat } from "../components/lastChat";
import { usePhone } from "../components/phone";
import { ProjectChatList, ProjectChatSheet } from "../components/ProjectChatList";
import { ProjectChatPane } from "../components/ProjectChatPane";
import { ScratchFiles } from "../components/ScratchFiles";
import { useProjectChatList } from "../components/useProjectChatList";
import { useProjectChatLive } from "../components/useProjectChatLive";
import styles from "./ProjectChat.module.css";

/**
 * A chat with a project (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md): the project's chats on the
 * left, and this chat, with the idea's draft form under its log, taking the rest. Without a chat id it is a new chat, made by
 * its first message.
 */
export function ProjectChat() {
  const { path } = useBackend();
  const { projectId = "", chatId } = useParams();
  const navigate = useNavigate();
  const list = useProjectChatList(projectId);
  const { live, error, reload, gone } = useProjectChatLive(chatId);
  const newChatPath = path(`/projects/${projectId}/chat`);
  // The phone: the chat list folds into the title's sheet, and the page's height follows the visible viewport, which
  // the root writer puts on <html> (components/phone.ts, useVisibleScreen), so the dock sits right above the keyboard.
  const phone = usePhone();
  const [chatsOpen, setChatsOpen] = useState(false);

  // This chat was deleted, here or in another tab: on to a new one.
  useEffect(() => {
    if (gone) navigate(newChatPath, { replace: true });
  }, [gone, navigate, newChatPath]);

  // Chat on a project's heading opens this chat next (docs/specs/2026-12-01-chat-opens-the-last-chat.md), once it has
  // loaded: a new-chat page, a gone chat and a failed load never set `live`. Keyed on the loaded ids, never on `live`,
  // which is new on every delta and refetch: a chat streaming here mustn't write itself back over one another tab just
  // opened. The id check skips the render after a chat change, where the old chat's `live` is still set.
  const loadedId = live?.detail.id;
  const loadedProject = live?.detail.projectId;
  useEffect(() => {
    if (loadedId && loadedProject && loadedId === chatId) rememberChat(loadedProject, loadedId);
  }, [loadedId, loadedProject, chatId]);

  function created(chat: ProjectChatSummary) {
    list.add(chat);
    navigate(`${newChatPath}/${chat.id}`);
  }

  function deleted(id: string) {
    list.remove(id);
    if (id === chatId) navigate(newChatPath);
  }

  const projectName = live?.detail.projectName ?? list.projectName;
  // The pane sees only the chat it shows: for one render after you pick another chat or press New chat, `live` still holds
  // the previous chat, whose question mustn't decide whether the new one takes the cursor.
  const shown = live && live.detail.id === chatId ? live : null;
  const chatTitle = shown?.detail.title ?? list.chats.find((chat) => chat.id === chatId)?.title ?? "New chat";
  const asking = list.chats.some((chat) => chat.state === "asking");
  const loading = chatId !== undefined && !shown && !error;

  return (
    <div className={styles.page}>
      <Header />
      {phone ? (
        <div className={styles.bar}>
          <button type="button" className={styles.picker} aria-haspopup="dialog" onClick={() => setChatsOpen(true)}>
            <span className={styles.pickerProject}>
              {projectName ?? "Project"} · Chat{asking ? <span className={styles.asks}> ●</span> : null}
            </span>
            <span className={styles.pickerTitle}>{chatTitle} ▾</span>
          </button>
          <button type="button" className={styles.plus} aria-label="New chat" onClick={() => navigate(newChatPath)}>
            +
          </button>
        </div>
      ) : null}
      <main className={styles.main}>
        {phone ? null : <h1 className={styles.title}>{projectName ?? "Project"}</h1>}
        {list.error ? (
          <p className={styles.error} role="alert">
            {list.error}
          </p>
        ) : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.columns}>
          {phone ? null : (
            <div className={styles.side}>
              <ProjectChatList
                projectId={projectId}
                chats={list.chats}
                currentId={chatId}
                onNew={() => navigate(newChatPath)}
                onDeleted={deleted}
              />
              {chatId ? <ScratchFiles chatId={chatId} /> : null}
            </div>
          )}
          {loading ? (
            <p className={styles.loading}>Loading the chat…</p>
          ) : error ? (
            <p className={styles.loading}>
              <Link to={newChatPath}>Start a new chat</Link>
            </p>
          ) : (
            <ProjectChatPane
              projectId={projectId}
              chatId={chatId}
              live={shown}
              onCreated={created}
              onChanged={() => void reload()}
              projectName={projectName ?? undefined}
            />
          )}
        </div>
      </main>
      {phone ? (
        <ProjectChatSheet
          open={chatsOpen}
          onClose={() => setChatsOpen(false)}
          projectId={projectId}
          projectName={projectName ?? "Project"}
          chats={list.chats}
          currentId={chatId}
          onNew={() => navigate(newChatPath)}
          onDeleted={deleted}
        />
      ) : null}
    </div>
  );
}
