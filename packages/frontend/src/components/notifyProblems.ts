import type { NotifyStatus, SettingsResponse } from "@hive/shared";

export interface NotifyProblem {
  id: "macos" | "helper" | "too-old" | "blocked" | "failure";
  text: string;
  /** The command, or the System Settings path, that fixes it; or null. */
  fix: string | null;
  /** When it happened (ISO), for the last failure. */
  at?: string;
}

/** What stops a notification reaching you, in the words of Settings' first panel. Several can apply at once. */
export function notifyProblems(status: NotifyStatus): NotifyProblem[] {
  const out: NotifyProblem[] = [];
  if (!status.macos) out.push({ id: "macos", text: "Notifications need macOS.", fix: null });
  else if (!status.helper)
    out.push({
      id: "helper",
      text: "terminal-notifier isn't installed, so nothing is sent.",
      fix: "brew install terminal-notifier",
    });
  else if (status.helperTooOld)
    out.push({
      id: "too-old",
      text: `terminal-notifier${status.helper.version ? ` ${status.helper.version}` : ""} is too old: clicking may not open the card.`,
      fix: "brew upgrade terminal-notifier",
    });
  // terminal-notifier's exit code 3: macOS doesn't allow its notifications, so every send fails the same way.
  if (status.lastFailure?.blocked)
    out.push({
      id: "blocked",
      text: "macOS doesn't allow terminal-notifier's notifications.",
      fix: "System Settings › Notifications › terminal-notifier › Allow notifications",
      at: status.lastFailure.at,
    });
  else if (status.lastFailure)
    out.push({
      id: "failure",
      text: `The last notification didn't go out: ${status.lastFailure.message}`,
      fix: null,
      at: status.lastFailure.at,
    });
  return out;
}

/**
 * Notifications are on, but something stops them: the ☰ button and Settings carry a warning mark. The Mac's problems
 * count while its switch is on; the iPhone's last failed send counts while its own switch is on. A hive that never
 * had an iPhone has no failure, so it isn't marked.
 */
export function cantReach(response: SettingsResponse | null): boolean {
  if (!response) return false;
  const mac = response.notifications.enabled && notifyProblems(response.status).length > 0;
  const phone = response.phone.notifications.enabled && response.phone.status.lastFailure !== null;
  return mac || phone;
}
