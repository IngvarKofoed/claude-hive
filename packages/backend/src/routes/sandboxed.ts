// A file served sandboxed: a card's mockup (docs/specs/2026-11-28-mockup-lane-and-designer-role.md, Serving the pages)
// and a project chat's scratch file (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Serving). Its
// scripts run in an opaque origin and can't read the hive's API.
import type { Response } from "express";

/**
 * Sends `file` from `root` with the sandbox's headers, or calls `notFound` when it can't. Not through route(): it would
 * answer with JSON before sendFile has finished.
 */
export function sendSandboxed(res: Response, root: string, file: string, notFound: () => void): void {
  // These files may be framed (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md): the sandbox CSP below
  // replaces the app's frame-ancestors, and the app's X-Frame-Options goes.
  res.removeHeader("X-Frame-Options");
  res.sendFile(file, {
    root,
    dotfiles: "deny",
    cacheControl: false,
    headers: {
      // The page's scripts run in an opaque origin and can't read the hive's API.
      "Content-Security-Policy": "sandbox allow-scripts allow-forms allow-popups allow-modals",
      // That origin makes the folder cross-origin to its own page: module scripts, fonts and fetch() need this, and so
      // does another hive's page fetching a scratch image into an idea.
      "Access-Control-Allow-Origin": "*",
      // A reload shows the latest edit.
      "Cache-Control": "no-store",
    },
  }, (error) => {
    if (error) notFound();
  });
}

/** An Express `*path` parameter as one path. */
export function wildcardPath(segments: unknown): string {
  return Array.isArray(segments) ? segments.join("/") : String(segments ?? "");
}
