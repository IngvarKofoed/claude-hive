import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { FolderCompletion } from "@hive/shared";
import { api } from "../api/client";
import { usePhone, VISIBLE_SCREEN_SETTLE_MS } from "./phone";
import { TextField } from "./ui/TextField";
import styles from "./ProjectPathInput.module.css";

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** The field can't change, and its folder list stays shut. */
  disabled?: boolean;
}

/**
 * The Add project path field, as an ARIA combobox: it lists the folders that match what's typed, and Tab, Enter or a
 * click completes one (docs/specs/2026-11-28-folder-autocomplete-and-git-init-when-ad.md). On the phone, while the
 * list is open, the list and the field are kept in view above the keyboard together
 * (docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md, The focused field).
 */
export function ProjectPathInput({ id, value, onChange, placeholder, disabled = false }: Props) {
  const [folders, setFolders] = useState<FolderCompletion[]>([]);
  const [more, setMore] = useState(0);
  const [highlight, setHighlight] = useState(-1);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const latest = useRef(0);
  const fieldRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const phone = usePhone();

  useEffect(() => {
    const ticket = ++latest.current;
    setHighlight(-1);
    setDismissed(false);
    if (!value) {
      setFolders([]);
      setMore(0);
      return;
    }
    api
      .folders(value)
      .then((answer) => {
        if (ticket !== latest.current) return;
        setFolders(answer.folders);
        setMore(answer.more);
      })
      .catch(() => {
        if (ticket !== latest.current) return;
        setFolders([]);
        setMore(0);
      });
  }, [value]);

  const open = focused && value !== "" && folders.length > 0 && !dismissed && !disabled;

  // On the phone the list opens under the field, outside the sheet's form, so the sheet's own scroll of the focused
  // field could leave it behind the keyboard: the list is scrolled into view, then the field, so the field wins when
  // both don't fit. When the list opens, when its folders change, and a frame after the visible screen settles from a
  // resize, so after the sheet's own scroll (components/ui/Sheet.tsx), whose listener was added first.
  useEffect(() => {
    if (!phone || !open) return;
    const reveal = () => {
      listRef.current?.scrollIntoView({ block: "nearest" });
      fieldRef.current?.scrollIntoView({ block: "nearest" });
    };
    reveal();
    const viewport = window.visualViewport;
    if (!viewport) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame: number | undefined;
    const resized = () => {
      clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      timer = setTimeout(() => {
        frame = requestAnimationFrame(() => {
          frame = undefined;
          reveal();
        });
      }, VISIBLE_SCREEN_SETTLE_MS);
    };
    viewport.addEventListener("resize", resized);
    return () => {
      viewport.removeEventListener("resize", resized);
      clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [phone, open, folders]);

  function complete(folder: FolderCompletion) {
    setHighlight(-1);
    onChange(folder.value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!open) return;
    const count = folders.length;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((h) => (h + 1) % count);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((h) => (h <= 0 ? count - 1 : h - 1));
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setDismissed(true);
      setHighlight(-1);
    } else if (event.key === "Enter" || event.key === "Tab") {
      const folder = folders[highlight];
      if (folder) {
        event.preventDefault();
        complete(folder);
      } else if (event.key === "Tab" && count === 1 && folders[0]) {
        event.preventDefault();
        complete(folders[0]);
      }
    }
  }

  return (
    <div className={styles.box} data-takes-escape={open || undefined}>
      <TextField
        ref={fieldRef}
        id={id}
        className={styles.input}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && highlight >= 0 ? `${id}-opt-${highlight}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
      />
      {open ? (
        <ul ref={listRef} className={styles.list} role="listbox" id={`${id}-list`}>
          {folders.map((folder, i) => (
            <li
              key={folder.value}
              className={styles.option}
              role="option"
              id={`${id}-opt-${i}`}
              aria-selected={i === highlight}
              onMouseDown={(event) => {
                event.preventDefault();
                complete(folder);
              }}
            >
              {folder.name}
            </li>
          ))}
          {more > 0 ? (
            <li className={styles.more} role="presentation">
              and {more} more — keep typing
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
