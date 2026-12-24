// The only file that touches Electron. Every decision lives in main/*.ts, which takes its Electron pieces as deps.
import { app, BrowserWindow, ipcMain, Menu, nativeImage, Notification, powerMonitor, session, shell, Tray } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeCertVerifier } from "./main/certs.js";
import { originOf, readConfig } from "./main/config.js";
import { createIdleWatcher } from "./main/idle.js";
import { CHANNELS, registerIpc } from "./main/ipc.js";
import { guardLinks } from "./main/links.js";
import { openedAtLogin, removeLoginItemIfAsked, setLoginItemOnce } from "./main/loginItem.js";
import { createNotifier } from "./main/notify.js";
import { createWindowShell } from "./main/windowShell.js";

const here = dirname(fileURLToPath(import.meta.url));
/** Held for the app's life: a tray only a local variable holds is garbage-collected, and leaves the menu bar. */
let tray: Tray | null = null;

function start(): void {
  if (removeLoginItemIfAsked(app, process.argv)) return;
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  const config = readConfig(app.getAppPath(), (p) => readFileSync(p, "utf8"));
  const origin = originOf(config.url);

  app.whenReady().then(() => {
    session.defaultSession.setCertificateVerifyProc(makeCertVerifier(config.fingerprint, config.root));

    setLoginItemOnce(app, {
      isTry: config.try,
      userData: app.getPath("userData"),
      fs: {
        exists: existsSync,
        write: (path, text) => {
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, text);
        },
      },
    });

    let onLoaded = () => {};
    const shellState = createWindowShell(
      {
        app,
        createWindow: ({ show }) => {
          const win = new BrowserWindow({
            width: 1280,
            height: 860,
            show: false,
            webPreferences: {
              contextIsolation: true,
              sandbox: true,
              nodeIntegration: false,
              backgroundThrottling: false,
              preload: join(here, "preload.cjs"),
            },
          });
          win.webContents.on("did-finish-load", () => onLoaded());
          guardLinks(win.webContents, origin, (url) => shell.openExternal(url));
          if (show) win.once("ready-to-show", () => win.show());
          void win.loadURL(config.url);
          return win;
        },
      },
      openedAtLogin(app),
    );

    const idle = createIdleWatcher({
      powerMonitor,
      send: (active) => shellState.win.webContents.send(CHANNELS.activity, active),
    });
    idle.start();
    onLoaded = () => {
      idle.resend();
      shellState.resendShown();
    };

    const notifier = createNotifier({
      create: (options) => new Notification(options),
      onClick: (path) => shellState.open(path),
    });
    registerIpc({
      ipcMain,
      origin,
      notify: notifier.notify,
      setBadge: (count) => app.dock?.setBadge(count > 0 ? String(count) : ""),
      setIdleMinutes: (minutes) => idle.setMinutes(minutes),
    });

    const icon = nativeImage.createFromPath(join(here, "..", "assets", "trayTemplate.png"));
    icon.setTemplateImage(true);
    tray = new Tray(icon);
    tray.setToolTip(app.getName());
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Open Claude Hive", click: () => shellState.showWindow() },
        { label: "Quit Claude Hive", click: () => app.quit() },
      ]),
    );
  });
}

start();
