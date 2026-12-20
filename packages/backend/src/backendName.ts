// The name the hive was given (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, The name, on the hive):
// kept in the settings table, and sent to every page as `backend.updated`.
import { normalBackendName, type BackendInfo } from "@hive/shared";
import type { HiveDb } from "./db";
import type { EventHub } from "./events";
import { HttpError } from "./hive";

const KEY = "backendName";

export interface BackendNameDeps {
  db: HiveDb;
  hub: EventHub;
  /** The hive's own Tailscale first label, or null without Tailscale. */
  label: () => string | null;
}

export class BackendName {
  constructor(private readonly deps: BackendNameDeps) {}

  /** The name, or null while it has none. */
  get(): string | null {
    const value = this.deps.db.getSetting<unknown>(KEY);
    return typeof value === "string" && value ? value : null;
  }

  info(): BackendInfo {
    return { name: this.get(), label: this.deps.label() };
  }

  /** Stores the name (null or "" clears it), tells every page, and answers what the hive now says of itself. */
  set(raw: unknown): BackendInfo {
    if (raw !== null && typeof raw !== "string") throw new HttpError(400, "A hive's name must be text, or null to clear it.");
    const result = normalBackendName(raw);
    if (!result.ok) throw new HttpError(400, result.error);
    if (result.name === null) this.deps.db.deleteSetting(KEY);
    else this.deps.db.setSetting(KEY, result.name);
    const backend = this.info();
    this.deps.hub.emit({ type: "backend.updated", backend });
    return backend;
  }
}
