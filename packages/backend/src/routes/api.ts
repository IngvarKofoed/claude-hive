// The endpoints this slice builds (spec: API), a subset of docs/architecture/api.md.
import { homedir } from "node:os";
import { Router } from "express";
import { APP_VERSION, type HealthResponse, type UpdateIdeaBody, type UpdateProjectBody } from "@hive/shared";
import type { ProjectChats } from "../chats";
import type { EventHub } from "../events";
import { HttpError, type Hive } from "../hive";
import type { Notifier, Presence } from "../notifications";
import { completeFolders } from "../projects/folders";
import type { Rulebooks } from "../rulebook";
import type { UsageService } from "../usage";
import { chatRoutes } from "./chats";
import { imageRoutes } from "./images";
import type { ImageStore } from "../images/store";
import type { BackendName } from "../backendName";
import { backendRoutes } from "./backend";
import type { HiveUpdate } from "../update";
import { updateRoutes } from "./update";
import { deviceRoutes, type DeviceParts } from "./devices";
import { body, param, route } from "./route";
import { rulebookRoutes } from "./rulebook";
import { isTabId, settingsRoutes } from "./settings";

export interface ApiParts extends Partial<DeviceParts> {
  /** The ports the Mac's page is served from; the first is the hive's own. */
  ports: number[];
  chats: ProjectChats;
  usage: UsageService;
  notifier: Notifier;
  presence: Presence;
  /** Each project's rulebook; without it, the rulebook routes aren't there. */
  rulebooks?: Pick<Rulebooks, "read" | "save">;
  /** Pasted images: server.ts passes the one the hive shares; without it, the hive's own. */
  images?: ImageStore;
  /** The hive's name (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md); without it, the routes aren't there. */
  backendName?: BackendName;
  /** Update from Settings (docs/specs/2026-12-20-update-a-hive-from-settings.md); without it, no /api/update. */
  update?: HiveUpdate;
}

/** The @ list's `q`: absent is empty, anything but one string (`?q=a&q=b`) is refused. */
function filesQuery(q: unknown): string {
  if (q !== undefined && typeof q !== "string") throw new HttpError(400, "q must be text.");
  return q ?? "";
}

