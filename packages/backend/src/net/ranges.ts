// Tailscale's own ranges: the only addresses the hive listens on for other devices, and the root certificate's only
// permitted IP ranges (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Certificates).
import { BlockList, isIP } from "node:net";

/**
 * Tailscale's own ranges, 100.64.0.0/10 and fd7a:115c:a1e0::/48: the only addresses the hive listens on for other
 * devices, and the only IP ranges its root certificate may vouch for.
 */
export const PERMITTED_RANGES: { net: string; prefix: number; type: "ipv4" | "ipv6" }[] = [
  { net: "100.64.0.0", prefix: 10, type: "ipv4" },
  { net: "fd7a:115c:a1e0::", prefix: 48, type: "ipv6" },
];

const permitted = new BlockList();
for (const r of PERMITTED_RANGES) permitted.addSubnet(r.net, r.prefix, r.type);

const family = (ip: string): "ipv4" | "ipv6" | null => {
  const v = isIP(ip);
  return v === 4 ? "ipv4" : v === 6 ? "ipv6" : null;
};

/** Whether an address is in Tailscale's ranges; IPv4-mapped IPv6 addresses count as their IPv4 address. */
export function isTailscale(ip: string): boolean {
  const f = family(stripZone(ip));
  return f !== null && permitted.check(stripZone(ip), f);
}

/** Whether the root may vouch for an address: Tailscale's alone. */
export const isPermitted = isTailscale;

/** The loopback addresses a socket from this Mac's own page arrives from. */
export function isLoopback(ip: string | undefined): boolean {
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
}

/** `fe80::1%en0` → `fe80::1`: a scope id isn't part of the address. */
function stripZone(ip: string): string {
  const i = ip.indexOf("%");
  return i < 0 ? ip : ip.slice(0, i);
}
