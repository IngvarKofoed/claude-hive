import { useEffect, useRef, useState } from "react";
import { LANES, type RoleInfo } from "@hive/shared";
import { usePhone } from "./phone";
import { roleName } from "./sessionWords";
import { Button } from "./ui/Button";
import { Sheet } from "./ui/Sheet";
import styles from "./RolePicker.module.css";

interface Props {
  /** The roles that don't have a group yet. */
  roles: RoleInfo[];
  /** Whether Every role is still free to add. */
  everyRole: boolean;
  projectName: string;
  disabled?: boolean;
  /** A pick: null is Every role. */
  onPick: (role: string | null) => void;
}

/**
 * Add rules for: a button that opens a list of roles, each with its name and line. Every role first, then a heading per
 * lane in board order, then Across lanes. Esc and a click outside close it; on the phone it opens in a Sheet.
 */
export function RolePicker({ roles, everyRole, projectName, disabled = false, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const phone = usePhone();
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || phone) return;
    const onDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, phone]);

  const sections: { label: string; roles: RoleInfo[] }[] = LANES.map((lane) => ({
    label: lane.name,
    roles: roles.filter((r) => r.lane === lane.id),
  }));
  sections.push({ label: "Across lanes", roles: roles.filter((r) => r.lane === null) });

  const pick = (role: string | null) => {
    setOpen(false);
    onPick(role);
  };

  const option = (key: string, name: string, line: string | null, role: string | null) => (
    <li key={key}>
      <Button className={styles.option} onClick={() => pick(role)}>
        <span className={styles.name}>{name}</span>
        {line ? <span className={styles.line}>{line}</span> : null}
      </Button>
    </li>
  );

  const list = (
    <div className={styles.sections}>
      {everyRole ? (
        <ul className={styles.options}>
          {option("@every", "Every role", `Every session in ${projectName}, whatever its role.`, null)}
        </ul>
      ) : null}
      {sections
        .filter((s) => s.roles.length > 0)
        .map((s) => (
          <section key={s.label} className={styles.section} aria-label={s.label}>
            <h4 className={styles.heading}>{s.label}</h4>
            <ul className={styles.options}>{s.roles.map((r) => option(r.name, roleName(r.name), r.description, r.name))}</ul>
          </section>
        ))}
    </div>
  );

  return (
    <div
      ref={wrapRef}
      className={styles.wrap}
      data-takes-escape={open && !phone ? true : undefined}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open || phone) return;
        event.stopPropagation();
        setOpen(false);
        wrapRef.current?.querySelector("button")?.focus();
      }}
    >
      <Button compact disabled={disabled} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>
        Choose… ▾
      </Button>
      {phone ? (
        <Sheet open={open} onClose={() => setOpen(false)} title="Add rules for">
          {list}
        </Sheet>
      ) : open ? (
        <div className={styles.popover} role="group" aria-label="Add rules for">
          {list}
        </div>
      ) : null}
    </div>
  );
}