export function apiRouter(hive: Hive, hub: EventHub, parts: ApiParts): Router {
  const { chats, usage, notifier, presence } = parts;
  const r = Router();

  // A new startedAt after Update says the hive is back (docs/specs/2026-12-20-update-a-hive-from-settings.md).
  const startedAt = parts.update?.startedAt ?? new Date().toISOString();
  r.get("/health", route((): HealthResponse => ({ status: "ok", version: APP_VERSION, startedAt })));
  backendRoutes(r, parts.backendName);
  updateRoutes(r, parts.update);
  deviceRoutes(r, { ...parts, hivePort: parts.hivePort ?? parts.ports[0] ?? 0 });
  // A page's stream carries its tab id: the tab counts as present only while a stream of it is open
  // (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Presence). Without one, the stream is as it was.
  // The page itself says whether it's in front and which device it is
  // (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Stay quiet and presence).
  r.get("/events", (req, res) => {
    const tab = req.query.tab;
    if (isTabId(tab)) {
      presence.open(tab);
      req.on("close", () => presence.close(tab));
    }
    hub.handler(req, res);
  });
  r.get("/board", route(() => hive.board()));
  r.get("/roles", route(() => hive.roles()));
  // The Stats page's cells, worked out on every GET (docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md).
  r.get("/stats", route(() => hive.stats()));
  // The held plan usage, at once: opening the Usage page starts no read (docs/specs/2026-11-29-usage-status.md).
  r.get("/usage", route(() => usage.info()));
  // Retry all: the limit hold lifts whatever a read says, and every waiting card carries on
  // (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md). Answers the usage as it now stands.
  r.post("/usage/retry-all", route(() => {
    hive.retryAll();
    return usage.info();
  }));
  // Refresh on the Usage page (docs/specs/2026-12-06-refresh-usage-now.md): a read that starts after the press, waiting
  // first for one in flight. Answers once it's applied, after usage.updated went out; a failed read is a 200 too.
  r.post("/usage/refresh", route(() => usage.refresh()));
  // Forget a subscription's last known usage (docs/specs/2026-12-06-last-known-usage-per-subscription.md, Forget): the
  // name comes URL-encoded, and every open page hears through usage.updated.
  r.delete("/usage/subscriptions/:organization", route((req) => {
    const info = usage.forget(param(req, "organization"));
    if (!info) throw new HttpError(404, "No such subscription.");
    return info;
  }));

  // A card being deleted is gone to every request about it (docs/specs/2026-11-27-delete-a-card.md), and so is one on
  // its way to the bin or in it, with words that say where it is (docs/specs/2026-12-14-bin-for-deleted-cards.md).
  r.use("/cards/:id", (req, res, next) => {
    const id = param(req, "id");
    if (hive.binState(id)) res.status(404).json({ error: "This card is in the bin." });
    else if (hive.isDeleting(id)) res.status(404).json({ error: "No such card." });
    else next();
  });
  // The @ list's files (docs/specs/2026-12-14-reference-files-with-and-autocomplete.md).
  r.get("/cards/:id/files", route((req) => hive.filesFor({ cardId: param(req, "id") }, filesQuery(req.query.q))));
  // The `/` list's commands for the card's worktree (docs/specs/2026-12-14-commands-in-all-chats.md, The list read).
  r.get("/cards/:id/commands", route((req) => hive.commandsFor({ cardId: param(req, "id") })));
  // The cards the box's `/hive:read` list offers (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md).
  r.get("/cards/:id/readable-cards", route((req) => hive.readableCards({ cardId: param(req, "id") })));
  // Delete card: to the bin for an hour, answering its entry. `also`: the ideas that wait for the card, as the question
  // named them, comma-separated; absent names none.
  r.delete("/cards/:id", route((req) => {
    const also = req.query.also;
    if (also !== undefined && typeof also !== "string") throw new HttpError(400, "also must be card ids, comma-separated.");
    return hive.deleteCard(param(req, "id"), also ? also.split(",").filter(Boolean) : []);
  }));

  // The bin (docs/specs/2026-12-14-bin-for-deleted-cards.md): its entries newest first, Restore, Delete for good, and
  // Empty the bin.
  r.get("/bin", route(() => hive.bin()));
  r.post("/bin/:id/restore", route((req) => hive.restore(param(req, "id"))));
  r.delete("/bin/:id", route((req) => hive.deleteForGood(param(req, "id"))));
  r.delete("/bin", route(() => hive.emptyBin()));

  // A missing folder answers { missing } so the page asks before creating it
  // (docs/specs/2026-11-28-folder-autocomplete-and-git-init-when-ad.md).
  r.post("/projects", route(async (req) => {
    const answer = await hive.addProject(body(req).path, body(req).create === true);
    return answer ?? hive.board();
  }));
  r.get("/folders", route((req) => completeFolders(String(req.query.path ?? ""), homedir())));
  r.get("/projects", route(() => hive.projects()));
  // Lucide's icons for the picker (docs/specs/2026-12-15-icons-for-projects.md), serialized once and sent as it is, so
  // Express's ETag turns a page's second fetch into a 304.
  r.get("/project-icons", route((_req, res) => {
    res.type("json").send(hive.projectIcons());
  }));
  // Before the guard below, which would read `order` as a project id.
  r.put("/projects/order", route((req) => hive.reorderProjects(body(req).projectIds)));
  // A project being removed is gone to every request about it, as a card being deleted is.
  r.use("/projects/:id", (req, res, next) => {
    if (hive.isRemoving(param(req, "id"))) res.status(404).json({ error: "No such project." });
    else next();
  });
  r.patch("/projects/:id", route((req) => hive.updateProject(param(req, "id"), body(req) as UpdateProjectBody)));
  r.get("/projects/:id/files", route((req) => {
    const from = req.query.from;
    if (from !== "checkout" && from !== "base") throw new HttpError(400, "from must be checkout or base.");
    return hive.filesFor({ projectId: param(req, "id"), from }, filesQuery(req.query.q));
  }));
  // The `/` list's commands for the project's checkout (docs/specs/2026-12-14-commands-in-all-chats.md, The list read).
  r.get("/projects/:id/commands", route((req) => hive.commandsFor({ projectId: param(req, "id") })));
  // The cards the box's `/hive:read` list offers (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md).
  r.get("/projects/:id/readable-cards", route((req) => hive.readableCards({ projectId: param(req, "id") })));
  r.get("/projects/:id/removal", route((req) => hive.projectRemoval(param(req, "id"))));
  // The project's Ideas page (docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md).
  r.get("/projects/:id/ideas", route((req) => hive.projectIdeas(param(req, "id"))));
  // The cards an idea may wait for, loops flagged (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md).
  r.get("/projects/:id/wait-options", route((req) => {
    const forId = req.query.for;
    if (forId !== undefined && typeof forId !== "string") throw new HttpError(400, "for must be a card's id.");
    return hive.waitOptions(param(req, "id"), forId || undefined);
  }));
  if (parts.rulebooks) rulebookRoutes(r, parts.rulebooks);
  r.delete("/projects/:id", route((req) => hive.removeProject(param(req, "id"))));
  r.post("/projects/:id/check", route(async (req) => {
    await hive.checkTrust(param(req, "id"));
    return hive.board();
  }));

  // `start`: Add & start, the add and then Start's move (docs/specs/2026-11-30-add-start-in-new-idea.md).
  r.post("/cards", route((req) => {
    const { projectId, title, text, chatId, start, id, waitsFor } = body(req);
    if (start !== undefined && typeof start !== "boolean") throw new HttpError(400, "start must be true or false.");
    if (waitsFor !== undefined && typeof waitsFor !== "string") throw new HttpError(400, "waitsFor must be a card's id.");
    return start
      ? hive.createAndStart(projectId, title, text, chatId, id, waitsFor)
      : hive.createCard(projectId, title, text, chatId, id, waitsFor);
  }));
  // Make it phases: every phase of a chat's list as one chain of ideas (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md).
  r.post("/chats/:id/phases", route((req) => {
    const { phases, waitsFor, start } = body(req);
    if (!Array.isArray(phases) || phases.length === 0) throw new HttpError(400, "Add at least one phase first.");
    if (phases.some((p) => typeof p !== "object" || p === null || Array.isArray(p))) {
      throw new HttpError(400, "Each phase needs a title and an idea.");
    }
    if (start !== undefined && typeof start !== "boolean") throw new HttpError(400, "start must be true or false.");
    if (waitsFor !== undefined && typeof waitsFor !== "string") throw new HttpError(400, "waitsFor must be a card's id.");
    return hive.createPhases(param(req, "id"), { phases, waitsFor, start });
  }));
  r.patch("/cards/:id", route((req) => hive.updateIdea(param(req, "id"), body(req) as UpdateIdeaBody)));
  r.get("/cards/:id", route((req) => hive.cardForPage(param(req, "id"))));
  // The card's sessions and one session's feed, read from Claude Code's transcripts
  // (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md).
  r.get("/cards/:id/sessions", route((req) => hive.sessionList(param(req, "id"))));
  r.get("/cards/:id/sessions/:sessionId", route((req) => hive.sessionFeed(param(req, "id"), param(req, "sessionId"))));
  r.get("/cards/:id/tokens", route((req) => hive.cardTokens(param(req, "id"))));
  // Every lane visit, with times and what each produced (docs/specs/2026-12-01-a-card-s-lane-history-with-times.md).
  r.get("/cards/:id/visits", route((req) => hive.cardVisits(param(req, "id"))));
  r.post("/cards/:id/move", route((req) => hive.moveCard(param(req, "id"), body(req).lane)));
  r.post("/cards/:id/messages", route((req) => hive.sendMessage(param(req, "id"), body(req).text)));
  r.post("/cards/:id/stop", route((req) => hive.stop(param(req, "id"))));
  // Park: back to Ideas from Refine through Try it (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md)
  r.post("/cards/:id/park", route((req) => hive.park(param(req, "id"))));
  r.post("/cards/:id/retry", route((req) => hive.retry(param(req, "id"))));
  r.post("/cards/:id/good", route((req) => hive.good(param(req, "id"), body(req))));
  r.post("/cards/:id/keep-mockup", route((req) => hive.keepMockup(param(req, "id"))));
  // The card's mockup folder, served sandboxed (docs/specs/2026-11-28-mockup-lane-and-designer-role.md, Serving the
  // pages). Not through route(): it would answer with JSON before sendFile has finished.
  r.get("/cards/:id/mockup/*path", (req, res) => {
    const notFound = () => {
      if (!res.headersSent) res.status(404).json({ error: "No such file in the mockup." });
    };
    const segments = (req.params as Record<string, unknown>).path;
    let target: { root: string; file: string };
    try {
      target = hive.mockupFile(param(req, "id"), Array.isArray(segments) ? segments.join("/") : String(segments ?? ""));
    } catch {
      return notFound();
    }
    // Mockup files may be framed as before (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md): the
    // sandbox CSP below replaces the app's frame-ancestors, and the app's X-Frame-Options goes.
    res.removeHeader("X-Frame-Options");
    res.sendFile(target.file, {
      root: target.root,
      dotfiles: "deny",
      cacheControl: false,
      headers: {
        // The page's scripts run in an opaque origin and can't read the hive's API.
        "Content-Security-Policy": "sandbox allow-scripts allow-forms allow-popups allow-modals",
        // That origin makes the folder cross-origin to its own page: module scripts, fonts and fetch() need this.
        "Access-Control-Allow-Origin": "*",
        // A reload shows the designer's latest edit.
        "Cache-Control": "no-store",
      },
    }, (error) => {
      if (error) notFound();
    });
  });
  r.post("/cards/:id/review", route((req) => hive.reviewFromPage(param(req, "id"), req.body ?? {})));
  r.post("/cards/:id/signoff", route((req) => hive.signoffFromPage(param(req, "id"), req.body ?? {})));
  r.put("/cards/:id/pause-before-planner", route((req) => hive.setPauseBeforePlanner(param(req, "id"), body(req).on)));
  r.post("/cards/:id/resume", route((req) => hive.resume(param(req, "id"))));
  r.post("/cards/:id/back-to-spec", route((req) => hive.backToSpec(param(req, "id"))));
  r.post("/cards/:id/back-to-build", route((req) => hive.backToBuild(param(req, "id"))));
  r.post("/cards/:id/move-on", route((req) => hive.moveOn(param(req, "id"))));
  r.post("/cards/:id/feedback", route((req) => hive.feedback(param(req, "id"), req.body ?? {})));
  r.delete("/cards/:id/send-back", route((req) => hive.editSendBack(param(req, "id"))));
  r.post("/cards/:id/accept", route((req) => hive.accept(param(req, "id"), req.body ?? {})));
  r.post("/cards/:id/back-to-tryit", route((req) => hive.backToTryIt(param(req, "id"))));
  r.post("/cards/:id/leave-queue", route((req) => hive.leaveQueue(param(req, "id"))));
  r.get("/cards/:id/ship", route((req) => hive.shipPlan(param(req, "id"))));
  r.post("/cards/:id/land", route(async (req) => {
    await hive.land(param(req, "id"), req.body ?? {});
    return { ok: true };
  }));
  r.post("/cards/:id/app/start", route(async (req) => {
    await hive.appStart(param(req, "id"));
    return { ok: true };
  }));
  r.post("/cards/:id/app/stop", route(async (req) => {
    await hive.appStop(param(req, "id"));
    return { ok: true };
  }));
  r.post("/cards/:id/app/restart", route(async (req) => {
    await hive.appRestart(param(req, "id"));
    return { ok: true };
  }));
  r.post("/cards/:id/setup", route(async (req) => {
    hive.setupAgain(param(req, "id"));
    return { ok: true };
  }));
  // Prepare test data again (docs/specs/2026-12-03-test-data-for-try-it.md, The report, data and API).
  r.post("/cards/:id/seed", route(async (req) => {
    await hive.prepareTestData(param(req, "id"));
    return { ok: true };
  }));
  r.get("/for-you", route(() => hive.forYou()));
  r.post("/for-you/:itemId", route((req) => hive.answer(param(req, "itemId"), body(req) as any)));

  chatRoutes(r, chats);
  imageRoutes(r, () => parts.images ?? hive.images);
  settingsRoutes(r, notifier);

  r.use((_req, res) => res.status(404).json({ error: "No such endpoint." }));
  return r;
}
