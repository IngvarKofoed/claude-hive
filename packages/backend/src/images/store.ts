// Pasted images and attached files: one file per image in `<dataDir>/images/<id>.<ext>`, with its unshrunk original
// beside it as `<id>.original.<ext>` when the page shrank it, one folder per attached file in
// `<dataDir>/files/<id>/<name>`, and a row in the `images` table that says who owns it
// (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, Storing; docs/specs/2026-12-27-attach-files-that-aren-t-images.md;
// docs/specs/2026-12-30-pasted-images-reach-sessions-as-files-th.md, Storing). An image from before extensions sits
// under its legacy name, `<id>`, until the startup sweep renames it.
// An upload is pending until a send claims it for its card or chat; a chat's copy on a card clones the files, so every
// image and file has exactly one owner and goes when that owner is deleted.
import { randomUUID } from "node:crypto";
import {
  constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync,
  writeFileSync,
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

export const ORIGINAL_NOT_AN_IMAGE = "The original isn't a PNG, JPEG, GIF or WebP image.";

export type ImageMediaType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

/** Each image type's extension on disk. */
const EXTENSIONS: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp",
};
const ALL_EXTENSIONS = Object.values(EXTENSIONS);

function extension(mediaType: string): string {
  return EXTENSIONS[mediaType] ?? "bin";
}

/** The image id a name in the images folder belongs to: `<id>`, `<id>.<ext>` or `<id>.original.<ext>`; else null. */
function imageIdOf(name: string): string | null {
  const m = /^([^.]+)(?:\.original)?(?:\.([a-z]+))?$/.exec(name);
  if (!m || !isImageId(m[1]!)) return null;
  if (m[2] !== undefined && !ALL_EXTENSIONS.includes(m[2]) && m[2] !== "bin") return null;
  if (name.includes(".original") && m[2] === undefined) return null;
  return m[1]!;
}

