// One backend's part of a merged page: its label as a heading, then its rows, or the line that says it hasn't answered
// yet (docs/specs/2026-12-19-several-backends-in-one-page.md, Merging, Machine groups). With one backend a page doesn't
// use it.
import type { ReactNode } from "react";
import type { Backend } from "../api/backend";
import { useBackendName } from "./backendNames";
import styles from "./MachineSection.module.css";

/** The line a backend's group shows while it has no data. */
export function notAnsweredWords(machine: string): string {
  return `Can't reach ${machine} yet. Its projects show once it answers.`;
}

export function MachineSection({
  backend,
  answered,
  noun,
  children,
}: {
  backend: Backend;
  /** The backend has data to show. */
  answered: boolean;
  /** What waits for the answer, for the line ("Its projects"). */
  noun?: string;
  children?: ReactNode;
}) {
  const label = useBackendName(backend);
  return (
    <section className={styles.section} aria-label={label}>
      <h2 className={styles.heading}>{label}</h2>
      {answered ? (
        children
      ) : (
        <p className={styles.waiting}>
          {noun ? `Can't reach ${label} yet. ${noun} show once it answers.` : notAnsweredWords(label)}
        </p>
      )}
    </section>
  );
}
