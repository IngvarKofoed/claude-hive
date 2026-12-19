import { useState } from "react";
import type { BoardResponse, ProjectSummary } from "@hive/shared";
import { useBackend } from "./backendScope";
import { Button } from "./ui/Button";
import { Panel } from "./ui/Panel";
import styles from "./TrustWarning.module.css";

interface Props {
  project: ProjectSummary;
  /** Check again answers with the whole board, as the project now stands. */
  onBoard: (board: BoardResponse) => void;
}

/** The warning for a folder Claude Code doesn't trust, with Check again. Nothing when the folder is trusted. */
export function TrustWarning({ project, onBoard }: Props) {
  const { api } = useBackend();
  const [checkError, setCheckError] = useState<string | null>(null);

  if (!project.trustWarning) return null;

  async function checkAgain() {
    setCheckError(null);
    try {
      onBoard(await api.checkProject(project.id));
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : "Could not check the folder.");
    }
  }

  return (
    <Panel tone="warning" className={styles.warning} role="alert">
      <p>
        Claude Code doesn't trust this folder, so its CLAUDE.md isn't loaded. Open Claude Code in the repo once and
        accept.
      </p>
      <Button compact onClick={checkAgain}>
        Check again
      </Button>
      {checkError ? <p>{checkError}</p> : null}
    </Panel>
  );
}
