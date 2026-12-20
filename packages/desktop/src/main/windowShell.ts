import { CHANNELS } from "./ipc.js";
import { removeLoginItemIfAsked } from "./loginItem.js";

interface WindowLike {
  show(): void;
  hide(): void;
  focus(): void;
  isMinimized(): boolean;
  restore(): void;
  on(event: "close", listener: (event: { preventDefault(): void }) => void): unknown;
  webContents: { send(channel: string, ...args: unknown[]): void };
}

interface AppLike {
  on(event: string, listener: (...args: any[]) => void): unknown;
  quit(): void;
  focus(options: { steal: boolean }): void;
  setLoginItemSettings(settings: { openAtLogin: boolean }): void;
  getLoginItemSettings(): { wasOpenedAtLogin?: boolean };
  dock?: { setBadge(text: string): void } | undefined;
}

export interface ShellDeps {
  app: AppLike;
  /** Makes the one window, hidden or not. */
  createWindow(opts: { show: boolean }): WindowLike;
}

/**
 * The window's life: closing hides it, quitting really quits, a second launch and the Dock icon show it, and a
 * click on a notification brings it forward and sends the page its path.
 */
export function createWindowShell(deps: ShellDeps, startHidden: boolean) {
  const { app } = deps;
  let quitting = false;
  const win = deps.createWindow({ show: !startHidden });

  app.on("before-quit", () => {
    quitting = true;
  });
  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
  });

  const showWindow = () => {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  app.on("second-instance", (_event: unknown, argv: string[]) => {
    if (removeLoginItemIfAsked(app, argv)) return;
    showWindow();
  });
  app.on("activate", showWindow);

  return {
    win,
    showWindow,
    /** A notification's click. */
    open(path: string) {
      showWindow();
      app.focus({ steal: true });
      win.webContents.send(CHANNELS.open, path);
    },
    get quitting() {
      return quitting;
    },
  };
}
