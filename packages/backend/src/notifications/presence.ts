// Whether the hive's page is in front of you (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Presence).
// A tab counts only while its event stream is open, so a closed or crashed tab can never keep the hive quiet.
//
// The Mac's page and the iPhone's app count apart (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md,
// Presence): only a Mac tab silences the Mac, and only a device tab running as the installed app silences the iPhone.
// A suspended iOS app can leave its stream half open for minutes, so a device's report counts only while it's fresh:
// the page sends it again every 30 s while it's in front.

import type { Client } from "../security";

/** How long a device's in-front report counts. */
export const APP_REPORT_FRESH_MS = 60_000;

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

  /** The Mac's page is in front of you, in any tab. A device never counts. */
  anyInFront(): boolean {
    for (const tab of this.tabs.values()) if (tab.kind === "mac" && tab.inFront) return true;
    return false;
  }

  /** The hive's app is in front on a device, by a report under 60 s old. A device's Safari tab never counts. */
  appInFront(now: number = Date.now()): boolean {
    for (const tab of this.tabs.values()) {
      if (tab.kind === "device" && tab.app && tab.inFront && now - tab.reportedAt < APP_REPORT_FRESH_MS) return true;
    }
    return false;
  }
}
