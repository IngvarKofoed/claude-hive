// Moving a hive in Settings → Hives (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, Settings →
// Hives: Moving): the same grip, pointer drag, Space, arrows and Esc as moving a project on Home, for a list of two to
// five rows kept in this browser, so none of `useProjectReorder`'s folding, edge scrolling or saves to the hive. A drop
// writes `hive.backendOrder` through `saveOrder`, and every page that draws the hives follows at once.
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { saveOrder, type Backend } from "../../api/backend";
import { useReducedMotion } from "../animation";
import { dropIndex, moveTo } from "../projectReorder";

// How far the pointer moves before a press on a grip becomes a drag, so a click alone does nothing.
const DRAG_START = 4;

/** Every grip's `aria-describedby` line. */
export const HIVE_REORDER_HELP =
  "Press Space to pick the hive up, the up and down arrows to move it, Space to drop it, and Escape to put it back.";

/** What the live region says; `position` counts from 1. */
export const hiveSpoken = {
  pickedUp: (name: string, position: number, of: number) => `Picked up ${name}, ${position} of ${of}.`,
  moved: (name: string, position: number, of: number) => `${name}, ${position} of ${of}.`,
  dropped: (name: string, position: number, of: number) => `Dropped ${name}, ${position} of ${of}.`,
  back: (name: string, position: number, of: number) => `${name} is back, ${position} of ${of}.`,
};

interface Move {
  base: string;
  mode: "pointer" | "keys";
  /** The hives' bases in the order the list draws while the move is on. */
  preview: string[];
  settling: boolean;
}

interface Press {
  base: string;
  pointerId: number;
  startX: number;
  startY: number;
  lastY: number;
  started: boolean;
  /** The row's top and height when it was pressed. */
  top: number;
  height: number;
  /** Where the row's own place is now, without the drag's offset. */
  slot: number;
  /** The offset the row is drawn at, from its own place to under the pointer. */
  offset: number;
}

/** What a row's grip takes. */
export interface BackendGrip {
  ref: (element: HTMLButtonElement | null) => void;
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onBlur: (event: FocusEvent<HTMLButtonElement>) => void;
  describedBy: string;
  /** "Move Studio Mac". */
  label: string;
  /** Picked up with the keys, or dragged: the grip stays shown. */
  lifted: boolean;
}

export interface BackendReorder {
  /** The hives in the order to draw: the move's preview while one is on. */
  rows: Backend[];
  listProps: {
    ref: (element: HTMLElement | null) => void;
    "data-dragging": true | undefined;
    "data-takes-escape": true | undefined;
    "data-still": true | undefined;
  };
  rowRef: (base: string) => (element: HTMLElement | null) => void;
  /** A hive's grip; undefined while the list has fewer than two. */
  grip: (backend: Backend) => BackendGrip | undefined;
  /** The hive dragged with the pointer: its row follows the pointer. */
  draggingBase: string | null;
  /** The hive picked up with the keys: outlined and raised in place. */
  liftedBase: string | null;
  helpId: string;
  help: string;
  announcement: string;
}

