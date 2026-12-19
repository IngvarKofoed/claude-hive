import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { ProjectIconCatalog, ProjectSummary } from "@hive/shared";
import { useBackend } from "./backendScope";
import { loadIconCatalog } from "./iconCatalog";
import { nameWords, searchIcons } from "./iconSearch";
import { usePhone, useTouch } from "./phone";
import { Button } from "./ui/Button";
import { LucideIcon } from "./ui/LucideIcon";
import { Sheet } from "./ui/Sheet";
import { TextField } from "./ui/TextField";
import styles from "./IconPicker.module.css";

interface Props {
  project: ProjectSummary;
  /** The project's stored icon name, or null. */
  current: string | null;
  onPick: (name: string) => void;
  onClose: () => void;
  /** The field's tile: a pick or a close puts the focus back on it. */
  anchor: RefObject<HTMLElement | null>;
}

type Load = { state: "loading" } | { state: "ready"; catalog: ProjectIconCatalog } | { state: "failed"; message: string };

const FALLBACK_COLUMNS = 8;
const number = new Intl.NumberFormat("en-US");

/**
 * The icon picker (docs/specs/2026-12-15-icons-for-projects.md, The picker): a search over Lucide's icons and a grid of
 * every match. A popover under the field's tile on the Mac, a full-height sheet on the phone. The grid is one Tab stop
 * with a roving tabindex; all cells render at once.
 */
export function IconPicker({ project, current, onPick, onClose, anchor }: Props) {
  const { api } = useBackend();
  const phone = usePhone();
  const touch = useTouch();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const searchId = useId();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [query, setQuery] = useState("");
  const [focusIndex, setFocusIndex] = useState(0);
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);

  function fetchCatalog() {
    setLoad({ state: "loading" });
    loadIconCatalog(api).then(
      (catalog) => setLoad({ state: "ready", catalog }),
      (err) => setLoad({ state: "failed", message: err instanceof Error ? err.message : "Try again." }),
    );
  }

  useEffect(() => {
    let current = true;
    loadIconCatalog(api).then(
      (catalog) => current && setLoad({ state: "ready", catalog }),
      (err) => current && setLoad({ state: "failed", message: err instanceof Error ? err.message : "Try again." }),
    );
    return () => {
      current = false;
    };
  }, [api]);

  const icons = load.state === "ready" ? load.catalog.icons : null;
  const results = useMemo(() => (icons ? searchIcons(icons, query) : []), [icons, query]);
  const hasWords = query.trim() !== "";

  // The roving stop: the current icon when it's among the results, else the first.
  useEffect(() => {
    const at = current ? results.findIndex((icon) => icon.name === current) : -1;
    setFocusIndex(at >= 0 ? at : 0);
  }, [results, current]);

  // The current icon is scrolled into view when the results first show.
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || results.length === 0) return;
    scrolled.current = true;
    const cell = gridRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (cell && typeof cell.scrollIntoView === "function") cell.scrollIntoView({ block: "nearest" });
  }, [results]);

  // The search takes the cursor on open, unless the page is used by touch.
  useEffect(() => {
    if (!touch) searchRef.current?.focus();
  }, [touch]);

  // A mousedown outside the popover closes it (the sheet has its scrim). The tile toggles it, so it's not outside.
  useEffect(() => {
    if (phone) return;
    function onDown(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || anchor.current?.contains(target)) return;
      onClose();
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [phone, anchor, onClose]);

  const close = () => {
    onClose();
    anchor.current?.focus();
  };
  const pick = (name: string) => {
    onPick(name);
    anchor.current?.focus();
  };

  function submit(event: { preventDefault(): void }) {
    event.preventDefault();
    const first = results[0];
    if (hasWords && first) pick(first.name);
  }

  const cells = () => Array.from(gridRef.current?.querySelectorAll<HTMLElement>("button") ?? []);

  function moveTo(index: number) {
    const all = cells();
    const next = Math.max(0, Math.min(all.length - 1, index));
    setFocusIndex(next);
    all[next]?.focus();
  }

  function columns(): number {
    const all = cells();
    const first = all[0];
    if (!first || first.offsetWidth === 0) return FALLBACK_COLUMNS;
    return Math.max(1, all.filter((cell) => cell.offsetTop === first.offsetTop).length);
  }

  function onGridKey(event: KeyboardEvent<HTMLElement>, index: number) {
    const cols = columns();
    switch (event.key) {
      case "ArrowRight":
        moveTo(index + 1);
        break;
      case "ArrowLeft":
        moveTo(index - 1);
        break;
      case "ArrowDown":
        moveTo(index + cols);
        break;
      case "ArrowUp":
        if (index < cols) searchRef.current?.focus();
        else moveTo(index - cols);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && results.length > 0) {
      event.preventDefault();
      moveTo(focusIndex);
    }
  }

  const q = query.trim();
  const count =
    load.state !== "ready"
      ? ""
      : !hasWords
        ? `All ${number.format(results.length)} icons, A to Z`
        : `${number.format(results.length)} ${results.length === 1 ? "icon matches" : "icons match"} “${q}”`;
  const shown = hovered ?? focused;

  const body = (
    <div ref={rootRef} className={styles.picker} data-project-color={project.color} data-phone={phone || undefined}>
      <form className={styles.search} onSubmit={submit}>
        <TextField
          ref={searchRef}
          id={searchId}
          className={styles.field}
          aria-label="Search Lucide's icons"
          placeholder="Search Lucide's icons"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKey}
        />
      </form>
      <p className={styles.count} aria-live="polite">
        {count}
      </p>
      {load.state === "loading" ? (
        <p className={styles.note}>Loading the icons…</p>
      ) : load.state === "failed" ? (
        <div className={styles.note} role="alert">
          <p>Couldn't load the icons: {load.message}</p>
          <Button compact onClick={fetchCatalog}>
            Try again
          </Button>
        </div>
      ) : results.length === 0 ? (
        <p className={styles.note}>No icon matches “{q}”. Try a shorter word.</p>
      ) : (
        <div ref={gridRef} className={styles.grid} role="group" aria-label="Icons">
          {results.map((icon, index) => (
            <button
              key={icon.name}
              type="button"
              className={styles.cell}
              aria-label={nameWords(icon.name)}
              aria-pressed={icon.name === current}
              tabIndex={index === focusIndex ? 0 : -1}
              onClick={() => pick(icon.name)}
              onKeyDown={(event) => onGridKey(event, index)}
              onFocus={() => {
                setFocusIndex(index);
                setFocused(icon.name);
              }}
              onBlur={() => setFocused(null)}
              onMouseEnter={() => setHovered(icon.name)}
              onMouseLeave={() => setHovered(null)}
            >
              <span className={styles.glyph}>
                <LucideIcon node={icon.node} />
              </span>
            </button>
          ))}
        </div>
      )}
      {phone ? null : (
        <p className={styles.foot}>
          <span className={styles.footName}>
            {shown ? (
              <>
                <code>{shown}</code> {shown === current ? "Its icon now" : "Click or press Enter to use it"}
              </>
            ) : null}
          </span>
          <span className={styles.license}>Lucide · ISC license</span>
        </p>
      )}
    </div>
  );

  if (phone) {
    return (
      <Sheet open onClose={close} title={`Icon for ${project.name}`} full>
        {body}
      </Sheet>
    );
  }
  return (
    <div
      className={styles.popover}
      data-takes-escape
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close();
      }}
    >
      {body}
    </div>
  );
}
