import { useEffect, useId, useState } from "react";
import { IMAGES_PER_BOX, isScratchImage } from "@hive/shared";
import { useBackend } from "./backendScope";
import { imageFromUrl } from "./images";
import { usePhone } from "./phone";
import { useScratchFiles } from "./ScratchFiles";
import type { ImageTrayState } from "./useImageTray";
import { Button } from "./ui/Button";
import { Sheet } from "./ui/Sheet";
import styles from "./ScratchPicker.module.css";

/** What the popover says when the chat's folder has no pictures. */
export const NO_PICTURES = "No pictures in this chat's folder yet.";

function Choices({ chatId, tray, onDone }: { chatId: string; tray: ImageTrayState; onDone: () => void }) {
  const { api } = useBackend();
  const { data, error } = useScratchFiles(chatId);
  const [ticked, setTicked] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const room = Math.max(0, IMAGES_PER_BOX - tray.count);
  const pictures = (data?.files ?? []).filter((file) => isScratchImage(file.path));

  function toggle(path: string) {
    setTicked((now) => (now.includes(path) ? now.filter((one) => one !== path) : [...now, path]));
  }

  async function add() {
    setAdding(true);
    setFailure(null);
    try {
      const files = await Promise.all(ticked.map((path) => imageFromUrl(api.scratchHref(chatId, path))));
      tray.add(files);
      onDone();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Could not add the pictures.");
      setAdding(false);
    }
  }

  if (error && !data) {
    return (
      <p className={styles.error} role="alert">
        {error}
      </p>
    );
  }
  if (!data) return <p className={styles.empty}>Loading…</p>;
  return (
    <div className={styles.choices}>
      {pictures.length === 0 ? (
        <p className={styles.empty}>{NO_PICTURES}</p>
      ) : (
        <ul className={styles.list}>
          {pictures.map((file) => (
            <li key={file.path}>
              <label className={styles.choice}>
                <input type="checkbox" checked={ticked.includes(file.path)} onChange={() => toggle(file.path)} />
                <img className={styles.thumb} src={api.scratchHref(chatId, file.path)} alt="" loading="lazy" />
                <span className={styles.path}>{file.path}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {ticked.length > room ? <p className={styles.empty}>Ten images at most: {room === 0 ? "the box is full" : `room for ${room} more`}.</p> : null}
      {failure ? (
        <p className={styles.error} role="alert">
          {failure}
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button variant="primary" compact disabled={ticked.length === 0 || adding} onClick={() => void add()}>
          {adding ? "Adding…" : "Add"}
        </Button>
        <Button compact disabled={adding} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/**
 * "Chat's files", beside a box's photo and paste affordances (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md,
 * Into an idea): a popover, a sheet on the phone, listing the chat folder's pictures with a checkbox each. Add puts the
 * ticked ones in the box's tray, which uploads them as it does a pasted picture.
 */
export function ChatFilesPicker({ chatId, tray, disabled = false }: { chatId: string; tray: ImageTrayState; disabled?: boolean }) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const titleId = useId();

  // Esc closes the popover before anything else: its root carries data-takes-escape, so nothing else takes the key.
  useEffect(() => {
    if (!open || phone) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, phone]);

  const close = () => setOpen(false);
  return (
    <div className={styles.wrap}>
      <Button compact disabled={disabled} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((now) => !now)}>
        Chat's files
      </Button>
      {phone ? (
        <Sheet open={open} onClose={close} title="Chat's files">
          <Choices chatId={chatId} tray={tray} onDone={close} />
        </Sheet>
      ) : open ? (
        <div className={styles.popover} role="dialog" aria-labelledby={titleId} data-takes-escape>
          <h3 id={titleId} className={styles.title}>
            Chat's files
          </h3>
          <Choices chatId={chatId} tray={tray} onDone={close} />
        </div>
      ) : null}
    </div>
  );
}
