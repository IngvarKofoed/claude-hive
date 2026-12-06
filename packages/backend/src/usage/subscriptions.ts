// Every subscription's last known usage (docs/specs/2026-12-06-last-known-usage-per-subscription.md, What the hive
// keeps): the windows of the last `ok` read made while each organization was signed in, with its type, email and when
// it was read. A handful of entries, kept in the `usageSubscriptions` setting like the limit hold's `usageLimit`, read
// once when the store is built and written whole on each change. Only the Usage page shows them, always with their age.
import type { SubscriptionUsage, UsageAccount, UsageWindow } from "@hive/shared";
import type { HiveDb } from "../db";

/** The setting the subscriptions live in. */
export const SUBSCRIPTIONS_SETTING = "usageSubscriptions";

/** One stored subscription, keyed by its organization in the setting's record. */
interface Entry {
  subscriptionType: string | null;
  email: string | null;
  windows: UsageWindow[];
  /** ISO. */
  readAt: string;
}

const nullableText = (v: unknown): v is string | null => v === null || typeof v === "string";

function isWindow(v: unknown): v is UsageWindow {
  if (!v || typeof v !== "object") return false;
  const w = v as Record<string, unknown>;
  return (
    typeof w.kind === "string" &&
    typeof w.label === "string" &&
    typeof w.percent === "number" &&
    nullableText(w.resetsAt) &&
    typeof w.severity === "string"
  );
}

function isEntry(v: unknown): v is Entry {
  if (!v || typeof v !== "object") return false;
  const e = v as Record<string, unknown>;
  return (
    nullableText(e.subscriptionType) &&
    nullableText(e.email) &&
    typeof e.readAt === "string" &&
    Array.isArray(e.windows) &&
    e.windows.every(isWindow)
  );
}

export class SubscriptionStore {
  private entries = new Map<string, Entry>();

  constructor(private readonly db: HiveDb) {
    // A damaged row never breaks the service: entries that aren't the right shape are dropped.
    const stored = db.getSetting<unknown>(SUBSCRIPTIONS_SETTING);
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      for (const [organization, entry] of Object.entries(stored)) {
        if (organization.trim() && isEntry(entry)) {
          this.entries.set(organization, {
            subscriptionType: entry.subscriptionType,
            email: entry.email,
            windows: entry.windows,
            readAt: entry.readAt,
          });
        }
      }
    }
  }

  /** The subscription's last known usage, or undefined when none is stored. */
  get(organization: string): SubscriptionUsage | undefined {
    const entry = this.entries.get(organization);
    return entry && { organization, ...entry };
  }

  /** Keep an `ok` read's windows under its organization; each read refreshes the type and email too. */
  put(account: UsageAccount, windows: UsageWindow[], readAt: string): void {
    this.entries.set(account.organization, {
      subscriptionType: account.subscriptionType,
      email: account.email,
      windows,
      readAt,
    });
    this.save();
  }

  /** Drop a subscription; false when none was stored under that name. */
  forget(organization: string): boolean {
    if (!this.entries.delete(organization)) return false;
    this.save();
    return true;
  }

  /** Every stored subscription, sorted by organization name, so one keeps its place when you switch. */
  list(): SubscriptionUsage[] {
    return [...this.entries.keys()]
      .sort((a, b) => a.localeCompare(b))
      .map((organization) => ({ organization, ...this.entries.get(organization)! }));
  }

  private save(): void {
    this.db.setSetting(SUBSCRIPTIONS_SETTING, Object.fromEntries(this.entries));
  }
}
