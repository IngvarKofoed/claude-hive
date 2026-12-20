import { APP_VERSION } from "@hive/shared";
import { Link } from "react-router";
import { useBackendNames } from "./backendNames";
import { BACKENDS } from "../api/backend";
import { useEveryReach } from "./backendReach";
import { useEveryUpdating } from "./hiveUpdates";
import styles from "./BackendLine.module.css";

/** Settings → Hives, where the list is. */
export const BACKEND_SETTINGS = "/settings#hives";

/**
 * The rows under Header's bar, one per backend with a problem (docs/specs/2026-12-19-several-backends-in-one-page.md,
 * Reach and version): it can't be reached, or runs another version than the page. Nothing while a backend is still
 * being checked, when all is well, or on a page with only its own backend, which runs no checks.
 */
export function BackendLine() {
  const every = useEveryReach();
  const { nameOf } = useBackendNames();
  const updating = useEveryUpdating();
  const alone = BACKENDS.length === 1;
  const rows = every.flatMap(({ backend, reach }) => {
    const machine = nameOf(backend);
    if (updating.some((u) => u.backend.base === backend.base)) {
      return [
        <div key={backend.base} className={styles.line} role="status">
          <p className={styles.main}>
            {alone ? "Updating this hive. The page reloads once it's back." : `Updating ${machine}. It's back in a minute or so.`}
          </p>
        </div>,
      ];
    }
    if (reach.reach === "unreachable") {
      return [
        <div key={backend.base} className={styles.line} role="alert">
          <div className={styles.words}>
            <p className={styles.main}>Can't reach {machine}.</p>
            <p className={styles.quiet}>
              It may be off, off your tailnet, on a version from before this one, or using a certificate this device
              doesn't trust. Its cards show as they were.
            </p>
          </div>
          <div className={styles.actions}>
            <a href={backend.origin} target="_blank" rel="noopener noreferrer" className={styles.open}>
              Open it
            </a>
            <Link to={BACKEND_SETTINGS} className={styles.open}>
              Settings
            </Link>
          </div>
        </div>,
      ];
    }
    if (reach.reach === "ok" && reach.version !== null && reach.version !== APP_VERSION) {
      return [
        <div key={backend.base} className={styles.line} role="status">
          <p className={styles.main}>
            {machine} runs {reach.version}, and this page {APP_VERSION}. Some things may not work until both run the
            same version.
          </p>
        </div>,
      ];
    }
    return [];
  });
  return rows.length ? <>{rows}</> : null;
}
