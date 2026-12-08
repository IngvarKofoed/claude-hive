import { useRef, useState } from "react";
import type { IdeaDraft } from "@hive/shared";
import { api } from "../api/client";
import { WaitsForPicker } from "./WaitsForPicker";
import { Button } from "./ui/Button";
import { TextBox } from "./ui/TextBox";
import { TextField } from "./ui/TextField";
import styles from "./PhaseListForm.module.css";

interface Item {
  /** Only for React: keeps a phase's fields with it when the list is reordered. */
  key: number;
  title: string;
  text: string;
}

/**
 * The Make it phases form, in the chat column under the log, in place of the idea form
 * (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Make it phases, The form). Its edits are local; a
 * ready draft fills the list, and a failed one leaves one empty phase under its reason.
 */
export function PhaseListForm({ projectId, chatId, draft, onChanged }: { projectId: string; chatId: string; draft: IdeaDraft; onChanged: () => void }) {
  const nextKey = useRef(0);
  const blank = (): Item => ({ key: nextKey.current++, title: "", text: "" });
  const [items, setItems] = useState<Item[]>(() => fill(draft, blank));
  // The card phase 1 waits for: Add & start is greyed while one is picked, since a phase that waits can't start.
  const [waitsFor, setWaitsFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drafting = draft.status === "drafting";

  // The draft turn finished: its phases fill the list. A refetch with the same phases leaves your edits alone. Done
  // while rendering, not in an effect: an effect's first run could land after an edit made before it, and undo it
  // (docs/changelog/2026-12-08-draft-forms-keep-an-early-edit.md).
  const words = JSON.stringify([draft.status, draft.phases]);
  const [filledFrom, setFilledFrom] = useState(words);
  if (filledFrom !== words) {
    setFilledFrom(words);
    setItems(fill(draft, blank));
  }

  const change = (key: number, patch: Partial<Item>) =>
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  const move = (index: number, by: -1 | 1) =>
    setItems((list) => {
      const next = [...list];
      [next[index], next[index + by]] = [next[index + by]!, next[index]!];
      return next;
    });

  const filled = items.every((item) => item.title.trim() !== "" && item.text.trim() !== "");
  const canAdd = !busy && !drafting && filled;
  const body = () => items.map((item) => ({ title: item.title.trim(), text: item.text.trim() }));

  async function submit(start: boolean) {
    setBusy(true);
    setStarting(start);
    setError(null);
    try {
      await api.addPhases(chatId, { phases: body(), ...(waitsFor ? { waitsFor } : {}), ...(start ? { start: true } : {}) });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the phases.");
      // A lost answer, or "Start or close the idea first": the chat's form may have changed already.
      onChanged();
    } finally {
      setBusy(false);
      setStarting(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await api.closeDraft(chatId);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not close the form.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.form}>
      {/* The fields' box: on the phone it scrolls above the buttons, which stay at the sheet's bottom; above 40rem it lays
          out as if it weren't there (docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md). */}
      <div className={styles.fields}>
        {drafting ? <p className={styles.drafting}>Drafting…</p> : null}
        {draft.status === "failed" ? (
          <p className={styles.error} role="alert">
            {draft.reason}
          </p>
        ) : null}
        <div className={styles.header}>
          <h3 className={styles.heading}>Phases · {items.length}</h3>
          <p className={styles.note}>
            Added as {items.length} {items.length === 1 ? "idea" : "ideas"} in this order, each waiting for the one before it to be on main.
          </p>
        </div>
        <ol className={styles.list}>
          {items.map((item, index) => {
            const n = index + 1;
            return (
              <li key={item.key} className={styles.phase}>
                <div className={styles.phaseHead}>
                  <span className={styles.number}>Phase {n}</span>
                  <div className={styles.tools}>
                    <Button compact aria-label={`Move phase ${n} up`} disabled={busy || drafting || index === 0} onClick={() => move(index, -1)}>
                      ↑
                    </Button>
                    <Button
                      compact
                      aria-label={`Move phase ${n} down`}
                      disabled={busy || drafting || index === items.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      ↓
                    </Button>
                    <Button
                      compact
                      aria-label={`Remove phase ${n}`}
                      disabled={busy || drafting || items.length === 1}
                      onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
                <label className={styles.field}>
                  Title
                  <TextField
                    className={styles.control}
                    aria-label={`Title of phase ${n}`}
                    value={item.title}
                    disabled={drafting}
                    onChange={(e) => change(item.key, { title: e.target.value })}
                  />
                </label>
                <label className={styles.field}>
                  Idea
                  <TextBox
                    className={styles.control}
                    aria-label={`Idea of phase ${n}`}
                    rows={3}
                    value={item.text}
                    disabled={drafting}
                    onSend={() => void submit(false)}
                    canSend={canAdd}
                    onChange={(e) => change(item.key, { text: e.target.value })}
                  />
                </label>
                {index === 0 ? (
                  <WaitsForPicker projectId={projectId} value={waitsFor} note={false} disabled={busy || drafting} onChange={(link) => setWaitsFor(link?.id ?? null)} />
                ) : (
                  <p className={styles.note}>Waits for phase {index}</p>
                )}
              </li>
            );
          })}
        </ol>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className={styles.actions}>
        <Button disabled={busy || drafting} onClick={() => setItems((list) => [...list, blank()])}>
          + Add a phase
        </Button>
        <Button variant="primary" disabled={!canAdd} onClick={() => void submit(false)}>
          Add
        </Button>
        <Button disabled={!canAdd || waitsFor !== null} onClick={() => void submit(true)}>
          {starting ? "Starting…" : "Add & start"}
        </Button>
        <Button disabled={busy} onClick={() => void cancel()}>
          Cancel
        </Button>
      </div>
      {waitsFor !== null ? <p className={styles.note}>Add & start is greyed until then.</p> : null}
    </div>
  );
}

/** The list a draft opens with: its phases once ready, otherwise one empty phase. */
function fill(draft: IdeaDraft, blank: () => Item): Item[] {
  if (draft.status === "ready" && draft.phases.length > 0) {
    return draft.phases.map((p) => ({ ...blank(), title: p.title, text: p.text }));
  }
  return [blank()];
}
