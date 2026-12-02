// One hive per database (docs/changelog/2026-12-02-one-hive-per-database.md): the claim on a throwaway database.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claimDatabase } from "./lock";

describe("claimDatabase", () => {
  let dir: string;
  let dbPath: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-lock-"));
    dbPath = join(dir, "hive.db");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("refuses a second claim while the first holds the database, and gives it once the first is released", () => {
    const first = claimDatabase(dbPath, 50);
    expect(first).not.toBeNull();
    expect(claimDatabase(dbPath, 50)).toBeNull();
    first!.release();
    first!.release();
    const second = claimDatabase(dbPath, 50);
    expect(second).not.toBeNull();
    second!.release();
  });

  it("leaves another database alone", () => {
    const first = claimDatabase(dbPath, 50)!;
    const other = claimDatabase(join(dir, "other.db"), 50);
    expect(other).not.toBeNull();
    other!.release();
    first.release();
  });

  it("is refused while another process holds it, and taken once that process is killed outright", async () => {
    // The holder takes the same lock as claimDatabase, then waits to be killed.
    const holder = spawn(process.execPath, ["-e", `
      const Database = require("better-sqlite3");
      const lock = new Database(${JSON.stringify(`${dbPath}.lock`)});
      lock.exec("BEGIN EXCLUSIVE");
      console.log("held");
      setInterval(() => {}, 1000);
    `], { cwd: process.cwd(), stdio: ["ignore", "pipe", "inherit"] });
    const gone = new Promise((resolve) => holder.on("exit", resolve));
    try {
      await new Promise<void>((resolve, reject) => {
        holder.stdout!.on("data", (chunk: Buffer) => chunk.toString().includes("held") && resolve());
        holder.on("exit", (code) => reject(new Error(`the holder exited with ${code}`)));
      });
      expect(claimDatabase(dbPath, 100)).toBeNull();
    } finally {
      // Killed whatever happened above, so a failed expectation never leaves the holder running.
      holder.kill("SIGKILL");
      await gone;
    }
    const claim = claimDatabase(dbPath, 100);
    expect(claim).not.toBeNull();
    claim!.release();
  }, 15000);
});
