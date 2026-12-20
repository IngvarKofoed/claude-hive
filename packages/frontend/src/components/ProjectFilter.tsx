import { useEffect, useId, useRef, useState } from "react";
import type { ProjectSummary } from "@hive/shared";
import { AddProject } from "./AddProject";
import { BackendScope } from "./backendScope";
import { useBackendNames } from "./backendNames";
import { notAnsweredWords } from "./MachineSection";
import { useAddProject } from "./addProjectContext";
import { countsOf, countsWords, type ProjectCounts } from "./projectCounts";
import { useProjectCounts, useProjectFilter } from "./projectFilterContext";
import { Button } from "./ui/Button";
import { ProjectMark } from "./ui/ProjectMark";
import styles from "./ProjectFilter.module.css";

/** The pair at the end of a project's row: ideas · in progress, with its words for the tooltip and screen readers. */
function Counts({ counts }: { counts: ProjectCounts }) {
  const words = countsWords(counts);
  return (
    <span className={styles.counts} title={words}>
      <span aria-hidden="true">
        {counts.ideas} <span className={styles.sep}>·</span> {counts.inProgress}
      </span>
      <span className={styles.hidden}>, {words}</span>
    </span>
  );
}

/**
 * The Projects selector in the header (docs/specs/2026-11-28-project-filter-in-the-header.md,
 * docs/specs/2026-12-01-add-project-from-the-header-s-projects-s.md): All projects and a checkbox per project, then
 * Add project…, which opens the Add project dialog in the list's place. It's a disclosure like ☰, and stays open while
 * you tick. It shows from the start: with one project the list names it, since a filter can't hide the only one, and
 * with none it holds only Add project….
 *
 * `inline` is the phone's ☰ sheet: the button is a whole-width row, "Projects shown", and the list and the dialog open
 * in place under it (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md).
 */
export function ProjectFilter({ inline = false }: { inline?: boolean } = {}) {
  const listId = useId();
  const dialogId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [listOpen, setListOpen] = useState(false);
  const { open: dialogOpen, openAddProject, closeAddProject, leave } = useAddProject();
  const { projects, groups, loaded, isShown, filtered, label, showAll, toggle } = useProjectFilter();
  const counts = useProjectCounts();
  const { nameOf } = useBackendNames();

  // The selector's own button is the wrap's first.
  const focusButton = () => wrapRef.current?.querySelector("button")?.focus();

  // A click anywhere outside closes the list. The dialog stays, so a typed path isn't lost.
  useEffect(() => {
    if (!listOpen) return;
    function onDown(event: MouseEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setListOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [listOpen]);

  // The dialog opened from elsewhere (a page's Add project… link) takes the list's place.
  useEffect(() => {
    if (dialogOpen) setListOpen(false);
  }, [dialogOpen]);

  // Every page has its own header, so leaving a page closes the dialog, as it closes New idea.
  useEffect(() => () => leave(), [leave]);

  // Several backends: each machine's projects under its label.
  const many = groups.length > 1;
  const row = (project: ProjectSummary) => (
    <label key={project.id} className={styles.row}>
      <input type="checkbox" checked={filtered && isShown(project.id)} onChange={() => toggle(project.id)} />
      <ProjectMark color={project.color} icon={project.icon} size="sm" boxed />
      <span className={styles.name}>{project.name}</span>
      <Counts counts={countsOf(counts, project.id)} />
    </label>
  );

  const open = listOpen || dialogOpen;
  const none = loaded && projects.length === 0;
  const only = projects.length === 1 ? projects[0] : undefined;

  return (
    <div
      ref={wrapRef}
      className={styles.wrap}
      data-inline={inline || undefined}
      // Open, it takes Esc before the chat does (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md).
      data-takes-escape={open || undefined}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // Handled here only: an open Delete question listens for Escape on the window, and must stay open.
        event.stopPropagation();
        // The dialog's folder list and its question take their own Esc first. While Add runs, this closes nothing.
        if (dialogOpen) closeAddProject();
        else setListOpen(false);
        focusButton();
      }}
    >
      <Button
        className={styles.button}
        aria-expanded={open}
        aria-controls={dialogOpen ? dialogId : listOpen ? listId : undefined}
        aria-label={none ? label : `Projects: ${label}`}
        title={label}
        data-filtered={filtered || undefined}
        // With the dialog open it closes it, as its Cancel does.
        onClick={() => (dialogOpen ? closeAddProject() : setListOpen(!listOpen))}
      >
        {inline ? <span className={styles.inlineName}>Projects shown</span> : null}
        <span className={styles.label}>{label}</span>
        <span aria-hidden="true">▾</span>
      </Button>
      {dialogOpen ? (
        <AddProject
          id={dialogId}
          onDone={() => {
            closeAddProject();
            focusButton();
          }}
        />
      ) : listOpen ? (
        <div id={listId} className={styles.panel}>
          {many || projects.length > 1 ? (
            <fieldset className={styles.choices}>
              <legend className={styles.hidden}>Show projects</legend>
              {projects.length > 1 ? (
                <>
                  <label className={styles.row}>
                    <input
                      type="checkbox"
                      checked={!filtered}
                      // Unticking All projects means nothing: pick a project instead.
                      onChange={(event) => {
                        if (event.target.checked) showAll();
                      }}
                    />
                    All projects
                  </label>
                  <hr className={styles.divider} />
                </>
              ) : null}
              {many
                ? groups.map((group) => (
                    <BackendScope key={group.backend.base} backend={group.backend} rows>
                      <p className={styles.machine}>{nameOf(group.backend)}</p>
                      {group.answered ? (
                        group.projects.map(row)
                      ) : group.loading ? null : (
                        <p className={styles.waiting}>{notAnsweredWords(nameOf(group.backend))}</p>
                      )}
                    </BackendScope>
                  ))
                : projects.map(row)}
            </fieldset>
          ) : only ? (
            <p className={styles.single}>
              <ProjectMark color={only.color} icon={only.icon} size="sm" />
              <span className={styles.name}>{only.name}</span>
              <Counts counts={countsOf(counts, only.id)} />
            </p>
          ) : null}
          {projects.length > 0 || many ? <hr className={styles.divider} /> : null}
          <button
            type="button"
            className={styles.addRow}
            onClick={() => {
              setListOpen(false);
              openAddProject();
            }}
          >
            <span className={styles.plus} aria-hidden="true">
              +
            </span>
            Add project…
          </button>
        </div>
      ) : null}
    </div>
  );
}
