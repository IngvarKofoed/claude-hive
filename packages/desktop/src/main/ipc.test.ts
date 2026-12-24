import { describe, expect, it, vi } from "vitest";
import { CHANNELS, registerIpc } from "./ipc.js";

const note = { id: "1", title: "t", subtitle: "s", body: "b", path: "/", tag: "x" };
function setup() {
  const handlers = new Map<string, (...a: any[]) => any>();
  const ipcMain = { handle: (c: string, l: any) => void handlers.set(c, l), on: (c: string, l: any) => void handlers.set(c, l) };
  const d = { ipcMain, origin: "https://h:1", notify: vi.fn(async () => ({ ok: true as const })), setBadge: vi.fn(), setIdleMinutes: vi.fn() };
  registerIpc(d);
  return { handlers, d };
}
const good = { senderFrame: { url: "https://h:1/cards" } };
const bad = { senderFrame: { url: "https://evil.example/" } };

describe("ipc", () => {
  it("serves the configured origin", async () => {
    const { handlers, d } = setup();
    expect(await handlers.get("hive:notify")!(good, note)).toEqual({ ok: true });
    handlers.get("hive:badge")!(good, 3);
    handlers.get("hive:idle-minutes")!(good, 5);
    expect(d.setBadge).toHaveBeenCalledWith(3);
    expect(d.setIdleMinutes).toHaveBeenCalledWith(5);
  });
  it("ignores other origins and missing frames", async () => {
    const { handlers, d } = setup();
    expect((await handlers.get("hive:notify")!(bad, note)).ok).toBe(false);
    handlers.get("hive:badge")!(bad, 3);
    handlers.get("hive:idle-minutes")!({ senderFrame: null }, 5);
    expect(d.notify).not.toHaveBeenCalled();
    expect(d.setBadge).not.toHaveBeenCalled();
    expect(d.setIdleMinutes).not.toHaveBeenCalled();
  });
});

describe("channels", () => {
  it("names the window-shown channel the preload subscribes to", () => {
    expect(CHANNELS.windowShown).toBe("hive:window-shown");
  });
});
