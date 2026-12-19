import { APP_VERSION } from "@hive/shared";
import { BACKEND, switchBackend } from "../api/backend";
import { useBackendReach } from "./backendReach";
import { Button } from "./ui/Button";
import styles from "./BackendLine.module.css";

/**
 * The row under Header's bar while the page points at another backend (docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md,
 * The line under the header): the backend can't be reached, or runs another version than the page. Nothing for the
 * page's own backend, while it's still being checked, or when all is well. Use this page's own backend goes back in one press.
 */
export function BackendLine() {
  const { reach, version } = useBackendReach();
  if (BACKEND.kind !== "other") return null;
  const useOwn = (
    <Button onClick={() => switchBackend(null)}>
      Use this page's own backend
    </Button>
  );
  if (reach === "unreachable") {
    return (
      <div className={styles.line} role="alert">
        <div className={styles.words}>
          <p className={styles.main}>Can't reach the backend at {BACKEND.name}.</p>
          <p className={styles.quiet}>
            It may be off, off your tailnet, on a version from before this one, or using a certificate this device
            doesn't trust.
          </p>
        </div>
        <div className={styles.actions}>
          <a href={BACKEND.origin} target="_blank" rel="noopener noreferrer" className={styles.open}>
            Open it
          </a>
          {useOwn}
        </div>
      </div>
    );
  }
  if (reach === "ok" && version !== null && version !== APP_VERSION) {
    return (
      <div className={styles.line} role="status">
        <p className={styles.main}>
          The backend at {BACKEND.name} runs {version}, and this page {APP_VERSION}. Some things may not work until both
          run the same version.
        </p>
        <div className={styles.actions}>{useOwn}</div>
      </div>
    );
  }
  return null;
}
