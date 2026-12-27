import { useEffect, useRef, useState } from "react";
import { joinImages, splitImages, type CardDetail, type WaitLink } from "@hive/shared";
import { useBackend } from "./backendScope";
import { ImageField } from "./ImageTray";
import { PhotoButton } from "./PhotoButton";
import { useImageTray, WAIT_FOR_IMAGES } from "./useImageTray";
import { Button } from "./ui/Button";
import { Panel } from "./ui/Panel";
import { TextBox } from "./ui/TextBox";
import { ideaCommands } from "./ui/CommandList";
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
  /** An image of the idea is still uploading: the view greys Start while it is. */
  onBusy?: (busy: boolean) => void;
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
export function IdeaPanel({ detail, title, text, onTitle, onText, waitsFor, onWaitsFor, onChanged, onBusy }: Props) {
  const { api } = useBackend();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // `text` is the idea as stored, its images as marker lines: the box shows the words, the tray holds the images, and
  // each change joins them into `text` again, which Start and Save send (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md).
  const tray = useImageTray();
  // The box keeps its own words, so a trailing space survives; `text` gets them joined with the images.
  const [words, setWords] = useState(() => splitImages(text).words);
  const wordsRef = useRef(words);
  wordsRef.current = words;
  const fill = tray.set;
  useEffect(() => {
    const stored = splitImages(text);
    fill(stored.ids, stored.files);
    // The idea's images are read once, when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill]);
  const idsKey = [...tray.ids, ...tray.files.map((file) => file.id)].join(",");
  useEffect(() => {
    const next = joinImages(wordsRef.current, tray.ids, tray.files);
    if (next !== text.trim()) onText(next);
    // Only a change of the tray's images joins again: the box's words join as they're typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);
  useEffect(() => {
    onBusy?.(tray.busy);
  }, [tray.busy, onBusy]);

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
  const canSave = !busy && !tray.busy && (ideaChanged(detail, title, text) || waitsForChanged(detail, waitsFor)) && ideaFilled(title, text);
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
        <ImageField tray={tray} label="Idea" htmlFor={`idea-text-${detail.id}`} className={styles.field} disabled={busy}>
          <TextBox
            id={`idea-text-${detail.id}`}
            className={styles.control}
            files={{ source: { cardId: detail.id }, place: "below" }}
            commands={ideaCommands({ cardId: detail.id })}
            rows={8}
            value={words}
            onSend={saveNow}
            canSend={canSave}
            onChange={(event) => {
              setWords(event.target.value);
              onText(joinImages(event.target.value, tray.ids, tray.files));
            }}
          />
          <PhotoButton tray={tray} variant="form" disabled={busy} />
        </ImageField>
        {tray.busy ? <p className={styles.note}>{WAIT_FOR_IMAGES}</p> : null}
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
