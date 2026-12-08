// macOS notifications when a card needs you (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md): the five
// kinds the Settings page switches and the notifier reads, the settings as stored and served, and what Settings shows
// about whether a notification can reach you. The sound and the texts, with the one fill function the notifier and the
// page's examples share: docs/specs/2026-11-30-notification-sounds-and-texts.md.

import type { ForYouKind } from "./index";

/** The six switches under "What to notify about", in the Settings page's order. */
export type NotifyKind = "questions" | "stuck" | "usage-limit" | "your-turn" | "ready" | "chat-questions";

export interface NotifyKindInfo {
  id: NotifyKind;
  label: string;
  description: string;
}

/**
 * The six kinds, in the order Settings lists them, with the words it shows. Usage limit is the hive's own wait, never a
 * For you entry (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md).
 */
export const NOTIFY_KINDS: readonly NotifyKindInfo[] = [
  { id: "questions", label: "Questions", description: "A session asks you something, or asks to do something" },
  {
    id: "stuck",
    label: "Stuck",
    description: "A turn failed or stopped, a plan has to wait for code, or nothing runs and the card needs you to carry on",
  },
  {
    id: "usage-limit",
    label: "Usage limit",
    description: "The plan's usage limit stops your cards: once each time it's hit, with when it resets",
  },
  { id: "your-turn", label: "Your turn in a chat", description: "Refine, Mockup or Spec waits for your reply" },
  {
    id: "ready",
    label: "Ready for you",
    description:
      "A brief, mockup or spec its session calls ready, a spec to sign off or review again, an app to try, a card to land, an idea whose card is on main",
  },
  { id: "chat-questions", label: "Project chat questions", description: "A project chat asks you something" },
];

/**
 * Which switch a For you entry falls under. A project chat's question is always `chat-questions`. A null kind never
 * notifies, on the Mac or the iPhone: only `paused`, a card you paused yourself
 * (docs/specs/2026-12-03-pause-before-build.md).
 */
export const NOTIFY_KIND_OF: Record<ForYouKind, NotifyKind | null> = {
  question: "questions",
  permission: "questions",
  stuck: "stuck",
  waiting: "stuck",
  "plan-waits": "stuck",
  "your-turn": "your-turn",
  ready: "ready",
  "sign-off": "ready",
  "review-again": "ready",
  "try-it": "ready",
  land: "ready",
  paused: null,
};

/**
 * The sound every notification plays (docs/specs/2026-11-30-notification-sounds-and-texts.md): none, macOS's own
 * notification sound, or the name of a sound in /System/Library/Sounds, without its `.aiff`.
 */
export type NotifySound = "none" | "default" | string;

/** One set of templates for every notification. Each may hold the placeholders in NOTIFY_PLACEHOLDERS. */
export interface NotifyTexts {
  title: string;
  subtitle: string;
  message: string;
}

/** The templates a hive starts with: today's text, the project, the card, then For you's line. */
export const DEFAULT_NOTIFY_TEXTS: Readonly<NotifyTexts> = { title: "{project}", subtitle: "{card}", message: "{what}" };

/**
 * The notification settings, saved in the hive's `settings` table: the switches, the sound and the texts. A missing
 * row means every switch on, macOS default's sound and the default texts.
 */
export interface NotificationSettings {
  /** Send notifications at all. Off greys the other switches and keeps their values. */
  enabled: boolean;
  kinds: Record<NotifyKind, boolean>;
  /**
   * The sound to play. In a response it's the sound that will actually play: a stored name missing from `sounds`
   * reads as "default" there, and stays stored.
   */
  sound: NotifySound;
  texts: NotifyTexts;
}

/**
 * PATCH /api/settings `{ notifications }`: any subset. The switches, `kinds` too, take booleans; `sound` takes "none",
 * "default" or a name in `SettingsResponse.sounds`; `texts` takes any of its three fields, each a string of at most
 * 500 characters.
 */
export interface NotificationSettingsPatch {
  enabled?: boolean;
  kinds?: Partial<Record<NotifyKind, boolean>>;
  sound?: NotifySound;
  texts?: Partial<NotifyTexts>;
}

/** The placeholders a template can hold, written `{key}`. */
export type NotifyPlaceholder = "project" | "card" | "what" | "lane" | "kind";

