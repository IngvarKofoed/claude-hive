import { useAddProject } from "./addProjectContext";
import { usePhone } from "./phone";
import styles from "./AddProjectLink.module.css";

/**
 * "Add project…" in the texts a page shows when there are no projects: a button that looks like a link and opens the
 * Add project dialog under the header's Projects selector
 * (docs/specs/2026-12-01-add-project-from-the-header-s-projects-s.md).
 */
/**
 * Where the dialog lives, for the sentence around the link: " in the header's Projects selector" on a wide window, and
 * nothing on the phone, whose header has no selector and where the link opens ☰ with the dialog in place.
 */
export function useAddProjectWhere(): string {
  return usePhone() ? "" : " in the header's Projects selector";
}

export function AddProjectLink() {
  const { openAddProject } = useAddProject();
  return (
    <button type="button" className={styles.link} onClick={openAddProject}>
      Add project…
    </button>
  );
}
