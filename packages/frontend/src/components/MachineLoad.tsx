import { ago } from "./ago";
import { useBackendNames } from "./backendNames";
import { useMachineLoad } from "./useMachineLoad";
import styles from "./MachineLoad.module.css";

const GB = 1024 ** 3;

const percent = (value: number | null | undefined) => (value === null || value === undefined ? "—" : `${value}%`);

/**
 * The top hive's whole-machine CPU over memory, right of the usage meter (docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md).
 * A plain element, not a link: `role="img"` with a spoken label and a tooltip, which the phone doesn't show. It grays,
 * keeping the last numbers, while the read fails or the hive can't be reached, and renders nothing for a hive from
 * before `GET /api/load`.
 */
export function MachineLoad() {
  const view = useMachineLoad();
  const { nameOf } = useBackendNames();
  if (view.hidden) return null;
  const { reading, stale, now } = view;
  const machine = nameOf(view.backend);
  const cpu = percent(reading?.cpuPercent);
  const mem = percent(reading?.memPercent);

  const lines = [machine];
  if (reading) {
    const total = reading.memTotalBytes ? ` of ${Math.round(reading.memTotalBytes / GB)} GB` : "";
    lines.push(`CPU ${cpu} · Memory ${mem}${total}, whole machine`);
  }
  if (stale) {
    lines.push(view.error && !view.unreachable ? `Couldn't read CPU and memory: ${view.error}` : `${machine} can't be reached.`);
    if (reading?.readAt) lines.push(`Showing the read from ${ago(reading.readAt, now)}.`);
  } else if (reading?.readAt) {
    lines.push(`Updated ${ago(reading.readAt, now)}`);
  } else if (!reading) {
    lines.push("Reading CPU and memory…");
  }
  const spoken = `CPU ${cpu}, memory ${mem} on ${machine}`;

  return (
    <div
      className={styles.load}
      role="img"
      aria-label={stale ? `Last read, ${spoken}` : spoken}
      title={lines.join("\n")}
      data-grey={stale ? "true" : undefined}
    >
      <span className={styles.label}>CPU</span>
      <span className={styles.percent}>{cpu}</span>
      <span className={styles.label}>Mem</span>
      <span className={styles.percent}>{mem}</span>
    </div>
  );
}
