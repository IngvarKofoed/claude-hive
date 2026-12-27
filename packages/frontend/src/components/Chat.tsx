import { useEffect, useRef, useState, type ReactNode } from "react";
import { COMMAND_WITHOUT_IMAGES, canChatAbout, commandWord, hasImages, joinImages, type CardDetail, type ChatAuthor, type ChatItem, type Lane, type LaneActionId, type LaneActionState } from "@hive/shared";
import { useBackend } from "./backendScope";
import { laneActionCalls, actionOf, useLaneActionDone, useLaneActionPress, useLaneActionsFor, useStillAsking } from "./laneActions";
import { ConfirmRow } from "./ConfirmRow";
import { DockPortal } from "./cardDock";
import { ChatItems, ChatLog, isAtBottom, type ChatLogHandle } from "./ChatLog";
import { comesBack, forgetSent, rememberSent, useEscToStop, usePutBack } from "./escToStop";
import { noOpenQuestion, useFocusOnArrival } from "./focusOnArrival";
import { ImageField, ImageTray } from "./ImageTray";
import { PhotoButton } from "./PhotoButton";
import { trayHolds, useImageTray, WAIT_FOR_IMAGES, type ImageTrayState } from "./useImageTray";
import { Button } from "./ui/Button";
import { DOCK_FOLDS } from "./ui/Dock";
import { TextBox } from "./ui/TextBox";
import type { HiveCommand } from "./ui/commandWord";
import styles from "./Chat.module.css";

const LANE_AUTHOR: Partial<Record<Lane, ChatAuthor>> = {
  refine: "product-owner",
  mockup: "designer",
  spec: "spec-writer",
  plan: "planner",
  build: "developer",
  check: "reviewer",
  // Try it's only turn is the spec keeper's reading of your Send back words, written into Try it's chat.
  tryit: "spec-keeper",
};

/** Why the reply box is closed right now, or null when you can write. Plan, Build and Check have no reply box at all (see Chat). */
export function replyHint(detail: CardDetail): string | null {
  if (detail.lane !== "spec" || !detail.spec) return null;
  if (detail.spec.review === "running") return "Wait for the review";
  if (detail.spec.review === "applying" && !detail.pending) return "The spec writer is applying the review";
  return null;
}

interface Props {
  detail: CardDetail;
  streaming: string;
  activity: string | null;
  /** The activity line is a wait: it shows still. */
  activityWait?: boolean;
  /** The five chat lanes: the log scrolls on its own between the panel's title and the footer. */
  framed?: boolean;
  /** Put at the right end of the Send row: the lane's actions, next to Send. */
  sendRowEnd?: ReactNode;
  /** Spec's pause switch, on a line of its own under the Send row's buttons; in the dock, a full-size row above the box. */
  sendRowSwitch?: ReactNode;
  /** Shown under the Send row: the reason line, and the row's own error. */
  sendRowNote?: ReactNode;
  /** Takes the reply form's place (Try it's feedback form). */
  footer?: ReactNode;
  /** The lane view's one list of lane actions, for Stop and the error line; read from the card when left out. */
  actions?: LaneActionState[];
  /**
   * The phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Card page): the footer goes to the
   * card's dock, once, and the log runs in the page's own scroll. Plan, Build, Check and Ship draw no Stop here: the
   * dock holds the lane bar's actions.
   */
  docked?: boolean;
  /** First in the dock, folding away while you type: the lane's turn status line. */
  dockLead?: ReactNode;
  /** The reply box's `hive:` entries: the Send row's actions, Stop left out, pressed through the Send row's own press. */
  hiveCommands?: HiveCommand[];
}

/**
 * The lane actions the last chat line offers: those it carries, when it's an error, among the ones on offer. An older
 * error line offers none: the server only acts on the lane's last line.
 */
function errorLineActions(chat: ChatItem[], actions: LaneActionState[]): LaneActionState[] {
  const last = chat.at(-1);
  if (last?.kind !== "error") return [];
  return actions.filter((action) => last.actions.some((id) => id === action.id));
}

/**
 * A finished lane's chat, looked back at: only what was said, with nothing to type into or press
 * (docs/specs/2026-11-27-card-lane-artifacts.md).
 */
export function PastChat({ items, lane }: { items: ChatItem[]; lane?: string }) {
  if (items.length === 0) return <p className={styles.empty}>No chat in this lane.</p>;
  return (
    <div className={styles.past}>
      <ChatItems items={items} lane={lane} />
    </div>
  );
}

export { isAtBottom };

