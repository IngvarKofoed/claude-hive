import { useEffect, useState, type FormEvent } from "react";
import { BACKEND, canPointElsewhere, switchBackend, tailnetName, type PageLocation } from "../../api/backend";
import { api } from "../../api/client";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { TextField } from "../ui/TextField";
import styles from "./BackendPanel.module.css";

const IP = /^(\d{1,3}(\.\d{1,3}){3}|\[.*\])$/;

/** The first address whose host is a name, not an IP: where to open the hive to use another backend. */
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

/**
 * Settings' Backend (docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md, Settings → Backend): which
 * hive this page talks to. On a page opened at a Tailscale name, a field takes another machine's name; on a page that
 * can't be let in elsewhere (localhost, an IP address) it says where to open the hive instead.
 */
export function BackendPanel({ className, page = window.location }: { className?: string; page?: PageLocation }) {
  const can = canPointElsewhere(page);
  const other = BACKEND.kind === "other" ? BACKEND : null;
  const [draft, setDraft] = useState(other?.name ?? "");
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
  }, [can]);

  if (!can) {
    return (
      <Panel level={3} title="This page's backend" className={className}>
        <p>
          This page always talks to the backend that served it. To use another backend,{" "}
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

  function save(event: FormEvent) {
    event.preventDefault();
    const typed = draft.trim();
    if (!typed) return switchBackend(null);
    const parsed = tailnetName(typed, page.hostname);
    if ("reason" in parsed) return setReason(parsed.reason);
    setReason(null);
    switchBackend(parsed.name === page.hostname.toLowerCase() ? null : parsed.name);
  }

  const suffix = page.hostname.split(".").slice(1).join(".");
  return (
    <Panel level={3} title="Which backend" className={className}>
      <form className={styles.form} onSubmit={save}>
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
          <Button type="submit" variant="primary">
            Save
          </Button>
          {other ? <Button onClick={() => switchBackend(null)}>Use this page's own backend</Button> : null}
        </div>
        {reason ? (
          <p className={styles.error} role="alert">
            {reason}
          </p>
        ) : null}
        <p className={styles.note}>Empty: the backend that served this page, {page.hostname}.</p>
      </form>
    </Panel>
  );
}
