import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { FILE_MAX_BYTES, FILES_PER_BOX, IMAGES_PER_BOX, type FileRef } from "@hive/shared";
import type { Api } from "../api/client";
import { useBackend } from "./backendScope";
import { prepareImage, type PreparedImage } from "./images";

/** One entry in a box: still uploading, ready with the id a send carries, or failed (shown no longer, its reason in the line). */
export interface TrayEntry {
  key: string;
  kind: "image" | "file";
  state: "uploading" | "ready" | "failed";
  id?: string;
  /** An image's object URL while it's in the box, or the hive's own URL for one refilled from stored words; "" for a file. */
  previewUrl: string;
  /** A file's name (the stored one once uploaded) and size; an image has neither. */
  name?: string;
  bytes?: number;
  /** The file as picked, kept so a change of backend uploads it again. */
  file?: File;
}

/** An image entry, as ImageTray's thumbnails draw it. */
export type TrayImage = TrayEntry;
/** A file entry, as ImageTray's chips draw it. */
export type TrayFile = TrayEntry;

export interface ImageTrayState {
  /** The images, uploading or ready, in order. */
  images: TrayImage[];
  /** The attached files, uploading or ready, in order. */
  attachments: TrayFile[];
  /** The ready images' ids, in order: what `joinImages` takes. */
  ids: string[];
  /** The ready files, in order: what `joinImages` takes as its third argument. */
  files: FileRef[];
  /** Some upload, of an image or a file, still runs: Send waits. */
  busy: boolean;
  /** The number of images (files are counted apart). */
  count: number;
  /** The red line: why something didn't go in. */
  error: string | null;
  /** Files are dragged over the box. */
  dragging: boolean;
  add: (files: Iterable<File> | ArrayLike<File>) => void;
  remove: (key: string) => void;
  clear: () => void;
  /** Refills the tray from stored markers' ids and files, as ready entries. */
  set: (ids: readonly string[], files?: readonly FileRef[]) => void;
  onPaste: (event: ClipboardEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
  /** The four handlers together, for a box or the element around it. */
  handlers: Pick<ImageTrayState, "onPaste" | "onDragOver" | "onDragLeave" | "onDrop">;
}

/** True when the box holds an image or a file, uploading or ready: what "anything attached?" checks ask. */
export function trayHolds(tray: Pick<ImageTrayState, "count" | "attachments">): boolean {
  return tray.count + tray.attachments.length > 0;
}

/** Why Send is greyed while an image or a file uploads. */
export const WAIT_FOR_IMAGES = "Wait for the attachments to finish.";

const FOLDERS_REFUSED = "Folders don't go in. Zip it first.";

/** A file's bytes as base64, with no `data:` prefix. */
function fileBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : "";
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.readAsDataURL(file);
  });
}

