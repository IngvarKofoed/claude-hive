// Attached files (docs/specs/2026-12-27-attach-files-that-aren-t-images.md, Upload and serving). An upload is JSON,
// `{ name, data }` with the file in base64, so the guard's rule that every body is JSON holds; app.ts gives this route
// its own 41 MB JSON limit. There's no DELETE: a tray's ✕ only drops the file from the box, and the sweep deletes it.
import { createReadStream } from "node:fs";
import type { Router } from "express";
import { HttpError } from "../hive";
import type { ImageStore } from "../images/store";
import { body, param, route } from "./route";

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** `Content-Disposition` with the name both as a plain ASCII fallback and as RFC 5987's `filename*`. */
export function contentDisposition(kind: "inline" | "attachment", name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export function fileRoutes(r: Router, images: () => ImageStore): void {
  r.post("/files", route((req) => {
    const { name, data } = body(req);
    if (typeof name !== "string" || name.trim().length === 0) throw new HttpError(400, "name must be the file's name.");
    if (typeof data !== "string" || data.length % 4 !== 0 || !BASE64.test(data)) {
      throw new HttpError(400, "data must be the file in base64.");
    }
    return images().addFile(name, Buffer.from(data, "base64"));
  }));

  // An id never changes what it holds, so the browser keeps it for good. A PDF and text open in the tab, sandboxed but
  // for the PDF (Chrome's viewer doesn't load in a sandboxed document); anything else downloads, so a dropped HTML file
  // never runs as the hive.
  r.get("/files/:id", (req, res) => {
    const file = images().readFile(param(req, "id"));
    if (!file) {
      res.status(404).json({ error: "No such file." });
      return;
    }
    const inline = file.mediaType === "application/pdf" || file.mediaType === "text/plain";
    res.setHeader(
      "Content-Type",
      file.mediaType === "text/plain" ? "text/plain; charset=utf-8" : inline ? "application/pdf" : "application/octet-stream",
    );
    res.setHeader("Content-Disposition", contentDisposition(inline ? "inline" : "attachment", file.name));
    res.setHeader("X-Content-Type-Options", "nosniff");
    // The global frame-ancestors stays with the sandbox; a PDF keeps only it.
    if (file.mediaType !== "application/pdf") res.setHeader("Content-Security-Policy", "sandbox; frame-ancestors 'none'");
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    const stream = createReadStream(file.path);
    stream.on("error", () => {
      if (!res.headersSent) res.status(404).json({ error: "No such file." });
      else res.destroy();
    });
    stream.pipe(res);
  });
}
