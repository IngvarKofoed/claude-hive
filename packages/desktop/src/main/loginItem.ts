import { join } from "node:path";

export const REMOVE_FLAG = "--remove-login-item";
const FLAG_FILE = "login-item-set";

interface AppLike {
  setLoginItemSettings(settings: { openAtLogin: boolean }): void;
  getLoginItemSettings(): { wasOpenedAtLogin?: boolean };
  quit(): void;
}

export interface LoginItemFs {
  exists(path: string): boolean;
  write(path: string, text: string): void;
}

/** `--remove-login-item` at startup or in a second instance's argv: turn the login item off and quit. */
export function removeLoginItemIfAsked(app: AppLike, argv: readonly string[]): boolean {
  if (!argv.includes(REMOVE_FLAG)) return false;
  app.setLoginItemSettings({ openAtLogin: false });
  app.quit();
  return true;
}

/** Sets the login item once, on a non-Try build's first launch; a flag in userData keeps it from ever being set again. */
export function setLoginItemOnce(app: AppLike, opts: { isTry: boolean; userData: string; fs: LoginItemFs }): void {
  if (opts.isTry) return;
  const flag = join(opts.userData, FLAG_FILE);
  if (opts.fs.exists(flag)) return;
  app.setLoginItemSettings({ openAtLogin: true });
  opts.fs.write(flag, "1\n");
}

/** True when macOS opened the app at login, so the window starts hidden. */
export function openedAtLogin(app: AppLike): boolean {
  return app.getLoginItemSettings().wasOpenedAtLogin === true;
}
