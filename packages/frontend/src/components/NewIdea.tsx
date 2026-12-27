import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { joinImages, type CardSummary, type HiveEvent, type NewCardBody, type ProjectSummary, type WaitLink } from "@hive/shared";
import { BACKENDS, ownBackend, type Backend } from "../api/backend";
import { apiFor, HttpError } from "../api/client";
import { subscribe } from "../api/events";
import { AddProjectLink, useAddProjectWhere } from "./AddProjectLink";
import { BackendScope } from "./backendScope";
import { useBackendNames } from "./backendNames";
import { readLastIdeaProject, rememberIdeaProject, type LastIdeaProject } from "./lastIdeaProject";
import { useOrderedBackends } from "./backendOrder";
import { notAnsweredWords } from "./MachineSection";
import { useNewIdea, type NewIdeaPreset } from "./newIdeaContext";
import { useProjectFilter } from "./projectFilterContext";
import { usePhone } from "./phone";
import { ImageField } from "./ImageTray";
import { PhotoButton } from "./PhotoButton";
import { useImageTray, WAIT_FOR_IMAGES } from "./useImageTray";
import { Button } from "./ui/Button";
import { Sheet } from "./ui/Sheet";
import { TextBox } from "./ui/TextBox";
import { ideaCommands } from "./ui/CommandList";
import { WaitsForPicker } from "./WaitsForPicker";
import { TextField } from "./ui/TextField";
import styles from "./NewIdea.module.css";

/**
 * New idea in the header: a button and the small form under it (docs/specs/2026-11-27-board-by-project.md). The
 * projects load when the form opens; the board shows the new card through its own live events.
 */
/** One backend's answer to the form's project list: its projects and the ones the Projects filter showed, or why not. */
interface ProjectList {
  projects: ProjectSummary[] | null;
  shown: Set<string>;
  error: string | null;
}

/** What an add sends: the project, title and text. */
type Idea = Pick<NewCardBody, "projectId" | "title" | "text">;

/** How a request left the form: closed, held read-only (start failed, or no answer), or open to edit. */
type Outcome = "closed" | "held" | "open";

/** The hive answered with a refusal, so nothing was added. A failed fetch or a server error may come after the add. */
const refused = (err: unknown) => err instanceof HttpError && err.status < 500;

function PlusIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M10 4v12M4 10h12" />
    </svg>
  );
}

