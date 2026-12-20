// Update a hive from Settings (docs/specs/2026-12-20-update-a-hive-from-settings.md): how far behind origin's main the
// hive runs and whether Update may run, and Update itself, which answers 202 and exits half a second later.
import type { Router } from "express";
import type { UpdateInfo, UpdateStarted } from "@hive/shared";
import type { HiveUpdate } from "../update";
import { route } from "./route";

export function updateRoutes(r: Router, update: Pick<HiveUpdate, "info" | "start"> | undefined): void {
  if (!update) return;
  r.get("/update", route((): Promise<UpdateInfo> => update.info()));
  // A refusal's HttpError sets its own 409 over the 202.
  r.post("/update", route((_req, res): Promise<UpdateStarted> => {
    res.status(202);
    return update.start();
  }));
}
