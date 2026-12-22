export const UPDATE_EXIT_CODE: number;
export const RUN_SCRIPT_ENV: string;
export const LAST_UPDATE_ENV: string;
export const KILL_EXIT_CODE: number;
export const KILL_BURST_MS: number;
export const KILL_FREE_RESTARTS: number;
export const KILL_BACKOFF_MS: number;
export const KILL_BACKOFF_MAX_MS: number;

/** Where SIGTERM, SIGHUP and SIGINT arrive: `process`, or a plain EventEmitter in tests. */
export interface RunHiveSignals {
  on(signal: string, listener: () => void): unknown;
  off(signal: string, listener: () => void): unknown;
}

export interface StepResult {
  code: number;
  output?: string;
}

export interface RunHiveSteps {
  build(): Promise<StepResult>;
  install(): Promise<StepResult>;
  /** Runs the hive with this env and resolves with its exit code. */
  startHive(env: Record<string, string | undefined>): Promise<number>;
  /** Runs the new script with `--continue <state>` and resolves with its exit code. */
  handOver(state: { builtFrom: string; last: unknown }): Promise<number>;
}

export interface RunHiveOptions {
  root: string;
  argv?: string[];
  env?: Record<string, string | undefined>;
  steps?: Partial<RunHiveSteps>;
  /** Each line the script prints; defaults to the terminal. */
  log?: (line: string) => void;
  /** Defaults to `process`. */
  signals?: RunHiveSignals;
  /** The clock, in ms; defaults to Date.now. */
  now?: () => number;
  /** The back-off's wait: null after `ms`, or the exit code of a SIGTERM, SIGHUP or SIGINT on `signals` first. */
  wait?: (ms: number, signals: RunHiveSignals) => Promise<number | null>;
}

export function runHive(options: RunHiveOptions): Promise<number>;
