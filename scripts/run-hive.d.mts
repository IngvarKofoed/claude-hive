export const UPDATE_EXIT_CODE: number;
export const RUN_SCRIPT_ENV: string;
export const LAST_UPDATE_ENV: string;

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
}

export function runHive(options: RunHiveOptions): Promise<number>;
