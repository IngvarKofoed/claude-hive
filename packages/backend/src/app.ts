// The Express app: the API under /api and, when it has been built, the page.
import express, { type NextFunction, type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ProjectChats } from "./chats";
import type { EventHub } from "./events";
import type { Hive } from "./hive";
import type { BackendName } from "./backendName";
import type { ImageStore } from "./images/store";
import type { Notifier, Presence } from "./notifications";
import type { Rulebooks } from "./rulebook";
import type { AddressSnapshot } from "./net/addresses";
import { apiRouter } from "./routes/api";
import type { LoadSampler } from "./load";
import { guard, tailnetOf } from "./security";
import type { Certificates } from "./tls";
import type { TailscaleCert } from "./tls/tailscaleCert";
import type { UsageService } from "./usage";
import type { HiveUpdate } from "./update";

export interface AppOptions {
  /** Ports the page may be served from: the hive's own, and Vite's in dev. */
  ports: number[];
  /** The built page (packages/frontend/dist), served when it exists. */
  pageDir?: string;
  /** The project chats, beside the hive (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md). */
  chats: ProjectChats;
  /** The plan usage the hive holds (docs/specs/2026-11-29-usage-status.md). */
  usage: UsageService;
  /** Notifications over Web Push and their settings (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md). */
  notifier: Notifier;
  /** Which tabs of the page are open, and in front. */
  presence: Presence;
  /** Each project's rulebook (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md); without it, no routes. */
  rulebooks?: Pick<Rulebooks, "read" | "save">;
  /**
   * Other devices, over Tailscale (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md). The hive's own
   * port, where devices reach it over TLS: the first of `ports` when left out.
   */
  hivePort?: number;
  /** The address set: the certificate's names, which the guard takes as its Host allowlist, and the addresses. */
  addresses?: { snapshot(): AddressSnapshot };
  /** The hive's certificate authority. */
  certificates?: Pick<Certificates, "rootDer" | "info" | "problem">;
  /**
   * Tailscale's certificate for the Mac's Tailscale name, for Settings' Other devices
   * (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md).
   */
  tailscaleCert?: Pick<TailscaleCert, "info" | "problem">;
  /** Each address the hive couldn't listen on. */
  listenProblems?: () => string[];
  /** Pasted images (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md); without it, the hive's own store. */
  images?: ImageStore;
  /** The hive's name (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md); without it, no /api/backend. */
  backendName?: BackendName;
  /** Update from Settings (docs/specs/2026-12-20-update-a-hive-from-settings.md); without it, no /api/update. */
  update?: HiveUpdate;
  /** The header's machine load (docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md); without it, the router's own. */
  load?: LoadSampler;
}

export function createApp(hive: Hive, hub: EventHub, options: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  // No page may frame the hive's: a site on the Mac, or a page on the same site as the phone's (a Try it app at its
  // port + 1000, another node of the tailnet), could otherwise clickjack Land on main. Mockup files are the exception:
  // their route takes both headers off and sets its sandboxing CSP, so they may be framed as before
  // (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md).
  app.use((_req, res, next) => {
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    next();
  });
  app.use(guard({
    ports: options.ports,
    hivePort: options.hivePort ?? options.ports[0] ?? 0,
    names: () => options.addresses?.snapshot().names ?? [],
    tailnet: () => tailnetOf(options.addresses?.snapshot().tailscaleName ?? null),
  }));
  // An image upload is base64 JSON: up to 3.75 MiB of picture, 5 MiB in base64, and its unshrunk original up to 30 MiB,
  // 40 MiB in base64. Its route alone gets a larger limit, and the guard's rule that a body is JSON still holds for it
  // (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, docs/specs/2026-12-30-pasted-images-reach-sessions-as-files-th.md).
  app.post("/api/images", express.json({ limit: "48mb" }));
  // An attached file, up to 30 MiB, is 40 MiB in base64 (docs/specs/2026-12-27-attach-files-that-aren-t-images.md).
  app.post("/api/files", express.json({ limit: "41mb" }));
  app.use(express.json({ limit: "1mb" }));
  app.use("/api", apiRouter(hive, hub, options));

  if (options.pageDir && existsSync(join(options.pageDir, "index.html"))) {
    app.use(express.static(options.pageDir));
    // With `root`, only the file's own path is checked for dot-segments: a worktree's page lives under `.claude/`, and an
    // absolute path through it would answer 404 to every link into the page, a notification's click included.
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile("index.html", { root: options.pageDir! }));
  }

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    // A body over its parser's limit: said as such, not as the hive's own failure.
    if ((error as { type?: string })?.type === "entity.too.large") {
      if (!res.headersSent) res.status(413).json({ error: "That's more than the hive takes in one request." });
      return;
    }
    console.error(error);
    if (!res.headersSent) res.status(500).json({ error: "Something went wrong in the hive. See its log." });
  });
  return app;
}
