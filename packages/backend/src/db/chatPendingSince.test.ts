// When a chat's question was asked (docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md).
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HiveDb } from "./index";

const question = (id: string) => ({ id, kind: "question" as const, questions: [] });

function seed(db: HiveDb): void {
  db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue" });
  db.insertChat({ id: "ch", projectId: "p", title: "A chat", sessionId: "s" });
}

describe("chats.pending_since", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("is stamped when a question is set, kept across other patches and a replaced question, cleared with it", () => {
    const db = new HiveDb(":memory:");
    seed(db);
    expect(db.getChat("ch")!.pendingSince).toBeNull();

    vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
    db.updateChat("ch", { pending: question("q1") });
    expect(db.getChat("ch")!.pendingSince).toBe("2026-12-23T10:00:00.000Z");

    vi.setSystemTime(new Date("2026-12-23T10:05:00Z"));
    db.updateChat("ch", { updatedAt: "2026-12-23T10:05:00.000Z", lastMessage: "hi" });
    expect(db.getChat("ch")!.pendingSince).toBe("2026-12-23T10:00:00.000Z");
    db.updateChat("ch", { pending: question("q2") });
    expect(db.getChat("ch")!.pending).toMatchObject({ id: "q2" });
    expect(db.getChat("ch")!.pendingSince).toBe("2026-12-23T10:00:00.000Z");

    db.updateChat("ch", { pending: null });
    expect(db.getChat("ch")!.pendingSince).toBeNull();

    vi.setSystemTime(new Date("2026-12-23T11:00:00Z"));
    db.updateChat("ch", { pending: question("q3") });
    expect(db.getChat("ch")!.pendingSince).toBe("2026-12-23T11:00:00.000Z");
    db.close();
  });

  it("is added, empty, to a database from before it", () => {
    vi.useRealTimers();
    const dir = mkdtempSync(join(tmpdir(), "hive-pending-since-"));
    const path = join(dir, "hive.db");
    try {
      const first = new HiveDb(path);
      seed(first);
      first.updateChat("ch", { pending: question("q") });
      first.close();
      const raw = new Database(path);
      raw.exec("ALTER TABLE chats DROP COLUMN pending_since");
      raw.close();

      const reopened = new HiveDb(path);
      expect(reopened.getChat("ch")!.pending).toMatchObject({ id: "q" });
      expect(reopened.getChat("ch")!.pendingSince).toBeNull();
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
