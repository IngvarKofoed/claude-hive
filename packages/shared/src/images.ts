// Pasted images ride inside your words as marker lines, `[[image:<id>]]`
// (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, The marker). Every path that
// carries your words carries their images too; only the session runner turns a marker into
// the image itself, and the page splits them back out to show them.

/** The longest edge, in pixels, an image keeps once the page has prepared it. */
export const IMAGE_MAX_EDGE = 2000;
/** 3.75 MiB: 5 MiB in base64, the API's limit per image. */
export const IMAGE_MAX_BYTES = 3_932_160;
/** How many images one box takes. */
export const IMAGES_PER_BOX = 10;
/** 30 MiB: the most one attached file may be (docs/specs/2026-12-27-attach-files-that-aren-t-images.md). */
export const FILE_MAX_BYTES = 31_457_280;
/** How many files one box takes, counted apart from its images. */
export const FILES_PER_BOX = 10;

/** An attached file as its marker names it: the id, its size in bytes and its stored name. */
export interface FileRef {
  id: string;
  bytes: number;
  name: string;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** One marker, anywhere in a text. Only a uuid counts as an id: anything else stays words. */
export const MARKER = new RegExp(`\\[\\[image:(${UUID})\\]\\]`, "g");

/**
 * One file marker, `[[file:<id>|<bytes>|<name>]]`, its name `encodeURIComponent`-ed so it never holds `|`, `]` or a
 * line break. Only a uuid counts as an id: anything else stays words.
 */
export const FILE_MARKER = new RegExp(`\\[\\[file:(${UUID})\\|(\\d{1,15})\\|([A-Za-z0-9\\-_.!~*'()%]+)\\]\\]`, "g");

/** The marker for one file. */
export function fileMarker(file: FileRef): string {
  return `[[file:${file.id}|${file.bytes}|${encodeURIComponent(file.name)}]]`;
}

/** The file a marker's three parts name, or null when its name doesn't decode (it then stays words). */
function fileFrom(id: string, bytes: string, encoded: string): FileRef | null {
  try {
    return { id, bytes: Number(bytes), name: decodeURIComponent(encoded) };
  } catch {
    return null;
  }
}

/** Every file marker in a text, in order, as the files they name. */
export function fileRefs(text: string): FileRef[] {
  const files: FileRef[] = [];
  for (const m of text.matchAll(FILE_MARKER)) {
    const file = fileFrom(m[1]!, m[2]!, m[3]!);
    if (file) files.push(file);
  }
  return files;
}

/** True when the id is one a marker may carry. */
export function isImageId(id: string): boolean {
  return new RegExp(`^${UUID}$`).test(id);
}

/** The marker for one image. */
export function imageMarker(id: string): string {
  return `[[image:${id}]]`;
}

/** Your words, a blank line, then one marker line per image, then one per file; the markers alone with no words. */
export function joinImages(words: string, ids: readonly string[], files: readonly FileRef[] = []): string {
  const markers = [...ids.map(imageMarker), ...files.map(fileMarker)].join("\n");
  const text = words.trim();
  if (!markers) return text;
  return text ? `${text}\n\n${markers}` : markers;
}

/** Every image marker's id and every file marker's file, each in order, and the words without them, trimmed. */
export function splitImages(text: string): { words: string; ids: string[]; files: FileRef[] } {
  const ids: string[] = [];
  const files: FileRef[] = [];
  const stripped = text
    .replace(MARKER, (_m, id: string) => {
      ids.push(id);
      return "";
    })
    .replace(FILE_MARKER, (m, id: string, bytes: string, name: string) => {
      const file = fileFrom(id, bytes, name);
      if (!file) return m;
      files.push(file);
      return "";
    });
  if (ids.length === 0 && files.length === 0) return { words: text.trim(), ids, files };
  // A marker line leaves an empty line behind; fold the runs of blank lines it made.
  const words = stripped
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { words, ids, files };
}

/** True when the text holds at least one marker, an image's or a file's. */
export function hasImages(text: string): boolean {
  return new RegExp(MARKER.source).test(text) || fileRefs(text).length > 0;
}

/**
 * Each image marker as "(image)" and each file marker as "(file: <name>)", for the places that cut your words to a
 * line or quote them elsewhere.
 */
export function imagesAsWords(text: string): string {
  return text
    .replace(MARKER, "(image)")
    .replace(FILE_MARKER, (m, id: string, bytes: string, name: string) => {
      const file = fileFrom(id, bytes, name);
      return file ? `(file: ${file.name})` : m;
    });
}
