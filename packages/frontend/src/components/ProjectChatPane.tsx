import { useRef, useState } from "react";
import { IDEA_DRAFTING, PHASES_DRAFTING, canChatAbout, ideaDraftBlock, type ProjectChatSummary } from "@hive/shared";
import { api } from "../api/client";
import { IdeaDraftForm } from "./IdeaDraftForm";
import { PhaseListForm } from "./PhaseListForm";
import { ChatLog, type ChatLogHandle } from "./ChatLog";
import { comesBack, rememberSent, useEscToStop, usePutBack } from "./escToStop";
import { useFocusOnArrival } from "./focusOnArrival";
import type { AnswerFn } from "./PendingCard";
import type { ProjectChatLive } from "./projectChatState";
import { Button } from "./ui/Button";
import { Panel } from "./ui/Panel";
import { TextBox } from "./ui/TextBox";
import styles from "./ProjectChatPane.module.css";

const TALK_IT_OVER = "Talk it over: the question stays unanswered";

interface Props {
  projectId: string;
  /** The open chat; undefined on the new-chat page, where the first Send makes it. */
  chatId: string | undefined;
  /** The chat's live state; null for a new chat. */
  live: ProjectChatLive | null;
  /** The first Send made the chat. */
  onCreated: (chat: ProjectChatSummary) => void;
  /** The draft form added an idea or closed: fetch the chat again. */
  onChanged: () => void;
}

/** The chat column: the log, the draft form while one is open, the reply box, Stop while a turn runs, and Make it an idea at the end of the Send row. */
export function ProjectChatPane({ projectId, chatId, live, onCreated, onChanged }: Props) {
  const detail = live?.detail ?? null;
  const drafting = detail?.draft?.status === "drafting";
  const block = ideaDraftBlock({
    hasReply: detail?.chat.some((item) => item.kind === "message" && item.from === "project-chat") ?? false,
    turnRunning: detail?.turnRunning ?? false,
    asking: (detail?.pending ?? null) !== null,
    draftOpen: (detail?.draft ?? null) !== null,
    startFailed: detail?.draft?.status === "start-failed",
    draftKind: detail?.draft?.kind,
  });
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<ChatLogHandle>(null);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const canSend = !drafting && text.trim() !== "";
  // You arrive at a new chat at once, and at an open chat once it has loaded.
  const arrival = chatId === undefined ? "new" : detail?.id === chatId ? chatId : null;
  useFocusOnArrival(replyRef, arrival, !drafting && (detail?.pending ?? null) === null);

  async function send() {
    const body = text.trim();
    if (!body || drafting) return;
    setError(null);
    try {
      if (chatId) {
        await api.sendChatMessage(chatId, { text: body });
        rememberSent(`chat:${chatId}`, body);
        setText("");
        logRef.current?.jumpToBottom();
      } else {
        const chat = await api.newProjectChat(projectId, { text: body });
        // Under the new chat's own id, before the pane moves to its address and mounts again.
        rememberSent(`chat:${chat.id}`, body);
        setText("");
        onCreated(chat);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the message.");
    }
  }

  /** Run a call, and say whether it succeeded. */
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      return false;
    }
  }

  // Esc presses Stop while it shows, and brings back the message the stopped reply was answering
  // (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md). Make it an idea's draft turn answers no message of yours.
  const putBack = usePutBack(replyRef, setText);
  useEscToStop(replyRef, Boolean(detail?.turnRunning && chatId), async () => {
    if (!chatId || !detail) return;
    const back = drafting ? null : comesBack(`chat:${chatId}`, detail.chat);
    if ((await run(() => api.stopChat(chatId))) && back !== null) putBack(back);
  });

  // A chat asks only questions, so a permission card never comes; its answer has nowhere to go.
  const answer: AnswerFn = (itemId, body) => {
    if (!chatId) return Promise.reject(new Error("A chat asks only questions."));
    if ("answers" in body) return api.answerChat(chatId, { itemId, answers: body.answers });
    if ("chat" in body) return api.answerChat(chatId, { itemId, chat: body.chat });
    return Promise.reject(new Error("A chat asks only questions."));
  };

  return (
    <Panel title="Chat" className={styles.panel}>
      <ChatLog
        ref={logRef}
        framed
        items={detail?.chat ?? []}
        streaming={live?.streaming ?? ""}
        streamingFrom="project-chat"
        activity={live?.activity ?? null}
        // The draft turn is quiet: the reply box says Claude is drafting, and the log shows no thinking line for it.
        turnRunning={(detail?.turnRunning ?? false) && !drafting}
        pending={detail?.pending ?? null}
        onError={setError}
        answer={answer}
        emptyText="Ask about the project's code, docs or history."
      />
      {/* A start-failed draft is always the idea form's, whatever list it came from. */}
      {detail?.draft && chatId ? (
        detail.draft.kind === "phases" && detail.draft.status !== "start-failed" ? (
          <PhaseListForm projectId={projectId} chatId={chatId} draft={detail.draft} onChanged={onChanged} />
        ) : (
          <IdeaDraftForm projectId={projectId} chatId={chatId} draft={detail.draft} onChanged={onChanged} />
        )
      ) : null}
      <div className={styles.footer}>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <form
          className={styles.reply}
          onSubmit={(event) => {
            event.preventDefault();
            if (canSend) void send();
          }}
        >
          <label className={styles.label} htmlFor="chat-reply">
            Your message
          </label>
          <TextBox
            ref={replyRef}
            id="chat-reply"
            className={styles.input}
            rows={3}
            value={text}
            placeholder={canChatAbout(detail?.pending) ? TALK_IT_OVER : undefined}
            disabled={drafting}
            onSend={() => void send()}
            canSend={canSend}
            onChange={(event) => setText(event.target.value)}
          />
          {drafting ? <p className={styles.hint}>{detail?.draft?.kind === "phases" ? PHASES_DRAFTING : IDEA_DRAFTING}</p> : null}
          <div className={styles.actions}>
            <Button type="submit" variant="primary" disabled={!canSend}>
              Send
            </Button>
            {detail?.turnRunning && chatId ? <Button onClick={() => void run(() => api.stopChat(chatId))}>Stop</Button> : null}
            <div className={styles.end}>
              <Button
                disabled={block !== null || !chatId}
                title={block ?? undefined}
                onClick={() => chatId && void run(() => api.draftIdea(chatId))}
              >
                Make it an idea
              </Button>
              <Button
                disabled={block !== null || !chatId}
                title={block ?? undefined}
                onClick={() => chatId && void run(() => api.draftIdea(chatId, "phases"))}
              >
                Make it phases
              </Button>
            </div>
          </div>
        </form>
      </div>
    </Panel>
  );
}
