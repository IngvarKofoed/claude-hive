// Whether the hive is in front of you (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Presence). A tab
// counts only while its event stream is open, so a closed or crashed tab can never keep the hive quiet.
//
// Under Stay quiet the hive in front on either device holds back both devices' notifications
// (docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md, What counts as in front), which reverses the
// 2026-12-03 rule that each device counts only for itself. On the Mac, a Mac tab visible and focused counts, but only
// while you've used the Mac within the idle limit and it isn't locked, read from macOS through `MacActivity`. On the
// iPhone, only a device tab running as the installed app counts, never Safari. A suspended iOS app can leave its stream
// half open for minutes, so a device's report counts only while it's fresh: the page sends it again every 30 s while
// it's in front. It holds back the iPhone for 60 s after the report, and the Mac for 35 s.

import type { Client } from "../security";
import type { MacActivity } from "./activity";

/** How long a device's in-front report counts for the iPhone's own notifications. */
export const APP_REPORT_FRESH_MS = 60_000;
/** How long a device's in-front report holds back the Mac's notifications: the page's 30 s beat plus slack. */
export const CROSS_DEVICE_FRESH_MS = 35_000;

/** The channel whose gate asks: the Mac's notifications or the iPhone's. */
export type QuietChannel = "mac" | "iphone";

interface Tab {
  /** The tab's open `/api/events?tab=` streams: a reconnect can overlap the stream it replaces. */
  streams: number;
  /** Who opened it: the Mac's own page, or a device over Tailscale. */
  kind: Client["kind"];
  /** The page last said it's visible and focused. */
  inFront: boolean;
  /** The page runs as the installed app, not in a browser tab. */
  app: boolean;
  /** When the page last reported (ms), 0 before it has. */
  reportedAt: number;
}

export class Presence {
  private tabs = new Map<string, Tab>();

  constructor(private activity: MacActivity) {}

  /** A stream of the tab opened, by the Mac's page or a device. */
  open(tab: string, kind: Client["kind"] = "mac"): void {
    const known = this.tabs.get(tab);
    if (known) known.streams++;
    else this.tabs.set(tab, { streams: 1, kind, inFront: false, app: false, reportedAt: 0 });
  }

  /** A stream of the tab closed; the last one out forgets the tab. */
  close(tab: string): void {
    const known = this.tabs.get(tab);
    if (!known) return;
    known.streams--;
    if (known.streams <= 0) this.tabs.delete(tab);
  }

  /** The page's report (POST /api/presence). A tab without an open stream changes nothing. */
  report(tab: string, inFront: boolean, app = false, now: number = Date.now()): void {
    const known = this.tabs.get(tab);
    if (!known) return;
    known.inFront = inFront;
    known.app = app;
    known.reportedAt = now;
  }

  /** The Mac's page is visible and focused, in any tab. A device never counts. */
  anyInFront(): boolean {
    for (const tab of this.tabs.values()) if (tab.kind === "mac" && tab.inFront) return true;
    return false;
  }

  /** The hive's app is in front on a device, by a report under `maxAgeMs` old. A device's Safari tab never counts. */
  appInFront(now: number = Date.now(), maxAgeMs: number = APP_REPORT_FRESH_MS): boolean {
    for (const tab of this.tabs.values()) {
      if (tab.kind === "device" && tab.app && tab.inFront && now - tab.reportedAt < maxAgeMs) return true;
    }
    return false;
  }

  /**
   * Where the hive counts as in front now, for Stay quiet, as the given channel's gate sees it. The iPhone: the
   * installed app in front, by a report under 60 s old for the iPhone's gate and under 35 s for the Mac's. The Mac: a
   * Mac tab in front, and then a read of the Mac's activity, idle under `idleLimitMs` and not locked; a read that can't
   * tell counts the Mac as away. No Mac tab in front means no read.
   */
  async whereInFront(channel: QuietChannel, idleLimitMs: number, now: number = Date.now()): Promise<{ mac: boolean; iphone: boolean }> {
    const iphone = this.appInFront(now, channel === "iphone" ? APP_REPORT_FRESH_MS : CROSS_DEVICE_FRESH_MS);
    let mac = false;
    if (this.anyInFront()) {
      const reading = await this.activity.read();
      mac = reading !== null && reading.idleMs < idleLimitMs && !reading.locked;
    }
    return { mac, iphone };
  }
}
