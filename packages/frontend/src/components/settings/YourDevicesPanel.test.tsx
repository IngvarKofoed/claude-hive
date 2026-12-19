import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedNotify } from "../notifySettings";

let hook: SharedNotify;
let mine: string | null = null;
const forget = vi.fn(async () => {});
const recheck = vi.fn(async () => {});
vi.mock("../notifySettings", () => ({ useSharedNotifySettings: () => hook }));
vi.mock("../push", () => ({
  usePush: () => ({ deviceId: mine, recheck }),
  thisDevice: () => (mine ? { id: mine, name: "x" } : null),
  forgetThisDevice: () => forget(),
}));

import { api } from "../../api/client";
import { installBackends, MAC, STUDIO } from "../backendFixtures";
import { device, notify, response, shared } from "./notifyFixtures";
import { YourDevicesPanel } from "./YourDevicesPanel";

const chrome = device("d-mac", "Mac · Chrome", { since: "2026-12-02T10:00:00.000Z" });
const phone = device("d-phone", "iPhone", { since: "2026-12-01T10:00:00.000Z" });

beforeEach(() => {
  mine = null;
  forget.mockClear();
  recheck.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("YourDevicesPanel, one backend", () => {
  it("says there is no device yet", () => {
    hook = notify([{ backend: MAC, settings: response([]) }]).value;
    render(<YourDevicesPanel />);
    expect(screen.getByText(/No device yet/)).toBeInTheDocument();
  });

  it("lists devices oldest first, marks this one and shows no machine name", () => {
    mine = "d-mac";
    const sent = device("d-mac", "Mac · Chrome", { since: chrome.since, lastSentAt: new Date().toISOString() });
    hook = notify([{ backend: MAC, settings: response([sent, phone]) }]).value;
    render(<YourDevicesPanel />);
    const items = screen.getAllByRole("listitem").filter((li) => li.getAttribute("aria-label"));
    expect(items.map((li) => li.getAttribute("aria-label"))).toEqual(["iPhone", "Mac · Chrome"]);
    expect(within(items[1]!).getByText("This device")).toBeInTheDocument();
    expect(within(items[1]!).getByText(/^Last sent/)).toBeInTheDocument();
    expect(within(items[0]!).getByText("Nothing sent yet")).toBeInTheDocument();
    expect(screen.queryByText("mac")).toBeNull();
  });

  it("hides a removed device, and says ended and failed in the device's words", () => {
    const ended = device("d-e", "Old iPad", { ended: { at: new Date().toISOString(), message: "Apple ended the subscription" } });
    const failed = device("d-f", "Laptop", { lastFailure: { at: new Date().toISOString(), message: "Google's push service answered 403" } });
    const gone = device("d-g", "Gone");
    hook = notify([{ backend: MAC, settings: response([ended, failed, gone]) }], shared({ removed: ["d-g"] })).value;
    render(<YourDevicesPanel />);
    expect(screen.queryByText("Gone")).toBeNull();
    expect(screen.getByText(/Ended .*Apple ended the subscription/)).toBeInTheDocument();
    expect(screen.getByText(/The last send failed .*answered 403/)).toBeInTheDocument();
  });

  it("asks before Remove, deletes it, saves the removal, and unsubscribes this very device", async () => {
    mine = "d-mac";
    const { value, save } = notify([{ backend: MAC, settings: response([chrome]) }]);
    hook = value;
    const del = vi.spyOn(api, "deleteDevice").mockResolvedValue(undefined as never);
    render(<YourDevicesPanel />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(del).not.toHaveBeenCalled();
    expect(screen.getByText(/the device you're on/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group", { name: "Confirm Remove" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(within(screen.getByRole("group", { name: "Confirm Remove" })).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ remove: "d-mac" }));
    expect(del).toHaveBeenCalledWith("d-mac");
    expect(forget).toHaveBeenCalled();
    expect(recheck).toHaveBeenCalled();
  });

  it("doesn't unsubscribe this device when another one is removed", async () => {
    mine = "d-mac";
    const { value, save } = notify([{ backend: MAC, settings: response([chrome, phone]) }]);
    hook = value;
    vi.spyOn(api, "deleteDevice").mockResolvedValue(undefined as never);
    render(<YourDevicesPanel />);
    const row = screen.getByRole("listitem", { name: "iPhone" });
    await userEvent.click(within(row).getByRole("button", { name: "Remove" }));
    await userEvent.click(within(row).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ remove: "d-phone" }));
    expect(forget).not.toHaveBeenCalled();
  });
});

describe("YourDevicesPanel, two backends", () => {
  it("merges a device by id, with a line per backend, and 'Not registered here' where it isn't held", () => {
    installBackends([MAC, STUDIO]);
    const onStudio = device("d-mac", "Mac · Chrome", { since: "2026-12-03T10:00:00.000Z", lastSentAt: new Date().toISOString() });
    hook = notify([
      { backend: MAC, settings: response([chrome, phone]) },
      { backend: STUDIO, settings: response([onStudio]) },
    ]).value;
    render(<YourDevicesPanel />);
    const items = screen.getAllByRole("listitem").filter((li) => li.getAttribute("aria-label"));
    expect(items.map((li) => li.getAttribute("aria-label"))).toEqual(["iPhone", "Mac · Chrome"]);
    expect(within(items[1]!).getByText("mac")).toBeInTheDocument();
    expect(within(items[1]!).getByText("studio")).toBeInTheDocument();
    expect(within(items[1]!).getByText("Nothing sent yet")).toBeInTheDocument();
    expect(within(items[1]!).getByText(/^Last sent/)).toBeInTheDocument();
    expect(within(items[0]!).getByText("Not registered here")).toBeInTheDocument();
  });

  it("tests from every backend that holds the device, one result line each", async () => {
    const fx = installBackends([MAC, STUDIO]);
    hook = notify([
      { backend: MAC, settings: response([chrome]) },
      { backend: STUDIO, settings: response([chrome]) },
    ]).value;
    const own = vi.spyOn(api, "testDevice").mockResolvedValue({ ok: true });
    fx.api(STUDIO).testDevice.mockResolvedValue({ ok: false, message: "Google's push service answered 403." });
    render(<YourDevicesPanel />);
    await userEvent.click(screen.getByRole("button", { name: "Send a test notification" }));
    expect(await screen.findByText("mac: Test notification sent.")).toBeInTheDocument();
    expect(screen.getByText("studio: Google's push service answered 403.")).toBeInTheDocument();
    expect(own).toHaveBeenCalledWith("d-mac");
    expect(fx.api(STUDIO).testDevice).toHaveBeenCalledWith("d-mac");
  });

  it("removes it on both backends and saves the removal once", async () => {
    const fx = installBackends([MAC, STUDIO]);
    const { value, save } = notify([
      { backend: MAC, settings: response([chrome]) },
      { backend: STUDIO, settings: response([chrome]) },
    ]);
    hook = value;
    const own = vi.spyOn(api, "deleteDevice").mockResolvedValue(undefined as never);
    fx.api(STUDIO).deleteDevice.mockResolvedValue(undefined as never);
    render(<YourDevicesPanel />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(within(screen.getByRole("group", { name: "Confirm Remove" })).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ remove: "d-mac" }));
    expect(own).toHaveBeenCalledWith("d-mac");
    expect(fx.api(STUDIO).deleteDevice).toHaveBeenCalledWith("d-mac");
    expect(save).toHaveBeenCalledTimes(1);
  });
});
