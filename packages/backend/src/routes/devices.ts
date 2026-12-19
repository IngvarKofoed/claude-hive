// Other devices, over Tailscale (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md): who the page is,
// the root certificate for a phone to install, and what Settings' Other devices panel shows. There's no pairing: the
// hive listens only on loopback and Tailscale, so the tailnet decides who gets in. Other devices also says whether the
// Tailscale name has Tailscale's certificate, or why not (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md).
import type { Router } from "express";
import type { DeviceAddress, DeviceResponse, DevicesInfo, HostOs } from "@hive/shared";
import { isIP } from "node:net";
import { hostOs } from "../machine";
import type { AddressSnapshot } from "../net/addresses";
import { clientOf } from "../security";
import type { Certificates } from "../tls";
import type { TailscaleCert } from "../tls/tailscaleCert";
import { route } from "./route";

export interface DeviceParts {
  hivePort: number;
  addresses?: { snapshot(): AddressSnapshot };
  certificates?: Pick<Certificates, "rootDer" | "info" | "problem">;
  /** Tailscale's certificate for the Mac's Tailscale name: when it runs out, or why there's none. */
  tailscaleCert?: Pick<TailscaleCert, "info" | "problem">;
  listenProblems?: () => string[];
  /** The backend's OS, for the page's words about its machine: `hostOs()` when left out. */
  os?: HostOs;
}

const hostPart = (name: string) => (isIP(name) === 6 ? `[${name}]` : name);

/** Where a phone opens the hive: the Tailscale name, else its Tailscale IPv4, else its IPv6; none without Tailscale. */
export function deviceAddresses(snapshot: AddressSnapshot, port: number): DeviceAddress[] {
  const name = snapshot.tailscaleName ?? snapshot.addresses.find((a) => isIP(a) === 4) ?? snapshot.addresses[0];
  return name ? [{ url: `https://${hostPart(name)}:${port}` }] : [];
}

export function deviceRoutes(r: Router, parts: DeviceParts): void {
  r.get("/device", route((_req, res): DeviceResponse => ({ kind: clientOf(res).kind })));

  // The root as DER, which iOS installs as a profile and Android as a CA certificate.
  r.get("/certificate", (_req, res) => {
    const der = parts.certificates?.rootDer();
    if (!der) {
      res.status(404).json({ error: "The hive has no certificate yet." });
      return;
    }
    res.setHeader("Content-Type", "application/x-x509-ca-cert");
    res.setHeader("Content-Disposition", 'attachment; filename="Claude-Hive.cer"');
    res.setHeader("Cache-Control", "no-store");
    res.end(der);
  });

  // Settings' Other devices panel, the same on the Mac and on a device.
  r.get("/devices", route((): DevicesInfo => ({
    os: parts.os ?? hostOs(),
    addresses: parts.addresses ? deviceAddresses(parts.addresses.snapshot(), parts.hivePort) : [],
    certificate: parts.certificates?.info() ?? null,
    certificateProblem: parts.certificates?.problem() ?? null,
    listenProblems: parts.listenProblems?.() ?? [],
    tailscaleCertificate: parts.tailscaleCert?.info() ?? null,
    tailscaleCertificateProblem: parts.tailscaleCert?.problem() ?? null,
  })));
}
