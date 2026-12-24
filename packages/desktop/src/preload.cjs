// The sandboxed preload: one CommonJS file that can only require electron's contextBridge and ipcRenderer.
// It exposes `window.hiveDesktop`, which is `HiveDesktopBridge` in packages/shared/src/desktop.ts.
const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, listener) {
  // The page never gets the event object.
  const wrapped = (_event, value) => listener(value);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

contextBridge.exposeInMainWorld("hiveDesktop", {
  notify: (note) => ipcRenderer.invoke("hive:notify", note),
  setBadge: (count) => {
    ipcRenderer.send("hive:badge", count);
  },
  setIdleMinutes: (minutes) => {
    ipcRenderer.send("hive:idle-minutes", minutes);
  },
  onActivity: (listener) => subscribe("hive:activity", listener),
  onOpen: (listener) => subscribe("hive:open", listener),
  onWindowShown: (listener) => subscribe("hive:window-shown", listener),
});
