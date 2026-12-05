import { useEffect, useRef, useState, type RefObject } from "react";
import styles from "./StatusBarStrip.module.css";

/**
 * The strip behind the status bar, on the phone (docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md,
 * The status bar). The header pads its top by the status bar's inset, so its own color is behind the status bar while
 * it's at the top. On a page that scrolls the window the header scrolls away, and this strip, in the header's color with
 * its bottom line, takes its place behind the status bar: drawn once the header's bottom edge is above the inset, and
 * gone again when it's back.
 *
 * Hidden means not drawn, never drawn see-through: Safari 26 tints its status bar from a full-width fixed element at the
 * top edge, so the strip is in the DOM only while it shows. The inset comes from a zero-width probe inside the header,
 * `env(safe-area-inset-top)` tall, since `getPropertyValue` doesn't resolve `env()`. The header renders this only on the
 * phone and never while Home's header is clear.
 */
export function StatusBarStrip({ header }: { header: RefObject<HTMLElement | null> }) {
  const probeRef = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const probe = probeRef.current;
    const element = header.current;
    if (!probe || !element) return;
    let inset = 0;
    let current = false;
    const update = () => {
      const next = inset > 0 && element.getBoundingClientRect().bottom < inset;
      if (next === current) return;
      current = next;
      setShown(next);
    };
    const resize = () => {
      inset = probe.getBoundingClientRect().height;
      update();
    };
    resize();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", resize);
    };
  }, [header]);

  return (
    <>
      <span ref={probeRef} className={styles.probe} aria-hidden="true" data-status-bar-probe="" />
      {shown ? <div className={styles.strip} aria-hidden="true" data-status-bar-strip="" /> : null}
    </>
  );
}
