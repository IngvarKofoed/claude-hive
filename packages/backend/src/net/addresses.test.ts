// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Certificates: the address set, Tailscale alone.
import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import { AddressSet, type AddressSnapshot, type TailscaleSelf } from "./addresses";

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
    });
  });

  it("is empty while Tailscale isn't there, so the hive answers only the Mac", async () => {
    const set = make(async () => null);
    await set.refresh();
    expect(set.snapshot()).toEqual({ addresses: [], names: [], tailscaleName: null });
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
});
