// Pasted images: one file per image in `<dataDir>/images/<id>`, and a row in the `images` table that says who owns it
// (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, Storing). An upload is pending until a send claims it
// for its card or chat; a chat's copy on a card clones the files, so every image has exactly one owner and goes when
// that owner is deleted.
import { randomUUID } from "node:crypto";
import { constants, copyFileSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { IMAGE_MAX_BYTES, imageMarker, isImageId, MARKER } from "@hive/shared";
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

export interface ImageStoreOptions {
  db: HiveDb;
  /** The folder the files live in: `<dataDir>/images`. Made on the first write. */
  dir: string;
  log?: (message: string) => void;
  /** Now, in ms: Date.now unless a test says otherwise. */
  now?: () => number;
}

export class ImageStore {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly options: ImageStoreOptions) {
    // Handed to the session runner on its own, so it keeps its `this`.
    this.read = this.read.bind(this);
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
    return text.replace(MARKER, (marker, id: string) => {
      const done = clones.get(id);
      if (done) return imageMarker(done);
      const row = this.db.getImage(id);
      if (!row) return marker;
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

  /** The image's type and bytes, or null when there's no such image or its file is gone. */
  read(id: string): { mediaType: string; bytes: Buffer } | null {
    if (!isImageId(id)) return null;
    const row = this.db.getImage(id);
    if (!row) return null;
    try {
      return { mediaType: row.mediaType, bytes: readFileSync(this.path(id)) };
    } catch {
      return null;
    }
  }

  /**
   * Takes back images that nothing claimed, rows and files: a chat tool's call that was refused after its images were
   * added (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Into an idea). A claimed one is left alone.
   */
  discard(ids: readonly string[]): void {
    this.unlink(ids.filter((id) => this.db.deletePendingImage(id)));
  }

  /** Unlinks the files of images whose rows are gone. A failure is logged: the startup sweep takes what's left. */
  unlink(ids: readonly string[] | undefined): void {
    for (const id of ids ?? []) {
      if (!isImageId(id)) continue;
      try {
        unlinkSync(this.path(id));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.log(`Deleting image ${id} failed: ${String(error)}`);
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
    let names: string[];
    try {
      names = readdirSync(this.options.dir);
    } catch {
      return;
    }
    const known = this.db.imageIds();
    this.unlink(names.filter((name) => isImageId(name) && !known.has(name)));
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

/** Every marker's id in a text, in order, each once. */
function markerIds(text: string): string[] {
  return [...new Set([...text.matchAll(MARKER)].map((m) => m[1]!))];
}
