import { useEffect, useState } from "react";
import { Link } from "react-router";
import { startWaitReason, stillWaits, type CardSummary, type ChainEntry, type ProjectIdea, type ProjectSummary, type WaitLink } from "@hive/shared";
import { api } from "../api/client";
import { cardBadge } from "./cardBadge";
import { deleteQuestion } from "./deleteText";
import { ideaChanged, ideaFilled } from "./IdeaPanel";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { TextBox } from "./ui/TextBox";
import { ChainList, WaitsForLine } from "./WaitsForLine";
import { WaitsForPicker } from "./WaitsForPicker";
import { TextField } from "./ui/TextField";
import styles from "./IdeaItem.module.css";

export type IdeaMode = "view" | "edit" | "delete";

interface Props {
  idea: ProjectIdea;
  project: ProjectSummary;
  /** Which of Edit and Delete is open: the page holds it, so one idea at a time is. */
  mode: IdeaMode;
  onMode: (mode: IdeaMode) => void;
  /** The idea moved to Refine. */
  onStarted: (card: CardSummary) => void;
  onDeleted: (cardId: string) => void;
  /** The ideas that wait for this one, directly or through others: Delete names them and sends their ids. */
  chain?: ChainEntry[];
}

/**
 * One idea on a project's Ideas page (docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md): its title,
 * whole text and the chat it came from, with Start, Edit and Delete in place. The typed draft lives here, so an open
 * editor keeps what you typed while the list reloads.
 */
export function IdeaItem({ idea, project, mode, onMode, onStarted, onDeleted, chain = [] }: Props) {
  const { card, text, fromChat } = idea;
  const [title, setTitle] = useState(card.title);
  const [draft, setDraft] = useState(text);
  const [pick, setPick] = useState<WaitLink | null>(card.waitsFor ?? null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Escape closes Edit or Delete with nothing done, wherever the focus is.
  useEffect(() => {
    if (mode === "view" || deleting || saving) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onMode("view");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, deleting, saving, onMode]);

  // A form opened again starts from the saved idea, not from words typed before Cancel.
  function open(next: IdeaMode) {
    setSaveError(null);
    setDeleteError(null);
    if (next === "edit") {
      setTitle(card.title);
      setDraft(text);
      setPick(card.waitsFor ?? null);
    }
    onMode(next);
  }

  async function start() {
    setStarting(true);
    setStartError(null);
    try {
      const moved = await api.moveCard(card.id, { lane: "refine" });
      onStarted(moved && typeof moved === "object" && "id" in moved ? moved : { ...card, lane: "refine" });
    } catch (err) {
      setStartError(err instanceof Error ? err.message : "Could not start the idea.");
    } finally {
      setStarting(false);
    }
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      await api.updateIdea(card.id, { title: title.trim(), text: draft.trim(), waitsFor: pick?.id ?? null });
      onMode("view");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save the idea.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteCard(card.id, chain.map((entry) => entry.id));
      onDeleted(card.id);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Could not delete the idea.");
      setDeleting(false);
    }
  }

  const pickChanged = (pick?.id ?? null) !== (card.waitsFor?.id ?? null);
  const canSave =
    !saving &&
    (ideaChanged({ ideaTitle: card.title, ideaText: text }, title, draft) || pickChanged) &&
    ideaFilled(title, draft);
  const waits = stillWaits(card.waitsFor);
  const waitReason = waits && card.waitsFor?.title ? startWaitReason(card.waitsFor.title) : null;
  const badge = cardBadge(card);
  const saveNow = () => void save();
  const error = startError ?? card.moveError;

  return (
    <li className={styles.idea} data-project-color={project.color} data-takes-escape={mode !== "view" || undefined}>
      {mode === "edit" ? (
        <form
          className={styles.form}
          aria-label="Edit this idea"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave) saveNow();
          }}
        >
          <label className={styles.field}>
            Title
            <TextField
              className={styles.control}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className={styles.field}>
            Idea
            <TextBox
              className={styles.control}
              rows={4}
              value={draft}
              onSend={saveNow}
              canSend={canSave}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <WaitsForPicker
            projectId={project.id} forCard={card.id} value={pick?.id ?? null} current={card.waitsFor} onChange={setPick}
            disabled={saving}
          />
          {saveError ? (
            <p className={styles.error} role="alert">
              {saveError}
            </p>
          ) : null}
          <div className={styles.actions}>
            <Button compact variant="primary" disabled={!canSave} onClick={saveNow}>
              Save
            </Button>
            <Button compact disabled={saving} onClick={() => onMode("view")}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className={styles.head}>
            <Link to={`/cards/${card.id}`} className={styles.title}>
              {card.title}
            </Link>
            {badge ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
          </div>
          {card.waitsFor ? <WaitsForLine link={card.waitsFor} /> : null}
          <p className={styles.text}>{text}</p>
          {fromChat ? (
            <p className={styles.from}>
              From the chat <Link to={`/projects/${project.id}/chat/${fromChat.id}`}>{fromChat.title}</Link>
            </p>
          ) : null}
          {mode === "delete" ? (
            <div className={styles.confirm} role="group" aria-label="Delete this idea">
              <p className={styles.question}>{deleteQuestion(card, "tile", chain)}</p>
              <ChainList chain={chain} />
              <div className={styles.actions}>
                <Button compact variant="primary" disabled={deleting} onClick={() => void remove()}>
                  {deleting ? "Deleting…" : "Delete"}
                </Button>
                <Button compact disabled={deleting} onClick={() => onMode("view")}>
                  Cancel
                </Button>
              </div>
              {deleteError ? (
                <p className={styles.error} role="alert">
                  {deleteError}
                </p>
              ) : null}
            </div>
          ) : (
            <div className={styles.actions}>
              <Button compact variant="primary" disabled={starting || waits} title={waitReason ?? undefined} onClick={() => void start()}>
                Start
              </Button>
              <Button compact disabled={starting} onClick={() => open("edit")}>
                Edit
              </Button>
              <button type="button" className={styles.delete} onClick={() => open("delete")}>
                Delete
              </button>
            </div>
          )}
          {mode !== "delete" && waitReason ? <p className={styles.reason}>{waitReason}</p> : null}
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
        </>
      )}
    </li>
  );
}
