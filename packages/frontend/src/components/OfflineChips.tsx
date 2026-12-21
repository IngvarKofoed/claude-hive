import { Link } from "react-router";
import { BACKENDS } from "../api/backend";
import { BACKEND_SETTINGS } from "./BackendLine";
import { useBackendNames } from "./backendNames";
import { useEveryReach } from "./backendReach";
import { useEveryUpdating } from "./hiveUpdates";
import styles from "./OfflineChips.module.css";

/**
 * A small grey "studio offline" chip in Header's bar for each backend that can't be reached and isn't updating, in the
 * hives' order, each a link to Settings → Hives, where the hive's row says why and offers Open it
 * (docs/specs/2026-12-21-quieter-can-t-reach-line.md). The region exists while the page has several backends, so a
 * machine going down is announced; it takes no room of its own (`display: contents`).
 */
export function OfflineChips() {
  const every = useEveryReach();
  const { nameOf } = useBackendNames();
  const updating = useEveryUpdating();
  if (BACKENDS.length === 1) return null;
  return (
    <span className={styles.chips} role="status">
      {every.flatMap(({ backend, reach }) => {
        if (reach.reach !== "unreachable" || updating.some((u) => u.backend.base === backend.base)) return [];
        const machine = nameOf(backend);
        return [
          <Link
            key={backend.base}
            to={BACKEND_SETTINGS}
            className={styles.chip}
            title={`Can't reach ${machine}. Open Settings → Hives`}
            aria-label={`${machine} offline. Open Settings → Hives`}
          >
            <span className={styles.pill}>
              <span className={styles.dot} aria-hidden="true" />
              {machine} offline
            </span>
          </Link>,
        ];
      })}
    </span>
  );
}
