// The hive's name (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, The name, on the hive).
import type { Router } from "express";
import type { BackendInfo } from "@hive/shared";
import type { BackendName } from "../backendName";
import { body, route } from "./route";

export function backendRoutes(r: Router, backendName: BackendName | undefined): void {
  if (!backendName) return;
  r.get("/backend", route((): BackendInfo => backendName.info()));
  // A body without `name` is refused, so a stray PUT never clears the name.
  r.put("/backend", route((req): BackendInfo => backendName.set(body(req).name)));
}
