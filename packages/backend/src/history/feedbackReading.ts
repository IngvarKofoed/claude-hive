// A Send back's reading, read back from a `feedback` event's data (docs/specs/2026-12-17-keep-the-spec-keeper-s-reading-of-try-it.md).
import type { SendBackPoint } from "@hive/shared";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export type FeedbackReading =
  | { kind: "read"; reason: string; points: SendBackPoint[] }
  | { kind: "no-reading" }
  | { kind: "not-recorded" };

/**
 * `reading: null` is feedback you sent on yourself; a missing key is a row from before the reading was kept, and
 * anything malformed reads the same, so neither is ever counted as 0 bugs.
 */
export function feedbackReading(data: unknown): FeedbackReading {
  const notRecorded: FeedbackReading = { kind: "not-recorded" };
  if (!isObject(data) || !Object.hasOwn(data, "reading")) return notRecorded;
  const reading = data.reading;
  if (reading === null) return { kind: "no-reading" };
  if (!isObject(reading) || typeof reading.reason !== "string" || !Array.isArray(reading.points) || reading.points.length === 0) {
    return notRecorded;
  }
  const ok = reading.points.every((p: unknown) =>
    isObject(p) && typeof p.what === "string" && typeof p.why === "string" && (p.kind === "bug" || p.kind === "spec"));
  if (!ok) return notRecorded;
  return {
    kind: "read",
    reason: reading.reason,
    points: reading.points.map((p: any) => ({ what: p.what, kind: p.kind, why: p.why })),
  };
}
