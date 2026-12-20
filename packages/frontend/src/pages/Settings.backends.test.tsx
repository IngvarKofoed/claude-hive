import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectSummary } from "@hive/shared";
import type { SharedNotify } from "../components/notifySettings";

vi.mock("../components/Header", () => ({ Header: () => null }));

let hook: SharedNotify;
let mine: string | null = null;
const forget = vi.fn(async () => {});
vi.mock("../components/notifySettings", () => ({ useSharedNotifySettings: () => hook }));
vi.mock("../components/push", () => ({
  usePush: () => ({
    state: "on",
    browser: "chrome",
    error: null,
    turningOn: false,
    turnOn: async () => {},
    recheck: async () => {},
    deviceId: mine,
  }),
  thisDevice: () => (mine ? { id: mine, name: "Mac · Chrome" } : null),
  forgetThisDevice: () => forget(),
}));
vi.mock("../components/idle", () => ({
  useIdle: () => ({ supported: true, permission: "granted", allow: async () => {} }),
}));

import { saveOrder } from "../api/backend";
import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { device, notify, response, shared } from "../components/settings/notifyFixtures";
import { ThemeProvider } from "../components/theme";
import { Settings } from "./Settings";

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `~/${name}`,
  trustWarning: false,
  notifyOff: [],
  icon: null,
  color: "blue",
});
const noDevices = {
  os: "macos" as const,
  addresses: [],
  certificate: null,
  certificateProblem: null,
  listenProblems: [],
  tailscaleCertificate: null,
  tailscaleCertificateProblem: null,
};
const chrome = device("d-mac", "Mac · Chrome", { since: "2026-12-02T10:00:00.000Z" });
const phone = device("d-phone", "iPhone");

afterEach(() => {
  mine = null;
  forget.mockClear();
  vi.restoreAllMocks();
});

/** Mac · Chrome on both backends, the iPhone on the page's own only. */
function setup() {
  const fx = installBackends([MAC, STUDIO]);
  const set = shared();
  const made = notify(
    [
      { backend: MAC, settings: response([chrome, phone], set) },
      { backend: STUDIO, settings: response([{ ...chrome, lastSentAt: new Date().toISOString() }], set) },
    ],
    set,
  );
  hook = made.value;
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [project("p1", "flux")] });
  vi.spyOn(api, "devices").mockResolvedValue(noDevices);
  fx.api(STUDIO).listProjects.mockResolvedValue({ projects: [project("s1", "sindri")] });
  fx.api(STUDIO).devices.mockResolvedValue(noDevices);
  render(
    <ThemeProvider>
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    </ThemeProvider>,
  );
  return { fx, save: made.save };
}

describe("Settings with several backends", () => {
  it("holds one Notifications part, and an Other devices part per backend", async () => {
    setup();
    const notifications = await screen.findByRole("region", { name: "Notifications" });
    expect(screen.queryByRole("region", { name: /^Notifications on / })).toBeNull();
    expect(within(notifications).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "This device",
      "Your devices",
      "What to notify about",
      "Stay quiet",
      "What a notification says",
    ]);
    expect(screen.getByRole("region", { name: "Other devices on studio" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Other devices on mac" })).toBeInTheDocument();
  });

  it("heads each Other devices part with the hive's shown name, in your order", async () => {
    const { fx } = setup();
    fx.setName(STUDIO, "Studio Mac");
    act(() => saveOrder([STUDIO.name!, MAC.name!]));
    await screen.findByRole("region", { name: "Other devices on Studio Mac" });
    const group = screen.getByRole("region", { name: "Other devices" });
    expect(
      within(group)
        .getAllByRole("region")
        .map((r) => r.getAttribute("aria-label")),
    ).toEqual(["Other devices on Studio Mac", "Other devices on mac"]);
  });

  it("lists Mac · Chrome and iPhone with one line per backend", async () => {
    setup();
    const devices = (await screen.findByRole("heading", { level: 3, name: "Your devices" })).closest("section")!;
    const items = within(devices).getAllByRole("listitem").filter((li) => li.getAttribute("aria-label"));
    expect(items.map((li) => li.getAttribute("aria-label"))).toEqual(["iPhone", "Mac · Chrome"]);
    expect(within(items[0]!).getByText("Not registered here")).toBeInTheDocument();
    expect(within(items[0]!).getByText("studio")).toBeInTheDocument();
    expect(within(items[1]!).getByText("Nothing sent yet")).toBeInTheDocument();
    expect(within(items[1]!).getByText(/^Last sent/)).toBeInTheDocument();
  });

  it("shows one test result per backend, and removes the device on both and saves { remove }", async () => {
    mine = "d-mac";
    const { fx, save } = setup();
    const devices = (await screen.findByRole("heading", { level: 3, name: "Your devices" })).closest("section")!;
    const row = within(devices).getByRole("listitem", { name: "Mac · Chrome" });
    vi.spyOn(api, "testDevice").mockResolvedValue({ ok: true });
    fx.api(STUDIO).testDevice.mockResolvedValue({ ok: false, message: "Google's push service answered 403." });
    await userEvent.click(within(row).getByRole("button", { name: "Send a test notification" }));
    expect(await within(row).findByText("mac: Test notification sent.")).toBeInTheDocument();
    expect(within(row).getByText("studio: Google's push service answered 403.")).toBeInTheDocument();

    const own = vi.spyOn(api, "deleteDevice").mockResolvedValue(undefined as never);
    fx.api(STUDIO).deleteDevice.mockResolvedValue(undefined as never);
    await userEvent.click(within(row).getByRole("button", { name: "Remove" }));
    await userEvent.click(within(row).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ remove: "d-mac" }));
    expect(own).toHaveBeenCalledWith("d-mac");
    expect(fx.api(STUDIO).deleteDevice).toHaveBeenCalledWith("d-mac");
    expect(forget).toHaveBeenCalled();
  });

  it("puts each backend's projects under its name in the table, and saves a project switch on its own backend", async () => {
    const { fx } = setup();
    expect(await screen.findByRole("rowheader", { name: "Projects on mac" })).toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: "Projects on studio" })).toBeInTheDocument();
    const patch = fx.api(STUDIO).setProjectNotifyDevice.mockResolvedValue({ ...project("s1", "sindri"), notifyOff: ["d-mac"] });
    const ownPatch = vi.spyOn(api, "setProjectNotifyDevice");
    await userEvent.click(await screen.findByRole("switch", { name: "sindri on Mac · Chrome" }));
    expect(patch).toHaveBeenCalledWith("s1", "d-mac", false);
    expect(ownPatch).not.toHaveBeenCalled();
  });
});
