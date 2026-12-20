// A sandboxed preload must be CommonJS, so it is written by hand and copied beside the compiled main process.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
mkdirSync(join(root, "dist"), { recursive: true });
copyFileSync(join(root, "src", "preload.cjs"), join(root, "dist", "preload.cjs"));
