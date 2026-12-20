import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { APP_VERSION } from "@hive/shared";
import { useBinCount } from "./binCount";
import { useAddProject } from "./addProjectContext";
import { cantReach } from "./notifyProblems";
import { useSharedNotifySettings } from "./notifySettings";
import { usePhone } from "./phone";
import { ProjectFilter } from "./ProjectFilter";
import { Sheet } from "./ui/Sheet";
import { UsageMeter } from "./UsageMeter";
import styles from "./HeaderMenu.module.css";

function MenuIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M3 5h14M3 10h14M3 15h14" />
    </svg>
  );
}

/** The phone sheet's open state, held by the header so its usage meter can open the sheet too. */
interface SheetState {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * The ☰ disclosure at the end of the header (docs/specs/2026-11-27-role-prompts-page.md): links to Projects, Role
 * prompts, Stats and Settings.
 * It's a disclosure with a link in it, not an ARIA menu. The button looks current while a page behind it is open.
 * On the phone it opens a sheet with what the header has no room for: the Board, the Projects filter, opening in
 * place, the usage meter's rows with Retry all while the limit holds and the signed-in subscription, then Projects,
 * Role prompts, Settings and the version (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md). The meter
 * also shows in the phone's header, whose red note opens this sheet, so the header holds its open state
 * (docs/specs/2026-12-06-usage-on-the-phone.md). The Mac's list keeps its own.
 */
export function HeaderMenu({ open, onOpenChange }: SheetState) {
  return usePhone() ? <PhoneMenu open={open} onOpenChange={onOpenChange} /> : <DesktopMenu />;
}

function PhoneMenu({ open, onOpenChange: setOpen }: SheetState) {
  const { pathname } = useLocation();
  const onBoard = pathname === "/board";
  const onRoles = pathname === "/roles" || pathname.startsWith("/roles/");
  const onProjects = pathname === "/projects";
  const onStats = pathname === "/stats";
  const onSettings = pathname === "/settings";
  const onBin = pathname === "/bin";
  const binCount = useBinCount();
  // The mark shows while a device whose switch is on has a failure or an ended subscription, on any backend.
  const { shared, perBackend } = useSharedNotifySettings();
  const warning = cantReach(perBackend, shared);
  const close = () => setOpen(false);

  // The Add project dialog is drawn only in this sheet's Projects filter, so a page's "Add project…" link (an empty
  // Home, the Board, Projects, New idea) opens the sheet with the dialog in place. A sheet opened for the dialog closes
  // with it, after Add or Cancel; closing the sheet first closes the dialog too, as the filter leaves.
  const { open: adding } = useAddProject();
  const openedForAdding = useRef(false);
  useEffect(() => {
    if (adding && !open) {
      openedForAdding.current = true;
      setOpen(true);
    } else if (!adding && openedForAdding.current) {
      openedForAdding.current = false;
      setOpen(false);
    }
    // Only the dialog's own changes drive this: the sheet's state is read, never followed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding]);

  return (
    <>
      <button
        type="button"
        className={styles.button}
        aria-label={warning ? "More: notifications can't reach you" : "More"}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-current={onBoard || onRoles || onProjects || onStats || onSettings || onBin || undefined}
        data-warning={warning || undefined}
        onClick={() => setOpen(true)}
      >
        <MenuIcon />
      </button>
      <Sheet
        open={open}
        onClose={() => {
          openedForAdding.current = false;
          close();
        }}
        title="Menu"
      >
        <Link to="/board" className={styles.sheetItem} data-current={onBoard || undefined} onClick={close}>
          Board
        </Link>
        <ProjectFilter inline />
        {/* The meter's link opens Usage: the sheet closes with it, and stays open for Retry all. */}
        <div className={styles.sheetMeter} onClick={(event) => (event.target as Element).closest("a") && close()}>
          <UsageMeter layout="rows" />
        </div>
        <hr className={styles.sheetRule} />
        <Link to="/projects" className={styles.sheetItem} data-current={onProjects || undefined} onClick={close}>
          Projects
        </Link>
        <Link to="/roles" className={styles.sheetItem} data-current={onRoles || undefined} onClick={close}>
          Role prompts
        </Link>
        <Link to="/stats" className={styles.sheetItem} data-current={onStats || undefined} onClick={close}>
          <span className={styles.itemName}>Stats</span>
          <span className={styles.sheetNote}>What every role costs, and what the check roles catch</span>
        </Link>
        <Link to="/settings" className={styles.sheetItem} data-current={onSettings || undefined} data-warning={warning || undefined} onClick={close}>
          <span className={styles.itemName}>
            Settings
            {warning ? <span className={styles.hidden}> (notifications can't reach you)</span> : null}
          </span>
        </Link>
        <Link to="/bin" className={styles.sheetItem} data-current={onBin || undefined} onClick={close}>
          <span className={styles.itemName}>
            Bin
            {binCount > 0 ? <span className={styles.itemCount}> {binCount}</span> : null}
          </span>
          <span className={styles.sheetNote}>Cards deleted in the last hour</span>
        </Link>
        <p className={styles.sheetVersion}>
          {APP_VERSION}
        </p>
      </Sheet>
    </>
  );
}

function DesktopMenu() {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const onRoles = pathname === "/roles" || pathname.startsWith("/roles/");
  const onProjects = pathname === "/projects";
  const onStats = pathname === "/stats";
  const onSettings = pathname === "/settings";
  const onBin = pathname === "/bin";
  const binCount = useBinCount();
  const current = onRoles || onProjects || onStats || onSettings || onBin;
  // The mark shows while a device whose switch is on has a failure or an ended subscription, on any backend.
  const { shared, perBackend } = useSharedNotifySettings();
  const warning = cantReach(perBackend, shared);

  // A click anywhere outside closes it.
  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  return (
    <div
      ref={wrapRef}
      className={styles.wrap}
      // Open, it takes Esc before the chat does (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md).
      data-takes-escape={open || undefined}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
        wrapRef.current?.querySelector("button")?.focus();
      }}
    >
      <button
        type="button"
        className={styles.button}
        aria-label={warning ? "More: notifications can't reach you" : "More"}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        data-current={current || undefined}
        data-warning={warning || undefined}
        onClick={() => setOpen(!open)}
      >
        <MenuIcon />
      </button>
      {open && (
        <ul id={listId} className={styles.list}>
          <li>
            <Link to="/projects" className={styles.item} data-current={onProjects || undefined} onClick={() => setOpen(false)}>
              <span className={styles.itemName}>Projects</span>
              <span className={styles.itemNote}>Colors, rulebooks, trust and removing a project</span>
            </Link>
          </li>
          <li>
            <Link to="/roles" className={styles.item} data-current={onRoles || undefined} onClick={() => setOpen(false)}>
              <span className={styles.itemName}>Role prompts</span>
              <span className={styles.itemNote}>What each lane's sessions are told</span>
            </Link>
          </li>
          <li>
            <Link to="/stats" className={styles.item} data-current={onStats || undefined} onClick={() => setOpen(false)}>
              <span className={styles.itemName}>Stats</span>
              <span className={styles.itemNote}>What every role costs, and what the check roles catch</span>
            </Link>
          </li>
          <li>
            <Link to="/settings" className={styles.item} data-current={onSettings || undefined} data-warning={warning || undefined} onClick={() => setOpen(false)}>
              <span className={styles.itemName}>
                Settings
                {warning ? <span className={styles.hidden}> (notifications can't reach you)</span> : null}
              </span>
              <span className={styles.itemNote}>Hives, theme and notifications</span>
            </Link>
          </li>
          <li>
            <Link to="/bin" className={styles.item} data-current={onBin || undefined} onClick={() => setOpen(false)}>
              <span className={styles.itemName}>
                Bin
                {binCount > 0 ? <span className={styles.itemCount}> {binCount}</span> : null}
              </span>
              <span className={styles.itemNote}>Cards deleted in the last hour</span>
            </Link>
          </li>
        </ul>
      )}
    </div>
  );
}
