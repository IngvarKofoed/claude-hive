export const DEFAULT_IDLE_MINUTES = 3;
export const IDLE_POLL_MS = 5000;

interface PowerMonitorLike {
  getSystemIdleState(threshold: number): string;
  on(event: "lock-screen" | "unlock-screen", listener: () => void): unknown;
}

export interface IdleDeps {
  powerMonitor: PowerMonitorLike;
  /** Sends `hive:activity` to the page. */
  send(active: boolean): void;
  setInterval?: typeof setInterval;
  clearInterval?: typeof clearInterval;
}

/** Reads the system's idle state against the page's Stay quiet minutes and reports `active` when it changes. */
export function createIdleWatcher(deps: IdleDeps) {
  let minutes = DEFAULT_IDLE_MINUTES;
  let last: boolean | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const read = () => {
    const active = deps.powerMonitor.getSystemIdleState(minutes * 60) === "active";
    if (active !== last) {
      last = active;
      deps.send(active);
    }
  };

  return {
    /** Starts reading every 5 s and on lock and unlock. */
    start() {
      if (timer) return;
      timer = (deps.setInterval ?? setInterval)(read, IDLE_POLL_MS);
      deps.powerMonitor.on("lock-screen", read);
      deps.powerMonitor.on("unlock-screen", read);
    },
    stop() {
      if (timer) (deps.clearInterval ?? clearInterval)(timer);
      timer = undefined;
    },
    /**
     * The page's threshold, which it sends once it listens: on its first start, after a reload, and when the minutes
     * change. It always hears where you stand in answer, so a page that just loaded never waits for the next change.
     */
    setMinutes(next: number) {
      if (!Number.isFinite(next) || next <= 0) return;
      minutes = next;
      last = undefined;
      read();
    },
    /** The page asked again (a reload): it hears the current value once more. */
    resend() {
      last = undefined;
      read();
    },
  };
}
