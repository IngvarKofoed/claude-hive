import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NOTIFY_TEXTS, type ProjectSummary, type SettingsResponse } from "@hive/shared";

vi.mock("../components/Header", () => ({ Header: () => null }));

import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { HeaderMenu } from "../components/HeaderMenu";
import { NotifySettingsProvider } from "../components/notifySettings";
import { ThemeProvider } from "../components/theme";
import { Settings } from "./Settings";

const make = (macos = true): SettingsResponse => ({
  notifications: {
    enabled: true,
    kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
    sound: "default",
    texts: { ...DEFAULT_NOTIFY_TEXTS },
  },
  status: { macos, helper: { path: "/x", version: "3.0.0" }, helperTooOld: false, lastFailure: null, lastSentAt: null },
  sounds: ["Basso", "Glass"],
  quiet: { on: true, idleMinutes: 3 },
  phone: {
    notifications: {
      enabled: true,
      kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
    },
    status: { since: null, endpointHash: null, lastSentAt: null, lastFailure: null, ended: null },
    publicKey: "k",
  },
});
const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `~/${name}`,
  trustWarning: false,
  notify: true,
  notifyPhone: true,
  icon: null,
  color: "blue",
});
const noDevices = {
  addresses: [],
  certificate: null,
  certificateProblem: null,
  listenProblems: [],
  tailscaleCertificate: null,
  tailscaleCertificateProblem: null,
};

afterEach(() => vi.restoreAllMocks());

function setup(studioSettings = make()) {
  const fx = installBackends([MAC, STUDIO]);
  vi.spyOn(api, "settings").mockResolvedValue(make());
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [project("p1", "flux")] });
  vi.spyOn(api, "devices").mockResolvedValue(noDevices);
  const s = fx.api(STUDIO);
  s.settings.mockResolvedValue(studioSettings);
  s.listProjects.mockResolvedValue({ projects: [project("s1", "sindri")] });
  s.devices.mockResolvedValue(noDevices);
  return fx;
}

describe("Settings with several backends", () => {
  it("holds a Notifications part and an Other devices part per backend, and saves a switch in the backend it's in", async () => {
    const fx = setup();
    render(
      <ThemeProvider>
        <MemoryRouter>
          <NotifySettingsProvider>
            <Settings />
          </NotifySettingsProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
    const notifyStudio = await screen.findByRole("region", { name: "Notifications on studio" });
    const notifyMac = screen.getByRole("region", { name: "Notifications on mac" });
    expect(screen.getByRole("region", { name: "Other devices on studio" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Other devices on mac" })).toBeInTheDocument();
    expect(await within(notifyMac).findByRole("switch", { name: "flux on your Mac" })).toBeInTheDocument();
    const patch = fx.api(STUDIO).setProjectNotify.mockResolvedValue({ ...project("s1", "sindri"), notify: false });
    const ownPatch = vi.spyOn(api, "setProjectNotify");
    await userEvent.click(await within(notifyStudio).findByRole("switch", { name: "sindri on your Mac" }));
    expect(patch).toHaveBeenCalledWith("s1", false);
    expect(ownPatch).not.toHaveBeenCalled();
  });

  it("says in another backend's Your iPhone that the app takes notifications from the page's own, with no Turn on", async () => {
    setup();
    render(
      <ThemeProvider>
        <MemoryRouter>
          <NotifySettingsProvider>
            <Settings />
          </NotifySettingsProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
    const studio = await screen.findByRole("region", { name: "Notifications on studio" });
    expect(await within(studio).findByText("This app takes notifications from mac.")).toBeInTheDocument();
    expect(within(studio).queryByRole("button", { name: "Turn on notifications" })).toBeNull();
    const mac = screen.getByRole("region", { name: "Notifications on mac" });
    expect(within(mac).queryByText(/takes notifications from/)).toBeNull();
  });

  it("marks ☰ with a warning while any backend's notifications have a problem", async () => {
    setup(make(false));
    render(
      <MemoryRouter>
        <NotifySettingsProvider>
          <HeaderMenu open={false} onOpenChange={() => {}} />
        </NotifySettingsProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "More: notifications can't reach you" })).toBeInTheDocument());
  });
});
