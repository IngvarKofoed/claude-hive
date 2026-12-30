// Pasted images (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, Upload and serving). An upload is JSON, a
// base64 string in `{ data }`, with the unshrunk `original` beside it when the page shrank the image, or `shrunk: true`
// when it shrank it and kept none (docs/specs/2026-12-30-pasted-images-reach-sessions-as-files-th.md, Upload), so the guard's rule that every body is JSON holds; app.ts gives this one route a larger
// JSON limit. There's no DELETE: a tray's ✕ only drops the image from the box, and the sweep deletes it later.
import type { Router } from "express";
import { HttpError } from "../hive";
import type { ImageStore } from "../images/store";
import { body, param, route } from "./route";

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function isBase64(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length % 4 === 0 && BASE64.test(value);
}

export function imageRoutes(r: Router, images: () => ImageStore): void {
  r.post("/images", route((req) => {
    const { data, original, shrunk } = body(req);
    if (!isBase64(data)) throw new HttpError(400, "data must be the image in base64.");
    if (original !== undefined && !isBase64(original)) throw new HttpError(400, "original must be the image in base64.");
    if (shrunk !== undefined && typeof shrunk !== "boolean") throw new HttpError(400, "shrunk must be true or false.");
    const { id } = images().add(Buffer.from(data, "base64"), {
      original: original === undefined ? undefined : Buffer.from(original, "base64"),
      shrunk: original === undefined && shrunk === true,
    });
    return { id };
  }));

  // An id never changes what it holds, so the browser keeps it for good.
  r.get("/images/:id", (req, res) => {
    const image = images().read(param(req, "id"));
    if (!image) {
      res.status(404).json({ error: "No such image." });
      return;
    }
    res.setHeader("Content-Type", image.mediaType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    res.end(image.bytes);
  });
}
