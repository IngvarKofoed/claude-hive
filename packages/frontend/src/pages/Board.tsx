import { useMemo, useRef, useState, type DragEvent } from "react";
import { useNavigate } from "react-router";
import {
  LANES,
  type BinEntry,
  type BoardResponse,
  type CardSummary,
  type Lane,
  type ProjectChatSummary,
  type ProjectSummary,
} from "@hive/shared";
import { ownBackend, type Backend } from "../api/backend";
import { apiFor } from "../api/client";
import { BackendScope, pathFor } from "../components/backendScope";
import { useBackendName } from "../components/backendNames";
import { applyBoardEvent } from "../components/cardsInProgress";
import { sliceOf, useEveryBackend } from "../components/everyBackend";
import { notAnsweredWords } from "../components/MachineSection";
import { BinnedLine, useBinnedLine } from "../components/BinnedLine";
import { boardSummary } from "../components/cardBadge";
import { AddProjectLink, useAddProjectWhere } from "../components/AddProjectLink";
import { Header } from "../components/Header";
import { ProjectPanel } from "../components/ProjectPanel";
import { panelColumns, usePanelsFit } from "../components/panelColumns";
import { ProjectRow } from "../components/ProjectRow";
import { usePhone } from "../components/phone";
import { useProjectFilter } from "../components/projectFilterContext";
import { Button } from "../components/ui/Button";
import styles from "./Board.module.css";

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const index = list.findIndex((x) => x.id === item.id);
  if (index === -1) return [...list, item];
  const next = list.slice();
  next[index] = item;
  return next;
}

const NO_EVENTS = () => false;

function looksLike<T extends { id: string }>(value: unknown): value is T {
  return typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "string";
}

type Layout = "lane" | "project";

/** Why By lane is greyed on a phone: visible, since a greyed button has no hover there. */
export const BY_LANE_NEEDS_WIDTH = "By lane needs a wider window.";

/** Where this browser remembers the layout: a view preference for the one person at it. */
export const LAYOUT_KEY = "hive.boardLayout";

// Storage can be missing or refuse (a private window, blocked site data): then the board opens By lane, and the
// switch still works for the visit.
function readLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "project" ? "project" : "lane";
  } catch {
    return "lane";
  }
}

function storeLayout(layout: Layout) {
  try {
    localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    // Remembered for this visit only.
  }
}

/** Where this browser remembers the Compact switch, in the same way. */
export const COMPACT_KEY = "hive.boardCompact";

function readCompact(): boolean {
  try {
    return localStorage.getItem(COMPACT_KEY) === "on";
  } catch {
    return false;
  }
}

function storeCompact(compact: boolean) {
  try {
    localStorage.setItem(COMPACT_KEY, compact ? "on" : "off");
  } catch {
    // Remembered for this visit only.
  }
}

type BandTone = "you" | "you-plain" | "hands-off";

/**
 * The bands over By lane's headers, saying which lanes are yours and which run hands off. They're the board's wording,
 * not lane data: `withYou` can't tell Ideas' "you" from Refine to Spec's "with you". Together they cover every lane,
 * in order (checked in Board.test.tsx).
 */
export const PHASE_BANDS: { label: string; lanes: Lane[]; tone?: BandTone }[] = [
  { label: "you", lanes: ["ideas"], tone: "you-plain" },
  { label: "with you", lanes: ["refine", "mockup", "spec"], tone: "you" },
  { label: "hands off", lanes: ["plan", "build", "check"], tone: "hands-off" },
  { label: "you", lanes: ["tryit"], tone: "you" },
  { label: "hands off", lanes: ["ship"], tone: "hands-off" },
  { label: "", lanes: ["done"] },
];

/** One backend's part of the board, after the Projects filter. */
interface Machine {
  backend: Backend;
  /** The backend has answered since load; until then its heading and one line are all the board shows of it. */
  answered: boolean;
  /** Its first load is still under way, and it hasn't read as unreachable: the heading alone, no line yet. */
  loading: boolean;
  projects: ProjectSummary[];
  shownProjects: ProjectSummary[];
  cards: CardSummary[];
  chats: ProjectChatSummary[];
}

/** A machine's name over its part of the board, with the line that says it hasn't answered yet. */
function MachineHeading({ machine }: { machine: Machine }) {
  const label = useBackendName(machine.backend);
  return (
    <div className={styles.machine}>
      <h2 className={styles.machineName}>{label}</h2>
      {machine.answered || machine.loading ? null : <p className={styles.machineWaiting}>{notAnsweredWords(label)}</p>}
    </div>
  );
}

/** The same across By lane's lanes, above the machine's swimlanes. */
function MachineRow({ machine }: { machine: Machine }) {
  return (
    <div className={styles.machineRow}>
      <MachineHeading machine={machine} />
    </div>
  );
}