/** What each placeholder is filled with for one notification. */
export type NotifyValues = Record<NotifyPlaceholder, string>;

/** The placeholders, in the order the Settings page lists them, with the words it shows. */
export const NOTIFY_PLACEHOLDERS: readonly { key: NotifyPlaceholder; description: string }[] = [
  { key: "project", description: "the project's name" },
  { key: "card", description: "the card's title, or \"Chat: \" and the chat's title for a project chat" },
  { key: "what", description: "what it wants, as Home words it" },
  { key: "lane", description: "the card's lane, such as Build or Try it; empty for a project chat" },
  { key: "kind", description: "the switch it falls under, such as Questions" },
];

/** The example notifications Settings draws, and the test notification reads as the first. */
export const NOTIFY_EXAMPLES: readonly { caption: string; values: NotifyValues }[] = [
  {
    caption: "A card's question in Build",
    values: {
      project: "flux",
      card: "Adjustable printer font size",
      what: "Round the font size up or down?",
      lane: "Build",
      kind: "Questions",
    },
  },
  {
    caption: "A project chat's question",
    values: {
      project: "flux",
      card: "Chat: Printer settings cleanup",
      what: "Should the old print dialog stay for now?",
      lane: "",
      kind: "Project chat questions",
    },
  },
  {
    caption:
      "The usage limit stops a card. The first card it stops names the notification; nothing more while the limit holds.",
    values: {
      project: "claude-hive",
      card: "Search Done cards by commit",
      what: "5-hour limit hit · resets 15:50",
      lane: "Check",
      kind: "Usage limit",
    },
  },
];

/** The longest a notification's title, subtitle or message gets. */
export const NOTIFY_TEXT_LIMIT = 200;
/** An empty title would show as "Terminal", so it reads this. */
export const EMPTY_TITLE = "Claude Hive";
/** An empty message reads this, as it did before templates. */
export const EMPTY_MESSAGE = "Open the hive to see what it needs.";

/** A placeholder token: braces around anything without braces or white space. */
const TOKEN = /\{([^{}\s]+)\}/g;
const PLACEHOLDER_KEYS = new Set<string>(NOTIFY_PLACEHOLDERS.map((p) => p.key));

/** Cut to the limit, with an ellipsis. */
function cap(text: string, limit = NOTIFY_TEXT_LIMIT): string {
  const chars = [...text];
  return chars.length <= limit ? text : `${chars.slice(0, limit - 1).join("").trimEnd()}…`;
}

/** Each known `{key}` replaced by its value in one pass, so a value is never expanded again. */
function fill(template: string, values: NotifyValues): string {
  return template.replace(TOKEN, (token, key: string) =>
    PLACEHOLDER_KEYS.has(key) ? values[key as NotifyPlaceholder] : token);
}

/**
 * One notification's title, subtitle and message from the templates: the placeholders filled in one pass (an unknown
 * one, or one in another case, stays as typed), each trimmed at its ends, an empty title read as "Claude Hive" and an
 * empty message as "Open the hive to see what it needs.", and each capped at 200 characters. An empty subtitle stays
 * empty: the notification has none.
 */
export function fillNotification(texts: NotifyTexts, values: NotifyValues): NotifyTexts {
  const title = fill(texts.title, values).trim();
  const subtitle = fill(texts.subtitle, values).trim();
  const message = fill(texts.message, values).trim();
  return {
    title: cap(title || EMPTY_TITLE),
    subtitle: cap(subtitle),
    message: cap(message || EMPTY_MESSAGE),
  };
}

/** Each distinct `{…}` in a template that isn't a placeholder, braces included, in the order it first appears. */
export function unknownPlaceholders(template: string): string[] {
  const unknown: string[] = [];
  for (const [token, key] of template.matchAll(TOKEN)) {
    if (!PLACEHOLDER_KEYS.has(key ?? "") && !unknown.includes(token)) unknown.push(token);
  }
  return unknown;
}

/**
 * The iPhone's own switches (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md), saved as the
 * `phoneNotifications` setting beside the Mac's. A missing row means every switch on. The per-project switch is
 * `ProjectSummary.notifyPhone`; the texts are the Mac's, and iOS plays its own sound.
 */