export function NewIdea() {
  const formId = useId();
  const phone = usePhone();
  const addWhere = useAddProjectWhere();
  const wrapRef = useRef<HTMLDivElement>(null);
  const projectRef = useRef<HTMLSelectElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const { open, preset, openNewIdea, closeNewIdea, setBusy } = useNewIdea();
  // The machine groups follow the order set in Settings and name each hive as it names itself (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md).
  const ordered = useOrderedBackends();
  const { nameOf } = useBackendNames();
  // Each project is reached through its own backend's API, whichever page's scope the header sits in: `apiFor` gives the
  // exported `api` for the page's own backend (docs/specs/2026-12-19-several-backends-in-one-page.md, Merging, New idea).
  const apiOf = useCallback((backend: Backend) => apiFor(backend), []);
  // Every backend's projects (what its board lists) and the ids the Projects filter showed when the form opened, by
  // backend base. A backend that hasn't answered has no entry yet.
  const [lists, setLists] = useState<Record<string, ProjectList>>({});
  const [projectId, setProjectId] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  // The project chosen decides the backend: the idea, its images, its files and its Waits for all go there. `holder` is
  // null until a backend's list has it: an Ideas page's project on a machine still reading, or one that didn't answer,
  // so nothing is read from or added to the page's own backend meanwhile.
  const holder = useMemo(
    () => BACKENDS.find((backend) => lists[backend.base]?.projects?.some((p) => p.id === projectId)) ?? null,
    [lists, projectId],
  );
  const chosenBackend = holder ?? ownBackend();
  const knownProjectId = holder ? projectId : "";
  const many = BACKENDS.length > 1;
  const tray = useImageTray(apiOf(chosenBackend));
  const clearTray = tray.clear;
  // The card the idea waits for (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md): the picker is
  // disabled until a project is chosen, and a change of project clears the pick.
  const [pick, setPick] = useState<WaitLink | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which button is running: only that one says "Starting…".
  const [startingBtn, setStartingBtn] = useState<"addStart" | "start" | null>(null);
  // The idea was added but didn't start (docs/specs/2026-11-30-add-start-in-new-idea.md): the form holds it read-only.
  const [startFailed, setStartFailed] = useState<{ cardId: string; reason: string; backend: Backend } | null>(null);
  // Add & start had no answer, so the hive may have added the idea as `cardId`, the id the form gave it. The form
  // holds it read-only, and Add & start looks the card up before it adds anything, so the idea is never added twice.
  // `idea` is what was sent, which a second Add & start sends again.
  const [noAnswer, setNoAnswer] = useState<{ cardId: string; reason: string; idea: Idea; backend: Backend } | null>(null);
  const held = startFailed !== null || noAnswer !== null;

  const startFailedRef = useRef(startFailed);
  startFailedRef.current = startFailed;
  const noAnswerRef = useRef(noAnswer);
  noAnswerRef.current = noAnswer;
  const presetRef = useRef(preset);
  presetRef.current = preset;
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;
  // Read when the form opens, so a filter changed while it's open doesn't fetch the list again.
  const { isShown } = useProjectFilter();
  const isShownRef = useRef(isShown);
  isShownRef.current = isShown;

  // What the board's field passes in replaces the form's project and title. An empty title is no title, so a field
  // pressed with nothing typed doesn't wipe one already typed here. Typed text is never touched. Only a preset made
  // while this form is mounted counts: one from before was for the previous page's form, and can still be there when
  // this one mounts, before that form's close has rendered.
  // A preset that comes while a request runs waits for its outcome, so it can't change what is being added: the
  // fields keep what was sent. `settle` hands it back once the outcome shows.
  const appliedNonce = useRef(preset.nonce);
  const running = useRef(false);
  const waitingPreset = useRef<NewIdeaPreset | null>(null);
  useEffect(() => {
    if (preset.nonce === appliedNonce.current) return;
    appliedNonce.current = preset.nonce;
    if (running.current) {
      waitingPreset.current = { projectId: preset.projectId, title: preset.title };
      return;
    }
    if (startFailedRef.current || noAnswerRef.current) {
      setStartFailed(null);
      setNoAnswer(null);
      setTitle("");
      setText("");
      clearTray();
    }
    if (preset.projectId) {
      if (preset.projectId !== projectIdRef.current) setPick(null);
      setProjectId(preset.projectId);
    }
    if (preset.title) setTitle(preset.title);
  }, [preset]);

  // Every page has its own header, so leaving a page closes the form, as it did before the provider held it open,
  // whatever runs.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setBusy(false);
      closeNewIdea();
    };
  }, [closeNewIdea, setBusy]);

  /**
   * A request starts: presets wait until it ends, and the provider knows it runs, so opening the Add project dialog
   * leaves the form open (docs/specs/2026-12-01-add-project-from-the-header-s-projects-s.md).
   */
  function begin() {
    running.current = true;
    setAdding(true);
    setBusy(true);
  }

  /**
   * The cursor is in New idea, its button or its form, or nowhere, so an answer may move it. Elsewhere, such as the
   * Add project dialog's field, it's left where it is.
   */
  function cursorIsOurs() {
    const active = document.activeElement;
    return active === null || active === document.body || !!wrapRef.current?.contains(active);
  }

  /**
   * A request ended with `outcome`. A preset that came meanwhile is opened now, as if it came just after: a form that
   * closed opens again with it, a held form ends as Close does, then takes it, and an open one takes it as it is.
   */
  function settle(outcome: Outcome) {
    running.current = false;
    setAdding(false);
    setStartingBtn(null);
    // A page left meanwhile already cleared it, and the next page's form may be busy now.
    if (mounted.current) setBusy(false);
    const next = waitingPreset.current;
    waitingPreset.current = null;
    if (!next || !mounted.current) return;
    if (outcome === "held") {
      setStartFailed(null);
      setNoAnswer(null);
      setError(null);
      setTitle("");
      setText("");
      clearTray();
    }
    openNewIdea(next);
  }

  // The project the last idea went to (docs/specs/2026-12-22-new-idea-opens-on-the-last-project-used.md), read once
  // each time the form opens, so an add in another tab doesn't move an open form's choice.
  const rememberedRef = useRef<LastIdeaProject | null>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    rememberedRef.current = readLastIdeaProject();
    setLists({});
    // The form can be closed from outside while an error shows (the Add project dialog opening): it opens without it.
    setError(null);
    for (const backend of BACKENDS) {
      apiOf(backend)
        .board()
        .then((board) => {
          if (!current) return;
          // The projects the Projects filter shows, and the one passed in even when the filter hides it, so a hidden
          // project's Ideas page adds to its own project.
          const shown = new Set(board.projects.filter((p) => isShownRef.current(p.id)).map((p) => p.id));
          setLists((prev) => ({ ...prev, [backend.base]: { projects: board.projects, shown, error: null } }));
        })
        .catch((err) => {
          if (!current) return;
          const message = err instanceof Error ? err.message : "Could not load the projects.";
          setLists((prev) => ({ ...prev, [backend.base]: { projects: null, shown: new Set(), error: message } }));
        });
    }
    return () => {
      current = false;
    };
  }, [open, apiOf]);

  // Each backend's options: what the filter showed when the form opened, plus the latest preset's project, in its
  // board order. Null for a backend that hasn't answered.
  const groups = useMemo(
    () =>
      ordered.map((backend) => {
        const list = lists[backend.base];
        const projects = list?.projects
          ? list.projects.filter((p) => list.shown.has(p.id) || p.id === preset.projectId)
          : null;
        return { backend, projects, error: list?.error ?? null };
      }),
    [ordered, lists, preset.projectId],
  );
  const answered = groups.some((group) => group.projects !== null);
  const projects = useMemo(() => (answered ? groups.flatMap((group) => group.projects ?? []) : null), [answered, groups]);
  // Every backend answered, with its projects or a failure.
  const settled = BACKENDS.every((backend) => lists[backend.base] !== undefined);
  // The form says why only when no backend could give it a list.
  const loadError = groups.every((group) => group.error !== null) ? (groups[0]?.error ?? null) : null;

  // The remembered project's backend, when it's still in the page's list, and that backend's answer so far. A project
  // is only ever taken from the list of the backend it was remembered with, so a hive that's down lends it to no other.
  const remembered = rememberedRef.current;
  const rememberedBackend = remembered ? (BACKENDS.find((backend) => backend.base === remembered.backend) ?? null) : null;
  const rememberedList = rememberedBackend ? lists[rememberedBackend.base] : undefined;
  const rememberedShown = !!remembered && !!rememberedList?.projects && rememberedList.shown.has(remembered.projectId);
  const rememberedAnswered = rememberedList !== undefined;

  // A project passed in (or chosen before) stays, unless it's hidden now; the only project is chosen when none was.
  // With neither, the remembered project is chosen as soon as its own backend shows it, whoever else still reads; while
  // that backend hasn't answered, nothing is chosen; when it failed or doesn't show it, the usual rule applies.
  // Neither is decided from part of the lists: a machine still reading may hold the chosen project, and its projects
  // would make the only one so far one of several. A chosen project a machine that didn't answer may hold stays chosen,
  // never swapped for another, and greys Add; with nothing chosen, the only project of those that answered is.
  useEffect(() => {
    if (!open || Object.keys(lists).length === 0) return;
    const presetId = presetRef.current.projectId;
    const shown = BACKENDS.flatMap((backend) => {
      const list = lists[backend.base];
      return list?.projects ? list.projects.filter((p) => list.shown.has(p.id) || p.id === presetId) : [];
    });
    const complete = BACKENDS.every((backend) => !!lists[backend.base]?.projects);
    setProjectId((chosen) => {
      if (chosen !== "" && shown.some((p) => p.id === chosen)) return chosen;
      // A machine that answered holds it, so it's hidden now: it goes at once, whoever else still reads.
      const hidden = chosen !== "" && BACKENDS.some((backend) => lists[backend.base]?.projects?.some((p) => p.id === chosen));
      const last = rememberedRef.current;
      const lastBackend = last ? BACKENDS.find((backend) => backend.base === last.backend) : undefined;
      if (last && lastBackend && !presetId && (chosen === "" || hidden)) {
        const list = lists[lastBackend.base];
        if (list === undefined) return "";
        if (list.projects && list.shown.has(last.projectId)) return last.projectId;
      }
      if (!hidden && (!settled || (chosen !== "" && !complete))) return chosen;
      if (!settled) return "";
      return shown.length === 1 ? (shown[0]?.id ?? "") : "";
    });
  }, [open, lists, settled]);

  // Focus moves into the form once its fields exist.
  const count = projects?.length ?? 0;
  // "Choose a project" shows while what's chosen isn't one of the options, or nothing is and a machine still reads:
  // without it the select would show its first project as if it were chosen.
  const unchosen = projectId === "" ? !settled : !projects?.some((p) => p.id === projectId);
  // Read, not a dependency: a machine failing changes no field, so it moves no cursor.
  const settledRef = useRef(settled);
  settledRef.current = settled;
  const rememberedShownRef = useRef(rememberedShown);
  rememberedShownRef.current = rememberedShown;
  // A choice kept from an earlier open that the filter hides now: a machine that answered holds it, but it isn't one
  // of the options. The choosing effect drops it in the same commit, so it doesn't count as chosen for the cursor.
  const chosenHidden =
    projectId !== "" &&
    !projects?.some((p) => p.id === projectId) &&
    BACKENDS.some((backend) => lists[backend.base]?.projects?.some((p) => p.id === projectId));
  const chosenRef = useRef(false);
  chosenRef.current = projectId !== "" && !chosenHidden;
  const rememberedWaitsRef = useRef(false);
  rememberedWaitsRef.current = rememberedBackend !== null && !rememberedAnswered;
  useEffect(() => {
    if (!open || count === 0) return;
    // A slower machine's projects arriving don't take the cursor from a field it's already in.
    if (wrapRef.current?.querySelector("form")?.contains(document.activeElement)) return;
    const noPreset = !presetRef.current.projectId;
    // While the remembered project's backend hasn't answered, no cursor is placed: once it answers or fails, the
    // cursor goes to Title or Project, without jumping from one to the other.
    if (noPreset && !chosenRef.current && rememberedWaitsRef.current) return;
    // The preset's project counts as chosen: its setProjectId hasn't rendered yet when this runs in the same commit. So
    // does a remembered project its backend shows. The only project counts only once every machine has answered, since
    // that's when it's chosen.
    const chosen =
      !noPreset ||
      chosenRef.current ||
      rememberedShownRef.current ||
      (count === 1 && settledRef.current);
    const target = !chosen ? projectRef.current : presetRef.current.title ? textRef.current : titleRef.current;
    target?.focus();
    // rememberedAnswered: the remembered backend answering may change no count, yet decides where the cursor goes.
  }, [open, count, preset, rememberedAnswered]);

  // The button that held focus is gone: focus moves to the held form's first button, so Escape still reaches it.
  // Unless the cursor went elsewhere while the start ran.
  const heldKey = startFailed ? `failed:${startFailed.cardId}` : noAnswer ? `no-answer:${noAnswer.cardId}` : null;
  useEffect(() => {
    if (heldKey && cursorIsOurs()) wrapRef.current?.querySelector<HTMLElement>("form button")?.focus();
    // cursorIsOurs reads the DOM and a ref only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldKey]);

  function hide() {
    closeNewIdea();
    setError(null);
    setStartFailed(null);
    setNoAnswer(null);
    if (cursorIsOurs()) wrapRef.current?.querySelector("button")?.focus();
  }

  // While an Add runs the form stays open: closing it then would let the late answer close a reopened form and wipe
  // its text, or leave an error behind for the next open.
  function close() {
    if (adding) return;
    if (held) {
      setTitle("");
      setText("");
      clearTray();
    }
    setPick(null);
    hide();
  }

  function clearAndHide() {
    setTitle("");
    setText("");
    clearTray();
    setPick(null);
    hide();
  }

  // The held idea started or went away elsewhere: the form closes as Close does. A start that failed meanwhile, or
  // failed again, shows its reason, with Start and Close. It's heard on the backend that holds the card.
  const onEvent = (event: HiveEvent) => {
    const cardId = startFailedRef.current?.cardId ?? noAnswerRef.current?.cardId;
    if (!cardId) return;
    if (
      (event.type === "card.updated" && event.card.id === cardId && event.card.lane !== "ideas") ||
      (event.type === "card.deleted" && event.cardId === cardId)
    ) {
      clearAndHide();
      return;
    }
    if (event.type === "card.updated" && event.card.id === cardId && event.card.moveError) {
      const backend = startFailedRef.current?.backend ?? noAnswerRef.current?.backend ?? chosenBackend;
      setNoAnswer(null);
      setStartFailed({ cardId, reason: event.card.moveError, backend });
    }
  };
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const heldBackend = startFailed?.backend ?? noAnswer?.backend ?? null;
  useEffect(() => {
    if (!heldBackend) return;
    return subscribe((event) => onEventRef.current(event), heldBackend);
  }, [heldBackend]);

  /** The answer to an add: a card in Ideas after Add & start didn't start; anything else closes the form. */
  function added(card: CardSummary | undefined, start: boolean, backend: Backend): Outcome {
    // Every successful add, held or closed, is where the next New idea opens
    // (docs/specs/2026-12-22-new-idea-opens-on-the-last-project-used.md).
    if (card) rememberIdeaProject(backend.base, card.projectId);
    if (start && card && card.lane === "ideas") {
      setNoAnswer(null);
      setStartFailed({ cardId: card.id, reason: card.moveError ?? "", backend });
      return "held";
    }
    clearAndHide();
    return "closed";
  }

  async function add(start = false) {
    begin();
    setError(null);
    if (start) setStartingBtn("addStart");
    // The idea goes to the chosen project's backend, as it stood when Add was pressed.
    const backend = chosenBackend;
    // Add & start gives the card its id, so an answer that's lost can be looked up instead of added again.
    const cardId = crypto.randomUUID();
    const idea: Idea = { projectId, title: title.trim(), text: joinImages(text, tray.ids, tray.files) };
    // Add & start is greyed while a card is picked, so a start never carries a pick.
    const body: NewCardBody = start ? { ...idea, start: true, id: cardId } : pick ? { ...idea, waitsFor: pick.id } : idea;
    let outcome: Outcome = "open";
    try {
      outcome = added(await apiOf(backend).newCard(body), start, backend);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not add the idea.";
      // A refusal means nothing was added. No answer, or a crash, may have come after the add.
      if (start && !refused(err)) {
        setNoAnswer({ cardId, reason: message, idea, backend });
        outcome = "held";
      } else {
        setError(message);
      }
    } finally {
      settle(outcome);
    }
  }

  // Add & start again after no answer: the card is looked up first, and added only if it isn't there, with what the
  // first Add & start sent.
  async function addAgain() {
    if (!noAnswer) return;
    const { cardId, idea, backend } = noAnswer;
    begin();
    setStartingBtn("addStart");
    let outcome: Outcome = "held";
    try {
      const found = await lookUp(backend, cardId);
      // The first Add & start added it after all.
      if (found) rememberIdeaProject(backend.base, found.projectId);
      if (!found) {
        outcome = added(await apiOf(backend).newCard({ ...idea, start: true, id: cardId }), true, backend);
      } else if (found.lane !== "ideas") {
        clearAndHide();
        outcome = "closed";
      } else {
        try {
          await apiOf(backend).moveCard(cardId, { lane: "refine" });
          clearAndHide();
          outcome = "closed";
        } catch (err) {
          setNoAnswer(null);
          setStartFailed({ cardId, reason: err instanceof Error ? err.message : "Could not start the idea.", backend });
        }
      }
    } catch (err) {
      setNoAnswer({ cardId, reason: err instanceof Error ? err.message : "Could not add the idea.", idea, backend });
    } finally {
      settle(outcome);
    }
  }

  // Start on the idea that was added but didn't start.
  async function startAdded() {
    if (!startFailed) return;
    begin();
    setStartingBtn("start");
    let outcome: Outcome = "held";
    try {
      await apiOf(startFailed.backend).moveCard(startFailed.cardId, { lane: "refine" });
      clearAndHide();
      outcome = "closed";
    } catch (err) {
      setStartFailed({
        cardId: startFailed.cardId,
        reason: err instanceof Error ? err.message : "Could not start the idea.",
        backend: startFailed.backend,
      });
    } finally {
      settle(outcome);
    }
  }

  // An idea needs a title; its text may be images alone, once they've all uploaded.
  const hasText = text.trim() !== "" || tray.ids.length > 0 || tray.files.length > 0;
  // The project must be one of the options too: a hidden one a backend holds shows as "Choose a project".
  const canAdd = holder !== null && !unchosen && title.trim() !== "" && hasText && !adding && !tray.busy;
  // The fields hold what was added: locked from the moment Add & start sends them, or Start sends their card on, so
  // nothing typed meanwhile shows as the idea. Plain Add leaves them as they are.
  const locked = held || startingBtn !== null;

  /** The card the form gave this id, or null when the hive has no such card. */
  async function lookUp(backend: Backend, cardId: string): Promise<CardSummary | null> {
    try {
      return await apiOf(backend).card(cardId);
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) return null;
      throw err;
    }
  }

  const form = open ? (
        <form
          id={formId}
          className={phone ? styles.sheetForm : styles.form}
          aria-label="New idea"
          onSubmit={(event) => {
            event.preventDefault();
            if (held) return;
            if (canAdd) void add();
          }}
        >
          {/* The fields' box: on the phone it scrolls above the buttons, which stay at the sheet's bottom; above 40rem it
              lays out as if it weren't there (docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md). */}
          <div className={styles.fields}>
            {loadError && (
              <p className={styles.error} role="alert">
                {loadError}
              </p>
            )}
            {!loadError && projects === null && <p className={styles.note}>Loading projects…</p>}
            {projects !== null && count === 0 && (
              <p className={styles.note}>
                There are no projects yet. Add one with <AddProjectLink />
                {addWhere} first.
              </p>
            )}
            {projects !== null && count > 0 && (
              // The files, commands and Waits for below read the chosen project's backend.
              <BackendScope backend={chosenBackend}>
                <label className={styles.field}>
                  Project
                  <select
                    ref={projectRef}
                    className={styles.control}
                    value={projectId}
                    disabled={locked}
                    onChange={(event) => {
                      setProjectId(event.target.value);
                      setPick(null);
                    }}
                  >
                    {(count > 1 || unchosen) && <option value="">Choose a project</option>}
                    {many
                      ? groups.map((group) => {
                          const machine = nameOf(group.backend);
                          return (
                            <optgroup key={group.backend.base} label={machine}>
                              {group.projects === null ? (
                                <option disabled value={`waiting:${group.backend.base}`}>
                                  {group.error === null ? `Reading ${machine}…` : notAnsweredWords(machine)}
                                </option>
                              ) : (
                                group.projects.map((project) => (
                                  <option key={project.id} value={project.id}>
                                    {project.name}
                                  </option>
                                ))
                              )}
                            </optgroup>
                          );
                        })
                      : projects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name}
                          </option>
                        ))}
                  </select>
                </label>
                <label className={styles.field}>
                  Title
                  <TextField
                    ref={titleRef}
                    className={styles.control}
                    value={title}
                    disabled={locked}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </label>
                <ImageField tray={tray} label="Idea" htmlFor={`${formId}-text`} className={styles.field} disabled={locked}>
                  <TextBox
                    ref={textRef}
                    id={`${formId}-text`}
                    className={styles.control}
                    // Main's files, where the card's worktree will start; none until a project is chosen, though the
                    // wrapper is there from the start, so choosing one doesn't mount the box again.
                    files={{ source: knownProjectId ? { projectId: knownProjectId, from: "base" } : null, place: "below" }}
                    commands={ideaCommands(knownProjectId ? { projectId: knownProjectId } : null)}
                    rows={3}
                    placeholder="Two sentences is enough."
                    value={text}
                    disabled={locked}
                    onSend={() => void add()}
                    canSend={canAdd && !held}
                    onChange={(event) => setText(event.target.value)}
                  />
                  <PhotoButton tray={tray} variant="form" disabled={locked} />
                </ImageField>
                {tray.busy ? <p className={styles.note}>{WAIT_FOR_IMAGES}</p> : null}
                <WaitsForPicker projectId={knownProjectId || null} value={pick?.id ?? null} onChange={setPick} disabled={locked} />
                {startFailed && (
                  <p className={styles.error} role="alert">
                    Added to Ideas, but it didn't start: {startFailed.reason}
                  </p>
                )}
                {noAnswer && (
                  <>
                    <p className={styles.error} role="alert">
                      The hive didn't answer, so the idea may be added already: {noAnswer.reason}
                    </p>
                    <p className={styles.note}>Add & start looks for it first, so it's never added twice.</p>
                  </>
                )}
                {error && (
                  <p className={styles.error} role="alert">
                    {error}
                  </p>
                )}
              </BackendScope>
            )}
          </div>
          <div className={styles.actions}>
            {startFailed ? (
              <>
                <Button variant="primary" compact disabled={adding} onClick={() => void startAdded()}>
                  {startingBtn === "start" ? "Starting…" : "Start"}
                </Button>
                <Button compact disabled={adding} onClick={close}>
                  Close
                </Button>
              </>
            ) : noAnswer ? (
              <>
                <Button variant="primary" compact disabled={adding} onClick={() => void addAgain()}>
                  {startingBtn === "addStart" ? "Starting…" : "Add & start"}
                </Button>
                <Button compact disabled={adding} onClick={close}>
                  Close
                </Button>
              </>
            ) : (
              <>
                {projects !== null && count > 0 && (
                  <>
                    <Button type="submit" variant="primary" compact disabled={!canAdd}>
                      Add
                    </Button>
                    <Button compact disabled={!canAdd || pick !== null} onClick={() => void add(true)}>
                      {startingBtn === "addStart" ? "Starting…" : "Add & start"}
                    </Button>
                  </>
                )}
                <Button compact disabled={adding} onClick={close}>
                  Cancel
                </Button>
              </>
            )}
          </div>
          {pick !== null && !held && <p className={styles.note}>Add & start is greyed until then.</p>}
        </form>
  ) : null;

  return (
    <div
      ref={wrapRef}
      className={styles.wrap}
      // Open, it takes Esc before the chat does (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md).
      data-takes-escape={open || undefined}
      // Escape closes the form from anywhere in it, the button included, even before the projects have loaded.
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // Handled here only: an open Delete question listens for Escape on the window, and must stay open.
        event.stopPropagation();
        close();
      }}
    >
      {/* On the phone a + in a --target-min square, named in words, so the header's usage meter has room
          (docs/specs/2026-12-06-usage-on-the-phone.md). */}
      <Button
        variant="primary"
        className={styles.trigger}
        aria-label={phone ? "New idea" : undefined}
        data-icon={phone || undefined}
        aria-expanded={open}
        aria-controls={open ? formId : undefined}
        onClick={() => (open ? close() : openNewIdea())}
      >
        {phone ? <PlusIcon /> : "New idea"}
      </Button>
      {phone ? (
        <Sheet open={open} onClose={close} title="New idea" full form>
          {form}
        </Sheet>
      ) : (
        form
      )}
    </div>
  );
}
