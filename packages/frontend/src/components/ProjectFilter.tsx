import { useEffect, useId, useRef, useState } from "react";
import { useProjectFilter } from "./projectFilterContext";
import { Button } from "./ui/Button";
import styles from "./ProjectFilter.module.css";

/**
 * The Projects dropdown in the header (docs/specs/2026-11-28-project-filter-in-the-header.md): All projects and a
 * checkbox per project. It's a disclosure like ☰, and stays open while you tick. With one project there's nothing to
 * narrow, so it isn't shown.
 */
export function ProjectFilter() {
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { projects, isShown, filtered, label, showAll, toggle } = useProjectFilter();

  // A click anywhere outside closes it.
  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  if (projects.length < 2) return null;

  return (
    <div
      ref={wrapRef}
      className={styles.wrap}
      // Open, it takes Esc before the chat does (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md).
      data-takes-escape={open || undefined}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // Handled here only: an open Delete question listens for Escape on the window, and must stay open.
        event.stopPropagation();
        setOpen(false);
        wrapRef.current?.querySelector("button")?.focus();
      }}
    >
      <Button
        className={styles.button}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`Projects: ${label}`}
        title={label}
        data-filtered={filtered || undefined}
        onClick={() => setOpen(!open)}
      >
        <span className={styles.label}>{label}</span>
        <span aria-hidden="true">▾</span>
      </Button>
      {open && (
        <fieldset id={panelId} className={styles.panel}>
          <legend className={styles.hidden}>Show projects</legend>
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
          {projects.map((project) => (
            <label key={project.id} className={styles.row}>
              <input type="checkbox" checked={filtered && isShown(project.id)} onChange={() => toggle(project.id)} />
              <span className={styles.name}>{project.name}</span>
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
