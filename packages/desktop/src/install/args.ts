export interface InstallOptions {
  url: string | null;
  try: boolean;
  remove: boolean;
}

export function parseArgs(argv: readonly string[]): InstallOptions {
  const opts: InstallOptions = { url: null, try: false, remove: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--try") opts.try = true;
    else if (a === "--remove") opts.remove = true;
    else if (a === "--url") {
      const v = argv[++i];
      if (!v) throw new Error("--url needs an address.");
      opts.url = v;
    } else if (a.startsWith("--url=")) opts.url = a.slice("--url=".length);
    else throw new Error(`Unknown option ${a}. Use --url <url>, --try or --remove.`);
  }
  if (opts.url) {
    try {
      new URL(opts.url);
    } catch {
      throw new Error(`--url ${opts.url} is not an address.`);
    }
  }
  return opts;
}

export const REAL = { name: "Claude Hive", bundleId: "local.claude-hive.app" } as const;
export const TRY = { name: "Claude Hive Try", bundleId: "local.claude-hive.try" } as const;
export const IDENTITY = "Claude Hive Local Signing";

export function appIdentity(opts: Pick<InstallOptions, "try">) {
  return opts.try ? TRY : REAL;
}

/** CFBundleShortVersionString must be numeric: `v0.1.0-164-g106ce0d-dirty` gives `0.1.0`. */
export function numericVersion(appVersion: string): string {
  return /^v?(\d+\.\d+\.\d+)/.exec(appVersion)?.[1] ?? "0.0.0";
}
