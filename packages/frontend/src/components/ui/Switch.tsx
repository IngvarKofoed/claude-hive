import { useId, type ReactNode } from "react";
import styles from "./Switch.module.css";

interface Props {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  /** A smaller track, thumb and text. */
  compact?: boolean;
  /** Set on the row, so hovering anywhere on it explains the switch. */
  title?: string;
}

/**
 * A native checkbox with the switch role, drawn as a track and a thumb. The label and description sit beside it: the
 * label is the switch's name, and the description describes it, so a screen reader doesn't read both as its name.
 */
export function Switch({ label, description, checked, onChange, disabled = false, className, compact = false, title }: Props) {
  const id = useId();
  return (
    <label className={[styles.row, className].filter(Boolean).join(" ")} data-disabled={disabled || undefined} data-compact={compact || undefined} title={title}>
      <input
        type="checkbox"
        role="switch"
        className={styles.input}
        checked={checked}
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-description` : undefined}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className={styles.track} aria-hidden="true" />
      <span className={styles.text}>
        <span id={`${id}-label`} className={styles.label}>{label}</span>
        {description ? <span id={`${id}-description`} className={styles.description}>{description}</span> : null}
      </span>
    </label>
  );
}
