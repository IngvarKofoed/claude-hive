import { act, renderHook, waitFor, render } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingsResponse } from "@hive/shared";

let clientKind: "mac" | "device" = "device";
let settings: SettingsResponse | null = null;
const set = vi.fn();
const reload = vi.fn().mockResolvedValue(undefined);
// BACKEND is read once at load, so a test that needs another backend sets it here before it renders.
const backendState = vi.hoisted(() => ({ backend: { kind: "own" } as { kind: "own" } | { kind: "other"; name: string; origin: string } }));
vi.mock("../api/backend", async () => ({
  ...(await vi.importActual<typeof import("../api/backend")>("../api/backend")),
  get BACKEND() {
    return backendState.backend;
  },
}));
vi.mock("./device", () => ({ useClient: () => ({ kind: clientKind }) }));
vi.mock("./notifySettings", () => ({ useNotifySettings: () => ({ settings, set, reload }) }));

import { api } from "../api/client";
import { hashEndpoint, keyBytes, PhonePushStartup, usePhonePush } from "./phonePush";

// The hive's key: 65 bytes, base64url.
const KEY_BYTES = Uint8Array.from({ length: 65 }, (_, i) => (i * 7 + 3) % 256);
const toB64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const KEY = toB64u(KEY_BYTES);
const ENDPOINT = "https://web.push.apple.com/abc";

function response(endpointHash: string | null): SettingsResponse {
  return {
    quiet: { on: true, idleMinutes: 3 },
    phone: {
      publicKey: KEY,
      notifications: { enabled: true, kinds: {} as never },
      status: { since: null, endpointHash, lastSentAt: null, lastFailure: null, ended: null },
    },
  } as unknown as SettingsResponse;
}

function fakeSub(endpoint: string, key: Uint8Array | null) {
  return {
    endpoint,
    options: { applicationServerKey: key ? key.buffer.slice(key.byteOffset, key.byteOffset + key.byteLength) : null },
    unsubscribe: vi.fn().mockResolvedValue(true),
    toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
  };
}

let existing: ReturnType<typeof fakeSub> | null;
let subscribe: ReturnType<typeof vi.fn>;
let register: ReturnType<typeof vi.fn>;
let requestPermission: ReturnType<typeof vi.fn>;
let put: ReturnType<typeof vi.spyOn>;
let messageHandlers: ((e: MessageEvent) => void)[];

function setup(opts: { standalone?: boolean; push?: boolean; permission?: string } = {}) {
  const { standalone = true, push = true, permission = "default" } = opts;
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: standalone && q === "(display-mode: standalone)" }));
  vi.stubGlobal("Notification", { permission, requestPermission });
  if (push) (window as unknown as Record<string, unknown>).PushManager = class {};
  else delete (window as unknown as Record<string, unknown>).PushManager;
  const reg = { pushManager: { getSubscription: () => Promise.resolve(existing), subscribe } };
  messageHandlers = [];
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      register,
      ready: Promise.resolve(reg),
      addEventListener: (_: string, h: (e: MessageEvent) => void) => messageHandlers.push(h),
      removeEventListener: (_: string, h: (e: MessageEvent) => void) => {
        messageHandlers = messageHandlers.filter((x) => x !== h);
      },
    },
  });
}

