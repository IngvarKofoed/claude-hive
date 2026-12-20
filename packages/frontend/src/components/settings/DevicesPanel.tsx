import { useCallback, useEffect, useState } from "react";
import { encode } from "uqr";
import { machineWords, type DevicesInfo } from "@hive/shared";
import { useBackendInfos } from "../backendNames";
import { useBackend } from "../backendScope";
import { useHiveEvents, useStreamOpen } from "../../api/events";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import styles from "./DevicesPanel.module.css";

function day(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** The code of the first address as an SVG of cells, colored by the QR tokens. */
function Qr({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { border: 0 });
  const cells: { x: number; y: number }[] = [];
  data.forEach((row, y) => row.forEach((dark, x) => dark && cells.push({ x, y })));
  return (
    <svg className={styles.qr} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label={label}>
      {cells.map(({ x, y }) => (
        <rect key={`${x}:${y}`} x={x} y={y} width={1} height={1} />
      ))}
    </svg>
  );
}

/**
 * Settings' Other devices (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Settings): the Tailscale
 * address to open the hive at from a phone, the certificate to trust once, and the home-screen steps, as three
 * level-3 panels in Settings' Other devices group (docs/specs/2026-12-08-organize-settings.md). The same on the Mac and
 * on a device. It names the backend's own machine as `machineWords` does: "this Mac" on macOS, its name or label on Linux
 * (docs/specs/2026-12-19-run-a-backend-on-linux.md).
 */
export function DevicesPanel({ className }: { className?: string }) {
  const { api, backend } = useBackend();
  // The hive's own name first (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md), then its label; with
  // neither, `machineWords` says "this machine" on Linux.
  const said = useBackendInfos().infoOf(backend);
  const named = said?.name ?? backend.label ?? said?.label ?? null;
  const [info, setInfo] = useState<DevicesInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .devices()
      .then((next) => {
        setInfo(next);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn't read the devices."));
  }, []);
  useEffect(load, [load]);
  useStreamOpen(load);
  useHiveEvents((event) => {
    if (event.type === "devices.updated") load();
  });

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
    } catch {
      setError("Couldn't copy. Select the address and copy it by hand.");
    }
  }

  if (!info) {
    return (
      <Panel level={3} title="Open the hive on your phone" className={className}>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : (
          <p className={styles.muted}>Loading…</p>
        )}
      </Panel>
    );
  }

  const first = info.addresses[0];
  // Tailscale's own certificate needs nothing installed, so the hive's root matters only without one.
  const showTrust = !info.tailscaleCertificate || !first;
  // A device reaches the hive on its own port, which is the Mac's page's port too.
  const local = `http://localhost:${window.location.port || "80"}`;
  // A backend from before `os` reads as the Mac it then always was.
  const os = info.os ?? "macos";
  const machine = machineWords(os, named).this;

  return (
    <>
      <Panel level={3} title="Open the hive on your phone" className={className}>
        <div className={styles.grid}>
          <div className={styles.addrWrap}>
            {first ? (
              <div className={styles.addr}>
                <code>{first.url}</code>
                <Button compact onClick={() => void copy(first.url)}>
                  {copied === first.url ? "Copied" : "Copy"}
                </Button>
              </div>
            ) : (
              <p className={styles.muted}>
                Tailscale isn't running on {machine}, so the hive answers only {machine}.
              </p>
            )}
            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : null}
            <p className={styles.note}>
              The phone needs Tailscale: it reaches the hive only over your tailnet, never over Wi-Fi.{" "}
              {os === "macos"
                ? `This Mac's own page stays on ${local} and needs no Tailscale.`
                : `On ${machine}, its own page stays on ${local} and needs no Tailscale.`}
            </p>
            {info.tailscaleCertificate ? (
              <p className={styles.note}>
                Tailscale's certificate, from Let's Encrypt, valid until {day(info.tailscaleCertificate.validUntil)}: the
                phone needs nothing installed.
              </p>
            ) : info.tailscaleCertificateProblem ? (
              <p className={styles.note}>
                {info.tailscaleCertificateProblem} Until then, the phone has to trust the hive's own certificate (below).
              </p>
            ) : null}
            {info.listenProblems.map((problem) => (
              <p key={problem} className={styles.error} role="alert">
                {problem}
              </p>
            ))}
            {os === "macos" ? (
              <p className={styles.note}>
                The macOS firewall may ask once to let node accept incoming connections: allow it.
              </p>
            ) : null}
          </div>
          {first ? (
            <div>
              <Qr text={first.url} label="QR code for the Tailscale address" />
              <p className={styles.qrNote}>Tailscale address</p>
            </div>
          ) : null}
        </div>
      </Panel>

      {showTrust ? (
        <Panel level={3} title="Trust the certificate once" className={className}>
          <ol className={styles.steps}>
            <li>
              Open the address on the phone. Safari warns about the certificate: tap <b>Show Details</b>, then{" "}
              <b>visit this website</b>.
            </li>
            <li>
              On the phone, open Settings → Other devices in the hive and tap{" "}
              <a href={api.certificateHref}>Install the certificate</a>, then install it in iOS Settings → General → VPN
              &amp; Device Management.
            </li>
            <li>Compare the SHA-256 fingerprint iOS shows in the profile's details with the one below.</li>
            <li>Turn on full trust for "Claude Hive" in Settings → General → About → Certificate Trust Settings.</li>
          </ol>
          {info.certificate ? (
            <>
              <p className={styles.note}>
                Fingerprint: <code className={styles.fingerprint}>{info.certificate.fingerprint}</code>
              </p>
              <p className={styles.note}>
                Made {day(info.certificate.madeAt)} on {machine}, valid until {day(info.certificate.validUntil)}.
              </p>
            </>
          ) : null}
          {info.certificateProblem ? (
            <p className={styles.error} role="alert">
              {info.certificateProblem}
            </p>
          ) : null}
        </Panel>
      ) : null}

      <Panel level={3} title="Add the hive to your home screen" className={className}>
        <p className={styles.note}>The hive's notifications need iOS 16.4 or later.</p>
        <ol className={styles.steps}>
          <li>
            In Safari, open the address, tap Share › Add to Home Screen, keep Open as Web App on, and tap Add.
          </li>
          <li>Open Claude Hive from the home screen.</li>
          <li>In its Settings, under Notifications › This device, tap Turn on notifications and allow them.</li>
        </ol>
      </Panel>
    </>
  );
}
