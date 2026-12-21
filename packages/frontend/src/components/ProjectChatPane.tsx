import { useRef, useState } from "react";
import {
  COMMAND_WITHOUT_IMAGES, HIVE_IDEA_COMMAND, HIVE_PHASES_COMMAND, IDEA_DRAFTING, PHASES_DRAFTING, canChatAbout, commandWord, hasImages, ideaDraftBlock, joinImages, splitImages, type ProjectChatSummary,
} from "@hive/shared";
import { useBackend } from "./backendScope";
import { Dock } from "./ui/Dock";
import { Sheet } from "./ui/Sheet";
import { usePhone } from "./phone";
import { IdeaDraftForm } from "./IdeaDraftForm";
import { PhaseListForm } from "./PhaseListForm";
import { ScratchFilesBody } from "./ScratchFiles";
import { ChatLog, type ChatLogHandle } from "./ChatLog";
import { comesBack, rememberSent, useEscToStop, usePutBack } from "./escToStop";
import { useFocusOnArrival } from "./focusOnArrival";
import type { AnswerFn, PendingCommands } from "./PendingCard";
import type { ProjectChatLive } from "./projectChatState";
import { ImageField } from "./ImageTray";
import { PhotoButton } from "./PhotoButton";
import { useImageTray, WAIT_FOR_IMAGES } from "./useImageTray";
import { Button } from "./ui/Button";
import { Panel } from "./ui/Panel";
import { TextBox } from "./ui/TextBox";
import type { HiveCommand } from "./ui/commandWord";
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
  /** The project's name, which the `/` list's key line names ("Commands for flux"). */
  projectName?: string;
}

