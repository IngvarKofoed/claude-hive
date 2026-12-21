// The project chats' endpoints (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md, API and events).
import type { Router } from "express";
import type { ProjectChats } from "../chats";
import { HttpError } from "../hive";
import { body, param, route } from "./route";
import { sendSandboxed, wildcardPath } from "./sandboxed";

export function chatRoutes(r: Router, chats: ProjectChats): void {
  // A chat being deleted is gone to every request about it, as a card being deleted is.
  r.use("/chats/:id", (req, res, next) => {
    if (chats.isDeleting(param(req, "id"))) res.status(404).json({ error: "No such chat." });
    else next();
  });

  r.get("/projects/:id/chats", route((req) => chats.list(param(req, "id"))));
  r.post("/projects/:id/chats", route((req) => chats.create(param(req, "id"), body(req).text)));
  r.get("/chats/:id", route((req) => chats.detail(param(req, "id"))));
  r.post("/chats/:id/messages", route((req) => chats.send(param(req, "id"), body(req).text)));
  r.post("/chats/:id/answer", route((req) => chats.answer(param(req, "id"), body(req))));
  r.post("/chats/:id/stop", route((req) => chats.stop(param(req, "id"))));
  r.post("/chats/:id/draft", route((req) => {
    const { kind } = body(req);
    if (kind !== undefined && kind !== "idea" && kind !== "phases") throw new HttpError(400, "kind must be idea or phases.");
    return chats.draft(param(req, "id"), kind);
  }));
  r.delete("/chats/:id/draft", route((req) => chats.closeDraft(param(req, "id"))));
  r.delete("/chats/:id", route((req) => chats.delete(param(req, "id"))));
  // The chat's scratch folder (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Serving): its list, and
  // each file served sandboxed, as a mockup's are.
  r.get("/chats/:id/files", route((req) => chats.files(param(req, "id"))));
  r.get("/chats/:id/files/*path", (req, res) => {
    const notFound = () => {
      if (!res.headersSent) res.status(404).json({ error: "No such file in the chat's folder." });
    };
    let target: { root: string; file: string };
    try {
      target = chats.scratchFile(param(req, "id"), wildcardPath((req.params as Record<string, unknown>).path));
    } catch {
      return notFound();
    }
    sendSandboxed(res, target.root, target.file, notFound);
  });
}
