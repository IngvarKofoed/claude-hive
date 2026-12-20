import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevicesInfo, HiveEvent } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
vi.mock("../../api/events", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    useHiveEvents: (handler: (event: HiveEvent) => void) => {
      const ref = useRef(handler);
      ref.current = handler;
      useEffect(() => {
        const l = (event: HiveEvent) => ref.current(event);
        listeners.add(l);
        return () => void listeners.delete(l);
      }, []);
    },
    useStreamOpen: () => {},
  };
});

import { api } from "../../api/client";
import { ownBackend } from "../../api/backend";
import { BackendScope } from "../backendScope";
import { resetBackendNamesForTest, setBackendInfoForTest } from "../backendNames";
import { DeviceProvider } from "../device";
import { DevicesPanel } from "./DevicesPanel";

const info = (over: Partial<DevicesInfo> = {}): DevicesInfo => ({
  os: "macos",
  addresses: [{ url: "https://mje-mac.tail4a2b.ts.net:4317" }],
  certificate: { fingerprint: "AA:BB:CC", madeAt: "2026-12-02T09:00:00Z", validUntil: "2036-12-02T09:00:00Z" },
  certificateProblem: null,
  listenProblems: [],
  tailscaleCertificate: null,
  tailscaleCertificateProblem: null,
  ...over,
});

function show() {
  return render(
    <DeviceProvider>
      <DevicesPanel />
    </DeviceProvider>,
  );
}

/**
 * Inside a scope of the page's own backend, labelled as a Linux machine's would be and with the name its hive says it
 * has (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md), so the spied `api` still answers.
 */
function showOn(label: string | null, name: string | null = null) {
  const backend = { ...ownBackend(), label, own: true };
  act(() => setBackendInfoForTest(backend, { name, label }));
  return render(
    <DeviceProvider>
      <BackendScope backend={backend}>
        <DevicesPanel />
      </BackendScope>
    </DeviceProvider>,
  );
}

beforeEach(() => {
  vi.spyOn(api, "device").mockResolvedValue({ kind: "mac" });
  vi.spyOn(api, "backendInfo").mockResolvedValue({ name: null, label: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  resetBackendNamesForTest();
});

describe("DevicesPanel", () => {
  it("shows the Tailscale address with Copy, the QR code and the notes", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info({ listenProblems: ["Port 4317 is taken on 100.64.0.2."] }));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    show();
    expect(await screen.findByText("https://mje-mac.tail4a2b.ts.net:4317")).toBeInTheDocument();
    const qr = screen.getByRole("img", { name: /QR code/ });
    expect(qr.tagName.toLowerCase()).toBe("svg");
    expect(qr.querySelectorAll("rect").length).toBeGreaterThan(20);
    expect(screen.getByText(/never over Wi-Fi/)).toBeInTheDocument();
    expect(screen.getByText(/This Mac's own page stays on http:\/\/localhost/)).toBeInTheDocument();
    expect(screen.getByText(/macOS firewall may ask once/)).toBeInTheDocument();
    expect(screen.getByText("Port 4317 is taken on 100.64.0.2.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://mje-mac.tail4a2b.ts.net:4317"));
  });

  it("says Tailscale isn't running, and draws no QR code, with no address", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info({ addresses: [] }));
    show();
    expect(await screen.findByText(/Tailscale isn't running on this Mac, so the hive answers only this Mac/)).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /QR code/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });

  it("gives the four trust steps, with Install the certificate linking to the root", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info());
    show();
    expect(await screen.findByText(/Safari warns about the certificate/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Install the certificate" })).toHaveAttribute("href", "/api/certificate");
    expect(screen.getByText(/Compare the SHA-256 fingerprint/)).toBeInTheDocument();
    expect(screen.getByText(/Certificate Trust Settings/)).toBeInTheDocument();
    expect(screen.getByText("AA:BB:CC")).toBeInTheDocument();
    expect(screen.getByText(/Made 2 Dec 2026 on this Mac, valid until 2 Dec 2036/)).toBeInTheDocument();
  });

  it("says why there is no certificate", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info({ certificate: null, certificateProblem: "openssl isn't installed." }));
    show();
    expect(await screen.findByText("openssl isn't installed.")).toBeInTheDocument();
  });

  it("refetches on devices.updated", async () => {
    const devices = vi.spyOn(api, "devices").mockResolvedValue(info());
    show();
    await screen.findByText("https://mje-mac.tail4a2b.ts.net:4317");
    devices.mockResolvedValue(info({ addresses: [] }));
    act(() => {
      for (const l of listeners) l({ type: "devices.updated" });
    });
    await waitFor(() => expect(screen.getByText(/Tailscale isn't running/)).toBeInTheDocument());
  });

  it("shows the same on a device, and nothing about pairing", async () => {
    vi.mocked(api.device).mockResolvedValue({ kind: "device" });
    vi.spyOn(api, "devices").mockResolvedValue(info());
    show();
    expect(await screen.findByText("https://mje-mac.tail4a2b.ts.net:4317")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Install the certificate" })).toBeInTheDocument();
    expect(screen.getByText("AA:BB:CC")).toBeInTheDocument();
    expect(screen.queryByText(/pair/i)).toBeNull();
  });

  it("says a Tailscale certificate needs nothing installed, and hides the trust steps", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info({ tailscaleCertificate: { validUntil: "2027-03-01T00:00:00Z" } }));
    show();
    expect(await screen.findByText(/Tailscale's certificate, from Let's Encrypt, valid until 1 Mar 2027: the phone needs nothing installed\./)).toBeInTheDocument();
    expect(screen.queryByText("Trust the certificate once")).toBeNull();
    expect(screen.queryByRole("link", { name: "Install the certificate" })).toBeNull();
  });

  it("gives the problem with the fallback, and keeps the trust steps", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info({ tailscaleCertificateProblem: "HTTPS Certificates are off for the tailnet." }));
    show();
    expect(await screen.findByText(/HTTPS Certificates are off for the tailnet\. Until then, the phone has to trust the hive's own certificate \(below\)\./)).toBeInTheDocument();
    expect(screen.getByText("Trust the certificate once")).toBeInTheDocument();
  });

  it("shows the trust steps with a Tailscale certificate but no address", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info({ addresses: [], tailscaleCertificate: { validUntil: "2027-03-01T00:00:00Z" } }));
    show();
    expect(await screen.findByText("Trust the certificate once")).toBeInTheDocument();
  });

  it("gives the home-screen steps", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info());
    show();
    expect(await screen.findByText("Add the hive to your home screen")).toBeInTheDocument();
    expect(screen.getByText(/iOS 16\.4 or later/)).toBeInTheDocument();
    expect(screen.getByText(/keep Open as Web App on, and tap Add/)).toBeInTheDocument();
    expect(screen.getByText("Open Claude Hive from the home screen.")).toBeInTheDocument();
    expect(
      screen.getByText("In its Settings, under Notifications › This device, tap Turn on notifications and allow them."),
    ).toBeInTheDocument();
  });
});

