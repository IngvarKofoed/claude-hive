import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { LANES, type BinEntry, type ProjectSummary } from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents, useStreamOpen } from "../api/events";
import { Header } from "../components/Header";
import { LaneSteps } from "../components/LaneSteps";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { ProjectMark } from "../components/ui/ProjectMark";
import { clockTime } from "../components/usageTime";
import styles from "./Bin.module.css";

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * What a card whose turn Delete stopped waits for once restored: Retry, for the work the hive runs without you (and the
 * spec keeper's turn); your reply, in Refine and Mockup, where a stopped turn leaves the chat as Stop leaves it; nothing
 * said for the rest of Spec, whose stopped turns differ (a chat reply, a review, an amendment).
 */
export function afterRestore(entry: Pick<BinEntry, "card" | "stopped">): "retry" | "reply" | null {
  if (entry.stopped.length === 0) return null;
  const lane = entry.card.lane;
  if (lane === "plan" || lane === "build" || lane === "check" || lane === "tryit" || lane === "ship") return "retry";
  if (lane === "spec") return entry.stopped.includes("spec keeper") ? "retry" : null;
  return lane === "refine" || lane === "mockup" ? "reply" : null;
}

/** "the developer's turn", "the developer's and the setup's turns", and what it waits for once restored. */
export function stoppedWords(roles: readonly string[], then: "retry" | "reply" | null = "retry"): string {
  const names = roles.map((role) => `the ${role}'s`);
  const joined = names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  const waits = then === "retry" ? " Restored, it waits for you to Retry." : then === "reply" ? " Restored, it waits for your reply." : "";
  return `Delete stopped ${joined} ${plural(roles.length, "turn", "turns")}.${waits}`;
}

/** Whole minutes left, at least one while the entry is still listed. */
export function minutesLeft(goesAt: string, nowMs: number): number {
  return Math.max(1, Math.ceil((Date.parse(goesAt) - nowMs) / 60_000));
}

const laneName = (lane: BinEntry["card"]["lane"]) => (lane === "ideas" ? "Idea" : (LANES.find((l) => l.id === lane)?.name ?? lane));

/** Delete for good's question for one entry: what goes with it. */
export function forGoodQuestion(entry: BinEntry): string {
  const { card, ideas } = entry;
  const goes = card.branch
    ? `Its worktree and the branch ${card.branch} are removed, and its history is deleted. Work that isn't on main is lost.`
    : "Its history is deleted.";
  const withIdeas =
    ideas.length === 0 ? "" : ` ${ideas.length === 1 ? "The idea that waits for it goes" : `The ${ideas.length} ideas that wait for it go`} too.`;
  return `Delete “${card.title}” for good? ${goes}${withIdeas}`;
}

/** Empty the bin's question: how many cards and ideas go. */
export function emptyQuestion(entries: readonly BinEntry[]): string {
  const cards = entries.filter((e) => e.card.lane !== "ideas").length;
  const ideas = entries.filter((e) => e.card.lane === "ideas").length + entries.reduce((n, e) => n + e.ideas.length, 0);
  const parts = [
    cards > 0 ? `${cards} ${plural(cards, "card", "cards")}` : null,
    ideas > 0 ? `${ideas} ${plural(ideas, "idea", "ideas")}` : null,
  ].filter(Boolean);
  return `Empty the bin? ${parts.join(" and ")} ${cards + ideas === 1 ? "is" : "are"} deleted for good, with their worktrees, branches and history. Work that isn't on main is lost.`;
}

type Confirming = { kind: "entry"; id: string } | { kind: "all" } | null;

/**
 * The bin (docs/specs/2026-12-14-bin-for-deleted-cards.md, The page): every card deleted in the last hour, newest first,
 * with Restore and Delete for good. It shows every project, whatever the Projects filter says.
 */
export function Bin() {
  const [entries, setEntries] = useState<BinEntry[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [left, setLeft] = useState<string[]>([]);
  const [restored, setRestored] = useState<{ id: string; title: string; lane: string; stopped: boolean } | null>(null);
  // A load that a newer one overtook is dropped, whichever way it ends.
  const counter = useRef(0);

  const load = useCallback(async () => {
    const mine = ++counter.current;
    try {
      const [list, projectList] = await Promise.all([api.bin(), api.listProjects()]);
      if (mine !== counter.current) return;
      setEntries(list);
      setProjects(projectList.projects);
      setNow(Date.now());
      setError(null);
    } catch (err) {
      if (mine !== counter.current) return;
      setError(err instanceof Error ? err.message : "Could not load the bin.");
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useStreamOpen(() => void load());
  useHiveEvents((event) => {
    if (event.type === "bin.updated" || event.type === "project.updated" || event.type === "project.deleted") void load();
  });

  // The minutes tick once a minute.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Escape closes a question with nothing done.
  useEffect(() => {
    if (!confirming || busy) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirming(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming, busy]);

  async function restore(entry: BinEntry) {
    setBusy(entry.card.id);
    setActionError(null);
    try {
      const result = await api.restoreFromBin(entry.card.id);
      const back = result.restored.find((card) => card.id === entry.card.id);
      setRestored({ id: entry.card.id, title: entry.card.title, lane: back?.lane ?? entry.card.lane, stopped: afterRestore(entry) === "retry" });
      setEntries((prev) => prev.filter((e) => e.card.id !== entry.card.id));
      void load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not restore it.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteForGood(entry: BinEntry) {
    setBusy(entry.card.id);
    setActionError(null);
    try {
      const result = await api.deleteFromBin(entry.card.id);
      setLeft(result.left);
      setConfirming(null);
      setEntries((prev) => prev.filter((e) => e.card.id !== entry.card.id));
      void load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete it.");
    } finally {
      setBusy(null);
    }
  }

  async function empty() {
    setBusy("all");
    setActionError(null);
    try {
      const result = await api.emptyBin();
      setLeft(result.left);
      setConfirming(null);
      setEntries([]);
      void load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not empty the bin.");
    } finally {
      setBusy(null);
    }
  }

  const project = (id: string) => projects.find((p) => p.id === id);

  return (
    <>
      <Header />
      <main className={styles.main}>
        <div className={styles.head}>
          <div>
            <h1 className={styles.title}>Bin</h1>
            <p className={styles.subtitle}>
              A card you delete stays here for an hour. Then the hive deletes it for good: its worktree, branches and history.
            </p>
          </div>
          <Button disabled={entries.length === 0 || busy !== null} onClick={() => { setActionError(null); setConfirming({ kind: "all" }); }}>
            Empty the bin
          </Button>
        </div>
        {confirming?.kind === "all" ? (
          <div className={styles.confirm} role="group" aria-label="Empty the bin" data-takes-escape>
            <p className={styles.question}>{emptyQuestion(entries)}</p>
            <div className={styles.actions}>
              <Button compact variant="primary" disabled={busy !== null} onClick={() => void empty()}>
                {busy === "all" ? "Deleting…" : "Empty the bin"}
              </Button>
              <Button compact disabled={busy !== null} onClick={() => setConfirming(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
        {restored ? (
          <p className={styles.status} role="status">
            “{restored.title}” is back in {restored.lane === "ideas" ? "Ideas" : laneName(restored.lane as BinEntry["card"]["lane"])}
            {restored.stopped ? ", stopped, with Retry" : ""}. <Link to={`/cards/${restored.id}`}>Open it</Link>
          </p>
        ) : null}
        {left.length > 0 ? (
          <div className={styles.left} role="status">
            <p>Deleted. Left behind, to clean up by hand:</p>
            <ul>
              {left.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {actionError ? (
          <p className={styles.error} role="alert">
            {actionError}
          </p>
        ) : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : loaded && entries.length === 0 ? (
          <p className={styles.empty}>The bin is empty. A card you delete stays here for an hour.</p>
        ) : (
          <ul className={styles.list}>
            {entries.map((entry) => {
              const p = project(entry.card.projectId);
              const id = entry.card.id;
              return (
                <li key={id} className={styles.entry} data-project-color={p?.color}>
                  <div className={styles.top}>
                    {p ? (
                      <span className={styles.project}>
                        <ProjectMark color={p.color} icon={p.icon} size="sm" className={p.icon ? undefined : styles.dot} />
                        {p.name}
                      </span>
                    ) : null}
                    <span className={styles.lane}>
                      <span className={styles.laneName}>{laneName(entry.card.lane)}</span>
                      <LaneSteps current={entry.card.lane} compact />
                    </span>
                    <Badge tone="neutral" title={clockTime(entry.goesAt)}>
                      {minutesLeft(entry.goesAt, now)} min left
                    </Badge>
                  </div>
                  <h2 className={styles.entryTitle}>{entry.card.title}</h2>
                  <p className={styles.times}>
                    Deleted at {clockTime(entry.binnedAt)} · goes for good at {clockTime(entry.goesAt)}
                  </p>
                  {entry.stopped.length > 0 ? <p className={styles.stopped}>{stoppedWords(entry.stopped, afterRestore(entry))}</p> : null}
                  {entry.ideas.length > 0 ? (
                    <div className={styles.ideas}>
                      <p>{entry.ideas.length === 1 ? "With it, the idea that waits for it:" : `With it, the ${entry.ideas.length} ideas that wait for it:`}</p>
                      <ul>
                        {entry.ideas.map((idea) => (
                          <li key={idea.id}>{idea.title}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {confirming?.kind === "entry" && confirming.id === id ? (
                    <div className={styles.confirm} role="group" aria-label="Delete for good" data-takes-escape>
                      <p className={styles.question}>{forGoodQuestion(entry)}</p>
                      <div className={styles.actions}>
                        <Button compact variant="primary" disabled={busy !== null} onClick={() => void deleteForGood(entry)}>
                          {busy === id ? "Deleting…" : "Delete for good"}
                        </Button>
                        <Button compact disabled={busy !== null} onClick={() => setConfirming(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className={styles.actions}>
                      <Button compact variant="primary" disabled={busy !== null} onClick={() => void restore(entry)}>
                        {busy === id ? "Restoring…" : "Restore"}
                      </Button>
                      <button
                        type="button"
                        className={styles.forGood}
                        disabled={busy !== null}
                        onClick={() => { setActionError(null); setConfirming({ kind: "entry", id }); }}
                      >
                        Delete for good
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}
