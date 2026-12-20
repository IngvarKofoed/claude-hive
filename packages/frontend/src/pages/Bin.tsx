import { useEffect, useState } from "react";
import { Link } from "react-router";
import { LANES, type BinEntry, type ProjectSummary } from "@hive/shared";
import type { Backend } from "../api/backend";
import { apiFor } from "../api/client";
import { BackendScope, pathFor } from "../components/backendScope";
import { useBackendNames } from "../components/backendNames";
import { useEveryBackend } from "../components/everyBackend";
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
interface BackendBin {
  entries: BinEntry[];
  projects: ProjectSummary[];
}

/** An entry with the backend it's in. `key` is unique across backends. */
interface Row {
  key: string;
  backend: Backend;
  entry: BinEntry;
  project: ProjectSummary | undefined;
}

export function Bin() {
  const { nameOf } = useBackendNames();
  const slices = useEveryBackend<BackendBin>(
    async (api) => {
      const [entries, projectList] = await Promise.all([api.bin(), api.listProjects()]);
      return { entries, projects: projectList.projects };
    },
    (event) => event.type === "bin.updated" || event.type === "project.updated" || event.type === "project.deleted",
  );
  const several = slices.length > 1;
  const [now, setNow] = useState(() => Date.now());
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [left, setLeft] = useState<string[]>([]);
  const [restored, setRestored] = useState<{ id: string; title: string; lane: string; stopped: boolean; path: string } | null>(null);
  // What this page restored or deleted, hidden at once; the next load agrees.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());

  const keyOf = (backend: Backend, id: string) => `${backend.base}:${id}`;
  const rows: Row[] = slices
    .flatMap((slice) =>
      (slice.data?.entries ?? []).map((entry) => ({
        key: keyOf(slice.backend, entry.card.id),
        backend: slice.backend,
        entry,
        project: slice.data?.projects.find((p) => p.id === entry.card.projectId),
      })),
    )
    .filter((row) => !gone.has(row.key))
    .sort((a, b) => Date.parse(b.entry.binnedAt) - Date.parse(a.entry.binnedAt));
  const entries = rows.map((row) => row.entry);
  const loaded = slices.every((s) => s.loaded);
  // With one backend, a failed read takes the list's place, as it always did. With several, each machine that failed
  // says so on its own line, by name, and the others' entries stay (docs/specs/2026-12-19-several-backends-in-one-page.md).
  const errors = several ? [] : slices.filter((s) => s.error && s.data === null && s.reach !== "unreachable");
  const failed = several ? slices.filter((s) => s.data === null && s.loaded) : [];
  const reachable = (backend: Backend) => slices.find((s) => s.backend.base === backend.base)?.reach !== "unreachable";
  const emptiable = rows.filter((row) => reachable(row.backend));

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

  const reloadOf = (backend: Backend) => void slices.find((s) => s.backend.base === backend.base)?.reload();

  async function restore(row: Row) {
    const { entry, backend } = row;
    setBusy(row.key);
    setActionError(null);
    try {
      const result = await apiFor(backend).restoreFromBin(entry.card.id);
      const back = result.restored.find((card) => card.id === entry.card.id);
      setRestored({
        id: entry.card.id,
        title: entry.card.title,
        lane: back?.lane ?? entry.card.lane,
        stopped: afterRestore(entry) === "retry",
        path: pathFor(backend, `/cards/${entry.card.id}`),
      });
      setGone((prev) => new Set(prev).add(row.key));
      reloadOf(backend);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not restore it.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteForGood(row: Row) {
    setBusy(row.key);
    setActionError(null);
    try {
      const result = await apiFor(row.backend).deleteFromBin(row.entry.card.id);
      setLeft(result.left);
      setConfirming(null);
      setGone((prev) => new Set(prev).add(row.key));
      reloadOf(row.backend);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete it.");
    } finally {
      setBusy(null);
    }
  }

  /** Every reachable backend's bin, one after another; a failure on one doesn't stop the others. */
  async function empty() {
    setBusy("all");
    setActionError(null);
    const lines: string[] = [];
    const failures: string[] = [];
    const emptied: Backend[] = [];
    for (const slice of slices) {
      if (slice.reach === "unreachable") continue;
      try {
        lines.push(...(await apiFor(slice.backend).emptyBin()).left);
        emptied.push(slice.backend);
      } catch (err) {
        failures.push(err instanceof Error ? err.message : "Could not empty the bin.");
      }
    }
    setLeft(lines);
    setGone((prev) => {
      const next = new Set(prev);
      for (const row of rows) if (emptied.some((b) => b.base === row.backend.base)) next.add(row.key);
      return next;
    });
    for (const backend of emptied) reloadOf(backend);
    if (failures.length === 0) setConfirming(null);
    else setActionError(failures.join(" "));
    setBusy(null);
  }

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
          <Button disabled={emptiable.length === 0 || busy !== null} onClick={() => { setActionError(null); setConfirming({ kind: "all" }); }}>
            Empty the bin
          </Button>
        </div>
        {confirming?.kind === "all" ? (
          <div className={styles.confirm} role="group" aria-label="Empty the bin" data-takes-escape>
            <p className={styles.question}>{emptyQuestion(emptiable.map((row) => row.entry))}</p>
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
            {restored.stopped ? ", stopped, with Retry" : ""}. <Link to={restored.path}>Open it</Link>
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
        {errors.map((slice) => (
          <p key={slice.backend.base} className={styles.error} role="alert">
            {slice.error}
          </p>
        ))}
        {failed.map((s) =>
          s.reach === "unreachable" || !s.error ? (
            <p key={s.backend.base} className={styles.empty}>
              Can't reach {nameOf(s.backend)} yet. Its bin shows once it answers.
            </p>
          ) : (
            <p key={s.backend.base} className={styles.error} role="alert">
              {nameOf(s.backend)}: {s.error}
            </p>
          ),
        )}
        {errors.length > 0 ? null : loaded && entries.length === 0 ? (
          failed.length > 0 ? null : (
            <p className={styles.empty}>The bin is empty. A card you delete stays here for an hour.</p>
          )
        ) : (
          <ul className={styles.list}>
            {rows.map((row) => {
              const { entry, project: p } = row;
              const id = row.key;
              return (
                <BackendScope key={id} backend={row.backend} rows as="li">
                <div className={styles.entry} data-project-color={p?.color}>
                  <div className={styles.top}>
                    {p ? (
                      <span className={styles.project}>
                        <ProjectMark color={p.color} icon={p.icon} size="sm" className={p.icon ? undefined : styles.dot} />
                        {p.name}
                        {several ? <span className={styles.machine}> · {nameOf(row.backend)}</span> : null}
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
                        <Button compact variant="primary" disabled={busy !== null} onClick={() => void deleteForGood(row)}>
                          {busy === id ? "Deleting…" : "Delete for good"}
                        </Button>
                        <Button compact disabled={busy !== null} onClick={() => setConfirming(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className={styles.actions}>
                      <Button compact variant="primary" disabled={busy !== null} onClick={() => void restore(row)}>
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
                </div>
                </BackendScope>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}
