import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api/client";
import { useAddProject } from "./addProjectContext";
import { ProjectPathInput } from "./ProjectPathInput";
import { Button } from "./ui/Button";
import styles from "./AddProject.module.css";

interface Props {
  /** The form's id, which the selector's button names in aria-controls. */
  id: string;
  /** Added, or Cancel: the selector closes the dialog and puts the cursor on its button. */
  onDone: () => void;
}

/** Where the cursor goes once the render that makes it possible is on screen. */
type FocusTarget = "field" | "field-end" | "create";

/**
 * The Add project dialog under the header's Projects selector
 * (docs/specs/2026-12-01-add-project-from-the-header-s-projects-s.md): the Project path field with folder completion,
 * the "Create it and make it a git repo?" question for a missing folder, and the hive's refusals. The selector mounts
 * it only while it's open, so each opening starts fresh. The pages learn of the new project from `project.updated`, so
 * the board `POST /api/projects` answers with is ignored.
 */
export function AddProject({ id, onDone }: Props) {
  const fieldId = useId();
  // The question's first button is Create folder.
  const questionRef = useRef<HTMLDivElement>(null);
  const { setBusy } = useAddProject();
  const [path, setPath] = useState("");
  const [missing, setMissing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState<"add" | "create" | null>(null);

  // A page left mid-request has already closed the dialog through `leave()`: a late answer must touch nothing, not
  // even the provider, which may by then hold a dialog opened on the next page.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The field is disabled while a request runs, so the cursor moves once the render that enables it is on screen.
  const focusNext = useRef<FocusTarget | null>("field");
  useEffect(() => {
    const target = focusNext.current;
    if (target === null || running !== null) return;
    focusNext.current = null;
    if (target === "create") {
      questionRef.current?.querySelector("button")?.focus();
      return;
    }
    // useId's ids hold colons, so not querySelector.
    const field = document.getElementById(fieldId) as HTMLInputElement | null;
    field?.focus();
    if (target === "field-end" && field) field.setSelectionRange(field.value.length, field.value.length);
  });

  async function submit(create: boolean) {
    const value = path.trim();
    if (!value || running !== null) return;
    setBusy(true);
    setRunning(create ? "create" : "add");
    setError(null);
    try {
      const answer = await api.addProject({ path: value, create });
      if (!mounted.current) return;
      if ("missing" in answer) {
        setMissing(answer.missing);
        focusNext.current = "create";
      } else {
        // Not busy first, so the close isn't refused.
        setBusy(false);
        onDone();
      }
    } catch (err) {
      if (!mounted.current) return;
      setError(err instanceof Error && err.message ? err.message : "Could not add the project.");
      setMissing(null);
      focusNext.current = "field";
    } finally {
      if (mounted.current) {
        setBusy(false);
        setRunning(null);
      }
    }
  }

  function backToForm() {
    setMissing(null);
    focusNext.current = "field-end";
  }

  const busy = running !== null;

  return (
    <form
      id={id}
      className={styles.form}
      aria-label="Add project"
      // Its question takes Esc before the selector, which takes it before a chat (docs/DESIGN-PRINCIPLES.md, Keys).
      data-takes-escape
      onSubmit={(event) => {
        event.preventDefault();
        // While the question shows, Enter in the field doesn't ask again: Create folder and Cancel are the answers.
        if (missing === null) void submit(false);
      }}
      // Esc puts the question away first. Any other Esc goes on to the selector, which closes the dialog. The folder
      // list takes its own Esc before this sees it.
      onKeyDown={(event) => {
        if (event.key !== "Escape" || missing === null) return;
        event.stopPropagation();
        if (!busy) backToForm();
      }}
    >
      <h2 className={styles.heading}>Add project</h2>
      {/* Above the field: the cursor goes back to the field, whose folder list would cover a line below it. */}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.field}>
        <label className={styles.label} htmlFor={fieldId}>
          Project path
        </label>
        {/* Add and Cancel sit beside the field, as they did on the Board: below it, the open folder list would cover
            them, and a click meant for Add would complete a folder instead. */}
        <div className={styles.row}>
          <div className={styles.path}>
            <ProjectPathInput
              id={fieldId}
              value={path}
              placeholder="~/path/to/a/repo or an empty folder"
              disabled={busy}
              onChange={(value) => {
                setPath(value);
                setMissing(null);
                setError(null);
              }}
            />
          </div>
          {missing === null ? (
            <>
              <Button type="submit" variant="primary" compact disabled={!path.trim() || busy}>
                {running === "add" ? "Adding…" : "Add"}
              </Button>
              <Button compact disabled={busy} onClick={onDone}>
                Cancel
              </Button>
            </>
          ) : null}
        </div>
      </div>
      {missing !== null ? (
        <div ref={questionRef} className={styles.question} role="group" aria-label="Create this folder">
          <p className={styles.ask}>{missing} doesn't exist. Create it and make it a git repo?</p>
          <div className={styles.actions}>
            <Button variant="primary" compact disabled={busy} onClick={() => void submit(true)}>
              {running === "create" ? "Creating…" : "Create folder"}
            </Button>
            <Button compact disabled={busy} onClick={backToForm}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
