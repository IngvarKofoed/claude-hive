import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Push } from "../push";

let pushValue: Push;
const turnOn = vi.fn(async () => {});
const recheck = vi.fn(async () => {});
vi.mock("../push", () => ({ usePush: () => pushValue }));

import { api } from "../../api/client";
import { ThisDevicePanel } from "./ThisDevicePanel";

const make = (over: Partial<Push>): Push => ({
  state: "ask",
  browser: "chrome",
  error: null,
  turningOn: false,
  turnOn,
  recheck,
  deviceId: null,
  ...over,
});
const noTailscale = {
  os: "macos" as const,
  addresses: [],
  certificate: null,
  certificateProblem: null,
  listenProblems: [],
  tailscaleCertificate: null,
  tailscaleCertificateProblem: null,
};

beforeEach(() => {
  turnOn.mockClear();
  recheck.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("ThisDevicePanel", () => {
  it("offers Turn on notifications, greyed while it runs, and Check again", async () => {
    pushValue = make({ state: "ask" });
    const { rerender } = render(<ThisDevicePanel />);
    expect(screen.getByRole("heading", { level: 3, name: "This device" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Turn on notifications" }));
    expect(turnOn).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(recheck).toHaveBeenCalled();
    pushValue = make({ state: "ask", turningOn: true });
    rerender(<ThisDevicePanel />);
    expect(screen.getByRole("button", { name: "Turn on notifications" })).toBeDisabled();
  });

  it("says Chrome has to be running, and that macOS may block it", () => {
    pushValue = make({ state: "on", browser: "chrome" });
    render(<ThisDevicePanel />);
    expect(screen.getByText(/Notifications reach this device/)).toBeInTheDocument();
    expect(screen.getByText(/Chrome has to be running/)).toHaveTextContent("System Settings › Notifications › Google Chrome");
    expect(screen.queryByRole("button", { name: "Turn on notifications" })).toBeNull();
  });

  it("tells Safari to open the app from the home screen", () => {
    pushValue = make({ state: "in-safari", browser: "other" });
    render(<ThisDevicePanel />);
    expect(screen.getByText(/This is Safari/)).toHaveTextContent("home screen");
    expect(screen.queryByText(/Chrome has to be running/)).toBeNull();
  });

  it("says what stops an unsupported browser, a worker that didn't start and a refusal", () => {
    pushValue = make({ state: "unsupported", browser: "other" });
    const { rerender } = render(<ThisDevicePanel />);
    expect(screen.getByText(/can't take the hive's notifications/)).toBeInTheDocument();
    pushValue = make({ state: "worker-failed", workerMessage: "Script load failed." });
    rerender(<ThisDevicePanel />);
    expect(screen.getByText(/worker didn't start/)).toHaveTextContent("Script load failed.");
    pushValue = make({ state: "denied", browser: "chrome" });
    rerender(<ThisDevicePanel />);
    expect(screen.getByText(/Chrome refused notifications/)).toHaveTextContent("Site settings");
    pushValue = make({ state: "denied", browser: "app" });
    rerender(<ThisDevicePanel />);
    expect(screen.getByText(/iOS refused notifications/)).toBeInTheDocument();
  });

  it("shows what Turn on notifications ran into", () => {
    pushValue = make({ state: "ask", error: "Permission was dismissed." });
    render(<ThisDevicePanel />);
    expect(screen.getByRole("alert")).toHaveTextContent("Permission was dismissed.");
  });

  it("links the Tailscale address on the Mac's localhost page", async () => {
    pushValue = make({ state: "mac", browser: "other" });
    vi.spyOn(api, "devices").mockResolvedValue({
      ...noTailscale,
      addresses: [{ url: "https://mac.tail4a2b.ts.net:4327" } as never],
    });
    render(<ThisDevicePanel />);
    expect(screen.getByText(/come through Chrome/)).toBeInTheDocument();
    const link = await screen.findByRole("link", { name: "https://mac.tail4a2b.ts.net:4327" });
    expect(link).toHaveAttribute("href", "https://mac.tail4a2b.ts.net:4327");
    expect(screen.queryByRole("button", { name: "Turn on notifications" })).toBeNull();
  });

  it("says so when the Mac has no Tailscale address", async () => {
    pushValue = make({ state: "mac", browser: "other" });
    vi.spyOn(api, "devices").mockResolvedValue(noTailscale);
    render(<ThisDevicePanel />);
    await waitFor(() => expect(screen.getByText(/There's no Tailscale address/)).toBeInTheDocument());
  });

  it("names the Mac app before Chrome on the Mac's localhost page", () => {
    pushValue = make({ state: "mac", browser: "other" });
    vi.spyOn(api, "devices").mockResolvedValue(noTailscale);
    render(<ThisDevicePanel />);
    const text = screen.getByText(/come from the Mac app/).textContent!;
    expect(text).toContain("npm run mac-app");
    expect(text.indexOf("Mac app")).toBeLessThan(text.indexOf("Chrome"));
  });

  it("in the Mac app, names Claude Hive in System Settings and says to switch Chrome's own device off", () => {
    pushValue = make({ state: "on", browser: "desktop" });
    render(<ThisDevicePanel />);
    expect(screen.getByText(/Notifications reach this device/)).toBeInTheDocument();
    const note = screen.getByText(/They come from this app/);
    expect(note).toHaveTextContent("Claude Hive in System Settings › Notifications");
    expect(note).toHaveTextContent("switch it off under What to notify about");
    expect(screen.queryByText(/Chrome has to be running/)).toBeNull();
  });

  it("in the Mac app, offers Turn on notifications while the device isn't held", async () => {
    pushValue = make({ state: "ask", browser: "desktop" });
    render(<ThisDevicePanel />);
    await userEvent.click(screen.getByRole("button", { name: "Turn on notifications" }));
    expect(turnOn).toHaveBeenCalled();
  });
});
