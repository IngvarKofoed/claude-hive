import type { ReactNode } from "react";
import { Fragment, forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { FILES_PER_REPLY, LANES, isScratchImage, planWaitWords, type CardWaiting, type ChatAuthor, type ChatItem, type FileSource, type LaneActionState, type PendingItem } from "@hive/shared";
import { apiWaitLine, limitWaitLine } from "./waitWords";
import { ActivityLine } from "./ActivityLine";
import { useRevealFocusedField } from "./phone";
import { PendingCard, type AnswerFn, type PendingCommands } from "./PendingCard";
import { Button } from "./ui/Button";
import { ChatBubble } from "./ui/ChatBubble";
import { Markdown } from "./ui/Markdown";
import { YourWords, captionText } from "./YourWords";
import { ImageViewer } from "./ui/ImageViewer";
import styles from "./ChatLog.module.css";
import { useBackend } from "./backendScope";

/** The log's line while a turn runs and nothing else shows (docs/specs/2026-11-28-instant-feedback-on-message.md). */
export const WORKING = "Thinking…";

/** How far short of the bottom still counts as the bottom, in pixels. */
const BOTTOM_SLACK = 8;

/** Whether a scrolling box is at its bottom, give or take a few pixels. */
export function isAtBottom(box: { scrollHeight: number; scrollTop: number; clientHeight: number }): boolean {
  return box.scrollHeight - box.scrollTop - box.clientHeight <= BOTTOM_SLACK;
}

/**
 * A chat's messages and error lines. A session's message and your own render as Markdown; the hive's notes stay plain,
 * and a message with a `cardId` links to that card by its first line, the lines below it plain, such as what a chat's
 * change replaced (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md, Notes in the chat). Only the last
 * line gets `lastActions` as its buttons.
 */
export function ChatItems({
  items,
  lastActions = [],
  onAction,
  afterActions,
  lane,
  chatId,
}: {
  /** The project chat these messages belong to: its replies' files are served from its scratch folder. */
  chatId?: string;
  items: ChatItem[];
  lastActions?: LaneActionState[];
  onAction?: (action: LaneActionState) => void;
  /** Shown under the last line's buttons (the confirm row of an action that asks first). */
  afterActions?: ReactNode;
  /** The lane the chat belongs to, for the image viewer's caption ("You · Refine · 10:41"). */
  lane?: string;
}) {
  return items.map((item, index) =>
    item.kind === "message" ? (
      <Fragment key={item.id}>
        <ChatBubble from={item.from}>
          {item.cardId ? (
            <CardNote text={item.text} cardId={item.cardId} />
          ) : item.from === "hive" ? (
            item.text
          ) : item.from === "you" ? (
            <YourWords text={item.text} caption={{ who: "You", lane, at: item.at }}>
              {(words) => <Markdown variant="chat">{words}</Markdown>}
            </YourWords>
          ) : (
            <Markdown variant="chat">{item.text}</Markdown>
          )}
          {chatId && item.from !== "hive" && item.files && item.files.length > 0 ? (
            <ReplyFiles chatId={chatId} files={item.files} gone={item.filesGone ?? []} caption={captionFor(item.at, lane)} />
          ) : null}
        </ChatBubble>
        {/* A hive note is a line of text and can't hold a list: its files sit under it. */}
        {chatId && item.from === "hive" && item.files && item.files.length > 0 ? (
          <ReplyFiles chatId={chatId} files={item.files} gone={item.filesGone ?? []} caption={captionFor(item.at, lane)} />
        ) : null}
      </Fragment>
    ) : (
      <ChatBubble key={item.id} from={item.wait ? "wait" : "error"}>
        {item.wait ? <WaitText message={item.message} wait={item.wait} /> : <p>{item.message}</p>}
        {onAction && index === items.length - 1 && lastActions.length > 0 ? (
          <div className={styles.actions}>
            {lastActions.map((action) => (
              <Button
                key={action.id}
                compact
                variant={action.primary ? "primary" : undefined}
                disabled={!action.enabled}
                title={action.reason ?? undefined}
                onClick={() => onAction(action)}
              >
                {action.label}
              </Button>
            ))}
          </div>
        ) : null}
        {onAction && index === items.length - 1 ? afterActions : null}
      </ChatBubble>
    ),
  );
}

function captionFor(at: string, lane?: string): string {
  return captionText({ who: "Claude", lane, at });
}

/**
 * The files a project chat's reply made or changed (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Files
 * per reply): pictures as thumbnails that open full size, the other files as links, the first FILES_PER_REPLY and then
 * "and N more". A file that's gone from the folder is struck through, with no link.
 */
function ReplyFiles({ chatId, files, gone, caption }: { chatId: string; files: string[]; gone: string[]; caption: string }) {
  const { api } = useBackend();
  const [open, setOpen] = useState<number | null>(null);
  const shown = files.slice(0, FILES_PER_REPLY);
  const more = files.length - shown.length;
  const missing = new Set(gone);
  const pictures = shown.filter((path) => isScratchImage(path) && !missing.has(path));
  const others = shown.filter((path) => !pictures.includes(path));
  return (
    <div className={styles.files}>
      {pictures.length > 0 ? (
        <div className={styles.thumbs}>
          {pictures.map((path, i) => (
            <button key={path} type="button" className={styles.thumb} aria-label={`Open ${path}`} title={path} onClick={() => setOpen(i)}>
              <img className={styles.thumbImage} src={api.scratchHref(chatId, path)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      ) : null}
      {others.length > 0 ? (
        <ul className={styles.fileList}>
          {others.map((path) =>
            missing.has(path) ? (
              <li key={path} className={styles.goneFile}>
                <s>{path}</s> <span className={styles.goneNote}>deleted</span>
              </li>
            ) : (
              <li key={path}>
                <a href={api.scratchHref(chatId, path)} target="_blank" rel="noopener">
                  {path}
                </a>
              </li>
            ),
          )}
        </ul>
      ) : null}
      {more > 0 ? <p className={styles.moreFiles}>and {more} more</p> : null}
      <ImageViewer
        open={open !== null}
        ids={pictures}
        index={open ?? 0}
        onIndex={setOpen}
        onClose={() => setOpen(null)}
        caption={caption}
        src={(path) => api.scratchHref(chatId, path)}
      />
    </div>
  );
}

/**
 * A note that links to its card: its first line is the link, and the lines below follow as plain text, keeping their
 * line breaks, since a note isn't a bubble and doesn't keep them itself.
 */
function CardNote({ text, cardId }: { text: string; cardId: string }) {
  const { path } = useBackend();
  const cut = text.indexOf("\n");
  if (cut === -1) return <Link to={path(`/cards/${cardId}`)}>{text}</Link>;
  return (
    <>
      <Link to={path(`/cards/${cardId}`)}>{text.slice(0, cut)}</Link>
      <span className={styles.noteLines}>{text.slice(cut)}</span>
    </>
  );
}

/** A plan's wait: the lead, what's missing, the card it comes with (a link) and the advice, in the words `planWaitWords` gives. */
function WaitText({ message, wait }: { message: string; wait: NonNullable<Extract<ChatItem, { kind: "error" }>["wait"]> }) {
  const { path } = useBackend();
  const card = wait.card;
  if (!card || card.title === null) {
    return (
      <p role="status">{message}</p>
    );
  }
  const words = planWaitWords({ missing: wait.missing, title: card.title, landed: card.lane === "done" });
  const lane = card.lane ? (LANES.find((l) => l.id === card.lane)?.name ?? card.lane) : null;
  return (
    <p role="status">
      <strong>{words.lead}</strong> {words.missing} It comes with <Link to={path(`/cards/${card.id}`)}>“{card.title}”</Link>
      {lane ? ` (${lane})` : null}. {words.advice}
    </p>
  );
}

interface Props {
  items: ChatItem[];
  /** Text of the block being written. */
  streaming: string;
  /** Who the streaming bubble is from. */
  streamingFrom: ChatAuthor;
  activity: string | null;
  /** The activity line is a wait (the committer's retry), not work: it shows still. */
  activityWait?: boolean;
  turnRunning: boolean;
  /** The card waits for the plan's limit or to try a failed turn again: its line sits where "Thinking…" does. */
  waiting?: CardWaiting;
  pending: PendingItem | null;
  /** The files a pending question's Chat about this box lists after @: the card's, or the project chat's. */
  files?: FileSource;
  /** The `/` list a pending question's Chat about this offers (docs/specs/2026-12-14-commands-in-all-chats.md). */
  commands?: PendingCommands;
  /**
   * Where the phone's dock has an open reply box: a pending question's Chat about this puts the cursor there instead of
   * opening a box of its own (docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md).
   */
  talkInReplyBox?: () => void;
  /** A question's answer failed to send. */
  onError: (message: string) => void;
  /** Where a pending item's answer goes; the card's own endpoint when left out. */
  answer?: AnswerFn;
  /** The buttons the last chat line offers, when it's an error line. */
  lastActions?: LaneActionState[];
  onAction?: (action: LaneActionState) => void;
  /** Under the last error line's buttons. */
  afterActions?: ReactNode;
  /** Framed: the log scrolls on its own inside the panel, and its box keeps a floor. */
  framed?: boolean;
  /**
   * Filling: at every width the log takes whatever height its column leaves it and scrolls inside, with no floor and no
   * cap, so what sits under it (the phone's dock) is never pushed off the screen.
   */
  fill?: boolean;
  /** What the log says while it has nothing in it. */
  emptyText?: string;
  /** The lane the chat belongs to, for the image viewer's caption. */
  lane?: string;
  /** A project chat's id: its replies show their scratch files. */
  chatId?: string;
}

export interface ChatLogHandle {
  /** Follow the bottom again, as after you send a message. */
  jumpToBottom: () => void;
}

/** Now in ms, ticking each second while `active`, for a countdown. */
function useSecondClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/**
 * A chat's log: its bubbles, the streaming one, the activity line and a waiting question. It follows the bottom while
 * you're there, and flags what arrived while you were scrolled up.
 */
export const ChatLog = forwardRef<ChatLogHandle, Props>(function ChatLog(
  { items, streaming, streamingFrom, activity, activityWait, turnRunning, waiting = null, pending, files, commands, talkInReplyBox, onError, answer, lastActions, onAction, afterActions, framed, fill, emptyText, lane, chatId },
  ref,
) {
  const now = useSecondClock(waiting?.kind === "api");
  // A wait's line wins, a tool's line comes next; otherwise a running turn with no text streaming and no question
  // waiting is thinking.
  const waitLine = waiting?.kind === "api" ? apiWaitLine(waiting.at, now) : limitWaitLine(waiting ?? undefined);
  const line = waitLine ?? activity ?? (turnRunning && !streaming && !pending ? WORKING : null);
  const [unseen, setUnseen] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  // The same box as state, for the reveal of a focused field: when the log fills (the phone's project chat), it's the
  // shell's scrolling middle (docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md). A reveal that moves the
  // log off its bottom stops the following through onLogScroll, as your own scroll does.
  const [logBox, setLogBox] = useState<HTMLDivElement | null>(null);
  const logBoxRef = useCallback((box: HTMLDivElement | null) => {
    logRef.current = box;
    setLogBox(box);
  }, []);
  useRevealFocusedField(fill ? logBox : null);
  // Whether the log was at its bottom before the latest content arrived; kept by the scroll listener.
  const followRef = useRef(true);
  const seenRef = useRef<{ chat: number; streaming: string; pending: string | undefined } | null>(null);

  function toBottom() {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }

  // After a render that changed what the log shows: follow it from the bottom, or flag what arrived while scrolled up.
  useLayoutEffect(() => {
    const pendingId = pending?.id;
    const before = seenRef.current;
    seenRef.current = { chat: items.length, streaming, pending: pendingId };
    if (before === null || followRef.current) {
      followRef.current = true;
      toBottom();
      return;
    }
    const added =
      items.length > before.chat ||
      (streaming !== "" && streaming !== before.streaming) ||
      (pendingId !== undefined && pendingId !== before.pending);
    if (added) setUnseen(true);
  }, [items.length, streaming, pending?.id, line]);

  // The log's own box changes size when the window does, or when something below it grows (a hint, Stop, an error
  // line, a taller reply box, a project chat's draft form). Keep the log at its bottom here if it was there before the
  // change: a shrink can fire a scroll event first, which finds the log short of its bottom by the shrink and stops
  // following, so judge by where it was before the box got smaller.
  useEffect(() => {
    const log = logRef.current;
    if (!log || typeof ResizeObserver === "undefined") return;
    let height = log.clientHeight;
    const observer = new ResizeObserver(() => {
      const shrunk = Math.max(0, height - log.clientHeight);
      height = log.clientHeight;
      if (followRef.current || log.scrollHeight - log.scrollTop - log.clientHeight - shrunk <= BOTTOM_SLACK) {
        followRef.current = true;
        toBottom();
      }
    });
    observer.observe(log);
    return () => observer.disconnect();
  }, []);

  function onLogScroll() {
    const log = logRef.current;
    if (!log) return;
    followRef.current = isAtBottom(log);
    if (followRef.current) setUnseen(false);
  }

  function jumpToBottom() {
    followRef.current = true;
    setUnseen(false);
    toBottom();
  }

  useImperativeHandle(ref, () => ({ jumpToBottom }));

  const empty = items.length === 0 && !streaming && !line && !pending;

  return (
    <div className={styles.logBox} data-framed={framed || undefined} data-fill={fill || undefined}>
      <div className={styles.log} role="log" aria-live="polite" ref={logBoxRef} onScroll={onLogScroll}>
        <ChatItems items={items} lastActions={lastActions} onAction={onAction} afterActions={afterActions} lane={lane} chatId={chatId} />
        {streaming ? (
          <ChatBubble from={streamingFrom} streaming>
            {streamingFrom === "hive" ? streaming : <Markdown variant="chat">{streaming}</Markdown>}
          </ChatBubble>
        ) : null}
        {/* A wait's line stands still, and so does a tool's line left above a question or permission that waits for
            you, as the Sessions feed's line does while its session asks. */}
        {line ? <ActivityLine text={line} working={waitLine === null && !(activity && activityWait) && !pending} /> : null}
        {pending ? <PendingCard item={pending} files={files} commands={commands} talkInReplyBox={talkInReplyBox} inHistory onError={onError} answer={answer} /> : null}
        {empty && emptyText ? <p className={styles.empty}>{emptyText}</p> : null}
      </div>
      {unseen ? (
        <Button compact className={styles.newMessages} onClick={jumpToBottom}>
          ↓ New messages
        </Button>
      ) : null}
    </div>
  );
});
