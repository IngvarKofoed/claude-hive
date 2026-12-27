import { useEffect, useId, useState } from "react";
import { joinImages, splitImages, type IdeaDraft } from "@hive/shared";
import { useBackend } from "./backendScope";
import { WaitsForPicker } from "./WaitsForPicker";
import { ImageField } from "./ImageTray";
import { PhotoButton } from "./PhotoButton";
import { ChatFilesPicker } from "./ScratchPicker";
import { useImageTray, WAIT_FOR_IMAGES } from "./useImageTray";
import { Button } from "./ui/Button";
import { TextBox } from "./ui/TextBox";
import { ideaCommands } from "./ui/CommandList";
import { TextField } from "./ui/TextField";
import styles from "./IdeaDraftForm.module.css";

/** The draft form, in the chat column under the log: Title, Idea, Add and Cancel. Its text is local; a ready draft fills it, a failed one leaves it empty. */
export function IdeaDraftForm({
  projectId, chatId, draft, onChanged, chatImages = 0,
}: {
  projectId: string;
  chatId: string;
  draft: IdeaDraft;
  onChanged: () => void;
  /** How many images the chat's messages hold: they go with the idea, in its copy of the chat. */
  chatImages?: number;
}) {
  const { api } = useBackend();
  const textId = useId();
  const tray = useImageTray();
  const [title, setTitle] = useState(draft.status === "ready" || draft.status === "start-failed" ? draft.title : "");
  const [text, setText] = useState(() => draftWords(draft));
  // The card the idea waits for: Add & start is greyed while one is picked, since an idea that waits can't start.
  const [waitsFor, setWaitsFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Add & start shows Starting… for its whole request, whatever a refetch says.
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A failed Start's own reason, shown in place of the draft's.
  const [startError, setStartError] = useState<string | null>(null);
  const drafting = draft.status === "drafting";
  const startFailed = draft.status === "start-failed";
  const underWay = startFailed && draft.reason === "";

  // The draft turn finished: its words fill the fields. A refetch with the same words leaves your edits alone. Done
  // while rendering, not in an effect: an effect's first run could land after an edit made before it, and undo it
  // (docs/changelog/2026-12-08-draft-forms-keep-an-early-edit.md).
  const words = JSON.stringify([draft.status, draft.title, draft.text]);
  const [filledFrom, setFilledFrom] = useState(words);
  if (filledFrom !== words) {
    setFilledFrom(words);
    const filled = draft.status === "ready" || draft.status === "start-failed";
    setTitle(filled ? draft.title : "");
    setText(draftWords(draft));
  }
  // A failed Add & start keeps the idea's text as it was sent, its images as markers: they show in the locked tray.
  const stored = draft.status === "start-failed" ? splitImages(draft.text) : null;
  const storedKey = stored ? [...stored.ids, ...stored.files.map((file) => file.id)].join(",") : "";
  const fillTray = tray.set;
  useEffect(() => {
    if (stored && storedKey) fillTray(stored.ids, stored.files);
    // Read again only when the stored attachments change, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedKey, fillTray]);

  // Another card's form: a failed Start's reason, or a failed add's error, was about something before it.
  useEffect(() => {
    setStartError(null);
    if (draft.cardId) setError(null);
  }, [draft.cardId]);

  /** `adds`: the action adds the idea, so a failure refetches the chat, which may say the idea was added already. */
  async function run(action: () => Promise<unknown>, failure: string, adds = false) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : failure);
      // A lost answer, or the hive's "Start or close the idea first": the chat's form may wait on a card already.
      if (adds) onChanged();
    } finally {
      setBusy(false);
    }
  }

  // An idea needs a title; its text may be images alone.
  const filled = title.trim() !== "" && (text.trim() !== "" || tray.ids.length > 0 || tray.files.length > 0);
  const canAdd = !busy && !drafting && !startFailed && filled && !tray.busy;
  const add = () =>
    void run(
      async () => {
        await api.newCard({ projectId, title: title.trim(), text: joinImages(text, tray.ids, tray.files), chatId, ...(waitsFor ? { waitsFor } : {}) });
        tray.clear();
      },
      "Could not add the idea.",
      true,
    );
  async function addAndStart() {
    setStarting(true);
    try {
      await run(
        async () => {
          await api.newCard({ projectId, title: title.trim(), text: joinImages(text, tray.ids, tray.files), chatId, start: true });
          tray.clear();
        },
        "Could not add the idea.",
        true,
      );
    } finally {
      setStarting(false);
    }
  }
  async function startAdded() {
    if (!draft.cardId) return;
    const cardId = draft.cardId;
    setBusy(true);
    setStarting(true);
    setError(null);
    setStartError(null);
    try {
      await api.moveCard(cardId, { lane: "refine" });
      onChanged();
    } catch (err) {
      setStartError(err instanceof Error ? err.message : "Could not start the idea.");
    } finally {
      setBusy(false);
      setStarting(false);
    }
  }
  const locked = drafting || startFailed;

  return (
    <div className={styles.form}>
      {/* The fields' box: on the phone it scrolls above the buttons, which stay at the sheet's bottom; above 40rem it lays
          out as if it weren't there (docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md). */}
      <div className={styles.fields}>
        {drafting ? <p className={styles.drafting}>Drafting…</p> : null}
        {underWay ? <p className={styles.drafting}>Starting…</p> : null}
        {draft.status === "failed" ? (
          <p className={styles.error} role="alert">
            {draft.reason}
          </p>
        ) : null}
        {startFailed && !underWay ? (
          <p className={styles.error} role="alert">
            Added to Ideas, but it didn't start: {startError ?? draft.reason}
          </p>
        ) : null}
        <label className={styles.field}>
          Title
          <TextField className={styles.control} value={title} disabled={locked} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <ImageField tray={tray} label="Idea" htmlFor={textId} className={`${styles.field} ${styles.grow}`} disabled={locked}>
          <TextBox
            id={textId}
            className={styles.control}
            files={{ source: { projectId, from: "base" }, place: "below", className: styles.growSlot }}
            commands={ideaCommands({ projectId })}
            rows={4}
            value={text}
            disabled={locked}
            onSend={add}
            canSend={canAdd}
            onChange={(e) => setText(e.target.value)}
          />
          <PhotoButton tray={tray} variant="form" disabled={locked} />
        </ImageField>
        {/* Outside the Idea field, which shrinks to the form's spare height: the button would overflow it. */}
        <ChatFilesPicker chatId={chatId} tray={tray} disabled={locked} />
        {tray.busy ? <p className={styles.note}>{WAIT_FOR_IMAGES}</p> : null}
        {chatImages > 0 && !startFailed ? (
          <p className={styles.note}>
            The chat goes with the idea as a copy, and {chatImages === 1 ? "its image" : `its ${chatImages} images`} with it.
          </p>
        ) : null}
        {!startFailed ? (
          <WaitsForPicker projectId={projectId} value={waitsFor} disabled={busy || drafting} onChange={(link) => setWaitsFor(link?.id ?? null)} />
        ) : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className={styles.actions}>
        {startFailed ? (
          <>
            <Button variant="primary" disabled={busy || underWay || !draft.cardId} onClick={() => void startAdded()}>
              {starting || underWay ? "Starting…" : "Start"}
            </Button>
            <Button disabled={busy || underWay} onClick={() => void run(() => api.closeDraft(chatId), "Could not close the form.")}>
              Close
            </Button>
          </>
        ) : (
          <>
            <Button variant="primary" disabled={!canAdd} onClick={add}>
              Add
            </Button>
            <Button disabled={!canAdd || waitsFor !== null} onClick={() => void addAndStart()}>
              {starting ? "Starting…" : "Add & start"}
            </Button>
            <Button disabled={busy} onClick={() => void run(() => api.closeDraft(chatId), "Could not close the form.")}>
              Cancel
            </Button>
          </>
        )}
      </div>
      {!startFailed && waitsFor !== null ? <p className={styles.note}>Add & start is greyed until then.</p> : null}
    </div>
  );
}

/** The words a draft fills the Idea box with: a ready draft's text, or a start-failed one's without its images' markers. */
function draftWords(draft: IdeaDraft): string {
  if (draft.status === "ready") return draft.text;
  if (draft.status === "start-failed") return splitImages(draft.text).words;
  return "";
}
