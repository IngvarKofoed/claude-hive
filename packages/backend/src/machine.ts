// The backend's own machine: its OS and its Tailscale label, for the words that name it
// (docs/specs/2026-12-19-run-a-backend-on-linux.md, Words for the backend's own machine).
import type { HostOs } from "@hive/shared";

/** `darwin` is macOS; anything else counts as linux, the one other OS a backend is set up on. */
export function hostOs(platform: NodeJS.Platform | string = process.platform): HostOs {
  return platform === "darwin" ? "macos" : "linux";
}

/** The first label of the machine's Tailscale name, lowercased: `pc` for `PC.tail4a2b.ts.net`; null with no name. */
export function ownLabel(tailscaleName: string | null | undefined): string | null {
  const label = tailscaleName?.split(".")[0]?.trim().toLowerCase();
  return label || null;
}
