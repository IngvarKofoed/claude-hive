// The Mac app (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md): the notification a backend sends it
// over the page's own event stream, and the bridge its preload puts on the page as `window.hiveDesktop`. The page and
// the app's main process both build against these, so they live here, with nothing from the DOM or Electron.

/**
 * One notification to the Mac app, as `notification.show` carries it. `id` is the backend's note id, the same on every
 * send of one held note, so the main process shows a repeat once. The subtitle stays a field of its own; `path` is what a
 * click opens in the window, and `tag` replaces an earlier notification with the same tag.
 */
export interface AppNote {
  id: string;
  title: string;
  subtitle: string;
  body: string;
  path: string;
  tag: string;
}

/** What `notify` answers: shown, or why not, in words Settings shows as the device's last failure. */
export type AppNoteAnswer = { ok: true } | { ok: false; message: string };

/** `window.hiveDesktop`, which the app's preload exposes to the page. Absent in any browser. */
export interface HiveDesktopBridge {
  notify(note: AppNote): Promise<AppNoteAnswer>;
  /** 0 clears it. */
  setBadge(count: number): void;
  setIdleMinutes(minutes: number): void;
  /** Called with whether you're using the Mac each time that changes; returns an unsubscribe. */
  onActivity(listener: (active: boolean) => void): () => void;
  /** Called with the page path a notification's click opens; returns an unsubscribe. */
  onOpen(listener: (path: string) => void): () => void;
  /**
   * Called with whether the app's window is shown, fed from the window's `show` and `hide` events and sent again on
   * every page load; returns an unsubscribe. The page polls the header's machine load only while it's true.
   */
  onWindowShown(listener: (shown: boolean) => void): () => void;
}
