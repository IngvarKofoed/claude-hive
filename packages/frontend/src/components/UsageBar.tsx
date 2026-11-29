import styles from "./UsageBar.module.css";

interface Props {
  percent: number;
  severity: string;
  /** The page's taller bar; the header's is slim. */
  size?: "meter" | "page";
  /** Greyed: the numbers are from an earlier read. */
  stale?: boolean;
  /** Names the bar for assistive tech; without it the bar is decoration. */
  label?: string;
}

/** A usage bar drawn as SVG: the width is an attribute, so no inline style is needed. */
export function UsageBar({ percent, severity, size = "page", stale = false, label }: Props) {
  const width = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  return (
    <svg
      className={styles.bar}
      viewBox="0 0 100 1"
      preserveAspectRatio="none"
      data-size={size}
      data-severity={severity}
      data-stale={stale || undefined}
      role={label ? "meter" : undefined}
      aria-label={label}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? 100 : undefined}
      aria-valuenow={label ? width : undefined}
      aria-hidden={label ? undefined : true}
    >
      <rect className={styles.track} x={0} y={0} width={100} height={1} />
      <rect className={styles.fill} x={0} y={0} width={width} height={1} />
    </svg>
  );
}
