// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Certificates: the address set, Tailscale alone.
import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import { AddressSet, parseTailscaleStatus, type AddressSnapshot, type TailscaleSelf } from "./addresses";

const info = (address: string, internal = false): NetworkInterfaceInfo =>
  ({ address, internal, family: address.includes(":") ? "IPv6" : "IPv4", netmask: "", mac: "", cidr: null }) as NetworkInterfaceInfo;

/** A Mac on home Wi-Fi, a VPN, an ISP's carrier-grade NAT and Tailscale at once. */
const interfaces = () => ({
  lo0: [info("127.0.0.1", true), info("::1", true)],
  en0: [info("192.168.1.24"), info("fe80::103c:b131:ffd1:b077"), info("2a02:aa7:4114:46b6:146e:f630:4643:fe5d"), info("fd9f::7")],
  en5: [info("100.70.1.2"), info("10.0.0.5")],
  utun5: [info("100.96.100.101"), info("fd7a:115c:a1e0::ce36:6466")],
});

const make = (tailscale: () => Promise<TailscaleSelf | null>, list = interfaces) =>
  new AddressSet({ timeoutMs: 50, readers: { interfaces: list, tailscale } });

describe("the address set", () => {
  it("keeps only Tailscale's own addresses and its name: no local-network address, carrier-grade NAT or .local name", async () => {
    const set = make(async () => ({ name: "MJE-Mac.tail4a2b.ts.net.", ips: ["100.96.100.101", "fd7a:115c:a1e0::ce36:6466"] }));
    await set.refresh();
    expect(set.snapshot()).toEqual({
      addresses: ["100.96.100.101", "fd7a:115c:a1e0::ce36:6466"],
      names: ["mje-mac.tail4a2b.ts.net", "100.96.100.101", "fd7a:115c:a1e0::ce36:6466"],
      tailscaleName: "mje-mac.tail4a2b.ts.net",
      certDomains: [],
    });
  });

  it("is empty while Tailscale isn't there, so the hive answers only the Mac", async () => {
    const set = make(async () => null);
    await set.refresh();
    expect(set.snapshot()).toEqual({ addresses: [], names: [], tailscaleName: null, certDomains: [] });
  });

  it("leaves out a Tailscale address that isn't on one of this Mac's interfaces", async () => {
    const set = make(async () => ({ name: null, ips: ["100.96.100.101", "100.99.1.1"] }));
    await set.refresh();
    expect(set.snapshot().addresses).toEqual(["100.96.100.101"]);
  });

  it("keeps the last addresses and name through a failed or timed-out read, and drops them when a read finds none", async () => {
    let tailscale: () => Promise<TailscaleSelf | null> = async () => ({ name: "mac.tail4a2b.ts.net", ips: ["100.96.100.101"] });
    const set = make(() => tailscale());
    await set.refresh();
    expect(set.snapshot().names).toEqual(["mac.tail4a2b.ts.net", "100.96.100.101"]);

    tailscale = async () => {
      throw new Error("Tailscale is stopped.");
    };
    await set.refresh();
    expect(set.snapshot().names).toEqual(["mac.tail4a2b.ts.net", "100.96.100.101"]);

    tailscale = () => new Promise(() => {}); // never answers
    await set.refresh();
    expect(set.snapshot().names).toEqual(["mac.tail4a2b.ts.net", "100.96.100.101"]);

    tailscale = async () => null;
    await set.refresh();
    expect(set.snapshot().names).toEqual([]);
  });

  it("drops a name the root couldn't vouch for", async () => {
    const set = make(async () => ({ name: "mac.example.com.", ips: [] }));
    await set.refresh();
    expect(set.snapshot().names).toEqual([]);
  });

  it("tells its subscribers only when the snapshot changes", async () => {
    let ips = ["100.96.100.101"];
    const set = make(async () => ({ name: null, ips }));
    const seen: AddressSnapshot[] = [];
    set.subscribe((s) => seen.push(s));
    await set.refresh();
    await set.refresh();
    expect(seen).toHaveLength(1);
    ips = ["100.96.100.101", "fd7a:115c:a1e0::ce36:6466"];
    await set.refresh();
    expect(seen.map((s) => s.addresses)).toEqual([["100.96.100.101"], ["100.96.100.101", "fd7a:115c:a1e0::ce36:6466"]]);
    ips = ["fd7a:115c:a1e0::ce36:6466", "100.96.100.101"];
    await set.refresh();
    expect(seen).toHaveLength(2);
  });

  // docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, The certificate for the Tailscale name.
  describe("CertDomains", () => {
    it("reads them from tailscale status --json: lowercase, without a trailing dot, [] when missing or null", () => {
      const status = (certDomains: unknown) => JSON.stringify({
        BackendState: "Running",
        CertDomains: certDomains,
        Self: { DNSName: "MJE-Mac.tail4a2b.ts.net.", TailscaleIPs: ["100.96.100.101"] },
      });
      expect(parseTailscaleStatus(status(["MJE-Mac.tail4a2b.ts.net."]))).toEqual({
        name: "MJE-Mac.tail4a2b.ts.net", ips: ["100.96.100.101"], certDomains: ["mje-mac.tail4a2b.ts.net"],
      });
      expect(parseTailscaleStatus(status(null)).certDomains).toEqual([]);
      expect(parseTailscaleStatus(JSON.stringify({ Self: { DNSName: "mac.tail4a2b.ts.net." } })).certDomains).toEqual([]);
      expect(parseTailscaleStatus(status(["b.tail4a2b.ts.net", 7, "", "A.tail4a2b.ts.net"])).certDomains).toEqual([
        "a.tail4a2b.ts.net", "b.tail4a2b.ts.net",
      ]);
    });

    it("tells the subscribers when only CertDomains change, and keeps them through a failed read", async () => {
      let certDomains: string[] = [];
      let fail = false;
      const set = make(async () => {
        if (fail) throw new Error("Tailscale is stopped.");
        return { name: "mac.tail4a2b.ts.net", ips: ["100.96.100.101"], certDomains };
      });
      const seen: AddressSnapshot[] = [];
      set.subscribe((s) => seen.push(s));
      await set.refresh();
      expect(seen.map((s) => s.certDomains)).toEqual([[]]);
      certDomains = ["MAC.tail4a2b.ts.net."];
      await set.refresh();
      expect(seen).toHaveLength(2);
      expect(seen[1]).toEqual({
        addresses: ["100.96.100.101"], names: ["mac.tail4a2b.ts.net", "100.96.100.101"], tailscaleName: "mac.tail4a2b.ts.net",
        certDomains: ["mac.tail4a2b.ts.net"],
      });
      fail = true;
      await set.refresh();
      expect(seen).toHaveLength(2);
      expect(set.snapshot().certDomains).toEqual(["mac.tail4a2b.ts.net"]);
      fail = false;
      certDomains = [];
      await set.refresh();
      expect(seen.map((s) => s.certDomains)).toEqual([[], ["mac.tail4a2b.ts.net"], []]);
    });
  });

  // docs/specs/2026-12-19-run-a-backend-on-linux.md, Words for the backend's own machine.
  it("names its own machine when the interfaces can't be read: this Mac on macOS, the label or this machine on Linux", async () => {
    const broken = () => {
      throw new Error("uv_interface_addresses failed");
    };
    const said = async (os: "macos" | "linux" | undefined, name: string | null) => {
      const logs: string[] = [];
      const set = new AddressSet({
        timeoutMs: 50, os, log: (m) => logs.push(m),
        readers: { interfaces: broken, tailscale: async () => ({ name, ips: ["100.96.100.101"] }) },
      });
      await set.refresh();
      return logs;
    };
    expect(await said("linux", "PC.tail4a2b.ts.net.")).toEqual(["Couldn't read pc's network interfaces: uv_interface_addresses failed"]);
    expect(await said("linux", null)).toEqual(["Couldn't read this machine's network interfaces: uv_interface_addresses failed"]);
    expect(await said("macos", "mac.tail4a2b.ts.net")).toEqual(["Couldn't read this Mac's network interfaces: uv_interface_addresses failed"]);
    // With no os given, it follows the host's own OS (hostOs()): this Mac on macOS, the label on Linux.
    expect(await said(undefined, "mac.tail4a2b.ts.net")).toEqual([
      process.platform === "darwin"
        ? "Couldn't read this Mac's network interfaces: uv_interface_addresses failed"
        : "Couldn't read mac's network interfaces: uv_interface_addresses failed",
    ]);
  });
});
