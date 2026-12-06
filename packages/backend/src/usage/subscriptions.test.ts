// The subscription store (docs/specs/2026-12-06-last-known-usage-per-subscription.md, What the hive keeps).
import type { UsageWindow } from "@hive/shared";
import { describe, expect, it } from "vitest";
import { HiveDb } from "../db";
import { SUBSCRIPTIONS_SETTING, SubscriptionStore } from "./subscriptions";

const window = (percent: number, resetsAt: string | null = "2026-12-06T15:50:00.000Z"): UsageWindow => ({
  kind: "session",
  label: "Current session",
  percent,
  resetsAt,
  severity: "normal",
});
const corvus = { organization: "FOSS (Corvus)", subscriptionType: "Claude Team", email: "you@example.com" };
const acme = { organization: "Acme", subscriptionType: "max", email: "me@acme.test" };

describe("SubscriptionStore", () => {
  it("keeps what it's given across a restart", () => {
    const db = new HiveDb(":memory:");
    new SubscriptionStore(db).put(corvus, [window(16)], "2026-12-06T13:05:00.000Z");
    // A second store over the same db is what a restart builds.
    expect(new SubscriptionStore(db).list()).toEqual([
      { ...corvus, windows: [window(16)], readAt: "2026-12-06T13:05:00.000Z" },
    ]);
    expect(new SubscriptionStore(db).get("FOSS (Corvus)")?.readAt).toBe("2026-12-06T13:05:00.000Z");
    expect(new SubscriptionStore(db).get("Acme")).toBeUndefined();
  });

  it("refreshes the type, email, windows and time on each put", () => {
    const db = new HiveDb(":memory:");
    const store = new SubscriptionStore(db);
    store.put(corvus, [window(16)], "2026-12-06T13:05:00.000Z");
    store.put({ ...corvus, subscriptionType: "Claude Enterprise", email: null }, [window(40, null)], "2026-12-06T14:00:00.000Z");
    const expected = {
      organization: "FOSS (Corvus)",
      subscriptionType: "Claude Enterprise",
      email: null,
      windows: [window(40, null)],
      readAt: "2026-12-06T14:00:00.000Z",
    };
    expect(store.list()).toEqual([expected]);
    expect(new SubscriptionStore(db).list()).toEqual([expected]);
  });

  it("forgets a subscription once, and says so", () => {
    const db = new HiveDb(":memory:");
    const store = new SubscriptionStore(db);
    store.put(corvus, [window(16)], "2026-12-06T13:05:00.000Z");
    expect(store.forget("FOSS (Corvus)")).toBe(true);
    expect(store.forget("FOSS (Corvus)")).toBe(false);
    expect(store.list()).toEqual([]);
    expect(new SubscriptionStore(db).list()).toEqual([]);
  });

  it("lists subscriptions by organization name", () => {
    const store = new SubscriptionStore(new HiveDb(":memory:"));
    store.put(corvus, [window(16)], "2026-12-06T13:05:00.000Z");
    store.put({ ...acme, organization: "beta" }, [], "2026-12-06T13:00:00.000Z");
    store.put(acme, [window(2)], "2026-12-06T12:00:00.000Z");
    expect(store.list().map((s) => s.organization)).toEqual(["Acme", "beta", "FOSS (Corvus)"]);
  });

  it("starts empty on a setting that isn't a record", () => {
    for (const value of ["text", 3, null, ["FOSS (Corvus)"]]) {
      const db = new HiveDb(":memory:");
      db.setSetting(SUBSCRIPTIONS_SETTING, value);
      expect(new SubscriptionStore(db).list()).toEqual([]);
    }
  });

  it("keeps only the valid entries of a damaged setting", () => {
    const db = new HiveDb(":memory:");
    db.setSetting(SUBSCRIPTIONS_SETTING, {
      Acme: { subscriptionType: "max", email: null, windows: [window(2)], readAt: "2026-12-06T12:00:00.000Z" },
      NoTime: { subscriptionType: "max", email: null, windows: [] },
      BadWindow: { subscriptionType: null, email: null, windows: [{ kind: "session" }], readAt: "2026-12-06T12:00:00.000Z" },
      NotAnObject: 7,
      "  ": { subscriptionType: null, email: null, windows: [], readAt: "2026-12-06T12:00:00.000Z" },
    });
    const store = new SubscriptionStore(db);
    expect(store.list()).toEqual([
      { organization: "Acme", subscriptionType: "max", email: null, windows: [window(2)], readAt: "2026-12-06T12:00:00.000Z" },
    ]);
    // The next write keeps only what the store holds.
    store.put(corvus, [], "2026-12-06T13:05:00.000Z");
    expect(Object.keys(db.getSetting<Record<string, unknown>>(SUBSCRIPTIONS_SETTING) ?? {})).toEqual(["Acme", "FOSS (Corvus)"]);
  });
});
