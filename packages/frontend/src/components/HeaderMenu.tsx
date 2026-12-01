import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { cantReach } from "./notifyProblems";
import { useNotifySettings } from "./notifySettings";
import styles from "./HeaderMenu.module.css";

/**
 * The ☰ disclosure at the end of the header (docs/specs/2026-11-27-role-prompts-page.md): links to Projects, Role
 * prompts and Settings.
 * It's a disclosure with a link in it, not an ARIA menu. The button looks current while a page behind it is open.
 */
export function HeaderMenu() {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const onRoles = pathname === "/roles" || pathname.startsWith("/roles/");
  const onProjects = pathname === "/projects";
  const onSettings = pathname === "/settings";
  const current = onRoles || onProjects || onSettings;
  const { settings } = useNotifySettings();
  const warning = cantReach(settings);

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
        <svg
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M3 5h14M3 10h14M3 15h14" />
        </svg>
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
            <Link to="/settings" className={styles.item} data-current={onSettings || undefined} data-warning={warning || undefined} onClick={() => setOpen(false)}>
              <span className={styles.itemName}>
                Settings
                {warning ? <span className={styles.hidden}> (notifications can't reach you)</span> : null}
              </span>
              <span className={styles.itemNote}>Theme and notifications</span>
            </Link>
          </li>
        </ul>
      )}
    </div>
  );
}
