// The activity line under a chat or a session's feed (docs/specs/2026-12-01-a-thinking-line-that-moves.md): "Thinking…"
// or a tool's line. While a session works it has the hive's logo in front, its cells lighting up in turn, and a lighter
// band sweeping the words; a wait's line has neither. CSS animation only. Reduce motion sets `data-still` through the
// hook, so the CSS stops both. Settings' Animation switch is the comb's alone and isn't read here.
import { HIVE_CELLS } from "./HiveMark";
import { useReducedMotion } from "./animation";
import styles from "./ActivityLine.module.css";

const CELL_CLASSES = [styles.top, styles.left, styles.right];

export function ActivityLine({ text, working }: { text: string; working: boolean }) {
  const still = useReducedMotion();
  return (
    <p className={styles.line} data-working={working || undefined} data-still={still || undefined}>
      {working ? (
        <svg className={styles.logo} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
          {HIVE_CELLS.map((cell, i) => (
            <polygon
              key={cell.points}
              className={CELL_CLASSES[i]}
              points={cell.points}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
          ))}
        </svg>
      ) : null}
      <span className={styles.words}>{text}</span>
    </p>
  );
}
