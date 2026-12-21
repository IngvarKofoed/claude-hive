import { useCallback, useEffect, useRef, useState } from "react";
import { isScratchImage, type ScratchFile, type ScratchFilesResponse } from "@hive/shared";
import { onStreamOpen, subscribe } from "../api/events";
import { useBackend } from "./backendScope";
import { ImageViewer } from "./ui/ImageViewer";
import { Panel } from "./ui/Panel";
import styles from "./ScratchFiles.module.css";

/** A size as people read it: "812 B", "1.2 KB", "3.4 MB". */
export function fileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const kb = bytes / 1000;
  if (kb < 1000) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1000;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** The cut-off line under a long list: "and 3 more", or "and 4,500+ more" when the walk stopped early. */
export function moreLine(more: number, stopped: boolean): string {
  return `and ${more.toLocaleString("en-US")}${stopped ? "+" : ""} more`;
}

/**
 * A chat's scratch folder listing (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Keeping Files
 * current): fetched on mount, and again on each `projectChat.files` event for the chat and when the stream reconnects.
 */
export function useScratchFiles(chatId: string): { data: ScratchFilesResponse | null; error: string | null } {
  const { api, backend } = useBackend();
  const [data, setData] = useState<ScratchFilesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const next = await api.chatFiles(chatId);
      if (mine !== latest.current) return;
      setData(next);
      setError(null);
    } catch (err) {
      if (mine !== latest.current) return;
      setError(err instanceof Error ? err.message : "Could not load the files.");
    }
  }, [api, chatId]);

  useEffect(() => {
    setData(null);
    setError(null);
    const unsubscribe = subscribe((event) => {
      if (event.type === "projectChat.files" && event.chatId === chatId) void load();
    }, backend);
    const unsubscribeOpen = onStreamOpen(() => void load(), backend);
    void load();
    return () => {
      unsubscribe();
      unsubscribeOpen();
      latest.current++;
    };
  }, [chatId, load, backend]);

  return { data, error };
}

/** The body of the Files panel: the pictures as a grid, the other files as a list with sizes, and the cut-off line. */
export function ScratchFilesBody({ chatId }: { chatId: string }) {
  const { api } = useBackend();
  const { data, error } = useScratchFiles(chatId);
  const [open, setOpen] = useState<number | null>(null);
  if (error && !data) {
    return (
      <p className={styles.error} role="alert">
        {error}
      </p>
    );
  }
  if (!data) return <p className={styles.empty}>Loading…</p>;
  if (data.files.length === 0) return <p className={styles.empty}>No files yet.</p>;
  const pictures: ScratchFile[] = data.files.filter((file) => isScratchImage(file.path));
  const others = data.files.filter((file) => !isScratchImage(file.path));
  return (
    <div className={styles.body}>
      {pictures.length > 0 ? (
        <ul className={styles.grid} aria-label="Pictures">
          {pictures.map((file, i) => (
            <li key={file.path}>
              <button type="button" className={styles.thumb} aria-label={`Open ${file.path}`} title={file.path} onClick={() => setOpen(i)}>
                <img className={styles.thumbImage} src={api.scratchHref(chatId, file.path)} alt="" loading="lazy" />
              </button>
              <span className={styles.caption} title={file.path}>
                <span className={styles.captionPath}>{file.path}</span>
                <span className={styles.size}>{fileSize(file.bytes)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {others.length > 0 ? (
        <ul className={styles.list} aria-label="Other files">
          {others.map((file) => (
            <li key={file.path} className={styles.row}>
              <a className={styles.path} href={api.scratchHref(chatId, file.path)} target="_blank" rel="noopener" title={file.path}>
                {file.path}
              </a>
              <span className={styles.size}>{fileSize(file.bytes)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {data.more > 0 ? <p className={styles.more}>{moreLine(data.more, data.stopped)}</p> : null}
      <ImageViewer
        open={open !== null}
        ids={pictures.map((file) => file.path)}
        index={open ?? 0}
        onIndex={setOpen}
        onClose={() => setOpen(null)}
        src={(path) => api.scratchHref(chatId, path)}
      />
    </div>
  );
}

/** The Files panel under the chat list: "Files", and what the chat's scratch folder holds. */
export function ScratchFiles({ chatId }: { chatId: string }) {
  return (
    <Panel title="Files" className={styles.panel}>
      <ScratchFilesBody chatId={chatId} />
    </Panel>
  );
}
