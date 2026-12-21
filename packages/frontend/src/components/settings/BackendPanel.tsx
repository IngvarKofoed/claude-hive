import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { BACKEND_NAME_MAX, normalBackendName, UPDATE_REFUSALS, type BackendInfo, type UpdateInfo } from "@hive/shared";
import {
  canPointElsewhere,
  otherNames,
  ownBackend,
  saveBackends,
  tailnetName,
  type Backend,
  type PageLocation,
} from "../../api/backend";
import { HttpError, apiFor } from "../../api/client";
import { noteBackendInfo, shownName, useBackendInfos, useBackendNames } from "../backendNames";
import { useOrderedBackends } from "../backendOrder";
import { useBackendReach, useEveryReach, type BackendReach } from "../backendReach";
import { cantReachWords, useBackend } from "../backendScope";
import { useEveryBackend } from "../everyBackend";
import { markUpdating, useHiveUpdating } from "../hiveUpdates";
import { ConfirmRow } from "../ConfirmRow";
import { GripDots } from "../HomeProjectHeading";
import { PENDING_REMOVALS_KEY, thisDevice } from "../push";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { TextField } from "../ui/TextField";
import { behindWords, lastUpdateWords, oldVersionWords, updateQuestion } from "./updateWords";
import { useBackendReorder, type BackendGrip } from "./useBackendReorder";
import styles from "./BackendPanel.module.css";

const IP = /^(\d{1,3}(\.\d{1,3}){3}|\[.*\])$/;

/** How long a row says "Saved on studio" after a rename. */
const SAVED_MS = 4000;

/** The first address whose host is a name, not an IP: where to open the hive to see every hive. */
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

/** Why a hive that can't be reached may not answer (docs/specs/2026-12-21-quieter-can-t-reach-line.md). */
const UNREACHABLE_WHY =
  "It may be off, off your tailnet, on a version from before this one, or using a certificate this device doesn't trust. Its cards show as they were.";

