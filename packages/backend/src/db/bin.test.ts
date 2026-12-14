// The bin's stamp on a card row and the readers' default filter (docs/specs/2026-12-14-bin-for-deleted-cards.md, Key
// decisions: The bin is a stamp on the card row).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HiveDb, type CardRow } from "./index";

function card(id: string, over: Partial<CardRow> = {}): Parameters<HiveDb["insertCard"]>[0] {
  return {
    id, projectId: "p", title: id, ideaTitle: id, ideaText: "An idea.", lane: "ideas", state: "needs-you",
    branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
    reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
    feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false, ...over,
  };
}

function seed(db: HiveDb): void {
  db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
  db.insertCard(card("a", { lane: "build", state: "working", branch: "hive/a" }));
  db.insertCard(card("b", { waitsFor: "a" }));
  db.insertCard(card("c", { chatId: "chat-1" }));
}

describe("cards.binned", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    seed(db);
  });
  afterEach(() => db.close());

  it("starts null on a new card", () => {
    expect(db.getCard("a")!.binned).toBeNull();
    expect(db.listBinned()).toEqual([]);
  });

  it("leaves a stamped card and its ideas out of listCards, getCard and cardsWaitingFor, unless asked", () => {
    db.setBinned("a", ["b"], { at: "2026-12-14T14:58:00.000Z", stopped: ["developer"] });
    expect(db.listCards().map((c) => c.id)).toEqual(["c"]);
    expect(db.getCard("a")).toBeUndefined();
    expect(db.getCard("b")).toBeUndefined();
    expect(db.cardsWaitingFor("a")).toEqual([]);

    expect(db.listCards({ binned: true }).map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(db.getCard("a", { binned: true })!.binned).toEqual({ at: "2026-12-14T14:58:00.000Z", with: null, stopped: ["developer"] });
    expect(db.getCard("b", { binned: true })!.binned).toEqual({ at: "2026-12-14T14:58:00.000Z", with: "a", stopped: [] });
    expect(db.cardsWaitingFor("a", { binned: true }).map((c) => c.id)).toEqual(["b"]);
    expect(db.listBinned().map((c) => c.id)).toEqual(["a", "b"]);
  });

  it("leaves a binned card out of the cards made from its chat", () => {
    db.setBinned("c", [], { at: "2026-12-14T14:58:00.000Z", stopped: [] });
    expect(db.cardsFromChat("chat-1")).toEqual([]);
  });

  it("brings the card and its ideas back when the stamp is cleared", () => {
    db.setBinned("a", ["b"], { at: "2026-12-14T14:58:00.000Z", stopped: [] });
    db.setBinned("a", ["b"], null);
    expect(db.listCards().map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(db.getCard("a")!.binned).toBeNull();
    expect(db.getCard("b")!.binned).toBeNull();
    expect(db.listBinned()).toEqual([]);
  });

  it("keeps the binned card's other fields, and an id-keyed write still reaches it", () => {
    db.setBinned("a", [], { at: "2026-12-14T14:58:00.000Z", stopped: [] });
    db.updateCard("a", { appStopped: true });
    const row = db.getCard("a", { binned: true })!;
    expect(row.lane).toBe("build");
    expect(row.branch).toBe("hive/a");
    expect(row.appStopped).toBe(true);
  });
});

describe("cards.binned in a file database", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-bin-db-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("survives reopening the database", () => {
    const path = join(dir, "hive.db");
    const first = new HiveDb(path);
    seed(first);
    first.setBinned("a", ["b"], { at: "2026-12-14T14:58:00.000Z", stopped: ["developer"] });
    first.close();
    const second = new HiveDb(path);
    try {
      expect(second.getCard("a")).toBeUndefined();
      expect(second.getCard("a", { binned: true })!.binned).toEqual({ at: "2026-12-14T14:58:00.000Z", with: null, stopped: ["developer"] });
      expect(second.listBinned().map((c) => c.id)).toEqual(["a", "b"]);
    } finally {
      second.close();
    }
  });
});
