/**
 * The page's side of the Mac app (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md, The bridge and On
 * the page): `window.hiveDesktop`, which the app's preload puts on the page and no browser has, and DesktopStartup,
 * which hands the backends' `notification.show` events to it and keeps the Dock badge.
 */
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import type { HiveDesktopBridge } from "@hive/shared";
import { apiFor } from "../api/client";
import { subscribeEvery } from "../api/events";
import { useForYou } from "./forYou";
import { thisDevice } from "./pushDevice";

declare global {
  interface Window {
    hiveDesktop?: HiveDesktopBridge;
  }
}

/** The app's bridge, or null in any browser. */
export function desktopBridge(): HiveDesktopBridge | null {
  return typeof window !== "undefined" && window.hiveDesktop ? window.hiveDesktop : null;
}

/** The page runs inside the Mac app. */
export function isDesktopApp(): boolean {
  return desktopBridge() !== null;
}

/**
 * Renders nothing, and does nothing outside the app. In it: the Dock badge follows Home's count; a `notification.show`
 * for this device, from any backend, goes to the app's `notify` and the answer is posted back to that backend; and a
 * notification's click opens its path in the page.
 */
export function DesktopStartup(): null {
  const bridge = desktopBridge();
  const { items } = useForYou();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const count = items.length;

  useEffect(() => {
    bridge?.setBadge(count);
  }, [bridge, count]);

  useEffect(() => {
    if (!bridge) return;
    const offEvents = subscribeEvery((event, backend) => {
      if (event.type !== "notification.show") return;
      const mine = thisDevice()?.id;
      if (!mine || event.device !== mine) return;
      const note = event.note;
      void (async () => {
        let answer: { ok: true } | { ok: false; message: string };
        try {
          answer = await bridge.notify(note);
        } catch (err) {
          answer = { ok: false, message: err instanceof Error ? err.message : "The Mac app couldn't show it." };
        }
        try {
          await apiFor(backend).shownNote(mine, {
            note: note.id,
            ok: answer.ok,
            ...(answer.ok ? {} : { message: answer.message }),
          });
        } catch {
          // The backend sends the note again on the app's next report.
        }
      })();
    });
    const offOpen = bridge.onOpen((path) => {
      if (path.startsWith("/")) void navigateRef.current(path);
    });
    return () => {
      offEvents();
      offOpen();
    };
  }, [bridge]);

  return null;
}