beforeEach(() => {
  clientKind = "device";
  settings = response(null);
  existing = null;
  subscribe = vi.fn().mockImplementation(() => Promise.resolve(fakeSub(ENDPOINT, KEY_BYTES)));
  register = vi.fn().mockResolvedValue({});
  requestPermission = vi.fn().mockResolvedValue("granted");
  put = vi.spyOn(api, "putPhoneSubscription").mockResolvedValue(response("h"));
  set.mockClear();
});
afterEach(() => {
  backendState.backend = { kind: "own" };
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function stateOf() {
  const hook = renderHook(() => usePhonePush());
  await waitFor(() => expect(hook.result.current.state).not.toBe("checking"));
  return hook;
}

describe("crypto helpers", () => {
  it("hashes an endpoint as base64url SHA-256 without padding", async () => {
    const h = await hashEndpoint(ENDPOINT);
    expect(h).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it("decodes the hive's key", () => {
    expect([...keyBytes(KEY)]).toEqual([...KEY_BYTES]);
  });
});

describe("usePhonePush state", () => {
  it("mac on the Mac's page", async () => {
    clientKind = "mac";
    setup();
    const { result } = renderHook(() => usePhonePush());
    expect(result.current.state).toBe("mac");
  });
  it("in-safari when not running as the app", async () => {
    setup({ standalone: false });
    expect((await stateOf()).result.current.state).toBe("in-safari");
  });
  it("unsupported without a push manager", async () => {
    setup({ push: false });
    expect((await stateOf()).result.current.state).toBe("unsupported");
  });
  it("worker-failed keeps the message", async () => {
    setup();
    register.mockRejectedValue(new Error("SSL error"));
    const { result } = await stateOf();
    expect(result.current.state).toBe("worker-failed");
    expect(result.current.workerMessage).toBe("SSL error");
  });
  it("denied when iOS refuses", async () => {
    setup({ permission: "denied" });
    expect((await stateOf()).result.current.state).toBe("denied");
  });
  it("ask before permission is asked", async () => {
    setup();
    expect((await stateOf()).result.current.state).toBe("ask");
  });
  it("ask while the hive holds another device's subscription", async () => {
    setup({ permission: "granted" });
    existing = fakeSub(ENDPOINT, KEY_BYTES);
    settings = response("someone-else");
    expect((await stateOf()).result.current.state).toBe("ask");
  });
  it("on when this device's endpoint hash is the hive's", async () => {
    setup({ permission: "granted" });
    existing = fakeSub(ENDPOINT, KEY_BYTES);
    settings = response(await hashEndpoint(ENDPOINT));
    expect((await stateOf()).result.current.state).toBe("on");
  });
});

describe("turnOn", () => {
  it("asks permission, subscribes with the hive's key, then PUTs and sets the settings", async () => {
    setup();
    const { result } = await stateOf();
    await act(() => result.current.turnOn());
    expect(requestPermission).toHaveBeenCalled();
    expect(subscribe).toHaveBeenCalledTimes(1);
    const arg = subscribe.mock.calls[0]![0] as { userVisibleOnly: boolean; applicationServerKey: Uint8Array };
    expect(arg.userVisibleOnly).toBe(true);
    expect([...arg.applicationServerKey]).toEqual([...KEY_BYTES]);
    expect(put).toHaveBeenCalledWith({ endpoint: ENDPOINT, keys: { p256dh: "p", auth: "a" } });
    expect(requestPermission.mock.invocationCallOrder[0]).toBeLessThan(subscribe.mock.invocationCallOrder[0]!);
    expect(subscribe.mock.invocationCallOrder[0]).toBeLessThan(put.mock.invocationCallOrder[0]!);
    expect(set).toHaveBeenCalled();
  });
  it("subscribes and PUTs nothing when permission isn't granted", async () => {
    setup();
    requestPermission.mockResolvedValue("denied");
    const { result } = await stateOf();
    await act(() => result.current.turnOn());
    expect(subscribe).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });
  it("surfaces an error", async () => {
    setup();
    subscribe.mockRejectedValue(new Error("push service unavailable"));
    const { result } = await stateOf();
    await act(() => result.current.turnOn());
    expect(result.current.error).toBe("push service unavailable");
  });
});

describe("PhonePushStartup", () => {
  const mount = () => render(<MemoryRouter><PhonePushStartup /></MemoryRouter>);

  it("ends a subscription made with another key, subscribes again and PUTs", async () => {
    setup({ permission: "granted" });
    const old = fakeSub("https://web.push.apple.com/old", Uint8Array.from({ length: 65 }, () => 9));
    existing = old;
    settings = response(null);
    mount();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(subscribe).toHaveBeenCalled();
  });
  it("PUTs this device's subscription when the hive holds none", async () => {
    setup({ permission: "granted" });
    existing = fakeSub(ENDPOINT, KEY_BYTES);
    mount();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(subscribe).not.toHaveBeenCalled();
  });
  it("PUTs when the hive holds this one", async () => {
    setup({ permission: "granted" });
    existing = fakeSub(ENDPOINT, KEY_BYTES);
    settings = response(await hashEndpoint(ENDPOINT));
    mount();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  });
  it("does nothing with another device's subscription", async () => {
    setup({ permission: "granted" });
    existing = fakeSub(ENDPOINT, KEY_BYTES);
    settings = response("someone-else");
    mount();
    await waitFor(() => expect(register).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(put).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });
  it("subscribes with no subscription only while the hive holds none", async () => {
    setup({ permission: "granted" });
    mount();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(subscribe).toHaveBeenCalledTimes(1);
  });
  it("runs nothing without permission, in Safari or on the Mac", async () => {
    setup({ permission: "default" });
    mount();
    setup({ permission: "granted", standalone: false });
    mount();
    clientKind = "mac";
    setup({ permission: "granted" });
    mount();
    await new Promise((r) => setTimeout(r, 20));
    expect(register).not.toHaveBeenCalled();
  });
  it("opens the path the worker posts", async () => {
    setup({ permission: "default" });
    function Where() {
      return <p data-testid="at">{useLocation().pathname}</p>;
    }
    const view = render(
      <MemoryRouter>
        <PhonePushStartup />
        <Where />
      </MemoryRouter>,
    );
    await waitFor(() => expect(messageHandlers).toHaveLength(1));
    act(() => messageHandlers[0]!({ data: { type: "hive-open", path: "/cards/7" } } as MessageEvent));
    expect(view.getByTestId("at").textContent).toBe("/cards/7");
  });
});

// docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md, Notifications left as they are.
describe("push while the page points at another backend", () => {
  beforeEach(() => {
    backendState.backend = { kind: "other", name: "studio.tail4a2b.ts.net", origin: "https://studio.tail4a2b.ts.net:4327" };
  });

  it("says elsewhere on a device, without reading the local subscription", async () => {
    setup({ permission: "granted" });
    const { result } = renderHook(() => usePhonePush());
    expect(result.current.state).toBe("elsewhere");
    await new Promise((r) => setTimeout(r, 20));
    expect(register).not.toHaveBeenCalled();
  });

  it("is still the Mac's state on the Mac", () => {
    clientKind = "mac";
    setup();
    expect(renderHook(() => usePhonePush()).result.current.state).toBe("mac");
  });

  it("never syncs the subscription in the installed app, and still opens a clicked notification's path", async () => {
    setup({ permission: "granted" });
    existing = fakeSub(ENDPOINT, KEY_BYTES);
    function Where() {
      return <p data-testid="at">{useLocation().pathname}</p>;
    }
    const view = render(
      <MemoryRouter>
        <PhonePushStartup />
        <Where />
      </MemoryRouter>,
    );
    await waitFor(() => expect(messageHandlers).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(register).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    act(() => messageHandlers[0]!({ data: { type: "hive-open", path: "/cards/7" } } as MessageEvent));
    expect(view.getByTestId("at").textContent).toBe("/cards/7");
  });
});