/** `backends` is the list in the display order; `nameOf` is each hive's shown name, for the grip and the live region. */
export function useBackendReorder(backends: Backend[], nameOf: (backend: Backend) => string): BackendReorder {
  const still = useReducedMotion();
  const helpId = useId();
  const [move, setMoveState] = useState<Move | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const moveRef = useRef<Move | null>(null);
  const list = useRef<HTMLElement | null>(null);
  const rowEls = useRef(new Map<string, HTMLElement>());
  const grips = useRef(new Map<string, HTMLButtonElement>());
  const press = useRef<Press | null>(null);
  // Each row's top just before a change of order, for the slide (FLIP).
  const before = useRef<Map<string, number> | null>(null);
  // The grip that keeps the keyboard's focus once a move made with the keys ends.
  const keepFocus = useRef<string | null>(null);
  const settleTimer = useRef(0);
  const slideTimers = useRef(new Map<HTMLElement, number>());

  const bases = useMemo(() => backends.map((b) => b.base), [backends]);
  const byBase = useMemo(() => new Map(backends.map((b) => [b.base, b])), [backends]);
  const latest = useRef({ bases, byBase, nameOf, still });
  latest.current = { bases, byBase, nameOf, still };

  const setMove = useCallback((next: Move | null) => {
    moveRef.current = next;
    setMoveState(next);
  }, []);

  const c = useMemo(() => {
    const nameOfBase = (base: string) => {
      const backend = latest.current.byBase.get(base);
      return backend ? latest.current.nameOf(backend) : "";
    };
    const where = (order: string[], base: string) => ({ at: order.indexOf(base) + 1, of: order.length });
    const announce = (text: string) => setAnnouncement(text);

    const slideMs = () => {
      const element = list.current;
      if (latest.current.still || !element) return 0;
      const raw = getComputedStyle(element).getPropertyValue("--reorder-slide").trim();
      const value = parseFloat(raw);
      if (!Number.isFinite(value) || value <= 0) return 0;
      return raw.endsWith("ms") ? value : raw.endsWith("s") ? value * 1000 : value;
    };

    const snapshot = () => {
      const tops = new Map<string, number>();
      for (const [base, element] of rowEls.current) tops.set(base, element.getBoundingClientRect().top);
      before.current = tops;
    };

    const clearSlide = (element: HTMLElement) => {
      window.clearTimeout(slideTimers.current.get(element));
      slideTimers.current.delete(element);
      element.removeAttribute("data-sliding");
      element.style.removeProperty("--slide-from");
    };

    /** Draws the dragged row under the pointer: from its own place, by the offset to where the pointer has taken it. */
    const placeRow = () => {
      const p = press.current;
      const element = p ? rowEls.current.get(p.base) : undefined;
      if (!p || !element) return;
      p.offset = p.top + (p.lastY - p.startY) - p.slot;
      element.style.setProperty("--drag-y", `${p.offset}px`);
    };

    // Puts the dragged hive where the row's middle is among the others.
    const retarget = () => {
      const m = moveRef.current;
      const p = press.current;
      if (!m || m.mode !== "pointer" || m.settling || !p) return;
      const mid = p.top + (p.lastY - p.startY) + p.height / 2;
      const others = m.preview
        .filter((base) => base !== m.base)
        .flatMap((base) => {
          const element = rowEls.current.get(base);
          if (!element) return [];
          const rect = element.getBoundingClientRect();
          return [{ id: base, mid: rect.top + rect.height / 2 }];
        });
      const next = moveTo(m.preview, m.base, dropIndex(mid, others));
      if (next === m.preview) return;
      snapshot();
      setMove({ ...m, preview: next });
      const at = where(next, m.base);
      announce(hiveSpoken.moved(nameOfBase(m.base), at.at, at.of));
    };

    const stopListening = () => {
      window.removeEventListener("pointermove", onWindowMove);
      window.removeEventListener("pointerup", onWindowUp);
      window.removeEventListener("pointercancel", onWindowCancel);
      window.removeEventListener("keydown", onWindowKey, true);
    };

    const end = () => {
      stopListening();
      window.clearTimeout(settleTimer.current);
      const p = press.current;
      press.current = null;
      if (p) {
        const element = rowEls.current.get(p.base);
        element?.style.removeProperty("--drag-y");
        element?.removeAttribute("data-settling");
      }
      if (!moveRef.current) return;
      snapshot();
      setMove(null);
    };

    const drop = (byKey: boolean) => {
      const m = moveRef.current;
      if (!m || m.settling) return;
      const at = where(m.preview, m.base);
      announce(hiveSpoken.dropped(nameOfBase(m.base), at.at, at.of));
      const names = m.preview.flatMap((base) => latest.current.byBase.get(base)?.name ?? []);
      saveOrder(names);
      if (m.mode === "keys") {
        if (byKey) keepFocus.current = m.base;
        end();
        return;
      }
      stopListening();
      const ms = slideMs();
      const element = rowEls.current.get(m.base);
      if (ms > 0 && element) {
        // The row glides from under the pointer into its own place.
        setMove({ ...m, settling: true });
        void element.offsetHeight;
        element.setAttribute("data-settling", "");
        element.style.setProperty("--drag-y", "0px");
        settleTimer.current = window.setTimeout(end, ms);
        return;
      }
      end();
    };

    const back = (byKey: boolean) => {
      const m = moveRef.current;
      if (!m || m.settling) return;
      const at = where(latest.current.bases, m.base);
      announce(hiveSpoken.back(nameOfBase(m.base), at.at, at.of));
      if (byKey) keepFocus.current = m.base;
      end();
    };

    const startDrag = (p: Press) => {
      p.started = true;
      setMove({ base: p.base, mode: "pointer", preview: latest.current.bases.slice(), settling: false });
      try {
        grips.current.get(p.base)?.setPointerCapture?.(p.pointerId);
      } catch {
        // A pointer the browser no longer tracks: the window's listeners still follow it.
      }
      window.addEventListener("keydown", onWindowKey, true);
      const at = where(latest.current.bases, p.base);
      announce(hiveSpoken.pickedUp(nameOfBase(p.base), at.at, at.of));
      placeRow();
    };

    function onWindowMove(event: globalThis.PointerEvent) {
      const p = press.current;
      if (!p || event.pointerId !== p.pointerId) return;
      p.lastY = event.clientY;
      if (!p.started) {
        if (Math.hypot(event.clientX - p.startX, event.clientY - p.startY) < DRAG_START) return;
        startDrag(p);
        return;
      }
      placeRow();
      retarget();
    }

    function onWindowUp(event: globalThis.PointerEvent) {
      const p = press.current;
      if (!p || event.pointerId !== p.pointerId) return;
      if (p.started) drop(false);
      else {
        stopListening();
        press.current = null;
      }
    }

    function onWindowCancel(event: globalThis.PointerEvent) {
      const p = press.current;
      if (!p || event.pointerId !== p.pointerId) return;
      if (p.started) back(false);
      else {
        stopListening();
        press.current = null;
      }
    }

    function onWindowKey(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      back(false);
    }

    const onPointerDown = (base: string, event: PointerEvent<HTMLButtonElement>) => {
      if (moveRef.current || press.current || event.button !== 0) return;
      const element = rowEls.current.get(base);
      if (!element) return;
      const rect = element.getBoundingClientRect();
      press.current = {
        base,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastY: event.clientY,
        started: false,
        top: rect.top,
        height: rect.height,
        slot: rect.top,
        offset: 0,
      };
      window.addEventListener("pointermove", onWindowMove);
      window.addEventListener("pointerup", onWindowUp);
      window.addEventListener("pointercancel", onWindowCancel);
    };

    const onKeyDown = (base: string, event: KeyboardEvent<HTMLButtonElement>) => {
      const m = moveRef.current;
      // A held Space or Enter repeats: only the first press picks up or drops.
      const pick = (event.key === " " || event.key === "Enter") && !event.repeat;
      if (!m) {
        if (!pick || press.current) return;
        event.preventDefault();
        setMove({ base, mode: "keys", preview: latest.current.bases.slice(), settling: false });
        const at = where(latest.current.bases, base);
        announce(hiveSpoken.pickedUp(nameOfBase(base), at.at, at.of));
        return;
      }
      if (m.mode !== "keys" || m.base !== base) return;
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        const index = m.preview.indexOf(base) + (event.key === "ArrowUp" ? -1 : 1);
        if (index < 0 || index >= m.preview.length) return;
        snapshot();
        const next = moveTo(m.preview, base, index);
        setMove({ ...m, preview: next });
        announce(hiveSpoken.moved(nameOfBase(base), index + 1, next.length));
      } else if (pick) {
        event.preventDefault();
        drop(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        back(true);
      }
    };

    // Focus leaving the picked-up hive's grip drops it. A grip React moves while rearranging blurs for a moment and gets
    // its focus back before this runs.
    const onBlur = (base: string, _event: FocusEvent<HTMLButtonElement>) => {
      const m = moveRef.current;
      if (!m || m.mode !== "keys" || m.base !== base) return;
      queueMicrotask(() => {
        const now = moveRef.current;
        if (!now || now.mode !== "keys" || now.base !== base) return;
        if (document.activeElement === grips.current.get(base)) return;
        drop(false);
      });
    };

    return { clearSlide, slideMs, placeRow, end, onPointerDown, onKeyDown, onBlur };
  }, [setMove]);

  // After a change of order: the dragged row's new place, then each other row's slide from where it stood.
  useLayoutEffect(() => {
    const tops = before.current;
    if (!tops) return;
    before.current = null;
    const p = press.current;
    const dragged = p?.started ? p.base : null;
    const now = new Map<string, number>();
    for (const [base, element] of rowEls.current) {
      if (base === dragged) continue;
      c.clearSlide(element);
      now.set(base, element.getBoundingClientRect().top);
    }
    if (p && dragged) {
      const element = rowEls.current.get(dragged);
      if (element) {
        p.slot = element.getBoundingClientRect().top - p.offset;
        c.placeRow();
      }
    }
    const ms = c.slideMs();
    if (ms <= 0) return;
    for (const [base, element] of rowEls.current) {
      const old = tops.get(base);
      const top = now.get(base);
      if (old === undefined || top === undefined || Math.abs(old - top) < 1) continue;
      element.style.setProperty("--slide-from", `${old - top}px`);
      element.setAttribute("data-sliding", "from");
      void element.offsetHeight;
      element.setAttribute("data-sliding", "to");
      slideTimers.current.set(
        element,
        window.setTimeout(() => c.clearSlide(element), ms),
      );
    }
  });

  // The keyboard's focus stays on the moved hive's grip, through a rearrange and after the move ends.
  useLayoutEffect(() => {
    const m = moveRef.current;
    const base = m?.mode === "keys" ? m.base : keepFocus.current;
    keepFocus.current = null;
    if (!base) return;
    const grip = grips.current.get(base);
    const active = document.activeElement;
    if (grip && active !== grip && (active === null || active === document.body)) grip.focus({ preventScroll: true });
  });

  // Nothing outlives the list.
  useEffect(() => () => c.end(), [c]);

  const rows = useMemo(
    () => (move ? move.preview.flatMap((base) => byBase.get(base) ?? []) : backends),
    [move, byBase, backends],
  );

  const rowRefs = useRef(new Map<string, (element: HTMLElement | null) => void>());
  const rowRef = useCallback((base: string) => {
    let ref = rowRefs.current.get(base);
    if (!ref) {
      ref = (element) => {
        if (element) rowEls.current.set(base, element);
        else rowEls.current.delete(base);
      };
      rowRefs.current.set(base, ref);
    }
    return ref;
  }, []);

  const gripRefs = useRef(new Map<string, (element: HTMLButtonElement | null) => void>());
  const gripRef = useCallback((base: string) => {
    let ref = gripRefs.current.get(base);
    if (!ref) {
      ref = (element) => {
        if (element) grips.current.set(base, element);
        else grips.current.delete(base);
      };
      gripRefs.current.set(base, ref);
    }
    return ref;
  }, []);

  const grip = useCallback(
    (backend: Backend): BackendGrip | undefined =>
      backends.length < 2
        ? undefined
        : {
            ref: gripRef(backend.base),
            onPointerDown: (event) => c.onPointerDown(backend.base, event),
            onKeyDown: (event) => c.onKeyDown(backend.base, event),
            onBlur: (event) => c.onBlur(backend.base, event),
            describedBy: helpId,
            label: `Move ${nameOf(backend)}`,
            lifted: move?.base === backend.base,
          },
    [backends.length, gripRef, c, helpId, nameOf, move?.base],
  );

  const listRef = useCallback((element: HTMLElement | null) => {
    list.current = element;
  }, []);

  return {
    rows,
    listProps: {
      ref: listRef,
      "data-dragging": move?.mode === "pointer" ? true : undefined,
      "data-takes-escape": move ? true : undefined,
      "data-still": still ? true : undefined,
    },
    rowRef,
    grip,
    draggingBase: move?.mode === "pointer" ? move.base : null,
    liftedBase: move?.mode === "keys" ? move.base : null,
    helpId,
    help: HIVE_REORDER_HELP,
    announcement,
  };
}
