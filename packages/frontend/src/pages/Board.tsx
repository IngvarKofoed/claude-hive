import { useCallback, useEffect, useState, type DragEvent } from "react";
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
import { api } from "../api/client";
import { useHiveEvents, useStreamOpen } from "../api/events";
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
import { applyProjectEvent } from "../components/projectList";
import styles from "./Board.module.css";

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const index = list.findIndex((x) => x.id === item.id);
  if (index === -1) return [...list, item];
  const next = list.slice();
  next[index] = item;
  return next;
}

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

export function Board() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [cards, setCards] = useState<CardSummary[]>([]);
  const [chats, setChats] = useState<ProjectChatSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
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
  // Called whatever the layout, as hooks must be; it observes only while By project's panels are mounted.
  const [panelsRef, fit] = usePanelsFit();

  const applyBoard = useCallback((board: BoardResponse) => {
    setProjects(board.projects);
    setCards(board.cards);
    setChats(board.chats);
  }, []);

  const load = useCallback(async () => {
    try {
      applyBoard(await api.board());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load the board.");
    } finally {
      setLoaded(true);
    }
  }, [applyBoard]);

  useEffect(() => {
    void load();
  }, [load]);

  useHiveEvents((event) => {
    if (event.type === "project.updated" || event.type === "projects.reordered") {
      setProjects((prev) => applyProjectEvent(prev, event));
    } else if (event.type === "project.deleted") {
      setProjects((prev) => applyProjectEvent(prev, event));
      setCards((prev) => prev.filter((card) => card.projectId !== event.projectId));
    } else if (event.type === "card.updated") setCards((prev) => upsert(prev, event.card));
    else if (event.type === "card.deleted") setCards((prev) => prev.filter((card) => card.id !== event.cardId));
    else if (event.type === "projectChat.updated") setChats((prev) => upsert(prev, event.chat));
    else if (event.type === "projectChat.deleted") setChats((prev) => prev.filter((chat) => chat.id !== event.chatId));
  });

  // Refetch whatever changed while the stream was down.
  useStreamOpen(() => void load());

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
  async function moveCard(card: CardSummary, lane: Lane) {
    setDragging(null);
    setMoveError(null);
    try {
      const moved = await api.moveCard(card.id, { lane });
      if (looksLike<CardSummary>(moved)) setCards((prev) => upsert(prev, moved));
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : "Could not move the card.");
    }
  }

  const startIdea = (card: CardSummary) => moveCard(card, "refine");
  const removeCard = (card: CardSummary, entry: BinEntry) => {
    setCards((prev) => prev.filter((c) => c.id !== card.id));
    binned.show(entry);
  };
  const openCard = (card: CardSummary) => navigate(`/cards/${card.id}`);

  function startDrag(card: CardSummary, event: DragEvent<HTMLElement>) {
    event.dataTransfer.setData("text/plain", card.id);
    event.dataTransfer.effectAllowed = "move";
    setDragging(card);
  }

  // The Projects filter narrows the rows and panels and the summary's counts; Board's own data stays whole.
  const shownProjects = projects.filter((project) => isShown(project.id));
  const shownCards = cards.filter((card) => isShown(card.projectId));
  const hiddenCards = cards.filter((card) => !isShown(card.projectId));
  const summary = boardSummary(projects.length, shownProjects.length, shownCards, hiddenCards);
  // By project's columns follow the panels shown (docs/specs/2026-11-29-by-project-columns-follow-the-number-of.md).
  const cols = panelColumns(shownProjects.length, fit);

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
        {binned.entry ? <BinnedLine entry={binned.entry} onClose={binned.close} /> : null}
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
              {shownProjects.map((project) => (
                <ProjectRow
                  key={project.id}
                  project={project}
                  cards={cards.filter((card) => card.projectId === project.id)}
                  compact={compact}
                  dragging={dragging}
                  onDragStart={startDrag}
                  onDragEnd={() => setDragging(null)}
                  onDrop={moveCard}
                  onOpen={openCard}
                  onStart={startIdea}
                  onBoard={applyBoard}
                  onDeleted={removeCard}
                  chats={chats.filter((chat) => chat.projectId === project.id)}
                  onChat={navigate}
                />
              ))}
            </div>
          </div>
        ) : (
          <div ref={panelsRef} className={styles.panels} data-cols={cols}>
            {shownProjects.map((project) => (
              <ProjectPanel
                key={project.id}
                project={project}
                cards={cards.filter((card) => card.projectId === project.id)}
                onOpen={openCard}
                onStart={startIdea}
                onBoard={applyBoard}
                onDeleted={removeCard}
                chats={chats.filter((chat) => chat.projectId === project.id)}
                onChat={navigate}
              />
            ))}
          </div>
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
