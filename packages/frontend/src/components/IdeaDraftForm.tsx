import { useEffect, useState } from "react";
import type { IdeaDraft } from "@hive/shared";
import { api } from "../api/client";
import { WaitsForPicker } from "./WaitsForPicker";
import { Button } from "./ui/Button";
import { TextBox } from "./ui/TextBox";
import { TextField } from "./ui/TextField";
import styles from "./IdeaDraftForm.module.css";

/** The draft form, in the chat column under the log: Title, Idea, Add and Cancel. Its text is local; a ready draft fills it, a failed one leaves it empty. */
export function IdeaDraftForm({ projectId, chatId, draft, onChanged }: { projectId: string; chatId: string; draft: IdeaDraft; onChanged: () => void }) {
  const [title, setTitle] = useState(draft.status === "ready" || draft.status === "start-failed" ? draft.title : "");
  const [text, setText] = useState(draft.status === "ready" || draft.status === "start-failed" ? draft.text : "");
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
    setText(filled ? draft.text : "");
  }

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

  const filled = title.trim() !== "" && text.trim() !== "";
  const canAdd = !busy && !drafting && !startFailed && filled;
  const add = () =>
    void run(
      () => api.newCard({ projectId, title: title.trim(), text: text.trim(), chatId, ...(waitsFor ? { waitsFor } : {}) }),
      "Could not add the idea.",
      true,
    );
  async function addAndStart() {
    setStarting(true);
    try {
      await run(
        () => api.newCard({ projectId, title: title.trim(), text: text.trim(), chatId, start: true }),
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
        <label className={`${styles.field} ${styles.grow}`}>
          Idea
          <TextBox
            className={styles.control}
            rows={4}
            value={text}
            disabled={locked}
            onSend={add}
            canSend={canAdd}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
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
