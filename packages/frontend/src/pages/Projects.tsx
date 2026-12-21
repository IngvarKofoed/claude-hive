import { useEffect, useRef, useState } from "react";
import { PROJECT_COLORS, scratchRemovalLine, type BoardResponse, type ProjectIcon, type ProjectColor, type ProjectRemoval, type ProjectSummary } from "@hive/shared";
import { AddProjectLink, useAddProjectWhere } from "../components/AddProjectLink";
import { BackendScope, useBackend } from "../components/backendScope";
import { useBackendNames } from "../components/backendNames";
import { useEveryBackend, type BackendSlice } from "../components/everyBackend";
import { Header } from "../components/Header";
import { MachineSection } from "../components/MachineSection";
import { IconPicker } from "../components/IconPicker";
import { loadIconCatalog } from "../components/iconCatalog";
import { nameWords } from "../components/iconSearch";
import { Rulebook } from "../components/Rulebook";
import { TrustWarning } from "../components/TrustWarning";
import { Button } from "../components/ui/Button";
import { Panel } from "../components/ui/Panel";
import { ProjectMark } from "../components/ui/ProjectMark";
import { applyProjectEvent } from "../components/projectList";
import styles from "./Projects.module.css";

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * What the confirm says once the count is in. One card reads "It has", several read "N of them have". The project's
 * chats are named whenever it has any, since they go with it.
 */
export function removalText(name: string, removal: ProjectRemoval): string {
  const { cards, unlanded, chats, chatsWithFiles } = removal;
  const scratch = scratchRemovalLine(chatsWithFiles ?? 0);
  const filesGo = scratch ? ` ${scratch}` : "";
  const chatsGo = (also: string) =>
    chats === 0 ? "" : ` Its ${chats} ${plural(chats, "chat is", "chats are")} deleted${also}.`;
  if (cards === 0) return `Remove ${name}? It has no cards.${chatsGo("")}${filesGo} The folder stays as it is.`;
  const goes = `Its ${cards} ${plural(cards, "card is deleted with its worktree, branch", "cards are deleted with their worktrees, branches")} and history.`;
  let work: string;
  if (unlanded === 0) work = cards === 1 ? "It has no work that isn't on main." : "None has work that isn't on main.";
  else if (cards === 1) work = "It has work that isn't on main, which is lost.";
  else work = `${unlanded} of them ${plural(unlanded, "has", "have")} work that isn't on main, which is lost.`;
  return `Remove ${name}? ${goes} ${work}${chatsGo(" too")}${filesGo} The folder and its main stay as they are.`;
}

type Count = { state: "counting" } | { state: "known"; removal: ProjectRemoval } | { state: "failed"; message: string };

interface SettingsProps {
  project: ProjectSummary;
  onProject: (project: ProjectSummary) => void;
  onBoard: (board: BoardResponse) => void;
  onRemoved: (project: ProjectSummary, left: string[]) => void;
}

