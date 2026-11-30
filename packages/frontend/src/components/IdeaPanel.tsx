import { useState } from "react";
import type { CardDetail } from "@hive/shared";
import { api } from "../api/client";
import { Button } from "./ui/Button";
import { Panel } from "./ui/Panel";
import { TextBox } from "./ui/TextBox";
import styles from "./IdeaPanel.module.css";

interface Props {
  detail: CardDetail;
  /** The title and text as typed: the Ideas view holds them, since the lane bar's Start saves them too. */
  title: string;
  text: string;
  onTitle: (title: string) => void;
  onText: (text: string) => void;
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

/** The editor for a card in Ideas: its title and text, and Save. Start is in the lane bar. */
export function IdeaPanel({ detail, title, text, onTitle, onText, onChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.updateIdea(detail.id, { title: title.trim(), text: text.trim() });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the idea.");
    } finally {
      setBusy(false);
    }
  }

  // Enter in the Idea box presses Save, the box's own action, never Start, which moves the card.
  const canSave = !busy && ideaChanged(detail, title, text) && ideaFilled(title, text);
  const saveNow = () => void save();

  return (
    <Panel title="Idea">
      <div className={styles.form}>
        <label className={styles.field}>
          Title
          <input
            type="text"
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