export function Board() {
  const navigate = useNavigate();
  // Every backend's board, kept current from its own events (docs/specs/2026-12-19-several-backends-in-one-page.md).
  const slices = useEveryBackend<BoardResponse>((api) => api.board(), NO_EVENTS, { apply: applyBoardEvent });
  // What a press on the board changed at once (a card moved or deleted, a trust check): good while its backend's data
  // is the one it was made over, and gone with the next event or load, which has the same news.
  const [patches, setPatches] = useState<Record<string, { over: BoardResponse; board: BoardResponse }>>({});
  const [dragging, setDragging] = useState<CardSummary | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const binned = useBinnedLine();
  const [storedLayout, setLayout] = useState<Layout>(readLayout);
  // The phone shows By project only (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Board): the
  // stored choice is left as it is for a wider window.
  const phone = usePhone();
  const addWhere = useAddProjectWhere();
  const layout: Layout = phone ? "project" : storedLayout;
  const [compact, setCompact] = useState(readCompact);
  const { isShown } = useProjectFilter();
  // Called whatever the layout, as hooks must; it observes only while By project's panels are mounted.
  const [panelsRef, fit] = usePanelsFit();

  const boards = slices.map((slice) => {
    const patch = patches[slice.backend.base];
    return patch && patch.over === slice.data ? patch.board : slice.data;
  });
  const latest = useRef({ slices, boards });
  latest.current = { slices, boards };

  function edit(backend: Backend, change: (board: BoardResponse) => BoardResponse) {
    const index = latest.current.slices.findIndex((slice) => slice.backend.base === backend.base);
    const over = latest.current.slices[index]?.data;
    const board = latest.current.boards[index];
    if (!over || !board) return;
    setPatches((prev) => ({ ...prev, [backend.base]: { over, board: change(board) } }));
  }

  const many = slices.length > 1;
  // With several backends the page's own is down like any other (docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md):
  // loaded once it has settled or read unreachable, its failure shown only while it answers.
  const own = sliceOf(slices, ownBackend());
  const loaded = (many ? own?.settled : own?.loaded) ?? false;
  // The page's own backend's failure; another's shows as its group's line and the header's.
  const loadError = (many && own?.reach !== "ok" ? null : own?.error) ?? null;

  function chooseLayout(next: Layout) {
    setLayout(next);
    storeLayout(next);
  }

  function toggleCompact() {
    const next = !compact;
    setCompact(next);
    storeCompact(next);
  }

  // A drop on Refine and Start make the same move, so a failure shows the same way: in the error line above the
  // board, and on the tile when the backend stored a move error.
  async function moveCard(backend: Backend, card: CardSummary, lane: Lane) {
    setDragging(null);
    setMoveError(null);
    try {
      const moved = await apiFor(backend).moveCard(card.id, { lane });
      if (looksLike<CardSummary>(moved)) edit(backend, (board) => ({ ...board, cards: upsert(board.cards, moved) }));
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : "Could not move the card.");
    }
  }

  const removeCard = (backend: Backend, card: CardSummary, entry: BinEntry) => {
    edit(backend, (board) => ({ ...board, cards: board.cards.filter((c) => c.id !== card.id) }));
    binned.show(entry, backend);
  };
  const openCard = (backend: Backend, card: CardSummary) => navigate(pathFor(backend, `/cards/${card.id}`));

  function startDrag(card: CardSummary, event: DragEvent<HTMLElement>) {
    event.dataTransfer.setData("text/plain", card.id);
    event.dataTransfer.effectAllowed = "move";
    setDragging(card);
  }

  // The Projects filter narrows the rows and panels and the summary's counts; Board's own data stays whole.
  const machines = useMemo(
    () =>
      slices.map((slice, index): Machine => {
        const board = boards[index] ?? null;
        const projects = board?.projects ?? [];
        return {
          backend: slice.backend,
          answered: board !== null,
          loading: board === null && !slice.settled,
          projects,
          shownProjects: projects.filter((project) => isShown(project.id)),
          cards: board?.cards ?? [],
          chats: board?.chats ?? [],
        };
      }),
    // `boards` is rebuilt every render from `slices` and `patches`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slices, patches, isShown],
  );
  const projects = machines.flatMap((machine) => machine.projects);
  const shownProjects = machines.flatMap((machine) => machine.shownProjects);
  const allCards = machines.flatMap((machine) => machine.cards);
  const shownCards = allCards.filter((card) => isShown(card.projectId));
  const hiddenCards = allCards.filter((card) => !isShown(card.projectId));
  const summary = boardSummary(projects.length, shownProjects.length, shownCards, hiddenCards);
  // By project's columns follow the panels shown (docs/specs/2026-11-29-by-project-columns-follow-the-number-of.md);
  // each machine's panels have their own rows. The one element measured is the first answered machine's.
  const measured = Math.max(0, machines.findIndex((machine) => machine.answered));

  return (
    <>
      <Header />
      <main className={styles.main}>
        <div className={styles.toolbar}>
          <div className={styles.heading}>
            <div>
              <h1 className={styles.title}>Board</h1>
              {projects.length > 0 ? <p className={styles.summary}>{summary}</p> : null}
            </div>
            <div className={styles.switches}>
              <div className={styles.switch} role="group" aria-label="Board layout">
                <Button
                  aria-pressed={layout === "lane"}
                  disabled={phone}
                  title={phone ? BY_LANE_NEEDS_WIDTH : undefined}
                  onClick={() => chooseLayout("lane")}
                >
                  By lane
                </Button>
                <Button aria-pressed={layout === "project"} onClick={() => chooseLayout("project")}>
                  By project
                </Button>
              </div>
              {layout === "lane" && !phone ? (
                <Button aria-pressed={compact} onClick={toggleCompact}>
                  Compact
                </Button>
              ) : null}
            </div>
          </div>
          {phone ? <p className={styles.reason}>{BY_LANE_NEEDS_WIDTH}</p> : null}
        </div>
        {binned.entry ? (
          // Its Undo and its close follow the bin of the machine that owns the card.
          <BackendScope backend={binned.backend}>
            <BinnedLine entry={binned.entry} onClose={binned.close} />
          </BackendScope>
        ) : null}
        {moveError ? (
          <p className={styles.error} role="alert">
            {moveError}
          </p>
        ) : null}
        {loadError ? (
          <p className={styles.error} role="alert">
            {loadError}
          </p>
        ) : null}

        {layout === "lane" ? (
          <div className={styles.scroll}>
            <div className={styles.grid} data-compact={compact || undefined}>
              <div className={styles.bandRow}>
                <div />
                {PHASE_BANDS.map((band) => (
                  <div key={band.lanes[0]} className={styles.bandCell} data-span={band.lanes.length}>
                    {band.label ? (
                      <span className={styles.band} data-tone={band.tone}>
                        {band.label}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
              <div className={styles.headRow}>
                <div className={styles.headCell}>Projects</div>
                {LANES.map((lane) => (
                  <div
                    key={lane.id}
                    className={styles.headCell}
                    data-hands-off={!lane.withYou || undefined}
                    title={compact ? lane.who || undefined : undefined}
                  >
                    <span className={styles.laneName}>{lane.name}</span>
                    {lane.who && !compact ? <span className={styles.who}>{lane.who}</span> : null}
                  </div>
                ))}
              </div>
              {machines.map((machine) => (
                <BackendScope key={machine.backend.base} backend={machine.backend} rows>
                  {many ? <MachineRow machine={machine} /> : null}
                  {machine.answered
                    ? machine.shownProjects.map((project) => (
                        <ProjectRow
                          key={project.id}
                          project={project}
                          cards={machine.cards.filter((card) => card.projectId === project.id)}
                          compact={compact}
                          dragging={dragging}
                          onDragStart={startDrag}
                          onDragEnd={() => setDragging(null)}
                          onDrop={(card, lane) => void moveCard(machine.backend, card, lane)}
                          onOpen={(card) => openCard(machine.backend, card)}
                          onStart={(card) => moveCard(machine.backend, card, "refine")}
                          onBoard={(board) => edit(machine.backend, () => board)}
                          onDeleted={(card, entry) => removeCard(machine.backend, card, entry)}
                          chats={machine.chats.filter((chat) => chat.projectId === project.id)}
                          onChat={navigate}
                        />
                      ))
                    : null}
                </BackendScope>
              ))}
            </div>
          </div>
        ) : (
          <>
            {machines.map((machine, index) => (
              <BackendScope key={machine.backend.base} backend={machine.backend} rows>
                {many ? <MachineHeading machine={machine} /> : null}
                {machine.answered || !many ? (
                  <div
                    ref={index === measured ? panelsRef : undefined}
                    className={styles.panels}
                    data-cols={panelColumns(machine.shownProjects.length, fit)}
                  >
                    {machine.shownProjects.map((project) => (
                      <ProjectPanel
                        key={project.id}
                        project={project}
                        cards={machine.cards.filter((card) => card.projectId === project.id)}
                        onOpen={(card) => openCard(machine.backend, card)}
                        onStart={(card) => moveCard(machine.backend, card, "refine")}
                        onBoard={(board) => edit(machine.backend, () => board)}
                        onDeleted={(card, entry) => removeCard(machine.backend, card, entry)}
                        chats={machine.chats.filter((chat) => chat.projectId === project.id)}
                        onChat={navigate}
                      />
                    ))}
                  </div>
                ) : null}
              </BackendScope>
            ))}
          </>
        )}
        {loaded && projects.length === 0 && !loadError ? (
          <p className={styles.empty}>
            No projects yet. Add a git repository with <AddProjectLink />
            {addWhere} to start.
          </p>
        ) : null}
      </main>
    </>
  );
}