/** What a listed hive's row says about whether it answers. */
function reachWords(reach: BackendReach | undefined): string {
  if (!reach || reach.reach === "checking") return "Checking…";
  if (reach.reach === "unreachable") return "Can't be reached";
  return "Answers";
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
 * Removing a hive first drops this device there, waiting at most 3 s. A hive that doesn't answer in time keeps the
 * removal in storage for PushStartup to send again on each load.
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

/** Another hive in the list, as the duplicate check sees it: its label and the name it shows, without a label after. */
interface Taken {
  base: string;
  label: string;
  shown: string;
}

/** Why a rename is refused before any request, or null: the rule's words, or a name another hive already shows. */
function refusal(draft: string, backend: Backend, taken: Taken[]): { name: string | null } | { reason: string } {
  const normal = normalBackendName(draft);
  if (!normal.ok) return { reason: normal.error };
  if (normal.name === null) return { name: null };
  const wanted = normal.name.toLowerCase();
  const clash = taken.find((t) => t.base !== backend.base && t.shown.toLowerCase() === wanted);
  if (clash) return { reason: `${clash.label} is already called “${clash.shown}”. Pick another name.` };
  return { name: normal.name };
}

/** What a row knows of its hive's Update: nothing yet, a hive from before Update (404), or its info. */
export type UpdateState = "loading" | "old" | UpdateInfo;

/** Every listed hive's `GET /api/update`, read again on each stream open; a 404 reads "old", any other failure keeps what it had. */
function useEveryUpdateInfo(): (backend: Backend) => UpdateState {
  const slices = useEveryBackend<UpdateInfo | "old">(
    async (api) => {
      try {
        return await api.updateInfo();
      } catch (err) {
        if (err instanceof HttpError && err.status === 404) return "old";
        throw err;
      }
    },
    () => false,
  );
  return (backend) => slices.find((s) => s.backend.base === backend.base)?.data ?? "loading";
}

interface RowProps {
  update: UpdateState;
  backend: Backend;
  info: BackendInfo | null;
  /** The hive's full Tailscale name, for the muted line. */
  fullName: string | null;
  /** What the muted line says after the Tailscale name: "This page's own hive", or the hive's reach. */
  status: string;
  taken: Taken[];
  grip?: BackendGrip;
  rowRef?: (element: HTMLElement | null) => void;
  dragging?: boolean;
  lifted?: boolean;
  onRemove?: () => void;
}

/**
 * One hive in Settings → Hives (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, Settings → Hives): its
 * grip, its name in bold over a muted line, Rename and Remove. Rename swaps the name for a field, and the PUT keeps the
 * name on the hive.
 */
function HiveRow({ update, backend, info, fullName, status, taken, grip, rowRef, dragging, lifted, onRemove }: RowProps) {
  const shown = shownName(backend, info);
  const label = backend.label ?? info?.label ?? null;
  const reach = useBackendReach(backend);
  const unreachable = reach.reach === "unreachable";
  const updating = useHiveUpdating(backend);
  const [asking, setAsking] = useState<string | null>(null);
  const [pressing, setPressing] = useState(false);
  const [posting, setPosting] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [why, setWhy] = useState(false);
  const whyId = useId();
  const renameRef = useRef<HTMLButtonElement>(null);
  const focusRename = useRef(false);
  const savedTimer = useRef(0);

  useEffect(() => () => window.clearTimeout(savedTimer.current), []);
  useEffect(() => {
    if (editing || !focusRename.current) return;
    focusRename.current = false;
    renameRef.current?.focus();
  }, [editing]);

  function open() {
    setDraft(info?.name ?? "");
    setError(null);
    setEditing(true);
  }

  function close() {
    focusRename.current = true;
    setEditing(false);
    setError(null);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const checked = refusal(draft, backend, taken);
    if ("reason" in checked) return setError(checked.reason);
    setSaving(true);
    setError(null);
    try {
      const answer = await apiFor(backend).setBackendName(checked.name);
      noteBackendInfo(backend, answer);
      close();
      setSaved(true);
      window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => setSaved(false), SAVED_MS);
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) {
        setError(`${label ?? "This hive"} runs an older version of the hive. Update it to rename it.`);
      } else if (err instanceof HttpError) setError(err.message);
      else setError(cantReachWords(shown));
    } finally {
      setSaving(false);
    }
  }

  const info_ = update !== "loading" && update !== "old" ? update : null;
  const updateReason = updating
    ? "Updating…"
    : unreachable
      ? cantReachWords(shown)
      : update === "old"
        ? oldVersionWords(label ?? shown)
        : (info_?.refusal ?? null);

  async function pressUpdate() {
    if (pressing) return;
    setPressing(true);
    setUpdateError(null);
    try {
      const fresh = await apiFor(backend).updateInfo();
      if (fresh.refusal) setUpdateError(fresh.refusal);
      else setAsking(updateQuestion(shown, fresh.running));
    } catch (err) {
      setUpdateError(err instanceof HttpError ? err.message : cantReachWords(shown));
    } finally {
      setPressing(false);
    }
  }

  async function confirmUpdate() {
    if (posting) return;
    setPosting(true);
    try {
      const started = await apiFor(backend).startUpdate();
      markUpdating(backend, started.startedAt);
      setAsking(null);
    } catch (err) {
      setAsking(null);
      setUpdateError(err instanceof HttpError ? err.message : cantReachWords(shown));
    } finally {
      setPosting(false);
    }
  }

  function onFormKey(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  const line = [fullName, updating ? "Updating…" : saved ? (label ? `Saved on ${label}` : "Saved") : status]
    .filter(Boolean)
    .join(" · ");
  const version = info_?.version ?? reach.version;
  const versionLine =
    update === "loading" ? version : [version, info_ ? behindWords(info_.behind) : null].filter(Boolean).join(" · ");
  const lastLine = lastUpdateWords(info_?.last ?? null);
  // Why Update is greyed, in the row too, unless the line above already says it: Updating…, can't be reached, or Up to date.
  const shownReason =
    updateReason && !updating && !unreachable && updateReason !== UPDATE_REFUSALS.upToDate ? updateReason : null;
  return (
    <li ref={rowRef} className={styles.row} data-dragging={dragging || undefined} data-lifted={lifted || undefined}>
      {grip ? (
        <button
          type="button"
          ref={grip.ref}
          className={styles.grip}
          aria-label={grip.label}
          title="Drag to change the order of hives"
          aria-describedby={grip.describedBy}
          data-lifted={grip.lifted || undefined}
          onPointerDown={grip.onPointerDown}
          onKeyDown={grip.onKeyDown}
          onBlur={grip.onBlur}
        >
          <GripDots className={styles.dots} />
        </button>
      ) : null}
      {editing ? (
        <form className={styles.rename} onSubmit={(event) => void save(event)} onKeyDown={onFormKey} data-takes-escape>
          <div className={styles.renameRow}>
            <TextField
              className={styles.field}
              value={draft}
              maxLength={BACKEND_NAME_MAX}
              placeholder={label ?? undefined}
              aria-label={`Name for ${label ?? "this hive"}`}
              aria-invalid={error ? true : undefined}
              autoFocus
              onChange={(event) => {
                setDraft(event.target.value);
                setError(null);
              }}
            />
            <Button type="submit" variant="primary" compact disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button compact onClick={close} disabled={saving}>
              Cancel
            </Button>
          </div>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          <p className={styles.hint}>
            {label
              ? `Kept on ${label}, so every device shows it. Leave it empty to show ${label}.`
              : "Kept on this hive, so every device shows it."}
          </p>
        </form>
      ) : (
        <>
          <div className={styles.who}>
            <span className={styles.name}>{shown}</span>
            <span className={styles.reach}>{line}</span>
            {versionLine ? <span className={styles.reach}>{versionLine}</span> : null}
            {lastLine ? <span className={styles.reach}>{lastLine}</span> : null}
            {shownReason ? <span className={styles.reach}>{shownReason}</span> : null}
            {unreachable && !updating && !backend.own ? (
              <>
                <span className={styles.openLine}>
                  <a href={backend.origin} target="_blank" rel="noopener noreferrer" className={styles.open}>
                    Open it
                  </a>
                  <button
                    type="button"
                    className={styles.whyButton}
                    aria-expanded={why}
                    aria-controls={whyId}
                    onClick={() => setWhy(!why)}
                  >
                    Why?
                  </button>
                </span>
                {why ? (
                  <p id={whyId} className={styles.why}>
                    {UNREACHABLE_WHY}
                  </p>
                ) : null}
              </>
            ) : null}
          </div>
          <div className={styles.buttons}>
            <Button
              ref={renameRef}
              compact
              disabled={unreachable || updating}
              title={unreachable ? cantReachWords(shown) : updating ? "Updating…" : undefined}
              onClick={open}
            >
              Rename
            </Button>
            <Button
              compact
              disabled={updateReason !== null || pressing || asking !== null}
              title={updateReason ?? undefined}
              onClick={() => void pressUpdate()}
            >
              Update
            </Button>
            {onRemove ? (
              <Button compact onClick={onRemove}>
                Remove
              </Button>
            ) : null}
          </div>
        </>
      )}
      {updateError ? (
        <p className={styles.error} role="alert">
          {updateError}
        </p>
      ) : null}
      {asking !== null ? (
        <div className={styles.confirm}>
          <ConfirmRow
            action={{ label: "Update", confirm: asking }}
            busy={posting}
            busyLabel="Updating…"
            onConfirm={() => void confirmUpdate()}
            onCancel={() => setAsking(null)}
          />
        </div>
      ) : null}
    </li>
  );
}

