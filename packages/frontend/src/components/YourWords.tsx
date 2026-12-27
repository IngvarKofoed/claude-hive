import { useState, type ReactNode } from "react";
import { LANES, splitImages } from "@hive/shared";
import { useBackend } from "./backendScope";
import { FileIcon, formatBytes } from "./ImageTray";
import { ImageViewer } from "./ui/ImageViewer";
import styles from "./YourWords.module.css";

export interface YourWordsCaption {
  who: string;
  /** A lane's id or name. */
  lane?: string;
  /** An ISO time, shown as HH:MM local. */
  at?: string;
}

/** "You · Refine · 10:41": the parts that are known. */
export function captionText({ who, lane, at }: YourWordsCaption): string {
  const parts = [who];
  if (lane) parts.push(LANES.find((l) => l.id === lane)?.name ?? lane);
  if (at) {
    const time = new Date(at);
    if (!Number.isNaN(time.getTime())) {
      parts.push(
        time.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }),
      );
    }
  }
  return parts.join(" · ");
}

/** Extensions a browser shows in its own tab: these open, every other file downloads. */
const OPENS_IN_TAB = new Set([
  "pdf",
  "txt",
  "log",
  "md",
  "csv",
  "tsv",
  "json",
  "yaml",
  "yml",
  "xml",
  "html",
  "htm",
  "css",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "c",
  "h",
  "cpp",
  "sh",
  "sql",
  "toml",
  "ini",
]);

/** True when the file's name ends in an extension the page opens instead of downloading. */
function opensInTab(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot >= 0 && OPENS_IN_TAB.has(name.slice(dot + 1).toLowerCase());
}

/**
 * Your words with the images pasted into them (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, Showing
 * them): a row of thumbnails above the words, each opening the viewer. The words are drawn by `children`, as the place
 * draws them today, and not at all when there are none. Without images it's just `children(words)`.
 */
export function YourWords({
  text,
  caption,
  children,
}: {
  text: string;
  caption?: YourWordsCaption;
  children: (words: string) => ReactNode;
}) {
  const { api } = useBackend();
  const { words, ids, files } = splitImages(text);
  const [open, setOpen] = useState<number | null>(null);
  if (ids.length === 0 && files.length === 0) return <>{children(words)}</>;
  return (
    <div className={styles.wrap}>
      {ids.length > 0 ? (
        <div className={styles.row}>
          {ids.map((id, i) => (
            <button
              key={`${id}-${i}`}
              type="button"
              className={styles.thumb}
              aria-label={`Open image ${i + 1} of ${ids.length}`}
              onClick={() => setOpen(i)}
            >
              <img
                className={styles.img}
                src={api.imageUrl(id)}
                alt=""
                loading="lazy"
              />
            </button>
          ))}
        </div>
      ) : null}
      {files.length > 0 ? (
        <div className={styles.row}>
          {files.map((file, i) => (
            <a
              key={`${file.id}-${i}`}
              className={styles.chip}
              href={api.fileUrl(file.id)}
              target="_blank"
              rel="noopener"
              download={opensInTab(file.name) ? undefined : file.name}
            >
              <FileIcon />
              <span className={styles.name} title={file.name}>
                {file.name}
              </span>
              <span className={styles.size}>{formatBytes(file.bytes)}</span>
            </a>
          ))}
        </div>
      ) : null}
      {words ? children(words) : null}
      {ids.length > 0 ? (
        <ImageViewer
          open={open !== null}
          ids={ids}
          index={open ?? 0}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
          caption={caption ? captionText(caption) : undefined}
        />
      ) : null}
    </div>
  );
}