export function Chat({
  detail, streaming, activity, activityWait, framed, sendRowEnd, sendRowSwitch, sendRowNote, footer, actions: given, docked = false, dockLead, hiveCommands,
}: Props) {
  const { api, cantReach } = useBackend();
  const actionsFor = useLaneActionsFor();
  const actions = given ?? actionsFor(detail);
  const stop = actionOf(actions, "stop");
  const laneActionDone = useLaneActionDone();
  const readOnly = detail.lane === "plan" || detail.lane === "build" || detail.lane === "check" || detail.lane === "ship";
  const hint = replyHint(detail);
  const closed = hint !== null;
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<ChatLogHandle>(null);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const tray = useImageTray();
  // A command goes without images.
  const commandWithImages = commandWord(text) !== null && (trayHolds(tray) || hasImages(text));
  // Words, images or both; never while an image still uploads.
  const canSend = !closed && (text.trim() !== "" || tray.ids.length > 0 || tray.files.length > 0) && !tray.busy && !commandWithImages && !cantReach;
  const shownHint = hint ?? (tray.busy ? WAIT_FOR_IMAGES : commandWithImages ? COMMAND_WITHOUT_IMAGES : cantReach);
  const talking = detail.pending?.kind === "question" && detail.pending.talking === true;
  // The lane's chat mounts afresh for each lane (it's keyed by lane), so this key is the arrival. Lanes without a reply
  // box leave the ref null, and the hook does nothing there.
  // A question you chose to talk over keeps the cursor allowed: in Plan, Build and Check its stamp is what arrives.
  useFocusOnArrival(replyRef, `${detail.id}/${detail.lane}`, !closed && noOpenQuestion(detail.pending));
  // Chat about this puts the cursor in the reply box, at the end of what it holds (the dock's box on the phone), inside
  // the press so iOS raises the keyboard. Lanes with no reply box (the talk box takes the cursor as it appears), Try it's
  // form and a closed box have none to focus.
  function focusReply() {
    const box = replyRef.current;
    if (!box || box.disabled) return;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }

  async function send() {
    if (!canSend) return;
    const body = joinImages(text, tray.ids, tray.files);
    if (!body) return;
    setError(null);
    try {
      await api.sendMessage(detail.id, { text: body });
      rememberSent(`card:${detail.id}`, body);
      setText("");
      tray.clear();
      logRef.current?.jumpToBottom();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the message.");
    }
  }

  // The error line's buttons press like the lane bar's: greyed while their call runs, one request per press.
  const errorPress = useLaneActionPress(detail.id, { onMoved: () => {} });
  const shownError = errorPress.error ?? error;
  const errorActions = errorLineActions(detail.chat, actions).map((action) =>
    errorPress.busy ? { ...action, enabled: false } : action,
  );
  const errorAsking = useStillAsking(errorActions, errorPress.confirming, errorPress.cancel);

  /** Run a call; a lane action's `id` is reported once the call succeeds. Says whether it succeeded. */
  async function run(action: () => Promise<unknown>, id?: LaneActionId): Promise<boolean> {
    setError(null);
    try {
      await action();
      if (id) laneActionDone(id);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      return false;
    }
  }

  // Esc presses the Send row's Stop, and brings back the message the stopped reply was answering
  // (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md). Only with this reply form drawn and open, and not while the card
  // waits for Claude's API: Spec's hands-off turns and the waits are left to the Stop button.
  const putBack = usePutBack(replyRef, setText, tray);
  useEscToStop(replyRef, !readOnly && !footer && stop !== undefined && !closed && detail.waiting === null, async () => {
    const back = comesBack(`card:${detail.id}`, detail.chat);
    if ((await run(() => laneActionCalls(api).stop(detail.id), "stop")) && back !== null) putBack(back);
  });
  // What the box sent is forgotten once this lane's chat goes (it's keyed by lane). A card that leaves the lane and comes
  // back, by Back to Spec or a parked card started again, gets a turn that writes no chat line of its own, so the walk
  // back would pass the old replies and reach your old message.
  useEffect(() => () => forgetSent(`card:${detail.id}`), [detail.id]);

  return (
    <div className={styles.chat} data-framed={framed || undefined}>
      <ChatLog
        ref={logRef}
        framed={framed}
        items={detail.chat}
        lane={detail.lane}
        streaming={streaming}
        streamingFrom={LANE_AUTHOR[detail.lane] ?? "product-owner"}
        activity={activity}
        activityWait={activityWait}
        turnRunning={detail.turnRunning}
        pending={detail.pending}
        onTalk={focusReply}
        onError={setError}
        waiting={detail.waiting}
        lastActions={errorActions}
        // An error line only carries error actions, and each has its call.
        onAction={(action) => void errorPress.press(action)}
        afterActions={
          errorAsking ? (
            <ConfirmRow
              action={errorAsking}
              busy={errorPress.busy}
              onConfirm={() => void errorPress.confirm()}
              onCancel={errorPress.cancel}
            />
          ) : null
        }
      />
      {docked ? (
        <DockedFooter
          error={shownError}
          footer={footer}
          readOnly={readOnly}
          talkForm={talking ? <TalkForm detail={detail} docked setError={setError} /> : null}
          lead={dockLead}
          sendRowEnd={sendRowEnd}
          sendRowSwitch={sendRowSwitch}
          sendRowNote={sendRowNote}
          hint={shownHint}
          tray={tray}
          canSend={canSend}
          send={() => void send()}
          stop={stop ? { label: stop.label, press: () => void run(() => laneActionCalls(api).stop(detail.id), "stop"), reason: cantReach } : null}
          box={
            <TextBox
              ref={replyRef}
              id="reply"
              className={`${styles.input} ${styles.dockInput}`}
              files={{ source: { cardId: detail.id }, place: "dock", className: styles.dockSlot }}
              commands={{ hive: hiveCommands ?? [], claude: { cardId: detail.id }, cards: { cardId: detail.id }, place: "dock" }}
              rows={1}
              value={text}
              placeholder={canChatAbout(detail.pending) ? "Talk it over: the question stays unanswered" : "Your reply"}
              disabled={closed}
              onSend={() => void send()}
              canSend={canSend}
              onChange={(event) => setText(event.target.value)}
            />
          }
        />
      ) : (
        <div className={styles.footer}>
          {shownError ? (
            <p className={styles.error} role="alert">
              {shownError}
            </p>
          ) : null}
          {footer ? (
            footer
          ) : readOnly ? (
            talking ? (
              <TalkForm detail={detail} setError={setError} stop={stop ? { label: stop.label, press: () => void run(() => laneActionCalls(api).stop(detail.id), "stop") } : null} />
            ) : stop ? (
              <div className={styles.actions}>
                <Button disabled={!!cantReach} title={cantReach ?? undefined} onClick={() => run(() => laneActionCalls(api).stop(detail.id), "stop")}>{stop.label}</Button>
              </div>
            ) : null
          ) : (
            <form
              className={styles.reply}
              onSubmit={(event) => {
                event.preventDefault();
                if (canSend) void send();
              }}
            >
              <ImageField tray={tray} label="Your reply" labelClassName={styles.label} htmlFor="reply">
                <TextBox
                  ref={replyRef}
                  id="reply"
                  className={styles.input}
                  files={{ source: { cardId: detail.id }, place: "above" }}
                  commands={{ hive: hiveCommands ?? [], claude: { cardId: detail.id }, cards: { cardId: detail.id }, place: "above" }}
                  rows={3}
                  value={text}
                  placeholder={canChatAbout(detail.pending) ? "Talk it over: the question stays unanswered" : undefined}
                  disabled={closed}
                  onSend={() => void send()}
                  canSend={canSend}
                  onChange={(event) => setText(event.target.value)}
                />
                <PhotoButton tray={tray} variant="form" disabled={closed} />
              </ImageField>
              {shownHint ? <p className={styles.hint}>{shownHint}</p> : null}
              <div className={styles.actions}>
                <Button type="submit" variant="primary" disabled={!canSend} title={cantReach ?? undefined}>
                  Send
                </Button>
                {stop ? <Button disabled={!!cantReach} title={cantReach ?? undefined} onClick={() => run(() => laneActionCalls(api).stop(detail.id), "stop")}>{stop.label}</Button> : null}
                {sendRowEnd ? <div className={styles.sendRowEnd}>{sendRowEnd}</div> : null}
              </div>
              {sendRowSwitch ? <div className={styles.sendRowSwitch}>{sendRowSwitch}</div> : null}
              {sendRowNote}
            </form>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The chat's footer in the phone's dock: the error line, then the turn status and the Send row's actions, which fold
 * away while you type, then the reply box with Send and Stop, the hint and the note. Try it's form goes there as it is.
 * Plan, Build, Check and Ship put nothing there: only an error line, under the log.
 */
function DockedFooter({
  error, footer, readOnly, talkForm, lead, sendRowEnd, sendRowSwitch, sendRowNote, hint, tray, canSend, send, stop, box,
}: {
  error: string | null;
  footer?: ReactNode;
  readOnly: boolean;
  /** Plan, Build and Check, while a question is being talked over: the talk box, in the dock. */
  talkForm?: ReactNode;
  lead?: ReactNode;
  sendRowEnd?: ReactNode;
  sendRowSwitch?: ReactNode;
  sendRowNote?: ReactNode;
  hint: string | null;
  tray: ImageTrayState;
  canSend: boolean;
  send: () => void;
  stop: { label: string; press: () => void; reason: string | null } | null;
  box: ReactNode;
}) {
  const errorLine = error ? (
    <p className={styles.error} role="alert">
      {error}
    </p>
  ) : null;
  if (readOnly) {
    return talkForm ? (
      <DockPortal folds>
        {errorLine}
        {talkForm}
      </DockPortal>
    ) : (
      errorLine
    );
  }
  if (footer) {
    return (
      <DockPortal>
        {errorLine}
        {footer}
      </DockPortal>
    );
  }
  return (
    <DockPortal folds>
      {errorLine}
      {lead ? <div {...DOCK_FOLDS}>{lead}</div> : null}
      {sendRowEnd ? (
        <div {...DOCK_FOLDS} className={styles.dockActions}>
          {sendRowEnd}
        </div>
      ) : null}
      {sendRowSwitch ? <div {...DOCK_FOLDS}>{sendRowSwitch}</div> : null}
      <form
        className={styles.dockReply}
        {...tray.handlers}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSend) send();
        }}
      >
        <label className={styles.hidden} htmlFor="reply">
          Your reply
        </label>
        <ImageTray tray={tray} />
        <div className={styles.dockRow}>
          <PhotoButton tray={tray} variant="icon" />
          {box}
          <Button type="submit" variant="primary" disabled={!canSend} title={stop?.reason ?? undefined}>
            Send
          </Button>
          {stop ? <Button disabled={!!stop.reason} title={stop.reason ?? undefined} onClick={stop.press}>{stop.label}</Button> : null}
        </div>
        {hint ? <p className={styles.hint}>{hint}</p> : null}
        {sendRowNote}
      </form>
    </DockPortal>
  );
}

const ROLE_WORDS: Partial<Record<Lane, string>> = { plan: "planner", build: "developer", check: "reviewer" };

/**
 * Plan, Build and Check, once Chat about this stamped the open question as talking: the question card is gone, the
 * session still waits, and your words go to it through `{ chat }` on that question
 * (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md, The page). It lives only while the question is
 * stamped, takes the cursor as it appears, and empties when it sends.
 */
function TalkForm({
  detail, docked = false, setError, stop = null,
}: {
  detail: CardDetail;
  docked?: boolean;
  setError: (message: string | null) => void;
  stop?: { label: string; press: () => void } | null;
}) {
  const { api, cantReach } = useBackend();
  const pending = detail.pending;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const tray = useImageTray();
  const boxRef = useRef<HTMLTextAreaElement>(null);
  useFocusOnArrival(boxRef, pending ? `${detail.id}/${detail.lane}/talk/${pending.id}` : null, true);
  const canSend = (text.trim() !== "" || tray.ids.length > 0 || tray.files.length > 0) && !tray.busy && !sending && !cantReach && pending !== null;
  const role = ROLE_WORDS[detail.lane] ?? "session";

  async function send() {
    if (!canSend || !pending) return;
    const body = joinImages(text, tray.ids, tray.files);
    if (!body) return;
    setError(null);
    setSending(true);
    try {
      await api.answer(pending.id, { chat: body });
      setText("");
      tray.clear();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the message.");
    } finally {
      setSending(false);
    }
  }

  const box = (
    <TextBox
      ref={boxRef}
      id="talk"
      className={docked ? `${styles.input} ${styles.dockInput}` : styles.input}
      files={docked ? { source: { cardId: detail.id }, place: "dock", className: styles.dockSlot } : { source: { cardId: detail.id }, place: "above" }}
      rows={docked ? 1 : 3}
      value={text}
      placeholder={`Your words for the ${role}: the question stays unanswered`}
      onSend={() => void send()}
      canSend={canSend}
      onChange={(event) => setText(event.target.value)}
    />
  );
  const hint = tray.busy ? WAIT_FOR_IMAGES : cantReach;
  if (docked) {
    return (
      <form
        className={styles.dockReply}
        {...tray.handlers}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label className={styles.hidden} htmlFor="talk">
          Your words for the {role}
        </label>
        <ImageTray tray={tray} />
        <div className={styles.dockRow}>
          <PhotoButton tray={tray} variant="icon" />
          {box}
          <Button type="submit" variant="primary" disabled={!canSend} title={cantReach ?? undefined}>
            Send
          </Button>
        </div>
        {hint ? <p className={styles.hint}>{hint}</p> : null}
      </form>
    );
  }
  return (
    <form
      className={styles.reply}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <ImageField tray={tray} label={`Your words for the ${role}`} labelClassName={styles.label} htmlFor="talk">
        {box}
        <PhotoButton tray={tray} variant="form" />
      </ImageField>
      {hint ? <p className={styles.hint}>{hint}</p> : null}
      <div className={styles.actions}>
        <Button type="submit" variant="primary" disabled={!canSend} title={cantReach ?? undefined}>
          Send
        </Button>
        {stop ? <Button disabled={!!cantReach} title={cantReach ?? undefined} onClick={stop.press}>{stop.label}</Button> : null}
      </div>
    </form>
  );
}
