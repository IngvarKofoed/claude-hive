// Pasted images and attached files: one file per image in `<dataDir>/images/<id>`, one folder per attached file in
// `<dataDir>/files/<id>/<name>`, and a row in the `images` table that says who owns it
// (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, Storing; docs/specs/2026-12-27-attach-files-that-aren-t-images.md).
// An upload is pending until a send claims it for its card or chat; a chat's copy on a card clones the files, so every
// image and file has exactly one owner and goes when that owner is deleted.
import { randomUUID } from "node:crypto";
import {
  constants, copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { FILE_MARKER, FILE_MAX_BYTES, fileMarker, IMAGE_MAX_BYTES, imageMarker, isImageId, MARKER } from "@hive/shared";
import type { HiveDb, ImageOwner } from "../db";
import { HttpError } from "../hive";

export type { ImageOwner } from "../db";

/** How long an upload may wait for a send before the sweep deletes it. */
export const PENDING_MS = 24 * 60 * 60_000;
/** How often the sweep runs after its first run at startup. */
const SWEEP_EVERY_MS = 60 * 60_000;

export const GONE = "An image in it is gone. Paste it again.";
export const NOT_AN_IMAGE = "Only PNG, JPEG, GIF and WebP images go in.";

export type ImageMediaType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

/** The image's type from its first bytes, never from what the page says it is; null for anything else. */
export function sniffImage(bytes: Uint8Array): ImageMediaType | null {
  const at = (i: number, ...want: number[]) => want.every((b, j) => bytes[i + j] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif"; // GIF8
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp"; // RIFF....WEBP
  return null;
}

/** The biggest PDF a session may get as content; a bigger one goes as its path. */
export const PDF_INLINE_MAX = 4 * 1024 * 1024;
/** The most pages a PDF may have and still go as content. */
export const PDF_PAGES_MAX = 100;
/** A stored file name's longest, in UTF-8 bytes: ext4 and APFS take 255. */
export const FILE_NAME_MAX_BYTES = 200;

export type FileMediaType = "application/pdf" | "text/plain" | "application/octet-stream";

/** An attached file as the runner and the route read it. */
export interface StoredFile {
  name: string;
  mediaType: FileMediaType;
  bytes: number;
  /** Where it is on disk: `<dataDir>/files/<id>/<name>`. */
  path: string;
  /** The PDF check passed: it may go to a session as content. False for anything but a PDF. */
  inline: boolean;
}

/** A file's type from its bytes, never from its name or what the page says it is. */
export function sniffFile(bytes: Uint8Array): FileMediaType {
  if (bytes.length >= 5 && Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-") return "application/pdf";
  if (bytes.subarray(0, 64 * 1024).includes(0)) return "application/octet-stream";
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return "text/plain";
  } catch {
    return "application/octet-stream";
  }
}

/**
 * Whether a PDF may go to a session as content: at most `PDF_INLINE_MAX`, ends in a `%%EOF` trailer, has no
 * `/Encrypt` entry, and has 1 to 100 pages, counted from its `/Type /Page` objects or, when those sit in compressed
 * object streams, the largest `/Count`. A scan of the bytes, with no PDF library: it only has to catch the common
 * refusals, and one it can't count goes as a path.
 */
export function pdfInlineCheck(bytes: Buffer): boolean {
  if (bytes.length > PDF_INLINE_MAX) return false;
  const text = bytes.toString("latin1");
  if (!text.slice(-2048).includes("%%EOF")) return false;
  if (/\/Encrypt\b/.test(text)) return false;
  let pages = (text.match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length;
  if (pages === 0) {
    for (const m of text.matchAll(/\/Count\s+(\d+)/g)) pages = Math.max(pages, Number(m[1]));
  }
  return pages >= 1 && pages <= PDF_PAGES_MAX;
}

/**
 * A safe name to store a file under: its last path segment, with no control characters and no leading dots, at most
 * 200 UTF-8 bytes cut on a character boundary with its extension kept, and "file" when nothing is left.
 */
export function safeFileName(name: string): string {
  let base = (name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().replace(/^\.+/, "").trim();
  if (!base) return "file";
  const size = (s: string) => Buffer.byteLength(s, "utf8");
  if (size(base) <= FILE_NAME_MAX_BYTES) return base;
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 && size(base.slice(dot)) <= 20 ? base.slice(dot) : "";
  const stem = [...base.slice(0, base.length - ext.length)];
  while (stem.length > 0 && size(stem.join("") + ext) > FILE_NAME_MAX_BYTES) stem.pop();
  base = stem.join("").trim() + ext;
  return base.replace(/^\.+/, "") || "file";
}

export interface ImageStoreOptions {
  db: HiveDb;
  /** The folder the images live in: `<dataDir>/images`. Made on the first write. */
  dir: string;
  /** The folder attached files live in, one folder per file: `<dataDir>/files`. Next to `dir` unless given. */
  filesDir?: string;
  log?: (message: string) => void;
  /** Now, in ms: Date.now unless a test says otherwise. */
  now?: () => number;
}

export class ImageStore {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly options: ImageStoreOptions) {
    // Handed to the session runner on its own, so it keeps its `this`.
    this.read = this.read.bind(this);
    this.readFile = this.readFile.bind(this);
  }

  private get filesDir(): string {
    return this.options.filesDir ?? join(dirname(this.options.dir), "files");
  }

  private filePath(id: string, name: string): string {
    return join(this.filesDir, id, name);
  }

  private get db() {
    return this.options.db;
  }

  private path(id: string): string {
    return join(this.options.dir, id);
  }

  private log(message: string) {
    (this.options.log ?? console.error)(message);
  }

  /** Stores an upload as a pending image. 413 over the size limit, 415 for anything but the four types. */
  add(bytes: Buffer): { id: string; mediaType: ImageMediaType } {
    if (bytes.length > IMAGE_MAX_BYTES) {
      throw new HttpError(413, "The image is over 3.75 MiB. Paste a smaller one.");
    }
    const mediaType = sniffImage(bytes);
    if (!mediaType) throw new HttpError(415, NOT_AN_IMAGE);
    const id = randomUUID();
    mkdirSync(this.options.dir, { recursive: true });
    writeFileSync(this.path(id), bytes);
    this.db.insertImage(id, mediaType, bytes.length);
    return { id, mediaType };
  }

  /**
   * Stores an upload as a pending file under its sanitized name, its type sniffed and a PDF checked once
   * (docs/specs/2026-12-27-attach-files-that-aren-t-images.md, Storing). 413 over 30 MiB.
   */
  addFile(name: string, bytes: Buffer): { id: string; bytes: number; name: string } {
    const stored = safeFileName(name);
    if (bytes.length > FILE_MAX_BYTES) throw new HttpError(413, `${stored} is over 30 MB. Attach a smaller one.`);
    const mediaType = sniffFile(bytes);
    const inline = mediaType === "application/pdf" ? pdfInlineCheck(bytes) : null;
    const id = randomUUID();
    mkdirSync(join(this.filesDir, id), { recursive: true });
    writeFileSync(this.filePath(id, stored), bytes);
    this.db.insertImage(id, mediaType, bytes.length, { name: stored, inline });
    return { id, bytes: bytes.length, name: stored };
  }

  /**
   * Claims every image a text's markers name for `owner`, inside the caller's transaction, so the text and its images
   * are stored together or not at all. Each must be pending, or already this owner's (an Edit, or words put back in
   * the box); anything else is refused with 400, and nothing is claimed.
   */
  claim(text: string, owner: ImageOwner): void {
    if (typeof text !== "string") return;
    const ids = markerIds(text);
    if (ids.length === 0) return;
    this.db.transaction(() => {
      const pending: string[] = [];
      for (const id of ids) {
        const row = this.db.getImage(id);
        if (!row) throw new HttpError(400, GONE);
        if (row.owner === null) pending.push(id);
        else if (row.owner.kind !== owner.kind || row.owner.id !== owner.id) throw new HttpError(400, GONE);
      }
      for (const id of pending) this.db.setImageOwner(id, owner);
    });
  }

  /**
   * A copy of the text whose images belong to `owner`: each marker's file cloned (copy-on-write where the disk can)
   * under a new id, and the marker rewritten. A marker whose image is gone stays as it is.
   */
  cloneInto(text: string, owner: ImageOwner): string {
    const clones = new Map<string, string>();
    const files = text.replace(FILE_MARKER, (marker, id: string) => {
      const row = this.db.getImage(id);
      if (!row || row.name === null) return marker;
      const done = clones.get(id);
      if (done) return fileMarker({ id: done, bytes: row.bytes, name: row.name });
      const copy = randomUUID();
      try {
        mkdirSync(join(this.filesDir, copy), { recursive: true });
        copyFileSync(this.filePath(id, row.name), this.filePath(copy, row.name), constants.COPYFILE_FICLONE);
      } catch (error) {
        this.log(`Copying file ${id} failed: ${String(error)}`);
        rmSync(join(this.filesDir, copy), { recursive: true, force: true });
        return marker;
      }
      this.db.insertOwnedImage(copy, owner, row.mediaType, row.bytes, { name: row.name, inline: row.inline });
      clones.set(id, copy);
      return fileMarker({ id: copy, bytes: row.bytes, name: row.name });
    });
    return files.replace(MARKER, (marker, id: string) => {
      const done = clones.get(id);
      if (done) return imageMarker(done);
      const row = this.db.getImage(id);
      if (!row || row.name !== null) return marker;
      const copy = randomUUID();
      try {
        mkdirSync(this.options.dir, { recursive: true });
        copyFileSync(this.path(id), this.path(copy), constants.COPYFILE_FICLONE);
      } catch (error) {
        this.log(`Copying image ${id} failed: ${String(error)}`);
        return marker;
      }
      this.db.insertOwnedImage(copy, owner, row.mediaType, row.bytes);
      clones.set(id, copy);
      return imageMarker(copy);
    });
  }

  /** The image's type and bytes, or null when there's no such image (a file isn't one) or its file is gone. */
  read(id: string): { mediaType: string; bytes: Buffer } | null {
    if (!isImageId(id)) return null;
    const row = this.db.getImage(id);
    if (!row || row.name !== null) return null;
    try {
      return { mediaType: row.mediaType, bytes: readFileSync(this.path(id)) };
    } catch {
      return null;
    }
  }

  /** An attached file's name, type, size and path, or null when there's no such file or it's gone from disk. */
  readFile(id: string): StoredFile | null {
    if (!isImageId(id)) return null;
    const row = this.db.getImage(id);
    if (!row || row.name === null) return null;
    const path = this.filePath(id, row.name);
    try {
      if (!statSync(path).isFile()) return null;
    } catch {
      return null;
    }
    return { name: row.name, mediaType: row.mediaType as FileMediaType, bytes: row.bytes, path, inline: row.inline === true };
  }

  /**
   * Takes back images that nothing claimed, rows and files: a chat tool's call that was refused after its images were
   * added (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Into an idea). A claimed one is left alone.
   */
  discard(ids: readonly string[]): void {
    this.unlink(ids.filter((id) => this.db.deletePendingImage(id)));
  }

  /**
   * Unlinks the files of images and attached files whose rows are gone: `images/<id>` or `files/<id>/`, whichever is
   * there. A failure is logged: the startup sweep takes what's left.
   */
  unlink(ids: readonly string[] | undefined): void {
    for (const id of ids ?? []) {
      if (!isImageId(id)) continue;
      try {
        unlinkSync(this.path(id));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.log(`Deleting image ${id} failed: ${String(error)}`);
      }
      try {
        rmSync(join(this.filesDir, id), { recursive: true, force: true });
      } catch (error) {
        this.log(`Deleting file ${id} failed: ${String(error)}`);
      }
    }
  }

  /**
   * Deletes the pending images older than 24 hours with their files. With `orphans`, as at startup, it also deletes
   * the files that have no row, such as one a failed unlink left behind.
   */
  sweep(orphans = false): void {
    const now = this.options.now?.() ?? Date.now();
    this.unlink(this.db.deletePendingImages(new Date(now - PENDING_MS).toISOString()));
    if (!orphans) return;
    const known = this.db.imageIds();
    for (const dir of [this.options.dir, this.filesDir]) {
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        continue;
      }
      this.unlink(names.filter((name) => isImageId(name) && !known.has(name)));
    }
  }

  /** The sweep at startup, then hourly until `close()`. */
  start(): void {
    this.sweep(true);
    this.timer = setInterval(() => this.sweep(), SWEEP_EVERY_MS);
    this.timer.unref?.();
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

/** Every image and file marker's id in a text, in order, each once. */
function markerIds(text: string): string[] {
  return [...new Set([...text.matchAll(MARKER), ...text.matchAll(FILE_MARKER)].map((m) => m[1]!))];
}
