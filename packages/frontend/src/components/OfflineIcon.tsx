import { Link } from "react-router";
import { BACKENDS } from "../api/backend";
import { BACKEND_SETTINGS } from "./BackendLine";
import { useBackendNames } from "./backendNames";
import { useEveryReach } from "./backendReach";
import { cantReachWords, listWords } from "./backendScope";
import { useEveryUpdating } from "./hiveUpdates";
import styles from "./OfflineIcon.module.css";

/**
 * One small grey "offline" icon in Header's bar while any backend can't be reached and isn't updating, a link to
 * Settings → Hives whose label and title name every such hive, in the hives' order; the hive's row there says why and
 * offers Open it (docs/specs/2026-12-21-mobile-friendly-hives-one-offline-icon-a.md). The region exists while the page
 * has several backends, so a machine going down is announced, in words through the hidden text; it takes no room of its
 * own (`display: contents`).
 */
export function OfflineIcon() {
  const every = useEveryReach();
  const { nameOf } = useBackendNames();
  const updating = useEveryUpdating();
  if (BACKENDS.length === 1) return null;
  const down = every
    .filter(
      ({ backend, reach }) =>
        reach.reach === "unreachable" &&
        !updating.some((u) => u.backend.base === backend.base),
    )
    .map(({ backend }) => nameOf(backend));
  const words = cantReachWords(listWords(down));
  return (
    <span className={styles.wrap} role="status">
      {down.length ? (
        <Link
          to={BACKEND_SETTINGS}
          className={styles.link}
          title={`${words} Open Settings → Hives`}
          aria-label={`${words} Open Settings → Hives`}
        >
          <span className={styles.hidden}>{words.slice(0, -1)}</span>
          <svg
            className={styles.icon}
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 15.5h8.5a3 3 0 0 0 .6-5.9 4.6 4.6 0 0 0-8.7-1A3.5 3.5 0 0 0 6 15.5Z" />
            <path d="M3 3l14 14" />
          </svg>
        </Link>
      ) : null}
    </span>
  );
}
