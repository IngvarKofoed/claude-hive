import { describe, expect, it } from "vitest";
import type { NotifyStatus, SettingsResponse } from "@hive/shared";
import { cantReach, notifyProblems } from "./notifyProblems";

const good: NotifyStatus = {
  macos: true,
  helper: { path: "/opt/homebrew/bin/terminal-notifier", version: "2.0.0" },
  helperTooOld: false,
  lastFailure: null,
  lastSentAt: null,
};
const response = (enabled: boolean, status: NotifyStatus): SettingsResponse => ({
  notifications: {
    enabled,
    kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
    sound: "default",
    texts: { title: "{project}", subtitle: "{card}", message: "{what}" },
    quietInFront: true,
  },
  status,
  sounds: ["Glass"],
  phone: {
    notifications: {
      enabled: true,
      kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
      quietInFront: true,
    },
    status: { since: null, endpointHash: null, lastSentAt: null, lastFailure: null, ended: null },
    publicKey: "k",
  },
});

describe("notifyProblems", () => {
  it("has none for a good status", () => {
    expect(notifyProblems(good)).toEqual([]);
  });
  it("names each problem with its fix", () => {
    expect(notifyProblems({ ...good, macos: false, helper: null })).toEqual([
      { id: "macos", text: "Notifications need macOS.", fix: null },
    ]);
    expect(notifyProblems({ ...good, helper: null })).toEqual([
      { id: "helper", text: "terminal-notifier isn't installed, so nothing is sent.", fix: "brew install terminal-notifier" },
    ]);
    expect(notifyProblems({ ...good, helperTooOld: true })).toEqual([
      {
        id: "too-old",
        text: "terminal-notifier 2.0.0 is too old: clicking may not open the card.",
        fix: "brew upgrade terminal-notifier",
      },
    ]);
    expect(notifyProblems({ ...good, lastFailure: { at: "2026-11-29T10:00:00Z", message: "boom", blocked: false } })).toEqual([
      { id: "failure", text: "The last notification didn't go out: boom", fix: null, at: "2026-11-29T10:00:00Z" },
    ]);
  });
  it("names a send macOS blocked as its own problem, with the System Settings path", () => {
    const blocked = { at: "2026-11-29T10:00:00Z", message: "Notifications are turned off for this application.", blocked: true };
    expect(notifyProblems({ ...good, lastFailure: blocked })).toEqual([
      {
        id: "blocked",
        text: "macOS doesn't allow terminal-notifier's notifications.",
        fix: "System Settings › Notifications › terminal-notifier › Allow notifications",
        at: "2026-11-29T10:00:00Z",
      },
    ]);
  });
  it("leaves the version out of the too-old line when the helper didn't say it", () => {
    expect(notifyProblems({ ...good, helper: { path: "/x", version: null }, helperTooOld: true })[0]!.text)
      .toBe("terminal-notifier is too old: clicking may not open the card.");
  });
  it("lists several at once", () => {
    const problems = notifyProblems({ ...good, helper: null, lastFailure: { at: "t", message: "x", blocked: false } });
    expect(problems.map((p) => p.id)).toEqual(["helper", "failure"]);
  });
});

describe("cantReach", () => {
  it("is true only when enabled and a problem applies", () => {
    expect(cantReach(null)).toBe(false);
    expect(cantReach(response(true, good))).toBe(false);
    expect(cantReach(response(false, { ...good, helper: null }))).toBe(false);
    expect(cantReach(response(true, { ...good, helper: null }))).toBe(true);
  });
  it("is true while the iPhone's notifications are on and its last send failed", () => {
    const base = response(true, good);
    const failed = {
      ...base,
      phone: { ...base.phone, status: { ...base.phone.status, lastFailure: { at: "t", message: "403" } } },
    };
    expect(cantReach(failed)).toBe(true);
    const off = { ...failed, phone: { ...failed.phone, notifications: { ...failed.phone.notifications, enabled: false } } };
    expect(cantReach(off)).toBe(false);
  });
  it("doesn't mark a hive that never had an iPhone", () => {
    expect(cantReach(response(true, good))).toBe(false);
  });
});
