import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Idle } from "../idle";
import type { SharedNotify } from "../notifySettings";
import type { Push } from "../push";

let hook: SharedNotify;
let pushValue: Pick<Push, "state" | "browser">;
let idleValue: Idle;
const allow = vi.fn(async () => {});
vi.mock("../notifySettings", () => ({ useSharedNotifySettings: () => hook }));
vi.mock("../push", () => ({ usePush: () => pushValue }));
vi.mock("../idle", () => ({ useIdle: () => idleValue }));

import { MAC } from "../backendFixtures";
import { device, notify, response, shared } from "./notifyFixtures";
import { StayQuietPanel } from "./StayQuietPanel";

const HINT = "Type whole minutes, from 1 to 60.";
const field = () => screen.getByRole("textbox", { name: "Minutes before a computer counts as away" });
const sw = () => screen.getByRole("switch", { name: "Stay quiet while the hive is in front of you" });
let save: ReturnType<typeof notify>["save"];

/** One device, on or off, and Stay quiet's on and minutes. */
function setup({ enabled = true, on = true, idleMinutes = 3, devices = true } = {}) {
  const set = shared({
    quiet: { on, idleMinutes },
    devices: devices ? { d1: { enabled, kinds: {} as never, badge: true } } : {},
  });
  const made = notify([{ backend: MAC, settings: response(devices ? [device("d1", "Mac · Chrome")] : [], set) }], set);
  hook = made.value;
  save = made.save;
}

beforeEach(() => {
  pushValue = { state: "on", browser: "chrome" };
  idleValue = { supported: true, permission: "granted", allow };
  allow.mockClear();
  setup();
});
afterEach(() => vi.restoreAllMocks());

describe("StayQuietPanel", () => {
  it("shows the title, the switch and the field", () => {
    render(<StayQuietPanel />);
    expect(screen.getByRole("heading", { level: 3, name: "Stay quiet" })).toBeInTheDocument();
    expect(sw()).toBeChecked();
    expect(screen.getByText("On any device, it holds back every device's notifications.")).toBeInTheDocument();
    expect(field()).toHaveValue("3");
  });

  it("in the Mac app, says macOS is read and offers no Allow", () => {
    pushValue = { state: "on", browser: "desktop" };
    idleValue = { supported: true, permission: "app", allow };
    render(<StayQuietPanel />);
    expect(screen.getByText("This app reads idle time and screen lock from macOS.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });

  it("says Chrome tells the hive when you're away once it's allowed", () => {
    render(<StayQuietPanel />);
    expect(screen.getByText(/Chrome tells the hive when you're away or the screen is locked/)).toHaveTextContent(
      "last 3 minutes",
    );
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });

  it("offers Allow in Chrome until it's allowed, and calls allow()", async () => {
    idleValue = { supported: true, permission: "prompt", allow };
    render(<StayQuietPanel />);
    expect(screen.getByText(/Until you allow it, this computer counts as away/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(allow).toHaveBeenCalledTimes(1);
  });

  it("says how to unblock it when Chrome blocks idle detection", () => {
    idleValue = { supported: true, permission: "denied", allow };
    render(<StayQuietPanel />);
    expect(screen.getByText(/blocks this page from seeing when you're away/)).toHaveTextContent("Site settings");
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });

  // The Mac's own page at localhost, in Chrome: its idle detection works there, and it counts as in front like any
  // Chrome page (the spec keeper's verdict on Stay quiet and the localhost page).
  it("offers Allow on the Mac's localhost page in Chrome, and says it counts once allowed", async () => {
    pushValue = { state: "mac", browser: "chrome" };
    idleValue = { supported: true, permission: "prompt", allow };
    const { unmount } = render(<StayQuietPanel />);
    expect(screen.getByText(/Until you allow it, this computer counts as away/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(allow).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/never counts as in front/)).toBeNull();
    unmount();
    idleValue = { supported: true, permission: "granted", allow };
    render(<StayQuietPanel />);
    expect(screen.getByText(/Chrome tells the hive when you're away or the screen is locked/)).toBeInTheDocument();
  });

  it("says the installed app counts while it's in front, and any other page never counts", () => {
    pushValue = { state: "on", browser: "app" };
    const { unmount } = render(<StayQuietPanel />);
    expect(screen.getByText(/installed app counts while it's in front/)).toBeInTheDocument();
    unmount();
    pushValue = { state: "in-safari", browser: "other" };
    render(<StayQuietPanel />);
    expect(screen.getByText(/never counts as in front/)).toBeInTheDocument();
  });

  it("greys all of it while every device's Send notifications is off or there is no device, and the field alone while Stay quiet is off", () => {
    setup({ enabled: false });
    const { unmount } = render(<StayQuietPanel />);
    expect(sw()).toBeDisabled();
    expect(field()).toBeDisabled();
    unmount();
    setup({ devices: false });
    const second = render(<StayQuietPanel />);
    expect(sw()).toBeDisabled();
    second.unmount();
    setup({ on: false });
    render(<StayQuietPanel />);
    expect(sw()).toBeEnabled();
    expect(field()).toBeDisabled();
  });

  it("flips the switch through save({ quiet })", async () => {
    render(<StayQuietPanel />);
    await userEvent.click(sw());
    await waitFor(() => expect(save).toHaveBeenCalledWith({ quiet: { on: false } }));
  });

  it("saves minutes on Enter and on blur, once each", async () => {
    render(<StayQuietPanel />);
    await userEvent.clear(field());
    await userEvent.type(field(), "5{Enter}");
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({ quiet: { idleMinutes: 5 } });
    save.mockClear();
    await userEvent.clear(field());
    await userEvent.type(field(), "7");
    await userEvent.tab();
    await waitFor(() => expect(save).toHaveBeenCalledWith({ quiet: { idleMinutes: 7 } }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each(["0", "61", "2.5", "x"])("refuses %s, and on blur goes back to the stored value", async (typed) => {
    render(<StayQuietPanel />);
    await userEvent.clear(field());
    await userEvent.type(field(), typed);
    expect(screen.getByRole("alert")).toHaveTextContent(HINT);
    await userEvent.type(field(), "{Enter}");
    await userEvent.tab();
    expect(save).not.toHaveBeenCalled();
    expect(field()).toHaveValue("3");
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("takes a new stored value only while the field isn't being edited", async () => {
    const { rerender } = render(<StayQuietPanel />);
    await userEvent.clear(field());
    await userEvent.type(field(), "9");
    // A save from another page, while you type: what you typed stays.
    setup({ idleMinutes: 4 });
    rerender(<StayQuietPanel />);
    expect(field()).toHaveValue("9");
    await userEvent.clear(field());
    await userEvent.type(field(), "4");
    await userEvent.tab();
    expect(save).not.toHaveBeenCalled();
    setup({ idleMinutes: 12 });
    rerender(<StayQuietPanel />);
    expect(field()).toHaveValue("12");
    expect(screen.getByText(/last 12 minutes/)).toBeInTheDocument();
  });

  it("shows why a save failed, and the stored value again", async () => {
    save.mockRejectedValue(new Error("No backend took it."));
    render(<StayQuietPanel />);
    await userEvent.clear(field());
    await userEvent.type(field(), "5");
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("No backend took it.");
    expect(field()).toHaveValue("3");
  });
});
