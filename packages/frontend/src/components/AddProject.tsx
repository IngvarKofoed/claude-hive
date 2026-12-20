import { useEffect, useId, useRef, useState } from "react";
import { BACKENDS, ownBackend, type Backend } from "../api/backend";
import { apiFor } from "../api/client";
import { useAddProject } from "./addProjectContext";
import { BackendScope, cantReachWords } from "./backendScope";
import { useBackendNames } from "./backendNames";
import { useOrderedBackends } from "./backendOrder";
import { useEveryReach } from "./backendReach";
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
 * the board `POST /api/projects` answers with is ignored. With more than one backend it opens with **On**, the machine
 * the project is added to (docs/specs/2026-12-19-several-backends-in-one-page.md, Add project): the page's own first,
 * an unreachable one greyed. Until you pick a machine the page's own is used, unless it reads unreachable: then the
 * first machine that doesn't, or the page's own when every one does (docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md).
 * That default follows reach only until the dialog first asks a machine anything: typing a path, whose folder
 * completion goes to it, fixes it, so completion, Add and the "Create it?" question all go to the machine that answered
 * the first. Picking one yourself fixes it too. Folder completion and the add go to the one in use.
 */
export function AddProject({ id, onDone }: Props) {
  const fieldId = useId();
  // The question's first button is Create folder.
  const questionRef = useRef<HTMLDivElement>(null);
  const { setBusy } = useAddProject();
  const many = BACKENDS.length > 1;
  // On lists the hives in the order set in Settings, by the names they show (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md).
  const ordered = useOrderedBackends();
  const { nameOf } = useBackendNames();
  const reaches = useEveryReach();
  const [picked, setPicked] = useState<Backend | null>(null);
  const unreachable = (backend: Backend) =>
    reaches.find((r) => r.backend.base === backend.base)?.reach.reach === "unreachable";
  const own = ownBackend();
  const machine = picked ?? (unreachable(own) ? (ordered.find((b) => !unreachable(b)) ?? own) : own);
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
      // The machine that's picked, whichever page's scope the dialog opened in.
      const answer = await apiFor(machine).addProject({ path: value, create });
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
      {many ? (
        <fieldset className={styles.on} disabled={busy}>
          <legend className={styles.label}>On</legend>
          {ordered.map((backend) => {
            const label = nameOf(backend);
            const off = unreachable(backend);
            return (
              <label key={backend.base} className={styles.machine} data-unreachable={off || undefined} title={off ? cantReachWords(label) : undefined}>
                <input
                  type="radio"
                  name={`${fieldId}-on`}
                  checked={machine.base === backend.base}
                  disabled={off}
                  onChange={() => {
                    setPicked(backend);
                    setMissing(null);
                    setError(null);
                  }}
                />
                {label}
                {off ? <span className={styles.reason}>{cantReachWords(label)}</span> : null}
              </label>
            );
          })}
        </fieldset>
      ) : null}
      <div className={styles.field}>
        <label className={styles.label} htmlFor={fieldId}>
          Project path
        </label>
        {/* Add and Cancel sit beside the field, as they did on the Board: below it, the open folder list would cover
            them, and a click meant for Add would complete a folder instead. */}
        <div className={styles.row}>
          <div className={styles.path}>
            {/* The folders it completes are the picked machine's. */}
            <BackendScope backend={machine}>
              <ProjectPathInput
                id={fieldId}
                value={path}
                placeholder="~/path/to/a/repo or an empty folder"
                disabled={busy}
                onChange={(value) => {
                  // The first path asks this machine for its folders: from here on the dialog stays on it.
                  if (picked === null) setPicked(machine);
                  setPath(value);
                  setMissing(null);
                  setError(null);
                }}
              />
            </BackendScope>
          </div>
          {missing === null ? (
            <>
              <Button
                type="submit"
                variant="primary"
                compact
                disabled={!path.trim() || busy || unreachable(machine)}
                title={unreachable(machine) ? cantReachWords(nameOf(machine)) : undefined}
              >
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