/** The files a drop carries, and whether it carried a folder (which comes as a pseudo file the page can't read). */
function droppedFiles(data: DataTransfer | null | undefined): { files: File[]; folder: boolean } {
  if (!data) return { files: [], folder: false };
  const items = Array.from(data.items ?? []).filter((item) => item.kind === "file");
  if (items.length === 0) return { files: Array.from(data.files ?? []), folder: false };
  let folder = false;
  const files: File[] = [];
  for (const item of items) {
    if (item.webkitGetAsEntry?.()?.isDirectory) {
      folder = true;
      continue;
    }
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  return { files, folder };
}

/** What a tray needs of a backend: where it uploads, and where a refilled image's preview comes from. */
export type TrayTarget = Pick<Api, "uploadImage" | "imageUrl" | "uploadFile">;

/**
 * A box's images while you write (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, In the boxes): paste, drop and
 * a picked photo upload at once as pending images, and a send carries their ids as marker lines.
 *
 * The images go to the enclosing backend scope's backend, or to `target` when a box picks its backend itself, as New
 * idea does (docs/specs/2026-12-19-several-backends-in-one-page.md, New idea). The tray keeps each image's prepared
 * data until it's cleared, so a change of `target` uploads the images again to the new one.
 */
export function useImageTray(target?: TrayTarget): ImageTrayState {
  const scope = useBackend().api;
  const api: TrayTarget = target ?? scope;
  const apiRef = useRef(api);
  apiRef.current = api;
  // Each added image's prepared data, and which upload of it counts: an older one's answer is ignored.
  const prepared = useRef(new Map<string, Promise<string | PreparedImage>>());
  const uploads = useRef(new Map<string, number>());
  const [entries, setEntries] = useState<TrayEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const live = useRef<TrayEntry[]>([]);
  const made = useRef(new Set<string>()); // object URLs this tray made, to revoke
  const counter = useRef(0);
  const mounted = useRef(true);

  const write = useCallback((next: TrayEntry[]) => {
    live.current = next;
    if (mounted.current) setEntries(next);
  }, []);

  const revoke = useCallback((url: string) => {
    if (made.current.delete(url)) URL.revokeObjectURL(url);
  }, []);

  useEffect(() => {
    mounted.current = true;
    const urls = made.current;
    return () => {
      mounted.current = false;
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  const settle = useCallback(
    (key: string, patch: Partial<TrayEntry> | null) => {
      const found = live.current.find((image) => image.key === key);
      if (!found) return; // removed while it uploaded
      if (patch === null) {
        prepared.current.delete(key);
        revoke(found.previewUrl);
        write(live.current.filter((image) => image.key !== key));
      } else {
        write(live.current.map((image) => (image.key === key ? { ...image, ...patch } : image)));
      }
    },
    [revoke, write],
  );

  /**
   * Uploads an added entry's prepared data to the current target; an upload that a newer one overtook is ignored. An
   * image the page can't decode (a HEIC in Chrome, a TIFF, a PSD) becomes a file entry instead of failing.
   */
  const upload = useCallback(
    (key: string) => {
      const data = prepared.current.get(key);
      const entry = live.current.find((one) => one.key === key);
      if (!data || !entry) return;
      const mine = (uploads.current.get(key) ?? 0) + 1;
      uploads.current.set(key, mine);
      const fail = (err: unknown) => {
        if (uploads.current.get(key) !== mine) return;
        if (!live.current.some((one) => one.key === key)) return;
        settle(key, null);
        if (mounted.current) setError(err instanceof Error ? err.message : "Could not add the attachment.");
      };
      data.then(
        (ready) => {
          const image: PreparedImage = typeof ready === "string" ? { data: ready } : ready;
          const sent =
            entry.kind === "file"
              ? apiRef.current.uploadFile(entry.name ?? "file", image.data)
              : apiRef.current.uploadImage(image.data, image.original, image.shrunk)
                .then(({ id }) => ({ id, bytes: undefined, name: undefined }));
          sent.then((answer) => {
            if (uploads.current.get(key) !== mine) return;
            if (entry.kind === "file") settle(key, { state: "ready", id: answer.id, name: answer.name, bytes: answer.bytes });
            else settle(key, { state: "ready", id: answer.id });
          }, fail);
        },
        (err: unknown) => {
          if (entry.kind !== "image" || !entry.file) return fail(err);
          // Not decodable as an image: it goes in as a file, if a file fits.
          if (uploads.current.get(key) !== mine) return;
          const file = entry.file;
          const others = live.current.filter((one) => one.kind === "file").length;
          if (file.size > FILE_MAX_BYTES || others >= FILES_PER_BOX) {
            settle(key, null);
            if (mounted.current) setError(file.size > FILE_MAX_BYTES ? `${file.name || "The file"} is over 30 MB.` : "Ten files at most.");
            return;
          }
          revoke(entry.previewUrl);
          prepared.current.set(key, fileBase64(file));
          settle(key, { kind: "file", previewUrl: "", name: file.name || "file", bytes: file.size });
          upload(key);
        },
      );
    },
    [settle, revoke],
  );

  // Another backend to upload to: every image that came from a file goes there again.
  const lastApi = useRef(api);
  useEffect(() => {
    if (lastApi.current === api) return;
    lastApi.current = api;
    const again = live.current.filter((image) => prepared.current.has(image.key));
    if (again.length === 0) return;
    write(live.current.map((image) => (prepared.current.has(image.key) ? { ...image, state: "uploading", id: undefined } : image)));
    for (const image of again) upload(image.key);
  }, [api, upload, write]);

  const addFiles = useCallback(
    (given: File[], folder: boolean) => {
      const pictures = given.filter((file) => file.type.startsWith("image/"));
      const others = given.filter((file) => !file.type.startsWith("image/"));
      const imageRoom = Math.max(0, IMAGES_PER_BOX - live.current.filter((one) => one.kind === "image").length);
      const fileRoom = Math.max(0, FILES_PER_BOX - live.current.filter((one) => one.kind === "file").length);
      const takenImages = pictures.slice(0, imageRoom);
      const big = others.filter((file) => file.size > FILE_MAX_BYTES);
      const fits = others.filter((file) => file.size <= FILE_MAX_BYTES);
      const takenFiles = fits.slice(0, fileRoom);
      let line: string | null = null;
      if (folder) line = FOLDERS_REFUSED;
      else if (big.length > 0) line = big.map((file) => `${file.name || "A file"} is over 30 MB.`).join(" ");
      else if (fits.length > takenFiles.length) line = "Ten files at most.";
      else if (pictures.length > takenImages.length) line = "Ten images at most.";
      setError(line);
      if (takenImages.length + takenFiles.length === 0) return;
      const added: Array<[TrayEntry, File]> = [];
      for (const file of takenImages) {
        const previewUrl = URL.createObjectURL(file);
        made.current.add(previewUrl);
        counter.current += 1;
        added.push([{ key: `image-${counter.current}`, kind: "image", state: "uploading", previewUrl, file }, file]);
      }
      for (const file of takenFiles) {
        counter.current += 1;
        added.push([
          { key: `file-${counter.current}`, kind: "file", state: "uploading", previewUrl: "", name: file.name || "file", bytes: file.size, file },
          file,
        ]);
      }
      write([...live.current, ...added.map(([entry]) => entry)]);
      for (const [entry, file] of added) {
        prepared.current.set(entry.key, entry.kind === "image" ? prepareImage(file) : fileBase64(file));
        upload(entry.key);
      }
    },
    [write, upload],
  );

  const add = useCallback((given: Iterable<File> | ArrayLike<File>) => addFiles(Array.from(given as ArrayLike<File>), false), [addFiles]);

  const remove = useCallback(
    (key: string) => {
      const found = live.current.find((image) => image.key === key);
      if (!found) return;
      prepared.current.delete(key);
      uploads.current.delete(key);
      revoke(found.previewUrl);
      write(live.current.filter((image) => image.key !== key));
    },
    [revoke, write],
  );

  const clear = useCallback(() => {
    for (const image of live.current) revoke(image.previewUrl);
    prepared.current.clear();
    write([]);
    setError(null);
  }, [revoke, write]);

  const set = useCallback(
    (ids: readonly string[], refilled: readonly FileRef[] = []) => {
      for (const image of live.current) revoke(image.previewUrl);
      prepared.current.clear();
      write([
        ...ids.map((id): TrayEntry => {
          counter.current += 1;
          return { key: `image-${counter.current}`, kind: "image", state: "ready", id, previewUrl: api.imageUrl(id) };
        }),
        ...refilled.map((one): TrayEntry => {
          counter.current += 1;
          return { key: `file-${counter.current}`, kind: "file", state: "ready", id: one.id, previewUrl: "", name: one.name, bytes: one.bytes };
        }),
      ]);
      setError(null);
    },
    [revoke, write, api],
  );

  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLElement>) => {
      const data = event.clipboardData;
      if (!data) return;
      let files = Array.from(data.files ?? []);
      if (files.length === 0) {
        files = Array.from(data.items ?? []).flatMap((item) => {
          const file = item.kind === "file" ? item.getAsFile() : null;
          return file ? [file] : [];
        });
      }
      if (files.length === 0) return;
      // A spreadsheet's or Word's copy holds plain text and HTML beside its picture: the text is what you meant.
      const types = Array.from(data.types ?? []);
      if (types.includes("text/plain") && types.includes("text/html")) return;
      event.preventDefault();
      add(files);
    },
    [add],
  );

  const hasFiles = (event: DragEvent<HTMLElement>) => Array.from(event.dataTransfer?.types ?? []).includes("Files");

  const onDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setDragging(true);
  }, []);

  const onDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    const to = event.relatedTarget;
    if (to instanceof Node && event.currentTarget.contains(to)) return;
    setDragging(false);
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLElement>) => {
      setDragging(false);
      const { files, folder } = droppedFiles(event.dataTransfer);
      if (files.length === 0 && !folder) return;
      event.preventDefault();
      addFiles(files, folder);
    },
    [addFiles],
  );

  const images = entries.filter((entry) => entry.kind === "image");
  const attachments = entries.filter((entry) => entry.kind === "file");
  const ids = images.flatMap((image) => (image.state === "ready" && image.id ? [image.id] : []));
  const files = attachments.flatMap((one): FileRef[] =>
    one.state === "ready" && one.id ? [{ id: one.id, bytes: one.bytes ?? 0, name: one.name ?? "file" }] : [],
  );
  const busy = entries.some((entry) => entry.state === "uploading");
  return {
    images, attachments, ids, files, busy, count: images.length, error, dragging, add, remove, clear, set,
    onPaste, onDragOver, onDragLeave, onDrop,
    handlers: { onPaste, onDragOver, onDragLeave, onDrop },
  };
}
