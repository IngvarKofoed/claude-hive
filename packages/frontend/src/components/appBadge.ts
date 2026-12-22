/**
 * Home's count as the badge on the installed iPhone or iPad app (docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md,
 * On the page): the count per hive kept in Cache Storage under the label each hive calls itself, so the service worker
 * can add a push's count to the others while the app is closed, and the Projects filter reported to every hive, so a
 * push counts what Home shows.
 */
import { createElement, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { deviceSwitches } from "@hive/shared";
import { apiFor } from "../api/client";
import { useForYou } from "./forYou";
import { useSharedNotifySettings } from "./notifySettings";
import { useProjectFilter } from "./projectFilterContext";
import { usePush } from "./push";
import { isTouchApp } from "./pushDevice";

export const BADGE_CACHE = "hive-badge";
export const BADGE_KEY = "/badge";

type BadgeMap = Record<string, number>;

type BadgeNavigator = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

async function readMap(): Promise<BadgeMap> {
  try {
    const cache = await caches.open(BADGE_CACHE);
    const found = await cache.match(BADGE_KEY);
    const parsed: unknown = found ? await found.json() : {};
    const out: BadgeMap = {};
    if (parsed && typeof parsed === "object")
      for (const [k, v] of Object.entries(parsed)) if (typeof v === "number" && Number.isInteger(v) && v >= 0) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

async function writeMap(map: BadgeMap): Promise<void> {
  try {
    const cache = await caches.open(BADGE_CACHE);
    await cache.put(BADGE_KEY, new Response(JSON.stringify(map), { headers: { "content-type": "application/json" } }));
  } catch {
    // The worker then adds to what it had.
  }
}

async function deleteMap(): Promise<void> {
  try {
    await caches.delete(BADGE_CACHE);
  } catch {
    // Nothing to forget.
  }
}

async function showBadge(total: number): Promise<void> {
  try {
    const nav = navigator as BadgeNavigator;
    if (total > 0) await nav.setAppBadge?.(total);
    else await nav.clearAppBadge?.();
  } catch {
    // A badge that can't be set is no reason to fail.
  }
}

/** Renders nothing, and does nothing outside the installed touch app that can set a badge. */
export function AppBadgeStartup(): ReactElement | null {
  const able = isTouchApp() && typeof (navigator as BadgeNavigator).setAppBadge === "function";
  return able ? createElement(AppBadge) : null;
}

function AppBadge(): null {
  const push = usePush();
  const { entries, backends: slices } = useForYou();
  const backends = useMemo(() => slices ?? [], [slices]);
  const { shared, perBackend } = useSharedNotifySettings();
  const { groups, isShown } = useProjectFilter();
  const on = push.state === "on";
  const deviceId = push.deviceId;
  const wanted = shared && deviceId ? (() => {
    const s = deviceSwitches(shared, deviceId);
    return s.badge && s.enabled;
  })() : null;

  // ---- The count ----------------------------------------------------------------------------------------------
  const stored = useRef<BadgeMap | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void readMap().then((map) => {
      if (!live) return;
      stored.current = { ...map, ...(stored.current ?? {}) };
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, [on]);

  // Each backend's outcome: its count, "drop" (settled as unreachable) or nothing yet. Keyed by the label the hive's own
  // settings answer, never the page's label for it.
  const outcome = useMemo(() => {
    const out: { label: string; count: number | "drop" }[] = [];
    for (const b of backends) {
      const settings = perBackend.find((p) => p.backend.base === b.backend.base)?.settings;
      if (!settings) continue;
      const label = settings.label ?? "own";
      if (b.reach === "unreachable") out.push({ label, count: "drop" });
      else if (b.answered) out.push({ label, count: entries.filter((e) => e.backend.base === b.backend.base).length });
    }
    return out;
  }, [backends, perBackend, entries]);
  const outcomeKey = JSON.stringify(outcome);
  // Every label the app's list holds, once every listed hive's settings have loaded: only then is an entry under any
  // other label known to be a hive no longer in the list, whose last count would otherwise stay in the sum for good.
  const listed = useMemo(() => {
    if (perBackend.length === 0 || perBackend.some((p) => !p.settings)) return null;
    return perBackend.map((p) => p.settings!.label ?? "own").sort();
  }, [perBackend]);
  const listedKey = JSON.stringify(listed);

  useEffect(() => {
    if (!on || !ready || wanted === null) return;
    if (!wanted) {
      stored.current = {};
      void showBadge(0).then(deleteMap);
      return;
    }
    if (outcome.length === 0) return;
    const merged: BadgeMap = { ...(stored.current ?? {}) };
    for (const o of outcome) {
      if (o.count === "drop") delete merged[o.label];
      else merged[o.label] = o.count;
    }
    if (listed) for (const label of Object.keys(merged)) if (!listed.includes(label)) delete merged[label];
    stored.current = merged;
    const total = Object.values(merged).reduce((a, b) => a + b, 0);
    void showBadge(total);
    void writeMap(merged);
    // `outcome` and `listed` are what outcomeKey and listedKey say.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, ready, wanted, outcomeKey, listedKey]);

  // ---- The filter ---------------------------------------------------------------------------------------------
  // The ids each backend's projects the filter hides.
  const hiddenBy = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const g of groups) map.set(g.backend.base, g.projects.filter((p) => !isShown(p.id)).map((p) => p.id));
    return map;
  }, [groups, isShown]);
  const sent = useRef(new Map<string, string>());
  const upKey = JSON.stringify(
    perBackend.map((p) => [
      p.backend.base,
      p.reach !== "unreachable" && !!deviceId && !!p.settings?.devices.some((d) => d.id === deviceId),
    ]),
  );
  const hiddenKey = JSON.stringify([...hiddenBy]);
  useEffect(() => {
    if (!on || !deviceId) return;
    for (const p of perBackend) {
      const base = p.backend.base;
      const up = p.reach !== "unreachable" && !!p.settings?.devices.some((d) => d.id === deviceId);
      // A backend that was down is told again when it's back.
      if (!up) {
        sent.current.delete(base);
        continue;
      }
      const hidden = hiddenBy.get(base) ?? [];
      const key = JSON.stringify(hidden);
      if (sent.current.get(base) === key) continue;
      sent.current.set(base, key);
      void (async () => {
        try {
          await apiFor(p.backend).setHiddenProjects(deviceId, hidden);
        } catch {
          if (sent.current.get(base) === key) sent.current.delete(base);
        }
      })();
    }
    // `perBackend` and `hiddenBy` are what upKey and hiddenKey say.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, deviceId, upKey, hiddenKey]);

  return null;
}