/**
 * The Mac's `localhost` page, and any page that can't list others: this page's hive alone, with Rename, and where to
 * open the hive to see every hive.
 */
function ThisPagesHive({ className }: { className?: string }) {
  const { api } = useBackend();
  const own = ownBackend();
  const { infoOf } = useBackendInfos();
  const updateOf = useEveryUpdateInfo();
  const [address, setAddress] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    api
      .devices()
      .then((info) => live && setAddress(nameAddress(info.addresses.map((a) => a.url))))
      .catch(() => live && setAddress(null));
    return () => {
      live = false;
    };
  }, [api]);

  const host = address ? new URL(address).hostname : null;
  return (
    <Panel level={3} title="This page's hive" className={className}>
      <ul className={styles.list}>
        <HiveRow update={updateOf(own)} backend={own} info={infoOf(own)} fullName={host} status="This page's own hive" taken={[]} />
      </ul>
      <p className={styles.note}>
        This page shows only this Mac's hive. To see every hive,{" "}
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

/**
 * Settings → Hives (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, Settings → Hives; first built in
 * docs/specs/2026-12-19-several-backends-in-one-page.md): the hives this page shows, in your order. On a page opened at
 * a Tailscale name it lists them, each with Rename, a grip to move it and Remove but on the page's own, and a field
 * that adds another machine; Add and Remove save the list and reload at Home. On a page that can't list others
 * (localhost, an IP address) it shows this page's hive alone.
 */
export function BackendPanel({ className, page = window.location }: { className?: string; page?: PageLocation }) {
  if (!canPointElsewhere(page)) return <ThisPagesHive className={className} />;
  return <HivesOnThisPage className={className} page={page} />;
}

function HivesOnThisPage({ className, page }: { className?: string; page: PageLocation }) {
  const ordered = useOrderedBackends();
  const every = useEveryReach();
  const { infoOf } = useBackendInfos();
  const updateOf = useEveryUpdateInfo();
  const { nameOf } = useBackendNames();
  const move = useBackendReorder(ordered, nameOf);
  const [draft, setDraft] = useState("");
  const [reason, setReason] = useState<string | null>(null);

  const host = page.hostname.toLowerCase();
  const others = otherNames();
  const taken: Taken[] = ordered.map((backend) => ({
    base: backend.base,
    label: backend.label ?? infoOf(backend)?.label ?? "this hive",
    shown: shownName(backend, infoOf(backend)),
  }));

  function add(event: FormEvent) {
    event.preventDefault();
    const parsed = tailnetName(draft, page.hostname);
    if ("reason" in parsed) return setReason(parsed.reason);
    if (parsed.name === host) return setReason("That's this page's own hive, which is always in the list.");
    if (others.includes(parsed.name)) return setReason(`${parsed.name} is already in the list.`);
    setReason(null);
    // The machine is back in the list: a removal still waiting for it no longer applies.
    const origin = `https://${parsed.name}${page.port ? `:${page.port}` : ""}`;
    storePending(pendingList().filter((p) => p.origin !== origin));
    saveBackends([...others, parsed.name]);
  }

  const suffix = page.hostname.split(".").slice(1).join(".");
  const several = ordered.length > 1;
  return (
    <Panel level={3} title="Hives on this page" className={className}>
      <ul className={styles.list} {...move.listProps}>
        {move.rows.map((backend) => (
          <HiveRow
            key={backend.base}
            update={updateOf(backend)}
            backend={backend}
            info={infoOf(backend)}
            fullName={backend.name ?? page.hostname}
            status={
              backend.own
                ? "This page's own hive"
                : reachWords(every.find((e) => e.backend.base === backend.base)?.reach)
            }
            taken={taken}
            grip={move.grip(backend)}
            rowRef={move.rowRef(backend.base)}
            dragging={move.draggingBase === backend.base}
            lifted={move.liftedBase === backend.base}
            onRemove={
              backend.own
                ? undefined
                : () =>
                    void dropDeviceFrom(backend).then(() => saveBackends(others.filter((name) => name !== backend.name)))
            }
          />
        ))}
      </ul>
      {several ? (
        <>
          <p id={move.helpId} className={styles.hidden}>
            {move.help}
          </p>
          <p aria-live="polite" className={styles.hidden}>
            {move.announcement}
          </p>
        </>
      ) : null}
      <p className={styles.note}>
        {several
          ? "Drag a hive by its handle to change the order. Home, the Board and every list on this page follow it, and this browser keeps it. "
          : ""}
        A name is kept on its hive, so every device shows it.
      </p>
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
        <p className={styles.note}>Adding or removing a hive reloads the page on Home.</p>
      </form>
    </Panel>
  );
}
