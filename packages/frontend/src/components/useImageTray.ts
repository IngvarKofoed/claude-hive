import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { IMAGES_PER_BOX } from "@hive/shared";
import { imageUrl } from "../api/client";
import { uploadImageFile } from "./images";

/** One image in a box: still uploading, ready with the id a send carries, or failed (shown no longer, its reason in the line). */
export interface TrayImage {
  key: string;
  state: "uploading" | "ready" | "failed";
  id?: string;
  /** An object URL of the file while it's in the box, or the hive's own URL for an image refilled from stored words. */
  previewUrl: string;
}

export interface ImageTrayState {
  images: TrayImage[];
  /** The ready images' ids, in order: what `joinImages` takes. */
  ids: string[];
  /** Some upload still runs: Send waits. */
  busy: boolean;
  count: number;
  /** The red line: why something didn't go in. */
  error: string | null;
  /** Files are dragged over the box. */
  dragging: boolean;
  add: (files: Iterable<File> | ArrayLike<File>) => void;
  remove: (key: string) => void;
  clear: () => void;
  /** Refills the tray from stored markers' ids, as ready images. */
  set: (ids: readonly string[]) => void;
  onPaste: (event: ClipboardEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
  /** The four handlers together, for a box or the element around it. */
  handlers: Pick<ImageTrayState, "onPaste" | "onDragOver" | "onDragLeave" | "onDrop">;
}

/** Why Send is greyed while an image uploads. */
export const WAIT_FOR_IMAGES = "Wait for the images to finish.";

/** "notes.pdf isn't one." / "a.pdf, b.txt aren't." */
function notImages(names: string[]): string {
  return names.length === 1 ? `Only images go in: ${names[0]} isn't one.` : `Only images go in: ${names.join(", ")} aren't.`;
}

/**
 * A box's images while you write (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, In the boxes): paste, drop and
 * a picked photo upload at once as pending images, and a send carries their ids as marker lines.
 */
export function useImageTray(): ImageTrayState {
  const [images, setImages] = useState<TrayImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const live = useRef<TrayImage[]>([]);
  const made = useRef(new Set<string>()); // object URLs this tray made, to revoke
  const counter = useRef(0);
  const mounted = useRef(true);

  const write = useCallback((next: TrayImage[]) => {
    live.current = next;
    if (mounted.current) setImages(next);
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
    (key: string, patch: Partial<TrayImage> | null) => {
      const found = live.current.find((image) => image.key === key);
      if (!found) return; // removed while it uploaded
      if (patch === null) {
        revoke(found.previewUrl);
        write(live.current.filter((image) => image.key !== key));
      } else {
        write(live.current.map((image) => (image.key === key ? { ...image, ...patch } : image)));
      }
    },
    [revoke, write],
  );

  const add = useCallback(
    (given: Iterable<File> | ArrayLike<File>) => {
      const files = Array.from(given as ArrayLike<File>);
      const pictures = files.filter((file) => file.type.startsWith("image/"));
      const others = files.filter((file) => !file.type.startsWith("image/"));
      const room = Math.max(0, IMAGES_PER_BOX - live.current.length);
      const taken = pictures.slice(0, room);
      let line: string | null = null;
      if (others.length > 0) line = notImages(others.map((file) => file.name || "a file"));
      else if (pictures.length > taken.length) line = "Ten images at most.";
      setError(line);
      if (taken.length === 0) return;
      const added = taken.map((file): [TrayImage, File] => {
        const previewUrl = URL.createObjectURL(file);
        made.current.add(previewUrl);
        counter.current += 1;
        return [{ key: `image-${counter.current}`, state: "uploading", previewUrl }, file];
      });
      write([...live.current, ...added.map(([image]) => image)]);
      for (const [image, file] of added) {
        uploadImageFile(file).then(
          (id) => settle(image.key, { state: "ready", id }),
          (err: unknown) => {
            if (!live.current.some((one) => one.key === image.key)) return;
            settle(image.key, null);
            if (mounted.current) setError(err instanceof Error ? err.message : "Could not add the image.");
          },
        );
      }
    },
    [settle, write],
  );

  const remove = useCallback(
    (key: string) => {
      const found = live.current.find((image) => image.key === key);
      if (!found) return;
      revoke(found.previewUrl);
      write(live.current.filter((image) => image.key !== key));
    },
    [revoke, write],
  );

  const clear = useCallback(() => {
    for (const image of live.current) revoke(image.previewUrl);
    write([]);
    setError(null);
  }, [revoke, write]);

  const set = useCallback(
    (ids: readonly string[]) => {
      for (const image of live.current) revoke(image.previewUrl);
      write(
        ids.map((id): TrayImage => {
          counter.current += 1;
          return { key: `image-${counter.current}`, state: "ready", id, previewUrl: imageUrl(id) };
        }),
      );
      setError(null);
    },
    [revoke, write],
  );

  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLElement>) => {
      const data = event.clipboardData;
      if (!data) return;
      let files = Array.from(data.files ?? []).filter((file) => file.type.startsWith("image/"));
      if (files.length === 0) {
        files = Array.from(data.items ?? []).flatMap((item) => {
          const file = item.kind === "file" && item.type.startsWith("image/") ? item.getAsFile() : null;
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
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      event.preventDefault();
      add(files);
    },
    [add],
  );

  const ids = images.flatMap((image) => (image.state === "ready" && image.id ? [image.id] : []));
  const busy = images.some((image) => image.state === "uploading");
  return {
    images, ids, busy, count: images.length, error, dragging, add, remove, clear, set,
    onPaste, onDragOver, onDragLeave, onDrop,
    handlers: { onPaste, onDragOver, onDragLeave, onDrop },
  };
}
