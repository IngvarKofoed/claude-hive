import { useEffect, useState } from "react";
import { LANES, type WaitLink, type WaitOption } from "@hive/shared";
import { useBackend } from "./backendScope";
import styles from "./WaitsForPicker.module.css";

export interface WaitsForPickerProps {
  /** The project the idea is in; null until one is chosen, which disables the picker. */
  projectId: string | null;
  /** The idea being edited, so the server leaves it out and flags the cards that wait for it; left out for a new idea. */
  forCard?: string;
  /** The picked card's id, or null for Nothing. */
  value: string | null;
  onChange(link: WaitLink | null): void;
  /** The line under the picker; false leaves it out, as Make it phases' phase 1 does. */
  note?: boolean;
  /** Greyed while the form it sits in is held or sending. */
  disabled?: boolean;
  /**
   * The idea's saved link as the live card has it now. While `value` is that card, the note reads its lane from here,
   * and the options are fetched again when that lane changes, so a card that lands while the form is open reads on main.
   */
  current?: WaitLink | null;
}

const laneName = (lane: string) => LANES.find((l) => l.id === lane)?.name ?? lane;

/**
 * What an idea waits for (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Choosing what an idea
 * waits for): Nothing, then the project's cards grouped by lane in board order, as the server lists them. A card that
 * waits for this idea is greyed, so the picker and the server's 409 can't disagree. A pick missing from the list, a card
 * that has landed since, stays as an option.
 */
export function WaitsForPicker({
  projectId, forCard, value, onChange, note = true, disabled = false, current = null,
}: WaitsForPickerProps) {
  const { api } = useBackend();
  const [options, setOptions] = useState<WaitOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const currentLane = current?.lane ?? null;
  useEffect(() => {
    setOptions(null);
    setError(null);
    if (!projectId) return;
    let alive = true;
    api
      .waitOptions(projectId, forCard)
      .then((answer) => {
        if (alive) setOptions(answer.options);
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [projectId, forCard, currentLane]);

  // The live link wins over the fetched option for the saved pick: its lane is the card's as it is now.
  const live = current !== null && current.id === value ? current : null;
  const listed = value === null ? null : (options?.find((option) => option.id === value) ?? null);
  const picked = live && live.title !== null && live.lane !== null
    ? { id: live.id, title: live.title, lane: live.lane, loop: false }
    : live ? null : listed;
  const groups = LANES.map((lane) => ({ lane, options: (options ?? []).filter((o) => o.lane === lane.id) }))
    .filter((group) => group.options.length > 0);

  function pick(id: string) {
    if (id === "") return onChange(null);
    const option = options?.find((o) => o.id === id);
    onChange(option ? { id: option.id, title: option.title, lane: option.lane } : { id, title: null, lane: null });
  }

  const line = !projectId
    ? "Choose a project first."
    : error
      ? `The cards couldn't be loaded: ${error}`
      : !note
        ? null
        : value === null
          ? "Pick a card this idea builds on, and Start waits until it's on main."
          : picked && picked.lane !== "done"
            ? `Start waits until “${picked.title}” is on main. It's in ${laneName(picked.lane)} now.`
            : options === null && !live
              ? null
              : picked
                ? `✓ ${picked.title} is on main`
                : "✓ The card it waited for is on main";

  return (
    <div className={styles.picker}>
      <label className={styles.field}>
        Waits for
        <select
          className={styles.control}
          value={value ?? ""}
          disabled={disabled || !projectId}
          onChange={(event) => pick(event.target.value)}
        >
          <option value="">Nothing</option>
          {groups.map(({ lane, options: inLane }) => (
            <optgroup key={lane.id} label={lane.name}>
              {inLane.map((option) => (
                <option key={option.id} value={option.id} disabled={option.loop}>
                  {option.loop ? `${option.title} · waits for this idea` : option.title}
                </option>
              ))}
            </optgroup>
          ))}
          {value !== null && options !== null && !picked && (
            <option value={value}>The card it waited for · on main</option>
          )}
          {value !== null && options === null && <option value={value}>Loading…</option>}
        </select>
      </label>
      {line && (
        <p className={styles.note} data-error={error ? true : undefined}>
          {line}
        </p>
      )}
    </div>
  );
}
