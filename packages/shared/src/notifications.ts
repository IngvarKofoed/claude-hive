// macOS notifications when a card needs you (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md): the five
// kinds the Settings page switches and the notifier reads, the settings as stored and served, and what Settings shows
// about whether a notification can reach you.

import type { ForYouKind } from "./index";

/** The five switches under "What to notify about", in the Settings page's order. */
export type NotifyKind = "questions" | "stuck" | "your-turn" | "ready" | "chat-questions";

export interface NotifyKindInfo {
  id: NotifyKind;
  label: string;
  description: string;
}

/** The five kinds, in the order Settings lists them, with the words it shows. */
export const NOTIFY_KINDS: readonly NotifyKindInfo[] = [
  { id: "questions", label: "Questions", description: "A session asks you something, or asks to do something" },
  {
    id: "stuck",
    label: "Stuck",
    description: "A turn failed or stopped, or nothing runs and the card needs you to carry on",
  },
  { id: "your-turn", label: "Your turn in a chat", description: "Refine, Mockup or Spec waits for your reply" },
  {
    id: "ready",
    label: "Ready for you",
    description: "A spec to sign off or review again, an app to try, a card to land",
  },
  { id: "chat-questions", label: "Project chat questions", description: "A project chat asks you something" },
];

/** Which switch a For you entry falls under. A project chat's question is always `chat-questions`. */
export const NOTIFY_KIND_OF: Record<ForYouKind, NotifyKind> = {
  question: "questions",
  permission: "questions",
  stuck: "stuck",
  waiting: "stuck",
  "your-turn": "your-turn",
  "sign-off": "ready",
  "review-again": "ready",
  "try-it": "ready",
  land: "ready",
};

/** The notification switches, saved in the hive's `settings` table. A missing row means every switch on. */
export interface NotificationSettings {
  /** Send notifications at all. Off greys the other switches and keeps their values. */
  enabled: boolean;
  kinds: Record<NotifyKind, boolean>;
  /** Play the system's default sound. */
  sound: boolean;
  /** Stay quiet while the hive's page is in front of you. */
  quietInFront: boolean;
}

/** PATCH /api/settings `{ notifications }`: any subset of the switches, `kinds` too. Every value must be a boolean. */
export interface NotificationSettingsPatch {
  enabled?: boolean;
  kinds?: Partial<Record<NotifyKind, boolean>>;
  sound?: boolean;
  quietInFront?: boolean;
}

/** PATCH /api/settings. */
export interface SettingsPatchBody {
  notifications: NotificationSettingsPatch;
}

/** Whether a notification can reach you: what the Settings page's first panel and the ☰ mark read. */
export interface NotifyStatus {
  /** The hive runs on macOS. */
  macos: boolean;
  /** terminal-notifier, where it was found, and its version when the helper says it; null when it isn't installed. */
  helper: { path: string; version: string | null } | null;
  /** The helper's version is below 3.0: it still sends, but a click may not open the card on macOS 26. */
  helperTooOld: boolean;
  /**
   * The last send that failed (ISO time and what went wrong); cleared by the next good send. `blocked`: macOS doesn't
   * allow terminal-notifier's notifications (its exit code 3, "Notifications are not authorized").
   */
  lastFailure: { at: string; message: string; blocked: boolean } | null;
  /** When the last notification went out (ISO), or null when none has in this run. */
  lastSentAt: string | null;
}

/** GET /api/settings, and the `settings.updated` event. */
export interface SettingsResponse {
  notifications: NotificationSettings;
  status: NotifyStatus;
}

/** POST /api/presence: whether this tab's page is in front of you (visible and focused). */
export interface PresenceBody {
  /** The tab id the page put on its /api/events stream. */
  tab: string;
  inFront: boolean;
}

/** POST /api/settings/test: how the test notification's send went. */
export type TestNotificationResult = { ok: true } | { ok: false; message: string };
