// Whether the hive is in front of you (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Presence). A tab
// counts only while its event stream is open, so a closed or crashed tab can never keep the hive quiet.
//
// The page decides whether it's in front (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Stay quiet
// and presence): visible and focused, and also either the installed app on a touch device, or Chrome's idle detector
// reading you active and the screen unlocked. The backend no longer reads the Mac. Under Stay quiet a tab in front on
// any device holds back every device's notifications, which extends the 2026-12-08 rule from two devices to any number.
// A suspended iOS app can leave its stream half open for minutes, so every report counts only while it's fresh: the page
// sends it again every 30 s while it's in front. It counts for 60 s for its own device's notifications, and 35 s for
// every other device's.

/** How long an in-front report counts for its own device's notifications. */
export const APP_REPORT_FRESH_MS = 60_000;
/** How long an in-front report holds back every other device's notifications: the page's 30 s beat plus slack. */
export const CROSS_DEVICE_FRESH_MS = 35_000;

interface Tab {
  /** The tab's open `/api/events?tab=` streams: a reconnect can overlap the stream it replaces. */
  streams: number;
  /** The page last said it's in front. */
  inFront: boolean;
  /** The page's device id, once it has one; null for a page with no notifications turned on. */
  device: string | null;
  /** When the page last reported (ms), 0 before it has. */
  reportedAt: number;
}

export class Presence {
  private tabs = new Map<string, Tab>();
  private reportListeners = new Set<(deviceId: string) => void>();

  /**
   * Called with the device id after every report that names a device and comes from a tab with an open stream, once the
   * tab's state is stored, so the listener's Stay quiet already sees it. The notifier sends the Mac app's held notes
   * again on it (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md, Sent again on the next report).
   */
  onReport(listener: (deviceId: string) => void): () => void {
    this.reportListeners.add(listener);
    return () => this.reportListeners.delete(listener);
  }

  /** A stream of the tab opened. */
  open(tab: string): void {
    const known = this.tabs.get(tab);
    if (known) known.streams++;
    else this.tabs.set(tab, { streams: 1, inFront: false, device: null, reportedAt: 0 });
  }

  /** A stream of the tab closed; the last one out forgets the tab. */
  close(tab: string): void {
    const known = this.tabs.get(tab);
    if (!known) return;
    known.streams--;
    if (known.streams <= 0) this.tabs.delete(tab);
  }

  /** The page's report (POST /api/presence). A tab without an open stream changes nothing. */
  report(tab: string, inFront: boolean, device: string | null = null, now: number = Date.now()): void {
    const known = this.tabs.get(tab);
    if (!known) return;
    known.inFront = inFront;
    known.device = device;
    known.reportedAt = now;
    if (device === null) return;
    for (const listener of [...this.reportListeners]) listener(device);
  }

  /** Whether a tab whose last report named this device has a stream open now. */
  hasStream(deviceId: string): boolean {
    for (const tab of this.tabs.values()) if (tab.streams > 0 && tab.device === deviceId) return true;
    return false;
  }

  /**
   * Where the hive counts as in front for a device's notifications now, for Stay quiet: the first tab in front whose
   * report is under 60 s old when it's that device's own tab, and under 35 s otherwise. Answers that tab's device id, or
   * null for a page with no notifications turned on; undefined when no tab counts.
   */
  whereInFront(deviceId: string, now: number = Date.now()): { device: string | null } | undefined {
    for (const tab of this.tabs.values()) {
      if (!tab.inFront) continue;
      const fresh = tab.device === deviceId ? APP_REPORT_FRESH_MS : CROSS_DEVICE_FRESH_MS;
      if (now - tab.reportedAt < fresh) return { device: tab.device };
    }
    return undefined;
  }
}
