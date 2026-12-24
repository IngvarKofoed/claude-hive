import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppNote, HiveDesktopBridge } from "@hive/shared";
import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { DesktopStartup, desktopBridge, isDesktopApp } from "./desktop";

const forYou = vi.hoisted(() => ({ count: 0, chats: 0 }));
vi.mock("./forYou", () => ({
  useForYou: () => ({
    items: Array.from({ length: forYou.count }),
    chats: Array.from({ length: forYou.chats }),
    count: forYou.count + forYou.chats,
  }),
}));

const note: AppNote = { id: "n1", title: "T", subtitle: "S", body: "B", path: "/cards/1", tag: "t" };

let bridge: { [K in keyof HiveDesktopBridge]: ReturnType<typeof vi.fn> };
let open: ((path: string) => void) | null;

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}
const mount = () =>
  render(
    <MemoryRouter>
      <DesktopStartup />
      <Where />
    </MemoryRouter>,
  );

beforeEach(() => {
  forYou.count = 0;
  forYou.chats = 0;
  localStorage.setItem("hive.pushDevice", JSON.stringify({ id: "me", name: "Mac app" }));
  open = null;
  bridge = {
    notify: vi.fn(async () => ({ ok: true as const })),
    setBadge: vi.fn(),
    setIdleMinutes: vi.fn(),
    onActivity: vi.fn(() => () => {}),
    onOpen: vi.fn((l: (path: string) => void) => {
      open = l;
      return () => {};
    }),
    onWindowShown: vi.fn(() => () => {}),
  };
});
afterEach(() => {
  cleanup();
  delete window.hiveDesktop;
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("outside the app", () => {
  it("has no bridge, renders nothing and posts nothing", () => {
    expect(desktopBridge()).toBeNull();
    expect(isDesktopApp()).toBe(false);
    const fx = installBackends([MAC, STUDIO]);
    const shown = vi.spyOn(api, "shownNote");
    const { container } = mount();
    fx.emit(MAC, { type: "notification.show", device: "me", note });
    expect(container.querySelector("[data-testid=where]")).not.toBeNull();
    expect(shown).not.toHaveBeenCalled();
  });
});

describe("in the app", () => {
  beforeEach(() => {
    window.hiveDesktop = bridge as unknown as HiveDesktopBridge;
  });

  it("sets the badge to Home's count and follows it", () => {
    forYou.count = 3;
    const { rerender } = mount();
    expect(bridge.setBadge).toHaveBeenLastCalledWith(3);
    forYou.count = 0;
    rerender(
      <MemoryRouter>
        <DesktopStartup />
      </MemoryRouter>,
    );
    expect(bridge.setBadge).toHaveBeenLastCalledWith(0);
  });

  it("counts a waiting project chat, as the header does", () => {
    forYou.count = 1;
    forYou.chats = 1;
    mount();
    expect(bridge.setBadge).toHaveBeenLastCalledWith(2);
  });

  it("shows this device's note and posts the answer to the backend it came from", async () => {
    const fx = installBackends([MAC, STUDIO]);
    const own = vi.spyOn(api, "shownNote").mockResolvedValue({});
    const studio = fx.api(STUDIO).shownNote.mockResolvedValue({});
    mount();
    await act(async () => fx.emit(STUDIO, { type: "notification.show", device: "me", note }));
    expect(bridge.notify).toHaveBeenCalledWith(note);
    expect(studio).toHaveBeenCalledWith("me", { note: "n1", ok: true });
    expect(own).not.toHaveBeenCalled();
  });

  it("answers a refused note with its message, and a thrown notify the same way", async () => {
    installBackends([MAC]);
    const own = vi.spyOn(api, "shownNote").mockResolvedValue({});
    bridge.notify.mockResolvedValueOnce({ ok: false, message: "Blocked" }).mockRejectedValueOnce(new Error("Boom"));
    mount();
    await act(async () => {
      const { emitEvent } = await import("../api/events");
      emitEvent(MAC, { type: "notification.show", device: "me", note });
      emitEvent(MAC, { type: "notification.show", device: "me", note: { ...note, id: "n2" } });
    });
    expect(own).toHaveBeenCalledWith("me", { note: "n1", ok: false, message: "Blocked" });
    expect(own).toHaveBeenCalledWith("me", { note: "n2", ok: false, message: "Boom" });
  });

  it("ignores another device's note", async () => {
    const fx = installBackends([MAC]);
    const own = vi.spyOn(api, "shownNote").mockResolvedValue({});
    mount();
    await act(async () => fx.emit(MAC, { type: "notification.show", device: "other", note }));
    expect(bridge.notify).not.toHaveBeenCalled();
    expect(own).not.toHaveBeenCalled();
  });

  it("ignores a failed post", async () => {
    const fx = installBackends([MAC]);
    vi.spyOn(api, "shownNote").mockRejectedValue(new Error("down"));
    mount();
    await act(async () => fx.emit(MAC, { type: "notification.show", device: "me", note }));
    expect(bridge.notify).toHaveBeenCalled();
  });

  it("opens a click's path in the page, and only a path", () => {
    const { getByTestId } = mount();
    act(() => open!("/cards/7"));
    expect(getByTestId("where").textContent).toBe("/cards/7");
    act(() => open!("https://evil.example/"));
    expect(getByTestId("where").textContent).toBe("/cards/7");
  });
});
