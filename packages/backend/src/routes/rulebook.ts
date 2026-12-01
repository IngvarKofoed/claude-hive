// A project's rulebook (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md, Save): read on the Projects page,
// and saved as one commit on main.
import type { Router } from "express";
import type { Rulebooks } from "../rulebook";
import { param, route } from "./route";

export function rulebookRoutes(r: Router, rulebooks: Pick<Rulebooks, "read" | "save">): void {
  // Read again from the base as last fetched, then answered; an empty rulebook when the repo has none.
  r.get("/projects/:id/rulebook", route((req) => rulebooks.read(param(req, "id"))));
  r.put("/projects/:id/rulebook", route((req) => rulebooks.save(param(req, "id"), req.body)));
}
