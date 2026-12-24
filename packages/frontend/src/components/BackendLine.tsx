import { APP_VERSION } from "@hive/shared";
import { useBackendNames } from "./backendNames";
import { BACKENDS } from "../api/backend";
import { useEveryReach } from "./backendReach";
import { useEveryUpdating } from "./hiveUpdates";
import styles from "./BackendLine.module.css";

/** Settings → Hives, where the list is. */
export const BACKEND_SETTINGS = "/settings#hives";

/**
 * The version and Updating rows under Header's bar, one per backend that runs another version than the page or is
 * updating (docs/specs/2026-12-19-several-backends-in-one-page.md, Reach and version). A backend that can't be reached
 * draws nothing here, and nothing in the bar either (docs/specs/2026-12-24-remove-offline-icon-in-header.md). Nothing
 * while a backend is still being checked, when all is well, or on a page with only its own backend.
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
