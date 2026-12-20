import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  COMMAND_WITHOUT_IMAGES, canChatAbout, commandWord, hasImages, joinImages, splitImages,
  type AnswerBody, type CommandSource, type FileSource, type PendingItem,
} from "@hive/shared";
import { useBackend } from "./backendScope";
import { buildAnswers, isComplete, pickOption, typeOwnWords, type QuestionInput } from "./answers";
import { ImageField } from "./ImageTray";
import { IssueParts, IssueWriteUp } from "./IssueParts";
import { PhotoButton } from "./PhotoButton";
import { useImageTray, WAIT_FOR_IMAGES } from "./useImageTray";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { Markdown, markdownToPlain } from "./ui/Markdown";
import { TextBox } from "./ui/TextBox";
import type { HiveCommand } from "./ui/commandWord";
import { TextField } from "./ui/TextField";
import styles from "./PendingCard.module.css";

type QuestionItem = Extract<PendingItem, { kind: "question" }>;
type PermissionItem = Extract<PendingItem, { kind: "permission" }>;

/**
 * One question's own-words field with the tray of its images (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md):
 * it reports its words with the images' markers joined on, and whether one still uploads. Picking an option remounts it
 * empty, since an option sends no images.
 */
function OwnWords({
  question, initial, generation, onText, onBusy,
}: {
  question: string;
  /** What the question's field held before Chat about this took its place: words, with the images' markers. */
  initial: string;
  /** Which field this is: picking an option makes a new one. Every report carries it, so the card drops a late one. */
  generation: number;
  onText: (text: string, generation: number) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [words, setWords] = useState(() => splitImages(initial).words);
  const tray = useImageTray();
  const fill = tray.set;
  useEffect(() => {
    const { ids } = splitImages(initial);
    if (ids.length > 0) fill(ids);
    // Read once, when the field appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const report = useRef({ onText, onBusy });
  report.current = { onText, onBusy };
  const idsKey = tray.ids.join(",");
  useEffect(() => {
    report.current.onText(joinImages(words, tray.ids), generation);
    // Only the words and the ready images change what the answer says.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, idsKey]);
  useEffect(() => {
    report.current.onBusy(tray.busy);
  }, [tray.busy]);
  useEffect(() => () => report.current.onBusy(false), []);
  return (
    <ImageField tray={tray}>
      <TextField
        className={styles.free}
        aria-label={`Your own words for: ${question}`}
        placeholder="Or answer in your own words"
        value={words}
        onChange={(event) => setWords(event.target.value)}
      />
      <PhotoButton tray={tray} variant="form" />
    </ImageField>
  );
}

/** Where an answer goes. A card's questions go to For you's endpoint; a project chat sends its own. */
export type AnswerFn = (itemId: string, body: AnswerBody) => Promise<unknown>;

/**
 * What Chat about this's `/` list holds (docs/specs/2026-12-14-commands-in-all-chats.md, Where `commands` is passed):
 * the place's own actions, pressed through the caller's own press; whose Claude Code commands to list, or null where a
 * turn must end with its report; the project a project's commands name; and what the caller draws under the box, its
 * confirm row and its error.
 */
export interface PendingCommands {
  hive: HiveCommand[];
  claude: CommandSource | null;
  /** Whose cards `/hive:list` and `/hive:read` are about. */
  cards?: CommandSource;
  from?: string;
  note?: ReactNode;
}

interface CardProps<T> {
  item: T;
  onError: (message: string) => void;
  answer: AnswerFn;
  /** Why answering is greyed: the question's backend can't be reached. */
  cantReach: string | null;
  /** The files Chat about this lists after @. */
  files?: FileSource;
  /** The `/` list Chat about this offers. */
  commands?: PendingCommands;
  /** Drawn in a chat's history: Chat about this's list opens below its box, and the history scrolls to show it. */
  inHistory?: boolean;
  /** Chat about this puts the cursor in the chat's own reply box instead of opening a box here. */
  talkInReplyBox?: () => void;
}

function QuestionCard({ item, onError, answer: sendAnswer, cantReach, files, commands, inHistory, talkInReplyBox }: CardProps<QuestionItem>) {
  const [input, setInput] = useState<QuestionInput>({ picks: {}, free: {} });
  const [sending, setSending] = useState(false);
  const [chatting, setChatting] = useState(false);
  const [message, setMessage] = useState("");
  // Each question's own words remount empty when you pick an option; which ones still upload an image.
  const [resets, setResets] = useState<Record<string, number>>({});
  // The same, written at once by a pick: a report the old field's effect makes after the pick, as when an upload ends
  // just before it, is dropped rather than unpicking the option and bringing its images back.
  const generations = useRef<Record<string, number>>({});
  const [uploading, setUploading] = useState<Record<string, boolean>>({});
  const messageTray = useImageTray();
  const waiting = messageTray.busy || Object.values(uploading).some(Boolean);
  const answers = buildAnswers(item.questions, input);
  const complete = isComplete(item.questions, answers) && !waiting;
  // A command goes without images (docs/specs/2026-12-14-commands-in-all-chats.md, A command as a message).
  const isCommand = commandWord(message) !== null;
  const commandWithImages = isCommand && (messageTray.count > 0 || hasImages(message));
  const canSendChat =
    (message.trim() !== "" || messageTray.ids.length > 0) && !sending && !messageTray.busy && !commandWithImages && !cantReach;
  // The spec keeper's questions are the hive's own words, `1. <headline>` and plain words, so they stay plain text.
  // Every other question is a session's, written in Markdown.
  const plain = item.issueIds !== undefined;

  async function send(signoff: boolean) {
    setSending(true);
    try {
      await sendAnswer(item.id, signoff ? { answers, signoff: true } : { answers });
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send the answer.");
      setSending(false);
    }
  }

  async function sendChat() {
    const text = joinImages(message, messageTray.ids);
    if (!text || !canSendChat) return;
    setSending(true);
    try {
      await sendAnswer(item.id, { chat: text });
      if (isCommand) {
        // A command leaves the question open, queued behind it: the box empties and the question is back.
        setMessage("");
        messageTray.clear();
        setSending(false);
        setChatting(false);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send the message.");
      setSending(false);
    }
  }

  return (
    <div className={styles.card}>
      {item.questions.map((q, n) => {
        const e = item.explained?.[n] ?? null;
        const picks = input.picks[q.question] ?? [];
        const legend = (
          <>
            <Chip>{q.header}</Chip>
            <span className={styles.text}>
              {plain ? q.question : <Markdown variant="inline">{q.question}</Markdown>}
            </span>
          </>
        );
        // Chat about this swaps only the body, so the question you're talking about stays in view. A div, since the
        // question's Markdown may hold blocks a <p> can't.
        if (chatting) {
          return (
            <div key={q.question} className={styles.question}>
              <div className={styles.legend}>{legend}</div>
            </div>
          );
        }
        return (
          <fieldset key={q.question} className={styles.question}>
            <legend className={styles.legend}>{legend}</legend>
            {e ? (
              <>
                <IssueParts issue={e.issue} asked repeatOf={e.repeatOf ?? undefined} />
                <details className={styles.fold}>
                  <summary className={styles.summary}>Details</summary>
                  <IssueWriteUp issue={e.issue} />
                </details>
              </>
            ) : null}
            {q.multiSelect ? <p className={styles.hint}>Pick any that apply.</p> : null}
            <div className={`${styles.options} ${styles.choices}`}>
              {q.options.map((option) => {
                // The keeper's recommended choice, read from the item, never from the description's wording. Only the
                // button's text says so, as Claude Code writes it: the pick, and so the answer, stays the bare label.
                const recommended = e !== null && option.label === e.recommended;
                return (
                  <Button
                    key={option.label}
                    compact
                    aria-pressed={picks.includes(option.label)}
                    title={(plain ? option.description : markdownToPlain(option.description)) || undefined}
                    onClick={() => {
                      const next = (generations.current[q.question] ?? 0) + 1;
                      generations.current[q.question] = next;
                      setInput((prev) => pickOption(prev, q, option.label));
                      setResets((prev) => ({ ...prev, [q.question]: next }));
                    }}
                  >
                    {recommended ? `${option.label} (Recommended)` : option.label}
                  </Button>
                );
              })}
            </div>
            {q.options.some((o) => o.description) ? (
              <ul className={styles.descriptions}>
                {q.options
                  .filter((o) => o.description)
                  .map((o) => (
                    <li key={o.label}>
                      <strong>{o.label}:</strong>{" "}
                      {plain ? o.description : <Markdown variant="inline">{o.description}</Markdown>}
                    </li>
                  ))}
              </ul>
            ) : null}
            <OwnWords
              key={resets[q.question] ?? 0}
              question={q.question}
              initial={input.free[q.question] ?? ""}
              generation={resets[q.question] ?? 0}
              onText={(text, generation) => {
                if (generation !== (generations.current[q.question] ?? 0)) return;
                setInput((prev) => typeOwnWords(prev, q, text));
              }}
              onBusy={(busy) => setUploading((prev) => (prev[q.question] === busy ? prev : { ...prev, [q.question]: busy }))}
            />
          </fieldset>
        );
      })}
      {chatting ? (
        <>
          <ImageField tray={messageTray} label="Your message" labelClassName={styles.messageLabel} htmlFor={`chat-about-${item.id}`}>
            <TextBox
              id={`chat-about-${item.id}`}
              className={styles.message}
              // In a chat's history the box sits in the log's own scroll box, which would cut a list above it off at
              // the log's top edge: there the list opens below, and the log scrolls to show it and the box.
              files={files ? (inHistory ? { source: files, place: "below", reveal: true } : { source: files, place: "above" }) : undefined}
              commands={
                commands
                  ? {
                      hive: commands.hive,
                      claude: commands.claude,
                      cards: commands.cards,
                      from: commands.from,
                      place: inHistory ? "below" : "above",
                      reveal: inHistory,
                    }
                  : undefined
              }
              rows={3}
              autoFocus
              value={message}
              onSend={() => void sendChat()}
              canSend={canSendChat}
              onChange={(event) => setMessage(event.target.value)}
            />
            <PhotoButton tray={messageTray} variant="form" />
          </ImageField>
          {messageTray.busy ? <p className={styles.hint}>{WAIT_FOR_IMAGES}</p> : null}
          {commandWithImages ? <p className={styles.hint}>{COMMAND_WITHOUT_IMAGES}</p> : null}
          {commands?.note}
          <div className={styles.options}>
            <Button variant="primary" disabled={!canSendChat} title={cantReach ?? undefined} onClick={() => void sendChat()}>
              Send
            </Button>
            <Button disabled={sending} onClick={() => setChatting(false)}>
              Back to the question
            </Button>
          </div>
        </>
      ) : (
        <div className={styles.options}>
          {waiting ? <p className={styles.hint}>{WAIT_FOR_IMAGES}</p> : null}
          {item.offersSignoff ? (
            <div className={styles.sendRow}>
              <Button
                variant="secondary"
                disabled={!complete || sending || !!cantReach}
                title={cantReach ?? "Send your answers. Once the review is applied, you press Sign off."}
                onClick={() => void send(false)}
              >
                Send
              </Button>
              <Button
                variant="secondary"
                disabled={!complete || sending || !!cantReach}
                title={cantReach ?? "Send your answers. Once the review is applied, the card signs off and goes to Plan."}
                onClick={() => void send(true)}
              >
                Send & sign off
              </Button>
            </div>
          ) : (
            <Button variant="primary" disabled={!complete || sending || !!cantReach} title={cantReach ?? undefined} onClick={() => void send(false)}>
              Send
            </Button>
          )}
          {canChatAbout(item) ? (
            <Button
              disabled={sending || !!cantReach}
              title={cantReach ?? undefined}
              onClick={() => (talkInReplyBox ? talkInReplyBox() : setChatting(true))}
            >
              Chat about this
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}

function PermissionCard({ item, onError, answer, cantReach }: CardProps<PermissionItem>) {
  const [sending, setSending] = useState(false);

  async function decide(allow: boolean) {
    setSending(true);
    try {
      await answer(item.id, { allow });
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send the answer.");
      setSending(false);
    }
  }

  return (
    <div className={styles.card}>
      <p className={styles.text}>
        Allow <Chip mono>{item.toolName}</Chip>?
      </p>
      <p className={styles.detail}>{item.detail}</p>
      <div className={styles.options}>
        <Button variant="primary" disabled={sending || !!cantReach} title={cantReach ?? undefined} onClick={() => decide(true)}>
          Allow
        </Button>
        <Button disabled={sending || !!cantReach} title={cantReach ?? undefined} onClick={() => decide(false)}>
          Deny
        </Button>
      </div>
    </div>
  );
}

export function PendingCard({
  item,
  onError,
  answer,
  files,
  commands,
  inHistory = false,
  talkInReplyBox,
}: {
  item: PendingItem;
  onError: (message: string) => void;
  answer?: AnswerFn;
  /** The files Chat about this lists after @: the card's, or the project chat's (docs/specs/2026-12-14-reference-files-with-and-autocomplete.md). */
  files?: FileSource;
  /** The `/` list of Chat about this (docs/specs/2026-12-14-commands-in-all-chats.md). */
  commands?: PendingCommands;
  /** Drawn in a chat's history (`ChatLog`), on a card page or in a project chat, not on Home. */
  inHistory?: boolean;
  /**
   * On the phone, where the dock has an open reply box: Chat about this puts the cursor there, focused inside the tap so
   * iOS raises the keyboard, and opens no box of its own (docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md).
   */
  talkInReplyBox?: () => void;
}) {
  const { api, cantReach } = useBackend();
  const send = answer ?? api.answer;
  // Keyed by id so a new item starts with fresh picks.
  return item.kind === "question" ? (
    <QuestionCard key={item.id} item={item} onError={onError} answer={send} cantReach={cantReach} files={files} commands={commands} inHistory={inHistory} talkInReplyBox={talkInReplyBox} />
  ) : (
    <PermissionCard key={item.id} item={item} onError={onError} answer={send} cantReach={cantReach} />
  );
}