export interface PhoneNotificationSettings {
  /** Send notifications to the iPhone at all. Off greys the other switches and keeps their values. */
  enabled: boolean;
  kinds: Record<NotifyKind, boolean>;
}

/** PATCH /api/settings `{ phone }`: any subset, every switch a boolean. */
export interface PhoneNotificationSettingsPatch {
  enabled?: boolean;
  kinds?: Partial<Record<NotifyKind, boolean>>;
}

/** Whether a notification can reach the iPhone: what Your iPhone's status line and the ☰ mark read. */
export interface PhoneStatus {
  /** When the stored subscription was PUT (ISO), or null when the hive holds none. */
  since: string | null;
  /** SHA-256 of the stored subscription's endpoint, base64url, or null. The page hashes its own to tell `on` from `ask`. */
  endpointHash: string | null;
  /** When the last notification reached Apple's push service (ISO), or null when none has in this run. */
  lastSentAt: string | null;
  /** The last send that failed, once its tries were used up; cleared by the next good send. */
  lastFailure: { at: string; message: string } | null;
  /** Apple said the subscription is gone (404 or 410): when, and its words. Cleared by the next subscription. */
  ended: { at: string; message: string } | null;
}

/** The iPhone's part of GET /api/settings and `settings.updated`. */
export interface PhoneSettings {
  notifications: PhoneNotificationSettings;
  status: PhoneStatus;
  /** The hive's public VAPID key: the raw P-256 point, base64url. The page subscribes with it. */
  publicKey: string;
}

/** Apple's push service: the one origin a subscription's endpoint may have. */
export const PHONE_PUSH_ORIGIN = "https://web.push.apple.com";

/** PUT /api/phone/subscription: the subscription the installed app got from its push manager, as `toJSON()` gives it. */
export interface PhoneSubscriptionBody {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** POST /api/settings/phone/test: how the test notification's send went. */
export type TestPhoneNotificationResult = { ok: true } | { ok: false; message: string };

/**
 * Stay quiet (docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md), saved as the `stayQuiet` setting. It
 * belongs to neither device: the hive in front on either holds back both. A missing row means on, at 3 minutes.
 */
export interface StayQuietSettings {
  /** Hold back both devices' notifications while the hive is in front on either. */
  on: boolean;
  /** How long after the Mac's last keyboard, mouse or trackpad input its page still counts: whole minutes, 1–60. */
  idleMinutes: number;
}

/** PATCH /api/settings `{ quiet }`: any subset; `on` a boolean, `idleMinutes` a whole number from 1 to 60. */
export type StayQuietSettingsPatch = Partial<StayQuietSettings>;

/** PATCH /api/settings: the Mac's switches, the iPhone's, Stay quiet, or any of them together. */
export interface SettingsPatchBody {
  notifications?: NotificationSettingsPatch;
  phone?: PhoneNotificationSettingsPatch;
  quiet?: StayQuietSettingsPatch;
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
  /** The macOS system sounds a notification can play, sorted; empty off macOS or when the folder can't be read. */
  sounds: string[];
  /** The iPhone's switches, whether a notification can reach it, and the key it subscribes with. */
  phone: PhoneSettings;
  /** Stay quiet, for both devices. */
  quiet: StayQuietSettings;
}

/** POST /api/presence: whether this tab's page is in front of you (visible and focused). */
export interface PresenceBody {
  /** The tab id the page put on its /api/events stream. */
  tab: string;
  inFront: boolean;
  /**
   * The page runs as the installed app (display-mode standalone), not in a browser tab. Only a device's report with
   * `app` counts as the hive in front on the iPhone, and under Stay quiet it holds back both devices: the iPhone's own
   * notifications for 60 s after the report, the Mac's for 35 s.
   */
  app?: boolean;
}

/** POST /api/settings/test: how the test notification's send went. */
export type TestNotificationResult = { ok: true } | { ok: false; message: string };

/** POST /api/settings/sound: play one of `SettingsResponse.sounds` on the Mac. */
export interface PlaySoundBody {
  sound: string;
}

/** POST /api/settings/sound, answered once the sound has finished, or was cut short by a newer play. */
export type PlaySoundResult = { ok: true } | { ok: false; message: string };
