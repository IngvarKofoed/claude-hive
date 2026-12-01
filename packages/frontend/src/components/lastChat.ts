/**
 * The last chat (docs/specs/2026-12-01-chat-opens-the-last-chat.md): which chat of each project you last opened, kept
 * in this browser like the theme and the animation switch. Hooks only, no provider: the chat page writes it, the
 * headings read it and follow other tabs through `storage` events. A map storage refused is kept in this module for
 * the rest of the visit, so the Board and Home still read what the chat page remembered.
 */
import { useEffect, useState } from "react";

export const LAST_CHAT_KEY = "hive.lastChat";

/** The map a refused write left behind for this visit, or null. A write storage takes clears it. */
let refused: Record<string, string> | null = null;

// Project id to chat id. A missing key, a parse error, a storage that throws, or JSON that isn't an object whose
// every value is a string all read as nothing remembered, unless a map storage refused holds for the visit.
export function readLastChats(): Record<string, string> {
  if (refused !== null) return refused;
  try {
    const raw = localStorage.getItem(LAST_CHAT_KEY);
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const map = parsed as Record<string, unknown>;
    if (!Object.values(map).every((value) => typeof value === "string")) return {};
    return map as Record<string, string>;
  } catch {
    return {};
  }
}

export function rememberChat(projectId: string, chatId: string) {
  const map = readLastChats();
  if (map[projectId] === chatId) return;
  const next = { ...map, [projectId]: chatId };
  try {
    localStorage.setItem(LAST_CHAT_KEY, JSON.stringify(next));
    refused = null;
  } catch {
    // Remembered for this visit only, on every page.
    refused = next;
  }
}

/** The project's last opened chat, or null. Holds the whole map, so a changed project needs no re-read. */
export function useLastChat(projectId: string): string | null {
  const [map, setMap] = useState(readLastChats);

  // Another tab opened a chat, or cleared the site's storage (key null).
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === LAST_CHAT_KEY || event.key === null) setMap(readLastChats());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return map[projectId] ?? null;
}
