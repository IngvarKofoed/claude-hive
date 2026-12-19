import { useEffect, useState, type FormEvent } from "react";
import {
  BACKENDS,
  canPointElsewhere,
  otherNames,
  saveBackends,
  tailnetName,
  type Backend,
  type PageLocation,
} from "../../api/backend";
import { HttpError, apiFor } from "../../api/client";
import { useEveryReach, type BackendReach } from "../backendReach";
import { useBackend } from "../backendScope";
import { PENDING_REMOVALS_KEY, thisDevice } from "../push";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { TextField } from "../ui/TextField";
import styles from "./BackendPanel.module.css";

const IP = /^(\d{1,3}(\.\d{1,3}){3}|\[.*\])$/;

/** The first address whose host is a name, not an IP: where to open the hive to see every backend. */
function nameAddress(urls: string[]): string | null {
  for (const url of urls) {
    try {
      if (!IP.test(new URL(url).hostname)) return url;
    } catch {
      // Not a URL: skip it.
    }
  }
  return null;
}

/** What a listed backend's row says about whether it answers. */
function reachWords(reach: BackendReach | undefined): string {
  if (!reach || reach.reach === "checking") return "Checking…";
  if (reach.reach === "unreachable") return "Can't be reached";
  return reach.version ? `Answers · ${reach.version}` : "Answers";
}

function pendingList(): { origin: string; device: string }[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PENDING_REMOVALS_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as { origin: string; device: string }[]) : [];
  } catch {
    return [];
  }
}

function storePending(list: { origin: string; device: string }[]) {
  try {
    if (list.length) localStorage.setItem(PENDING_REMOVALS_KEY, JSON.stringify(list));
    else localStorage.removeItem(PENDING_REMOVALS_KEY);
  } catch {
    // Storage refuses: nothing to retry.
  }
}

/**
 * Removing a backend first drops this device there, waiting at most 3 s. A backend that doesn't answer in time keeps
 * the removal in storage for PushStartup to send again on each load.
 */
async function dropDeviceFrom(backend: Backend): Promise<void> {
  const device = thisDevice();
  if (!device) return;
  try {
    await apiFor(backend).deleteDevice(device.id, { timeoutMs: 3000 });
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return;
    storePending([...pendingList().filter((p) => !(p.origin === backend.origin && p.device === device.id)), { origin: backend.origin, device: device.id }]);
  }
}

/**
 * Settings' Backend (docs/specs/2026-12-19-several-backends-in-one-page.md, Settings → Backend): the hives this page
 * shows. On a page opened at a Tailscale name it lists them, the page's own first, with a field that adds another
 * machine; Add and Remove save the list and reload at Home. On a page that can't list others (localhost, an IP
 * address) it says where to open the hive instead.
 */
export function BackendPanel({ className, page = window.location }: { className?: string; page?: PageLocation }) {
  const can = canPointElsewhere(page);
  const { api } = useBackend();
  const every = useEveryReach();
  const [draft, setDraft] = useState("");
  const [reason, setReason] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (can) return;
    let live = true;
    api
      .devices()
      .then((info) => live && setAddress(nameAddress(info.addresses.map((a) => a.url))))
      .catch(() => live && setAddress(null));
    return () => {
      live = false;
    };
  }, [can, api]);

  if (!can) {
    return (
      <Panel level={3} title="This page's backend" className={className}>
        <p>
          This page shows only this Mac's hive. To see every backend,{" "}
          {address === undefined ? (
            "open the hive at its Tailscale name."
          ) : address ? (
            <>
              open the hive at <a href={address}>{address}</a>.
            </>
          ) : (
            "start Tailscale on this Mac and open the hive at its Tailscale name."
          )}
        </p>
      </Panel>
    );
  }

  const host = page.hostname.toLowerCase();
  const others = otherNames();

  function add(event: FormEvent) {
    event.preventDefault();
    const parsed = tailnetName(draft, page.hostname);
    if ("reason" in parsed) return setReason(parsed.reason);
    if (parsed.name === host) return setReason("That's this page's own backend, which is always in the list.");
    if (others.includes(parsed.name)) return setReason(`${parsed.name} is already in the list.`);
    setReason(null);
    // The machine is back in the list: a removal still waiting for it no longer applies.
    const origin = `https://${parsed.name}${page.port ? `:${page.port}` : ""}`;
    storePending(pendingList().filter((p) => p.origin !== origin));
    saveBackends([...others, parsed.name]);
  }

  const suffix = page.hostname.split(".").slice(1).join(".");
  return (
    <Panel level={3} title="Backends" className={className}>
      <ul className={styles.list}>
        {BACKENDS.map((backend) => (
          <li key={backend.base} className={styles.row}>
            <div className={styles.who}>
              <span className={styles.name}>{backend.name ?? page.hostname}</span>
              <span className={styles.reach}>
                {backend.own
                  ? "This page's own backend"
                  : reachWords(every.find((e) => e.backend.base === backend.base)?.reach)}
              </span>
            </div>
            {backend.own ? null : (
              <Button
                compact
                onClick={() =>
                  void dropDeviceFrom(backend).then(() => saveBackends(others.filter((name) => name !== backend.name)))
                }
              >
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      <form className={styles.form} onSubmit={add}>
        <label className={styles.label}>
          <span>Tailscale name</span>
          <TextField
            className={styles.field}
            value={draft}
            placeholder={suffix ? `studio, or studio.${suffix}` : "studio"}
            aria-invalid={reason ? true : undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              setReason(null);
            }}
          />
        </label>
        <div className={styles.actions}>
          <Button type="submit" variant="primary" disabled={!draft.trim()}>
            Add
          </Button>
        </div>
        {reason ? (
          <p className={styles.error} role="alert">
            {reason}
          </p>
        ) : null}
        <p className={styles.note}>Adding or removing a backend reloads the page on Home.</p>
      </form>
    </Panel>
  );
}
