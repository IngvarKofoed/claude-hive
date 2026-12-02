// One hive per database (docs/changelog/2026-12-02-one-hive-per-database.md). A second hive on the same database ran
// the startup recovery meant for a restart against the first one's live cards: it marked running turns cut off and
// undid a landing while its tests ran. The claim is an exclusive SQLite lock on a file beside the database, held by an
// open connection for the life of the process, so the operating system lets go of it however the process ends, a
// SIGKILL included, and no stale pid is ever left to judge.
import Database from "better-sqlite3";

/** A claim on a database, held until `release()` or the process ends. */
export interface DatabaseClaim {
  release(): void;
}

/** The connections that hold a claim. A connection nothing refers to is collected and closed, and the lock with it. */
const held = new Set<Database.Database>();

/** The lock file of a database: `hive.db.lock` beside `hive.db`. */
export const lockPath = (dbPath: string) => `${dbPath}.lock`;

/**
 * Claims the database for this process, or returns null when another process holds it. Waits up to `waitMs` first,
 * so a hive that restarts under `tsx watch` gets the claim once the old process has gone.
 */
export function claimDatabase(dbPath: string, waitMs = 5000): DatabaseClaim | null {
  const lock = new Database(lockPath(dbPath), { timeout: waitMs });
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch (error) {
    lock.close();
    if ((error as { code?: string }).code?.startsWith("SQLITE_BUSY")) return null;
    throw error;
  }
  held.add(lock);
  return {
    release() {
      if (!held.delete(lock)) return;
      lock.exec("ROLLBACK");
      lock.close();
    },
  };
}