function ProjectSettings({ project, onProject, onBoard, onRemoved }: SettingsProps) {
  const { api } = useBackend();
  // The swatch you just pressed shows as checked while the save is under way. A failure puts the stored color back.
  const [chosen, setChosen] = useState<ProjectColor | null>(null);
  const [colorError, setColorError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [count, setCount] = useState<Count>({ state: "counting" });
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const checked = chosen ?? project.color;
  // The icon you just picked (or removed: null) shows while the save is under way. A failure puts the stored one back.
  const [iconChosen, setIconChosen] = useState<{ icon: ProjectIcon | null } | null>(null);
  const [iconError, setIconError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const tileRef = useRef<HTMLButtonElement>(null);
  const icon = iconChosen ? iconChosen.icon : project.icon;

  async function saveIcon(name: string | null, shown: ProjectIcon | null) {
    setIconChosen({ icon: shown });
    setIconError(null);
    try {
      onProject(await api.setProjectIcon(project.id, name));
    } catch (err) {
      setIconError(err instanceof Error ? err.message : "Could not change the icon.");
    } finally {
      setIconChosen(null);
    }
  }

  async function pickIcon(name: string) {
    setPicking(false);
    if (name === project.icon?.name && iconChosen === null) return;
    // The picker already holds the catalog, so the node to draw is known at once.
    let node: ProjectIcon["node"] | undefined;
    try {
      node = (await loadIconCatalog(api)).icons.find((i) => i.name === name)?.node;
    } catch {
      node = undefined;
    }
    await saveIcon(name, node ? { name, node } : project.icon);
  }

  async function pick(color: ProjectColor) {
    if (color === project.color && chosen === null) return;
    setChosen(color);
    setColorError(null);
    try {
      onProject(await api.updateProject(project.id, color));
    } catch (err) {
      setColorError(err instanceof Error ? err.message : "Could not change the color.");
    } finally {
      setChosen(null);
    }
  }

  function close() {
    setConfirming(false);
    setRemoveError(null);
  }

  // The count is fetched when the confirm opens; closing it before the answer drops the answer.
  useEffect(() => {
    if (!confirming) return;
    let current = true;
    setCount({ state: "counting" });
    api
      .projectRemoval(project.id)
      .then((removal) => {
        if (current) setCount({ state: "known", removal });
      })
      .catch((err) => {
        if (current) setCount({ state: "failed", message: err instanceof Error ? err.message : "Could not count the cards." });
      });
    return () => {
      current = false;
    };
  }, [confirming, project.id]);

  useEffect(() => {
    if (!confirming || removing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming, removing]);

  async function remove() {
    setRemoving(true);
    setRemoveError(null);
    try {
      const result = await api.removeProject(project.id);
      onRemoved(project, result.left);
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : "Could not remove the project.");
      setRemoving(false);
    }
  }

  const question =
    count.state === "counting"
      ? "Counting the cards…"
      : count.state === "known"
        ? removalText(project.name, count.removal)
        : `Remove ${project.name}? Couldn't count its cards: ${count.message}`;

  return (
    <Panel className={styles.panel} aria-label={project.name}>
      <div className={styles.head}>
        <h2 className={styles.name}>
          <ProjectMark size="lg" color={project.color} icon={icon} />
          <span className={styles.nameText}>{project.name}</span>
        </h2>
        <p className={styles.path}>{project.path}</p>
      </div>
      <TrustWarning project={project} onBoard={onBoard} />
      <div className={styles.fields}>
        <fieldset className={styles.field}>
          <legend className={styles.legend}>Icon</legend>
          <div className={styles.iconRow}>
            <div className={styles.iconTile}>
              <button
                ref={tileRef}
                type="button"
                className={styles.tile}
                data-empty={icon ? undefined : true}
                data-project-color={project.color}
                aria-expanded={picking}
                aria-label={icon ? `Icon: ${nameWords(icon.name)}. Change it` : "No icon. Choose one"}
                onClick={() => setPicking(!picking)}
              >
                <ProjectMark color={project.color} icon={icon} size="md" className={icon ? styles.tileMark : undefined} />
              </button>
              {picking ? (
                <IconPicker
                  project={project}
                  current={icon?.name ?? null}
                  anchor={tileRef}
                  onPick={(name) => void pickIcon(name)}
                  onClose={() => setPicking(false)}
                />
              ) : null}
            </div>
            {icon ? (
              <>
                <code className={styles.iconName}>{icon.name}</code>
                <Button compact onClick={() => setPicking(true)}>
                  Change
                </Button>
                <Button compact variant="ghost" onClick={() => void saveIcon(null, null)}>
                  Remove icon
                </Button>
              </>
            ) : (
              <>
                <span className={styles.none}>None yet: its dot shows.</span>
                <Button compact onClick={() => setPicking(true)}>
                  Choose an icon
                </Button>
              </>
            )}
          </div>
          {iconError ? (
            <p className={styles.error} role="alert">
              {iconError}
            </p>
          ) : null}
        </fieldset>
        <fieldset className={styles.field}>
          <legend className={styles.legend}>Color</legend>
          <div className={styles.swatches}>
            {PROJECT_COLORS.map((color) => (
              <label key={color.id} className={styles.target} title={color.name}>
                <input
                  type="radio"
                  className={styles.radio}
                  name={`color-${project.id}`}
                  checked={checked === color.id}
                  onChange={() => void pick(color.id)}
                />
                <span className={styles.hidden}>{color.name}</span>
                <span className={styles.swatch} data-project-color={color.id} aria-hidden="true" />
              </label>
            ))}
          </div>
          {colorError ? (
            <p className={styles.error} role="alert">
              {colorError}
            </p>
          ) : null}
        </fieldset>
      </div>
      <Rulebook project={project} />
      {confirming ? (
        <div className={styles.confirm} role="group" aria-label={`Remove ${project.name}`} data-takes-escape>
          <p>{question}</p>
          <div className={styles.actions}>
            {/* Remove waits for the count, or for its failure: the warning about lost work comes first. */}
            <Button compact variant="primary" disabled={removing || count.state === "counting"} onClick={() => void remove()}>
              {removing ? "Removing…" : "Remove"}
            </Button>
            <Button compact disabled={removing} onClick={close}>
              Cancel
            </Button>
          </div>
          {removeError ? (
            <p className={styles.confirmError} role="alert">
              {removeError}
            </p>
          ) : null}
        </div>
      ) : (
        <Button compact variant="ghost" className={styles.remove} onClick={() => setConfirming(true)}>
          Remove project
        </Button>
      )}
    </Panel>
  );
}

type Edits = Record<string, { from: ProjectSummary[]; list: ProjectSummary[] }>;

/** The Projects page behind the ☰ menu: each project's color, trust warning, rulebook and Remove. */
export function Projects() {
  const { nameOf } = useBackendNames();
  const addWhere = useAddProjectWhere();
  const slices = useEveryBackend<ProjectSummary[]>(
    async (api) => (await api.listProjects()).projects,
    () => false,
    {
      apply: (list, event) =>
        event.type === "project.updated" || event.type === "project.deleted" || event.type === "projects.reordered"
          ? applyProjectEvent(list, event)
          : list,
    },
  );
  // What a press changed on a backend's list until that backend's own data next changes.
  const [edits, setEdits] = useState<Edits>({});
  const [notes, setNotes] = useState<{ name: string; left: string[] }[]>([]);
  const several = slices.length > 1;

  const listOf = (slice: BackendSlice<ProjectSummary[]>): ProjectSummary[] | null => {
    const edit = edits[slice.backend.base];
    return edit && edit.from === slice.data ? edit.list : slice.data;
  };

  function change(slice: BackendSlice<ProjectSummary[]>, update: (list: ProjectSummary[]) => ProjectSummary[]) {
    const from = slice.data;
    if (!from) return;
    setEdits((prev) => {
      const edit = prev[slice.backend.base];
      const list = edit && edit.from === from ? edit.list : from;
      return { ...prev, [slice.backend.base]: { from, list: update(list) } };
    });
  }

  function removed(slice: BackendSlice<ProjectSummary[]>, project: ProjectSummary, left: string[]) {
    change(slice, (list) => list.filter((p) => p.id !== project.id));
    if (left.length > 0) setNotes((prev) => [...prev, { name: project.name, left }]);
  }

  const total = slices.reduce((n, s) => n + (listOf(s)?.length ?? 0), 0);
  const settled = slices.every((s) => s.loaded);
  const errors = slices.filter((s) => s.error && (!several || s.data === null) && s.reach !== "unreachable");

  return (
    <>
      <Header />
      <main className={styles.main}>
        <div>
          <h1 className={styles.title}>Projects</h1>
          <p className={styles.subtitle}>
            Every repo on the board. Add one with <AddProjectLink />
            {addWhere ? `${addWhere}.` : null}
          </p>
        </div>
        {notes.map((note) => (
          <div key={note.name} className={styles.note} role="status">
            <p>{note.name} was removed. Left behind:</p>
            <ul className={styles.left}>
              {note.left.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ))}
        {errors.map((slice) => (
          <p key={slice.backend.base} className={styles.error} role="alert">
            {slice.error}
          </p>
        ))}
        {slices.map((slice) => {
          const list = listOf(slice);
          const panels = (list ?? []).map((project) => (
            <ProjectSettings
              key={project.id}
              project={project}
              onProject={(next) => change(slice, (l) => applyProjectEvent(l, { type: "project.updated", project: next }))}
              onBoard={(board) => change(slice, (l) => l.map((p) => board.projects.find((b) => b.id === p.id) ?? p))}
              onRemoved={(project, left) => removed(slice, project, left)}
            />
          ));
          if (!several) return <BackendScope key={slice.backend.base} backend={slice.backend}>{panels}</BackendScope>;
          return (
            <MachineSection key={slice.backend.base} backend={slice.backend} answered={list !== null} noun="Its projects">
              <BackendScope backend={slice.backend} rows>
                {panels.length > 0 ? panels : <p className={styles.empty}>No projects on {nameOf(slice.backend)} yet.</p>}
              </BackendScope>
            </MachineSection>
          );
        })}
        {settled && total === 0 && !several && errors.length === 0 ? (
          <p className={styles.empty}>
            No projects yet. Add one with <AddProjectLink />
            {addWhere ? `${addWhere}.` : null}
          </p>
        ) : null}
      </main>
    </>
  );
}
