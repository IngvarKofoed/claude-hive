// The words for a backend's own machine (docs/specs/2026-12-19-run-a-backend-on-linux.md, Words for the backend's own
// machine): "this Mac" on macOS, as ever; on Linux its Tailscale label, or "this machine" while it has none.

/** The OS a backend runs on: `darwin` is macOS, and anything else counts as linux. */
export type HostOs = "macos" | "linux";

/**
 * How to name a backend's own machine mid-sentence: `this` ("…answers only this Mac") and `the` ("…is taken on the
 * Mac"). On Linux both are the label, or "this machine" with none. A sentence that would start with it is reworded at
 * its call site, so there's no capitalised form.
 */
export function machineWords(os: HostOs, label: string | null): { this: string; the: string } {
  if (os === "macos") return { this: "this Mac", the: "the Mac" };
  const name = label?.trim() || "this machine";
  return { this: name, the: name };
}
