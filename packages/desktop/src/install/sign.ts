import { join } from "node:path";
import type { InstallFs } from "./deps.js";

/** The files codesign must reach first: each framework's Helpers and Libraries, and Squirrel's ShipIt. */
function loose(fs: InstallFs, framework: string): string[] {
  const out: string[] = [];
  const a = join(framework, "Versions", "A");
  for (const sub of ["Helpers", "Libraries"]) {
    const dir = join(a, sub);
    for (const name of fs.list(dir).sort()) if (!fs.isDir(join(dir, name))) out.push(join(dir, name));
  }
  const shipIt = join(a, "Resources", "ShipIt");
  if (fs.exists(shipIt) && !fs.isDir(shipIt)) out.push(shipIt);
  return out;
}

/**
 * Inside out, as the probe signed: the loose files in every framework, then each framework, then each Helper app in
 * `Contents/Frameworks`, then the app itself.
 */
export function signOrder(fs: InstallFs, app: string): string[] {
  const frameworksDir = join(app, "Contents", "Frameworks");
  const entries = fs.list(frameworksDir).sort();
  const frameworks = entries.filter((e) => e.endsWith(".framework")).map((e) => join(frameworksDir, e));
  const helpers = entries.filter((e) => e.endsWith(".app")).map((e) => join(frameworksDir, e));
  return [...frameworks.flatMap((f) => loose(fs, f)), ...frameworks, ...helpers, app];
}
