// The one rule for a hive's name, used by the backend and the page (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md).

export const BACKEND_NAME_MAX = 40;

export type BackendNameResult = { ok: true; name: string | null } | { ok: false; error: string };

/** Trims, turns runs of whitespace into one space; empty or null is no name. Never throws. */
export function normalBackendName(input: string | null | undefined): BackendNameResult {
  const name = (input ?? "").replace(/\s+/gu, " ").trim();
  if (/\p{Cc}/u.test(name)) return { ok: false, error: "A hive's name can't hold a control character." };
  if ([...name].length > BACKEND_NAME_MAX) return { ok: false, error: `A hive's name is at most ${BACKEND_NAME_MAX} characters.` };
  return { ok: true, name: name || null };
}