/** What a session's path line needs to know about an image (`toUserContent`'s `imagePath`). */
export interface ImagePath {
  /** The file the line names: the original when there's one, else the picture. */
  path: string;
  mediaType: string;
  bytes: number;
  /** The path is the unshrunk original; the session sees the shrunk picture. */
  original: boolean;
  /** The picture is a shrunk copy, and no original was kept. */
  shrunk: boolean;
}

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
    this.readPath = this.readPath.bind(this);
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

  /** The picture's file: `images/<id>.<ext>`. */
  private path(id: string, mediaType: string): string {
    return join(this.options.dir, `${id}.${extension(mediaType)}`);
  }

  /** The unshrunk original's file: `images/<id>.original.<ext>`. */
  private originalPath(id: string, mediaType: string): string {
    return join(this.options.dir, `${id}.original.${extension(mediaType)}`);
  }

  /** Where an image from before extensions lies until the startup sweep renames it. */
  private legacyPath(id: string): string {
    return join(this.options.dir, id);
  }

  /** Unlinks one file, quietly when it isn't there; false when the unlink failed otherwise. */
  private unlinkQuietly(path: string, what: string): boolean {
    try {
      unlinkSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
      this.log(`Deleting ${what} failed: ${String(error)}`);
      return false;
    }
    return true;
  }

  private log(message: string) {
    (this.options.log ?? console.error)(message);
  }

  /**
   * Stores an upload as a pending image. 413 over the size limit, 415 for anything but the four types. With
   * `original`, the unshrunk image the page shrank it from, checked the same way up to 30 MB and stored beside it, so
   * both go in or neither does. `shrunk` says the page shrank it and kept no original; ignored with an original.
   */
  add(bytes: Buffer, opts: { original?: Buffer; shrunk?: boolean } = {}): { id: string; mediaType: ImageMediaType } {
    if (bytes.length > IMAGE_MAX_BYTES) {
      throw new HttpError(413, "The image is over 3.75 MiB. Paste a smaller one.");
    }
    const mediaType = sniffImage(bytes);
    if (!mediaType) throw new HttpError(415, NOT_AN_IMAGE);
    const { original } = opts;
    let originalType: ImageMediaType | null = null;
    if (original) {
      originalType = sniffImage(original);
      if (!originalType) throw new HttpError(415, ORIGINAL_NOT_AN_IMAGE);
      if (original.length > FILE_MAX_BYTES) throw new HttpError(413, "The original is over 30 MB.");
    }
    const id = randomUUID();
    const picture = this.path(id, mediaType);
    const originalFile = originalType ? this.originalPath(id, originalType) : null;
    try {
      mkdirSync(this.options.dir, { recursive: true });
      writeFileSync(picture, bytes);
      if (original && originalFile) writeFileSync(originalFile, original);
      this.db.insertImage(
        id, mediaType, bytes.length, undefined,
        original && originalType
          ? { original: { mediaType: originalType, bytes: original.length } }
          : { shrunk: opts.shrunk === true },
      );
    } catch (error) {
      this.unlinkQuietly(picture, `image ${id}`);
      if (originalFile) this.unlinkQuietly(originalFile, `image ${id}'s original`);
      throw error;
    }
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
      const from = existsSync(this.path(id, row.mediaType)) ? this.path(id, row.mediaType) : this.legacyPath(id);
      try {
        mkdirSync(this.options.dir, { recursive: true });
        copyFileSync(from, this.path(copy, row.mediaType), constants.COPYFILE_FICLONE);
      } catch (error) {
        this.log(`Copying image ${id} failed: ${String(error)}`);
        return marker;
      }
      let extra: { original?: { mediaType: string; bytes: number }; shrunk?: boolean } = { shrunk: row.shrunk };
      if (row.original) {
        try {
          copyFileSync(
            this.originalPath(id, row.original.mediaType), this.originalPath(copy, row.original.mediaType),
            constants.COPYFILE_FICLONE,
          );
          extra = { original: row.original };
        } catch (error) {
          // The clone keeps its picture, and says it's a shrunk copy with no original.
          this.log(`Copying image ${id}'s original failed: ${String(error)}`);
          extra = { shrunk: true };
        }
      }
      this.db.insertOwnedImage(copy, owner, row.mediaType, row.bytes, undefined, extra);
      clones.set(id, copy);
      return imageMarker(copy);
    });
  }

  /** The image's type and bytes, or null when there's no such image (a file isn't one) or its file is gone. */
  read(id: string): { mediaType: string; bytes: Buffer } | null {
    if (!isImageId(id)) return null;
    const row = this.db.getImage(id);
    if (!row || row.name !== null) return null;
    for (const path of [this.path(id, row.mediaType), this.legacyPath(id)]) {
      try {
        return { mediaType: row.mediaType, bytes: readFileSync(path) };
      } catch {
        // Try the legacy name, for an image whose rename failed.
      }
    }
    return null;
  }

  /**
   * The file a session's path line names: the original when its file is there, else the picture, with `shrunk` set
   * when the picture is all there is of a shrunk image. Null when there's no such image (a file isn't one), its picture
   * is gone, or it's still under its legacy name, which has no extension to name.
   */
  readPath(id: string): ImagePath | null {
    if (!isImageId(id)) return null;
    const row = this.db.getImage(id);
    if (!row || row.name !== null) return null;
    const picture = this.path(id, row.mediaType);
    if (!isFile(picture)) return null;
    if (row.original) {
      const original = this.originalPath(id, row.original.mediaType);
      if (isFile(original)) {
        return { path: original, mediaType: row.original.mediaType, bytes: row.original.bytes, original: true, shrunk: false };
      }
      return { path: picture, mediaType: row.mediaType, bytes: row.bytes, original: false, shrunk: true };
    }
    return { path: picture, mediaType: row.mediaType, bytes: row.bytes, original: false, shrunk: row.shrunk };
  }

  /**
   * Deletes the originals of every image the owner has, and marks those images shrunk: Ship's cleanup, once the card's
   * assets are on main. A failed unlink is logged; the startup sweep takes the file, since no row names it any more.
   */
  dropOriginals(owner: ImageOwner): void {
    for (const { id, originalType } of this.db.dropImageOriginals(owner)) {
      this.unlinkQuietly(this.originalPath(id, originalType), `image ${id}'s original`);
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
   * Unlinks the files of images and attached files whose rows are gone: the image's legacy name, its picture and its
   * original under any of the four extensions, or `files/<id>/`, whichever is there. A failure is logged: the startup
   * sweep takes what's left.
   */
  unlink(ids: readonly string[] | undefined): void {
    for (const id of ids ?? []) {
      if (!isImageId(id)) continue;
      const names = [id, ...ALL_EXTENSIONS.flatMap((ext) => [`${id}.${ext}`, `${id}.original.${ext}`])];
      for (const name of names) this.unlinkQuietly(join(this.options.dir, name), `image ${id}`);
      try {
        rmSync(join(this.filesDir, id), { recursive: true, force: true });
      } catch (error) {
        this.log(`Deleting file ${id} failed: ${String(error)}`);
      }
    }
  }

  /**
   * Deletes the pending images older than 24 hours with their files. With `orphans`, as at startup, it first renames
   * each image still under its legacy name to `<id>.<ext>`, then deletes the files that no row names, such as one a
   * failed unlink left behind, or an original Ship dropped whose unlink failed.
   */
  sweep(orphans = false): void {
    const now = this.options.now?.() ?? Date.now();
    this.unlink(this.db.deletePendingImages(new Date(now - PENDING_MS).toISOString()));
    if (!orphans) return;
    this.renameLegacy();
    const known = this.db.imageIds();
    let names: string[] = [];
    try {
      names = readdirSync(this.options.dir);
    } catch {
      // No images folder yet.
    }
    for (const name of names) {
      const id = imageIdOf(name);
      if (!id) continue;
      if (!known.has(id)) {
        this.unlink([id]);
        continue;
      }
      const row = this.db.getImage(id);
      if (!row) continue;
      const named = new Set([id, `${id}.${extension(row.mediaType)}`]);
      if (row.original) named.add(`${id}.original.${extension(row.original.mediaType)}`);
      if (row.name !== null || !named.has(name)) this.unlinkQuietly(join(this.options.dir, name), `image file ${name}`);
    }
    let folders: string[] = [];
    try {
      folders = readdirSync(this.filesDir);
    } catch {
      // No files folder yet.
    }
    this.unlink(folders.filter((name) => isImageId(name) && !known.has(name)));
  }

  /** Renames each image still at `images/<id>` to `images/<id>.<ext>`, once; a failure is logged and tried next start. */
  private renameLegacy(): void {
    let names: string[];
    try {
      names = readdirSync(this.options.dir);
    } catch {
      return;
    }
    for (const id of names) {
      if (!isImageId(id)) continue;
      const row = this.db.getImage(id);
      if (!row || row.name !== null) continue; // a row-less one is the orphan pass's
      try {
        renameSync(this.legacyPath(id), this.path(id, row.mediaType));
      } catch (error) {
        this.log(`Renaming image ${id} failed: ${String(error)}`);
      }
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

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Every image and file marker's id in a text, in order, each once. */
function markerIds(text: string): string[] {
  return [...new Set([...text.matchAll(MARKER), ...text.matchAll(FILE_MARKER)].map((m) => m[1]!))];
}
