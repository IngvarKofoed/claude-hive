/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// public/sw.js against a fake ServiceWorkerGlobalScope. Vitest runs from the package folder.
const source = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
const ORIGIN = "https://mac.tail1234.ts.net:4317";

type Handler = (event: Record<string, unknown>) => void;
let handlers: Record<string, Handler>;
let showNotification: ReturnType<typeof vi.fn>;
let matchAll: ReturnType<typeof vi.fn>;
let openWindow: ReturnType<typeof vi.fn>;
let waited: Promise<unknown>[];

beforeEach(() => {
  handlers = {};
  waited = [];
  showNotification = vi.fn().mockResolvedValue(undefined);
  matchAll = vi.fn().mockResolvedValue([]);
  openWindow = vi.fn().mockResolvedValue(null);
  const clients = { matchAll, openWindow, claim: vi.fn().mockResolvedValue(undefined) };
  const self = {
    location: { origin: ORIGIN },
    registration: { showNotification },
    clients,
    skipWaiting: vi.fn(),
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
  };
  new Function("self", source)(self);
});

function ev(extra: Record<string, unknown>) {
  return { waitUntil: (p: Promise<unknown>) => void waited.push(p), ...extra };
}

async function push(data: unknown) {
  handlers.push!(ev({ data }));
  await Promise.all(waited);
}

describe("sw.js push", () => {
  it("shows the payload", async () => {
    await push({ json: () => ({ title: "T", body: "B", path: "/cards/1", tag: "g" }) });
    expect(showNotification).toHaveBeenCalledWith("T", { body: "B", tag: "g", icon: "/app-icon-192.png", data: { path: "/cards/1" } });
  });

  it("still shows a notification for an empty payload", async () => {
    await push(null);
    expect(showNotification).toHaveBeenCalledWith("Claude Hive", {
      body: "Open the hive to see what it needs.",
      icon: "/app-icon-192.png",
      data: { path: "/" },
    });
  });

  it("still shows a notification for a broken payload", async () => {
    await push({
      json: () => {
        throw new Error("not json");
      },
    });
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification.mock.calls[0]![0]).toBe("Claude Hive");
  });
});

describe("sw.js notificationclick", () => {
  const click = async (path: unknown) => {
    const close = vi.fn();
    handlers.notificationclick!(ev({ notification: { close, data: { path } } }));
    await Promise.all(waited);
    return close;
  };

  it("posts the path to an open window and focuses it", async () => {
    const focus = vi.fn().mockResolvedValue(undefined);
    const postMessage = vi.fn();
    matchAll.mockResolvedValue([{ focused: false, focus: vi.fn(), postMessage: vi.fn() }, { focused: true, focus, postMessage }]);
    const close = await click("/cards/1?x=2#h");
    expect(close).toHaveBeenCalled();
    expect(matchAll).toHaveBeenCalledWith({ type: "window", includeUncontrolled: true });
    expect(postMessage).toHaveBeenCalledWith({ type: "hive-open", path: "/cards/1?x=2#h" });
    expect(focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it("opens a window when none is open", async () => {
    await click("/cards/1");
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/cards/1`);
  });

  it("refuses a path on another origin and falls back to the start page", async () => {
    await click("https://evil.example/steal");
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/`);
  });
});