/** The chat column: the log, the draft form while one is open, the reply box, Stop while a turn runs, and Make it an idea at the end of the Send row. */
export function ProjectChatPane({ projectId, chatId, live, onCreated, onChanged, projectName }: Props) {
  const { api, cantReach } = useBackend();
  const detail = live?.detail ?? null;
  const drafting = detail?.draft?.status === "drafting";
  const draftBlock = ideaDraftBlock({
    hasReply: detail?.chat.some((item) => item.kind === "message" && item.from === "project-chat") ?? false,
    turnRunning: detail?.turnRunning ?? false,
    asking: (detail?.pending ?? null) !== null,
    draftOpen: (detail?.draft ?? null) !== null,
    startFailed: detail?.draft?.status === "start-failed",
    draftKind: detail?.draft?.kind,
  });
  // Making an idea goes to the chat's backend, so it greys with the rest while that can't be reached.
  const block = draftBlock ?? cantReach;
  const phone = usePhone();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The phone's Files sheet.
  const [filesOpen, setFilesOpen] = useState(false);
  const logRef = useRef<ChatLogHandle>(null);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const tray = useImageTray();
  // A command goes without images.
  const commandWithImages = commandWord(text) !== null && (tray.count > 0 || hasImages(text));
  const canSend = !drafting && (text.trim() !== "" || tray.ids.length > 0) && !tray.busy && !commandWithImages && !cantReach;
  // The images the chat's messages hold, for the draft forms' note: they go with the idea in its copy of the chat.
  const chatImages = (detail?.chat ?? []).reduce(
    (sum, item) => sum + (item.kind === "message" && (item.from === "you" || item.from === "project-chat") ? splitImages(item.text).ids.length : 0),
    0,
  );
  // You arrive at a new chat at once, and at an open chat once it has loaded.
  const arrival = chatId === undefined ? "new" : detail?.id === chatId ? chatId : null;
  useFocusOnArrival(replyRef, arrival, !drafting && (detail?.pending ?? null) === null);

  async function send() {
    const body = joinImages(text, tray.ids);
    if (!body || !canSend) return;
    setError(null);
    try {
      if (chatId) {
        await api.sendChatMessage(chatId, { text: body });
        rememberSent(`chat:${chatId}`, body);
        setText("");
        tray.clear();
        logRef.current?.jumpToBottom();
      } else {
        const chat = await api.newProjectChat(projectId, { text: body });
        // Under the new chat's own id, before the pane moves to its address and mounts again.
        rememberSent(`chat:${chat.id}`, body);
        setText("");
        tray.clear();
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
  const putBack = usePutBack(replyRef, setText, tray);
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

  // The `/` list's own entries: Make it an idea and Make it phases, greyed as their buttons are. Both box and Chat about this list them.
  const noChat = "Send a message first.";
  const hive: HiveCommand[] = [
    {
      name: HIVE_IDEA_COMMAND,
      label: "Make it an idea",
      enabled: block === null && !!chatId,
      reason: block ?? (chatId ? null : noChat),
      press: () => chatId && void run(() => api.draftIdea(chatId)),
    },
    {
      name: HIVE_PHASES_COMMAND,
      label: "Make it phases",
      enabled: block === null && !!chatId,
      reason: block ?? (chatId ? null : noChat),
      press: () => chatId && void run(() => api.draftIdea(chatId, "phases")),
    },
  ];
  const pendingCommands: PendingCommands = { hive, claude: { projectId }, cards: { projectId }, from: projectName };
  // On the phone, Chat about this puts the cursor in the dock's reply box, at the end of what it holds, focused inside the
  // tap so iOS raises the keyboard; not while a draft is written, when the box is greyed
  // (docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md).
  function focusReply() {
    const box = replyRef.current;
    if (!box) return;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }

  const log = (
    <ChatLog
      ref={logRef}
      framed
      fill={phone}
      items={detail?.chat ?? []}
      streaming={live?.streaming ?? ""}
      streamingFrom="project-chat"
      activity={live?.activity ?? null}
      // The draft turn is quiet: the reply box says Claude is drafting, and the log shows no thinking line for it.
      turnRunning={(detail?.turnRunning ?? false) && !drafting}
      pending={detail?.pending ?? null}
      files={{ projectId, from: "checkout" }}
      chatId={chatId}
      commands={pendingCommands}
      talkInReplyBox={phone && !drafting ? focusReply : undefined}
      onError={setError}
      answer={answer}
      emptyText="Ask about the project's code, docs or history."
    />
  );

  const draftForm =
    detail?.draft && chatId ? (
      // A start-failed draft is always the idea form's, whatever list it came from.
      detail.draft.kind === "phases" && detail.draft.status !== "start-failed" ? (
        <PhaseListForm projectId={projectId} chatId={chatId} draft={detail.draft} onChanged={onChanged} chatImages={chatImages} />
      ) : (
        <IdeaDraftForm projectId={projectId} chatId={chatId} draft={detail.draft} onChanged={onChanged} chatImages={chatImages} />
      )
    ) : null;

  const makeIdea = (
    <Button
      disabled={block !== null || !chatId}
      title={block ?? undefined}
      onClick={() => chatId && void run(() => api.draftIdea(chatId))}
    >
      Make it an idea
    </Button>
  );
  const makePhases = (
    <Button
      disabled={block !== null || !chatId}
      title={block ?? undefined}
      onClick={() => chatId && void run(() => api.draftIdea(chatId, "phases"))}
    >
      Make it phases
    </Button>
  );

  const box = (
    <TextBox
      ref={replyRef}
      id="chat-reply"
      className={styles.input}
      files={{ source: { projectId, from: "checkout" }, place: phone ? "dock" : "above", className: phone ? styles.dockSlot : undefined }}
      commands={{ hive, claude: { projectId }, cards: { projectId }, from: projectName, place: phone ? "dock" : "above" }}
      rows={phone ? 2 : 3}
      value={text}
      placeholder={canChatAbout(detail?.pending) ? TALK_IT_OVER : undefined}
      disabled={drafting}
      onSend={() => void send()}
      canSend={canSend}
      onChange={(event) => setText(event.target.value)}
    />
  );

  const replyForm = (
    <form
      className={styles.reply}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) void send();
      }}
    >
      <ImageField tray={tray} label="Your message" labelClassName={styles.label} htmlFor="chat-reply" disabled={drafting}>
        {phone ? (
          <div className={styles.dockRow}>
            <PhotoButton tray={tray} variant="icon" disabled={drafting} />
            {box}
          </div>
        ) : (
          <>
            {box}
            <PhotoButton tray={tray} variant="form" disabled={drafting} />
          </>
        )}
      </ImageField>
      {tray.busy ? <p className={styles.hint}>{WAIT_FOR_IMAGES}</p> : null}
      {commandWithImages ? <p className={styles.hint}>{COMMAND_WITHOUT_IMAGES}</p> : null}
      {cantReach ? <p className={styles.hint}>{cantReach}</p> : null}
      {drafting ? <p className={styles.hint}>{detail?.draft?.kind === "phases" ? PHASES_DRAFTING : IDEA_DRAFTING}</p> : null}
      <div className={styles.actions}>
        <Button type="submit" variant="primary" disabled={!canSend} title={cantReach ?? undefined}>
          Send
        </Button>
        {detail?.turnRunning && chatId ? <Button disabled={!!cantReach} title={cantReach ?? undefined} onClick={() => void run(() => api.stopChat(chatId))}>Stop</Button> : null}
        {phone ? null : (
          <div className={styles.end}>
            {makeIdea}
            {makePhases}
          </div>
        )}
      </div>
    </form>
  );

  const errorLine = error ? (
    <p className={styles.error} role="alert">
      {error}
    </p>
  ) : null;

  if (phone) {
    // The phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Project chat): the log, Make it an
    // idea and Make it phases under it, their forms as full-height sheets, and the reply box as the dock.
    const phases = detail?.draft?.kind === "phases" && detail.draft.status !== "start-failed";
    return (
      <section className={styles.phonePane} aria-label="Chat">
        {log}
        <div className={styles.makeRow}>
          {makeIdea}
          {makePhases}
          {chatId ? <Button onClick={() => setFilesOpen(true)}>Files</Button> : null}
        </div>
        {chatId ? (
          <Sheet open={filesOpen} onClose={() => setFilesOpen(false)} title="Files">
            <ScratchFilesBody chatId={chatId} />
          </Sheet>
        ) : null}
        <Sheet
          open={draftForm !== null}
          onClose={() => chatId && void run(() => api.closeDraft(chatId)).then((ok) => ok && onChanged())}
          title={phases ? "Make it phases" : "Make it an idea"}
          full
          form
        >
          {draftForm}
        </Sheet>
        <Dock>
          {errorLine}
          {replyForm}
        </Dock>
      </section>
    );
  }

  return (
    <Panel title="Chat" className={styles.panel}>
      {log}
      {draftForm}
      <div className={styles.footer}>
        {errorLine}
        {replyForm}
      </div>
    </Panel>
  );
}