describe("DevicesPanel panels", () => {
  const titles = () => screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);

  it("renders three level-3 panels while the trust steps show", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info());
    show();
    await screen.findByText("https://mje-mac.tail4a2b.ts.net:4317");
    expect(titles()).toEqual(["Open the hive on your phone", "Trust the certificate once", "Add the hive to your home screen"]);
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  });

  it("leaves out the trust panel with a Tailscale certificate and an address", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info({ tailscaleCertificate: { validUntil: "2027-03-01T00:00:00Z" } }));
    show();
    await screen.findByText("https://mje-mac.tail4a2b.ts.net:4317");
    expect(titles()).toEqual(["Open the hive on your phone", "Add the hive to your home screen"]);
  });

  it("shows one panel while loading, and one with the error when the read fails", async () => {
    let fail: (e: Error) => void = () => {};
    vi.spyOn(api, "devices").mockReturnValue(new Promise((_, reject) => (fail = reject)));
    show();
    expect(await screen.findByText("Loading…")).toBeInTheDocument();
    expect(titles()).toEqual(["Open the hive on your phone"]);
    await act(async () => fail(new Error("Couldn't reach the hive.")));
    expect(titles()).toEqual(["Open the hive on your phone"]);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't reach the hive.");
  });

  it("shows a failed Copy in the first panel", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(info());
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    show();
    await screen.findByText("https://mje-mac.tail4a2b.ts.net:4317");
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't copy.");
    expect(alert.closest("section")).toHaveTextContent("Open the hive on your phone");
  });

  // docs/specs/2026-12-19-run-a-backend-on-linux.md: a Linux backend is named by its label, never "this Mac".
  describe("on a Linux backend", () => {
    it("names the machine by its label, and has no macOS firewall line", async () => {
      vi.spyOn(api, "devices").mockResolvedValue(info({ os: "linux" }));
      showOn("pc");
      expect(await screen.findByText(/On pc, its own page stays on http:\/\/localhost/)).toBeInTheDocument();
      expect(screen.getByText(/Made 2 Dec 2026 on pc, valid until 2 Dec 2036/)).toBeInTheDocument();
      expect(screen.queryByText(/macOS firewall/)).toBeNull();
      expect(screen.queryByText(/this Mac/i)).toBeNull();
    });

    it("says Tailscale isn't running on it", async () => {
      vi.spyOn(api, "devices").mockResolvedValue(info({ os: "linux", addresses: [] }));
      showOn("pc");
      expect(await screen.findByText(/Tailscale isn't running on pc, so the hive answers only pc\./)).toBeInTheDocument();
    });

    it("names the machine by the hive's name when it has one", async () => {
      vi.spyOn(api, "devices").mockResolvedValue(info({ os: "linux", addresses: [] }));
      showOn("pc", "Build box");
      expect(await screen.findByText(/Tailscale isn't running on Build box, so the hive answers only Build box\./)).toBeInTheDocument();
    });

    it("says this machine with no name and no label", async () => {
      vi.spyOn(api, "devices").mockResolvedValue(info({ os: "linux", addresses: [] }));
      showOn(null);
      expect(await screen.findByText(/Tailscale isn't running on this machine, so the hive answers only this machine\./)).toBeInTheDocument();
      expect(screen.getByText(/On this machine, its own page stays on/)).toBeInTheDocument();
      expect(screen.getByText(/Made 2 Dec 2026 on this machine/)).toBeInTheDocument();
    });

    it("reads a backend from before os as the Mac, and a macOS one labelled mac as this Mac", async () => {
      const { os: _os, ...old } = info();
      vi.spyOn(api, "devices").mockResolvedValue(old as DevicesInfo);
      const first = show();
      expect(await screen.findByText(/This Mac's own page stays on/)).toBeInTheDocument();
      expect(screen.getByText(/macOS firewall may ask once/)).toBeInTheDocument();
      first.unmount();
      vi.spyOn(api, "devices").mockResolvedValue(info());
      showOn("mac");
      expect(await screen.findByText(/Made 2 Dec 2026 on this Mac/)).toBeInTheDocument();
      expect(screen.getByText(/macOS firewall may ask once/)).toBeInTheDocument();
    });
  });
});
