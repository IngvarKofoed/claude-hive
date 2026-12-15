// A promise rejection nobody handled costs one stderr line, and the hive keeps running
// (docs/specs/2026-12-15-a-turn-s-late-stop-crashes-the-hive.md). No imports: it must load in a bare child Node.
export function catchStrayRejections(log: (line: string) => void): void {
  process.on("unhandledRejection", (reason) => {
    const text = reason instanceof Error ? (reason.stack ?? String(reason)) : String(reason);
    log(`Unhandled promise rejection, the hive keeps running: ${text}`);
  });
}
