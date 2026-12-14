// Stubs for the pieces of the browser the image tray needs and jsdom lacks, and small helpers for the tests that drive it.
import { fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import { api } from "../api/client";

let counter = 0;
/** A uuid, as an image id has to be. */
export const imageId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** createImageBitmap, createObjectURL and an upload that hands out ids one after the other. Returns the upload spy. */
export function stubImages(options: { hold?: boolean } = {}) {
  counter = 0;
  vi.stubGlobal("createImageBitmap", async () => ({ width: 10, height: 10, close() {} }));
  URL.createObjectURL = vi.fn(() => `blob:image-${++counter}`);
  URL.revokeObjectURL = vi.fn();
  const releases: Array<() => void> = [];
  const upload = vi.spyOn(api, "uploadImage").mockImplementation(
    () =>
      new Promise((resolve) => {
        const id = imageId(upload.mock.calls.length);
        if (options.hold) releases.push(() => resolve({ id }));
        else resolve({ id });
      }),
  );
  upload.mockClear();
  return { upload, release: () => releases.splice(0).forEach((fn) => fn()) };
}

export const picture = (name = "shot.png", type = "image/png") => new File(["x"], name, { type });
export const document_ = (name: string) => new File(["x"], name, { type: "application/pdf" });

/** Pastes a clipboard into an element. */
export function paste(target: Element, files: File[], types: string[] = ["Files"]) {
  fireEvent.paste(target, { clipboardData: { files, types, items: [] } });
}

/** Drops files on an element. */
export function drop(target: Element, files: File[]) {
  fireEvent.drop(target, { dataTransfer: { files, types: ["Files"] } });
}
