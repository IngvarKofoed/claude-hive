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

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** One marker, anywhere in a text. Only a uuid counts as an id: anything else stays words. */
export const MARKER = new RegExp(`\\[\\[image:(${UUID})\\]\\]`, "g");

/** True when the id is one a marker may carry. */
export function isImageId(id: string): boolean {
  return new RegExp(`^${UUID}$`).test(id);
}

/** The marker for one image. */
export function imageMarker(id: string): string {
  return `[[image:${id}]]`;
}

/** Your words, a blank line, then one marker line per image; the markers alone with no words. */
export function joinImages(words: string, ids: readonly string[]): string {
  const markers = ids.map(imageMarker).join("\n");
  const text = words.trim();
  if (!markers) return text;
  return text ? `${text}\n\n${markers}` : markers;
}

/** Every marker's id, in order, and the words without them, trimmed. */
export function splitImages(text: string): { words: string; ids: string[] } {
  const ids: string[] = [];
  const stripped = text.replace(MARKER, (_m, id: string) => {
    ids.push(id);
    return "";
  });
  if (ids.length === 0) return { words: text.trim(), ids };
  // A marker line leaves an empty line behind; fold the runs of blank lines it made.
  const words = stripped
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { words, ids };
}

/** True when the text holds at least one marker. */
export function hasImages(text: string): boolean {
  return new RegExp(MARKER.source).test(text);
}

/** Each marker as "(image)", for the places that cut your words to a line or quote them elsewhere. */
export function imagesAsWords(text: string): string {
  return text.replace(MARKER, "(image)");
}
