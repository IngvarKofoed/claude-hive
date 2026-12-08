import { useId } from "react";
import styles from "./SoundPicker.module.css";

interface Props {
  /** The macOS sound names, sorted. */
  sounds: string[];
  /** The picked tile: "none", "default" or a name. */
  picked: string;
  /** The name whose ▶ call is running. */
  playing: string | null;
  disabled: boolean;
  onPick: (sound: string) => void;
  onPlay: (sound: string) => void;
}

/** Settings' Sound radio group: None, macOS default and a tile for each macOS sound, each with its own ▶. */
export function SoundPicker({ sounds, picked, playing, disabled, onPick, onPlay }: Props) {
  const id = useId();
  const tile = (value: string, label: string, description?: string, play = false) => (
    <div
      key={value}
      className={styles.tile}
      data-picked={picked === value || undefined}
      data-playing={playing === value || undefined}
      data-disabled={disabled || undefined}
    >
      <label className={styles.pick}>
        <input
          type="radio"
          name={`${id}-sound`}
          className={styles.radio}
          checked={picked === value}
          disabled={disabled}
          onChange={() => onPick(value)}
        />
        <span className={styles.name}>{label}</span>
        {description ? <span className={styles.description}>{description}</span> : null}
      </label>
      {play ? (
        <button
          type="button"
          className={styles.play}
          aria-label={`Play ${value}`}
          disabled={disabled}
          onClick={() => onPlay(value)}
        >
          ▶
        </button>
      ) : null}
    </div>
  );
  return (
    <div role="radiogroup" aria-label="Sound" className={styles.group}>
      {tile("none", "None")}
      {tile("default", "macOS default", "macOS's own notification sound")}
      {sounds.length > 0 ? <p className={styles.sectionLabel}>macOS sounds</p> : null}
      {sounds.map((name) => tile(name, name, undefined, true))}
    </div>
  );
}
