export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Every external command goes through this, so tests never call `security`, `codesign`, `openssl` and the rest. */
export type Runner = (cmd: string, args: string[], opts?: { cwd?: string }) => Promise<RunResult>;

export interface InstallFs {
  exists(path: string): boolean;
  /** Names in a folder; empty when it's missing. */
  list(path: string): string[];
  isDir(path: string): boolean;
  mkdir(path: string): void;
  write(path: string, text: string): void;
  copy(from: string, to: string): void;
  remove(path: string): void;
}

export interface PackagerOptions {
  dir: string;
  name: string;
  appBundleId: string;
  appVersion: string;
  buildVersion: string;
  electronVersion: string;
  icon: string;
  out: string;
  asar: false;
  prune: false;
  overwrite: true;
  platform: "darwin";
  arch: string;
}

export interface InstallDeps {
  platform: string;
  arch: string;
  env: Record<string, string | undefined>;
  home: string;
  /** The repo's root, for `packages/frontend/public/app-icon-512.png` and the local `tsc`. */
  repoRoot: string;
  /** `packages/desktop`. */
  desktopDir: string;
  appVersion: string;
  electronVersion: string;
  /** Electron's package folder, where `install.js` is. */
  electronDir: string;
  log(line: string): void;
  run: Runner;
  fetchJson(url: string): Promise<unknown>;
  fetchBytes(url: string): Promise<Uint8Array>;
  fs: InstallFs;
  packager(options: PackagerOptions): Promise<string[]>;
  sleep(ms: number): Promise<void>;
  /** A password for the throwaway `.p12`. */
  randomPassword(): string;
  nodePath: string;
}
