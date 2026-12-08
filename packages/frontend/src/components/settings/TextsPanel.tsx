import { useId, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import {
  DEFAULT_NOTIFY_TEXTS,
  EMPTY_MESSAGE,
  EMPTY_TITLE,
  NOTIFY_EXAMPLES,
  NOTIFY_PLACEHOLDERS,
  fillNotification,
  unknownPlaceholders,
  type NotifyTexts,
} from "@hive/shared";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { Panel } from "../ui/Panel";
import { TextField } from "../ui/TextField";
import styles from "./TextsPanel.module.css";

type Field = keyof NotifyTexts;
const FIELDS: { key: Field; label: string }[] = [
  { key: "title", label: "Title" },
  { key: "subtitle", label: "Subtitle" },
  { key: "message", label: "Message" },
];

interface Props {
  saved: NotifyTexts;
  draft: NotifyTexts;
  setDraft: Dispatch<SetStateAction<NotifyTexts>>;
  disabled: boolean;
  saving: boolean;
  onSave: () => void;
  className?: string;
}

const same = (a: NotifyTexts, b: NotifyTexts) =>
  a.title === b.title && a.subtitle === b.subtitle && a.message === b.message;

/**
 * What a notification says: the three templates, the placeholders to put in them, and two example banners. Both
 * devices send these texts, so Settings greys it only while both are off.
 */
export function TextsPanel({ saved, draft, setDraft, disabled, saving, onSave, className }: Props) {
  const id = useId();
  const inputs = useRef<Record<Field, HTMLInputElement | null>>({ title: null, subtitle: null, message: null });
  // The field you were last in; null before you've been in any, when an insert goes at the end of Message.
  const last = useRef<Field | null>(null);
  const caret = useRef<{ field: Field; at: number } | null>(null);

  // After an insert renders, focus goes back to its field with the caret just after the inserted text.
  useLayoutEffect(() => {
    const c = caret.current;
    if (!c) return;
    caret.current = null;
    const input = inputs.current[c.field];
    input?.focus();
    input?.setSelectionRange(c.at, c.at);
  }, [draft]);

  function insert(token: string) {
    const field = last.current ?? "message";
    const input = last.current ? inputs.current[field] : null;
    const value = draft[field];
    const start = input?.selectionStart ?? value.length;
    const end = input?.selectionEnd ?? start;
    caret.current = { field, at: start + token.length };
    setDraft({ ...draft, [field]: value.slice(0, start) + token + value.slice(end) });
  }

  const dirty = !same(draft, saved);
  const isDefault = same(draft, DEFAULT_NOTIFY_TEXTS);
  return (
    <Panel
      level={3}
      title={
        <span className={styles.title}>
          What a notification says <Chip>Mac and iPhone</Chip>
        </span>
      }
      className={[className, styles.panel].filter(Boolean).join(" ")}
    >
      <fieldset className={styles.fieldset} disabled={disabled} data-off={disabled || undefined}>
        <p className={styles.note}>
          One set of texts for every notification, on your Mac and your iPhone. The placeholders are filled in when it's
          sent.
        </p>
        <div className={styles.layout}>
          <div className={styles.editor}>
            <form
              className={styles.form}
              onSubmit={(event) => {
                event.preventDefault();
                if (dirty && !saving) onSave();
              }}
            >
              {FIELDS.map(({ key, label }) => {
                const unknown = unknownPlaceholders(draft[key]);
                return (
                  <div key={key} className={styles.field}>
                    <label className={styles.fieldRow}>
                      <span className={styles.fieldLabel}>{label}</span>
                      <TextField
                        className={styles.input}
                        value={draft[key]}
                        ref={(el) => {
                          inputs.current[key] = el;
                        }}
                        aria-describedby={unknown.length > 0 ? `${id}-${key}-hint` : undefined}
                        onFocus={() => {
                          last.current = key;
                        }}
                        onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                      />
                    </label>
                    {unknown.length > 0 ? (
                      <div id={`${id}-${key}-hint`} className={styles.hints}>
                        {unknown.map((token) => (
                          <p key={token} className={styles.hint}>
                            {token} isn't a placeholder, so it shows as typed.
                          </p>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              <p className={styles.note}>
                An empty title reads "{EMPTY_TITLE}", an empty subtitle leaves it out, and an empty message reads "
                {EMPTY_MESSAGE}"
              </p>
              <div className={styles.actions}>
                <Button compact variant="primary" type="submit" disabled={!dirty || saving}>
                  Save
                </Button>
                <Button compact variant="ghost" disabled={isDefault} onClick={() => setDraft({ ...DEFAULT_NOTIFY_TEXTS })}>
                  Reset to defaults
                </Button>
                {dirty ? (
                  <span className={styles.unsaved}>Not saved yet. The examples show what you typed.</span>
                ) : null}
              </div>
            </form>
            <ul className={styles.placeholders}>
              {NOTIFY_PLACEHOLDERS.map((p) => (
                <li key={p.key} className={styles.placeholder}>
                  <button type="button" className={styles.insert} onClick={() => insert(`{${p.key}}`)}>
                    <Chip mono>{`{${p.key}}`}</Chip>
                  </button>
                  <span className={styles.what}>{p.description}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className={styles.examples}>
            {NOTIFY_EXAMPLES.map((example) => {
              const filled = fillNotification(draft, example.values);
              return (
                <figure key={example.caption} className={styles.example}>
                  <div className={styles.banner}>
                    <div className={styles.bannerTitle}>
                      <span className={styles.bannerTitleText}>{filled.title}</span>
                      <span className={styles.bannerTime}>now</span>
                    </div>
                    {filled.subtitle ? <div className={styles.bannerSubtitle}>{filled.subtitle}</div> : null}
                    <div className={styles.bannerMessage}>{filled.message}</div>
                  </div>
                  <figcaption className={styles.caption}>{example.caption}</figcaption>
                </figure>
              );
            })}
          </div>
        </div>
      </fieldset>
    </Panel>
  );
}
