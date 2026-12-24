import type { AppNote, AppNoteAnswer } from "@hive/shared";
import { onOrigin } from "./config.js";

export const CHANNELS = {
  notify: "hive:notify",
  badge: "hive:badge",
  idleMinutes: "hive:idle-minutes",
  activity: "hive:activity",
  open: "hive:open",
  windowShown: "hive:window-shown",
} as const;

interface SenderEvent {
  senderFrame: { url: string } | null;
}

interface IpcMainLike {
  handle(channel: string, listener: (event: SenderEvent, ...args: any[]) => unknown): void;
  on(channel: string, listener: (event: SenderEvent, ...args: any[]) => void): void;
}

export interface IpcDeps {
  ipcMain: IpcMainLike;
  origin: string;
  notify(note: AppNote): Promise<AppNoteAnswer>;
  setBadge(count: number): void;
  setIdleMinutes(minutes: number): void;
}

const DENIED: AppNoteAnswer = { ok: false, message: "Not allowed from this page." };

/** Whether a message came from a frame on the configured origin. */
export function fromPage(event: SenderEvent, origin: string): boolean {
  return onOrigin(event.senderFrame?.url, origin);
}

function isNote(v: unknown): v is AppNote {
  if (!v || typeof v !== "object") return false;
  const n = v as Record<string, unknown>;
  return ["id", "title", "subtitle", "body", "path", "tag"].every((k) => typeof n[k] === "string");
}

/** Registers the page's three calls; each does nothing, or answers nothing harmful, for another origin. */
export function registerIpc(d: IpcDeps): void {
  d.ipcMain.handle(CHANNELS.notify, async (event, note: unknown) => {
    if (!fromPage(event, d.origin) || !isNote(note)) return DENIED;
    return d.notify(note);
  });
  d.ipcMain.on(CHANNELS.badge, (event, count: unknown) => {
    if (!fromPage(event, d.origin)) return;
    const n = typeof count === "number" && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    d.setBadge(n);
  });
  d.ipcMain.on(CHANNELS.idleMinutes, (event, minutes: unknown) => {
    if (!fromPage(event, d.origin)) return;
    if (typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0) d.setIdleMinutes(minutes);
  });
}
