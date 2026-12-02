import { useState } from "react";
import type { CardDetail, WaitLink } from "@hive/shared";
import { api } from "../api/client";
import { Button } from "./ui/Button";
import { Panel } from "./ui/Panel";
import { TextBox } from "./ui/TextBox";
import { WaitsForPicker } from "./WaitsForPicker";
import { TextField } from "./ui/TextField";
import styles from "./IdeaPanel.module.css";

interface Props {
  detail: CardDetail;
  /** The title and text as typed: the Ideas view holds them, since the lane bar's Start saves them too. */
  title: string;
  text: string;
  onTitle: (title: string) => void;
  onText: (text: string) => void;
  /** What the idea waits for as picked: the Ideas view holds it with the title and text, so Start reads it too. */
  waitsFor: WaitLink | null;
  onWaitsFor: (link: WaitLink | null) => void;
  /** The idea was saved: fetch the card again. */
  onChanged: () => void;
}

/** Whether both of an idea's fields have something in them. */
export function ideaFilled(title: string, text: string): boolean {
  return title.trim() !== "" && text.trim() !== "";
}

/** Whether the typed title or text differ from the card's saved idea. */
export function ideaChanged(detail: { ideaTitle: string; ideaText: string }, title: string, text: string): boolean {
  return title.trim() !== detail.ideaTitle || text.trim() !== detail.ideaText;
}

/** Whether the picked Waits for differs from the card's saved link. */
export function waitsForChanged(detail: { waitsFor: WaitLink | null }, pick: WaitLink | null): boolean {
  return (pick?.id ?? null) !== (detail.waitsFor?.id ?? null);
}

/** The editor for a card in Ideas: its title, text and Waits for, and Save. Start is in the lane bar. */
export function IdeaPanel({ detail, title, text, onTitle, onText, waitsFor, onWaitsFor, onChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.updateIdea(detail.id, { title: title.trim(), text: text.trim(), waitsFor: waitsFor?.id ?? null });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the idea.");
    } finally {
      setBusy(false);
    }
  }

  // Enter in the Idea box presses Save, the box's own action, never Start, which moves the card.
  const canSave = !busy && (ideaChanged(detail, title, text) || waitsForChanged(detail, waitsFor)) && ideaFilled(title, text);
  const saveNow = () => void save();

  return (
    <Panel title="Idea">
      <div className={styles.form}>
        <label className={styles.field}>
          Title
          <TextField
            className={styles.control}
            value={title}
            onChange={(event) => onTitle(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          Idea
          <TextBox
            className={styles.control}
            rows={8}
            value={text}
            onSend={saveNow}
            canSend={canSave}
            onChange={(event) => onText(event.target.value)}
          />
        </label>
        <WaitsForPicker
          projectId={detail.projectId}
          forCard={detail.id}
          value={waitsFor?.id ?? null}
          current={detail.waitsFor}
          onChange={onWaitsFor}
          disabled={busy}
        />
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button disabled={!canSave} onClick={saveNow}>
            Save
          </Button>
        </div>
      </div>
    </Panel>
  );
}
