import { describe, expect, it, vi } from "vitest";
import { onOrigin, parseConfig } from "./config.js";
import { guardLinks } from "./links.js";
import { openedAtLogin, removeLoginItemIfAsked, setLoginItemOnce } from "./loginItem.js";
import { createWindowShell } from "./windowShell.js";

function fakeApp(opened = false) {
  const handlers = new Map<string, (...a: any[]) => void>();
  return {
    handlers,
    on: vi.fn((e: string, l: (...a: any[]) => void) => void handlers.set(e, l)),
    quit: vi.fn(),
    focus: vi.fn(),
    setLoginItemSettings: vi.fn(),
    getLoginItemSettings: vi.fn(() => ({ wasOpenedAtLogin: opened })),
  };
}

function fakeWindow() {
  let close: (e: { preventDefault(): void }) => void = () => {};
  const listeners = new Map<string, () => void>();
  let visible = true;
  return {
    isVisible: () => visible,
    setVisible(v: boolean) {
      visible = v;
    },
    fire(event: "show" | "hide") {
      listeners.get(event)!();
    },
    show: vi.fn(), hide: vi.fn(), focus: vi.fn(), restore: vi.fn(), isMinimized: () => false,
    on: vi.fn((e: string, l: any) => void (e === "close" ? (close = l) : listeners.set(e, l))),
    webContents: { send: vi.fn() },
    fireClose() {
      const e = { preventDefault: vi.fn() };
      close(e);
      return e;
    },
  };
}

describe("window shell", () => {
  it("close hides, and quitting really closes", () => {
    const app = fakeApp();
    const win = fakeWindow();
    createWindowShell({ app, createWindow: () => win }, false);
    const e = win.fireClose();
    expect(e.preventDefault).toHaveBeenCalled();
    expect(win.hide).toHaveBeenCalled();
    app.handlers.get("before-quit")!();
    const e2 = win.fireClose();
    expect(e2.preventDefault).not.toHaveBeenCalled();
  });

  it("tells the page when the window is hidden and shown, and a page load says which it is now", () => {
    const win = fakeWindow();
    const shell = createWindowShell({ app: fakeApp(), createWindow: () => win }, false);
    win.fire("hide");
    expect(win.webContents.send).toHaveBeenLastCalledWith("hive:window-shown", false);
    win.fire("show");
    expect(win.webContents.send).toHaveBeenLastCalledWith("hive:window-shown", true);
    win.setVisible(false);
    shell.resendShown();
    expect(win.webContents.send).toHaveBeenLastCalledWith("hive:window-shown", false);
    win.setVisible(true);
    shell.resendShown();
    expect(win.webContents.send).toHaveBeenLastCalledWith("hive:window-shown", true);
  });

  it("starts hidden when asked", () => {
    const create = vi.fn(() => fakeWindow());
    createWindowShell({ app: fakeApp(), createWindow: create }, true);
    expect(create).toHaveBeenCalledWith({ show: false });
  });

  it("a second instance and activate show the window", () => {
    const app = fakeApp();
    const win = fakeWindow();
    createWindowShell({ app, createWindow: () => win }, false);
    app.handlers.get("second-instance")!({}, ["x"]);
    expect(win.show).toHaveBeenCalledTimes(1);
    app.handlers.get("activate")!();
    expect(win.show).toHaveBeenCalledTimes(2);
  });

  it("--remove-login-item in a second instance turns the login item off and quits", () => {
    const app = fakeApp();
    const win = fakeWindow();
    createWindowShell({ app, createWindow: () => win }, false);
    app.handlers.get("second-instance")!({}, ["x", "--remove-login-item"]);
    expect(app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: false });
    expect(app.quit).toHaveBeenCalled();
    expect(win.show).not.toHaveBeenCalled();
  });

  it("a click shows, focuses and sends the path", () => {
    const app = fakeApp();
    const win = fakeWindow();
    const shell = createWindowShell({ app, createWindow: () => win }, false);
    shell.open("/cards/1");
    expect(win.show).toHaveBeenCalled();
    expect(win.focus).toHaveBeenCalled();
    expect(app.focus).toHaveBeenCalledWith({ steal: true });
    expect(win.webContents.send).toHaveBeenCalledWith("hive:open", "/cards/1");
  });
});

describe("login item", () => {
  const fsFor = (flags: Set<string>) => ({
    exists: (p: string) => flags.has(p),
    write: (p: string) => void flags.add(p),
  });
  it("is set once on a first non-Try launch", () => {
    const flags = new Set<string>();
    const app = fakeApp();
    setLoginItemOnce(app, { isTry: false, userData: "/u", fs: fsFor(flags) });
    expect(app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true });
    setLoginItemOnce(app, { isTry: false, userData: "/u", fs: fsFor(flags) });
    expect(app.setLoginItemSettings).toHaveBeenCalledTimes(1);
  });
  it("a Try build never sets it", () => {
    const app = fakeApp();
    setLoginItemOnce(app, { isTry: true, userData: "/u", fs: fsFor(new Set()) });
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
  });
  it("wasOpenedAtLogin reads through", () => {
    expect(openedAtLogin(fakeApp(true))).toBe(true);
    expect(openedAtLogin(fakeApp(false))).toBe(false);
  });
  it("--remove-login-item at startup", () => {
    const app = fakeApp();
    expect(removeLoginItemIfAsked(app, ["a"])).toBe(false);
    expect(removeLoginItemIfAsked(app, ["a", "--remove-login-item"])).toBe(true);
    expect(app.quit).toHaveBeenCalled();
  });
});

describe("links", () => {
  function target() {
    let open: (d: { url: string }) => { action: "deny" } = () => ({ action: "deny" });
    let nav: (e: { preventDefault(): void }, url: string) => void = () => {};
    return {
      setWindowOpenHandler: (h: typeof open) => void (open = h),
      on: (_e: "will-navigate", l: typeof nav) => void (nav = l),
      open: (url: string) => open({ url }),
      nav: (url: string) => {
        const e = { preventDefault: vi.fn() };
        nav(e, url);
        return e;
      },
    };
  }
  it("sends new windows and off-origin navigation to the browser, keeps same-origin", () => {
    const t = target();
    const ext = vi.fn();
    guardLinks(t, "https://mac.ts.net:4317", ext);
    expect(t.open("https://x.com/")).toEqual({ action: "deny" });
    expect(t.open("https://mac.ts.net:4317/on/studio/cards/1")).toEqual({ action: "deny" });
    expect(ext).toHaveBeenCalledTimes(2);
    const stay = t.nav("https://mac.ts.net:4317/on/studio/cards/1");
    expect(stay.preventDefault).not.toHaveBeenCalled();
    const away = t.nav("https://other.example/");
    expect(away.preventDefault).toHaveBeenCalled();
    expect(ext).toHaveBeenLastCalledWith("https://other.example/");
  });
});

describe("config", () => {
  it("parses and compares origins", () => {
    expect(parseConfig('{"url":"http://a:1/","fingerprint":"AA","root":"Ug==","try":true}')).toEqual({ url: "http://a:1/", fingerprint: "AA", root: "Ug==", try: true });
    expect(onOrigin("http://a:1/x", "http://a:1")).toBe(true);
    expect(onOrigin("nope", "http://a:1")).toBe(false);
  });
});
