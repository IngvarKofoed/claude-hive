import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { BinEntry } from "@hive/shared";
import { BACKENDS, type Backend } from "../api/backend";
import { useBackend } from "./backendScope";
import { useHiveEvents } from "../api/events";
import { Button } from "./ui/Button";
import { clockTime } from "./usageTime";
import styles from "./BinnedLine.module.css";

/** What the line says: the card, the ideas that went with it, and when the hive deletes them for good. */
export function binnedWords(entry: BinEntry): string {
  const n = entry.ideas.length;
  const until = clockTime(entry.goesAt);
  const title = `“${entry.card.title}”`;
  if (n === 0) return `${title} is in the bin until ${until}.`;
  return n === 1
    ? `${title} and the idea that waits for it are in the bin until ${until}.`
    : `${title} and the ${n} ideas that wait for it are in the bin until ${until}.`;
}

/** What the card page's Delete card hands the board: the entry, and the base of the backend whose bin holds it. */
export interface BinnedState {
  binned: BinEntry;
  binnedOn?: string;
}

/**
 * The bin entry a page shows its Undo line for (docs/specs/2026-12-14-bin-for-deleted-cards.md, The page): set by the
 * page's own delete, or handed over in the location state by the card page's Delete card, which goes to the board. The
 * state is cleared at once, so a reload doesn't show the line again. One entry at a time: a newer delete replaces it.
 * The entry keeps the backend whose bin holds it, so its Undo and its close go there
 * (docs/specs/2026-12-19-several-backends-in-one-page.md): the one `show` names, the one the state names, else the
 * page's scope.
 */
export function useBinnedLine(): {
  entry: BinEntry | null;
  backend: Backend;
  show: (entry: BinEntry, backend?: Backend) => void;
  close: () => void;
} {
  const location = useLocation();
  const navigate = useNavigate();
  const scope = useBackend().backend;
  const [held, setHeld] = useState<{ entry: BinEntry; backend: Backend } | null>(null);
  const state = location.state as BinnedState | null;
  const handed = state?.binned;
  const handedOn = state?.binnedOn;
  useEffect(() => {
    if (!handed) return;
    setHeld({ entry: handed, backend: BACKENDS.find((b) => b.base === handedOn) ?? scope });
    navigate(location.pathname + location.search, { replace: true, state: null });
    // The state is read once, as it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handed]);
  const show = useCallback((entry: BinEntry, backend?: Backend) => setHeld({ entry, backend: backend ?? scope }), [scope]);
  const close = useCallback(() => setHeld(null), []);
  return { entry: held?.entry ?? null, backend: held?.backend ?? scope, show, close };
}

interface Props {
  entry: BinEntry;
  onClose: () => void;
}

/** The line under the page's heading after a Delete: Undo, a link to the bin and ×. */
export function BinnedLine({ entry, onClose }: Props) {
  const { api } = useBackend();
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = entry.card.id;
  const current = useRef(id);
  current.current = id;

  useEffect(() => setError(null), [id]);

  // Restored or gone for good, here or elsewhere: the bin no longer lists the card.
  useHiveEvents((event) => {
    if (event.type !== "bin.updated") return;
    api
      .bin()
      .then((list) => {
        if (current.current === id && !list.some((e) => e.card.id === id)) onClose();
      })
      .catch(() => {});
  });

  async function undo() {
    setUndoing(true);
    setError(null);
    try {
      await api.restoreFromBin(id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore it.");
      setUndoing(false);
    }
  }

  return (
    <div className={styles.line} role="status">
      <p className={styles.words}>{binnedWords(entry)}</p>
      <div className={styles.actions}>
        <Button compact variant="primary" disabled={undoing} onClick={() => void undo()}>
          {undoing ? "Undoing…" : "Undo"}
        </Button>
        <Link to="/bin" className={styles.link}>
          Open the bin
        </Link>
        <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
