// The hive's icon in the header (docs/specs/2026-11-30-hive-icon-in-the-header-as-favicon-and-i.md): three cells of a
// comb on a 32 × 32 grid, the top one in the accent, colored by tokens so it follows the theme. The points are the
// same as public/favicon.svg's, the favicon and the source of the notification image, so a change here goes there too.
// HIVE_CELLS is shared with the activity line's logo (docs/specs/2026-12-01-a-thinking-line-that-moves.md).
import styles from "./HiveMark.module.css";

/** The three cells in drawing order: top, left, right. */
export const HIVE_CELLS: readonly { points: string; accent: boolean }[] = [
  { points: "16.00,2.63 22.06,6.13 22.06,13.13 16.00,16.63 9.94,13.13 9.94,6.13", accent: true },
  { points: "8.64,15.38 14.70,18.88 14.70,25.88 8.64,29.38 2.58,25.88 2.58,18.88", accent: false },
  { points: "23.36,15.38 29.42,18.88 29.42,25.88 23.36,29.38 17.30,25.88 17.30,18.88", accent: false },
];

export function HiveMark() {
  return (
    <svg className={styles.mark} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      {HIVE_CELLS.map((cell) => (
        <polygon
          key={cell.points}
          className={cell.accent ? styles.accent : styles.cell}
          points={cell.points}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
