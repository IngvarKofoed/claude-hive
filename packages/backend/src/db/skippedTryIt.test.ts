// Card.skippedTryIt and Card.movedOn as the database keeps them
// (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Lane } from "@hive/shared";
import { HiveDb, type CardRow } from "./index";

function card(id: string, over: Partial<CardRow> = {}): Parameters<HiveDb["insertCard"]>[0] {
  return {
    id, projectId: "p", title: id, ideaTitle: id, ideaText: "An idea.", lane: "ideas", state: "needs-you",
    branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
    reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
    feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false, ...over,
  };
}

const skipped = { reason: "Only docs change.", movedOn: null };

describe("Card.skippedTryIt and Card.movedOn", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
  });
  afterEach(() => db.close());

  it("starts null and round-trips both fields", () => {
    db.insertCard(card("c1", { lane: "check" }));
    expect(db.getCard("c1")!.skippedTryIt).toBeNull();
    expect(db.getCard("c1")!.movedOn).toBeNull();
    db.updateCard("c1", { movedOn: "Round 3 still has 2 bugs." });
    expect(db.getCard("c1")!.movedOn).toBe("Round 3 still has 2 bugs.");
    db.updateCard("c1", { skippedTryIt: { reason: "Docs.", movedOn: "Round 3 still has 2 bugs." } });
    expect(db.getCard("c1")!.skippedTryIt).toEqual({ reason: "Docs.", movedOn: "Round 3 still has 2 bugs." });
    db.updateCard("c1", { skippedTryIt: null });
    expect(db.getCard("c1")!.skippedTryIt).toBeNull();
  });

  it("clears movedOn on every lane change, unless the patch sets it", () => {
    db.insertCard(card("c1", { lane: "check" }));
    db.updateCard("c1", { movedOn: "The reviewer failed." });
    db.updateCard("c1", { state: "working" });
    expect(db.getCard("c1")!.movedOn).toBe("The reviewer failed.");
    db.updateCard("c1", { lane: "ship" });
    expect(db.getCard("c1")!.movedOn).toBeNull();
    db.updateCard("c1", { lane: "build", movedOn: "Kept by the patch." });
    expect(db.getCard("c1")!.movedOn).toBe("Kept by the patch.");
  });

  it("clears skippedTryIt when the card enters Try it, unless the patch sets it", () => {
    db.insertCard(card("c1", { lane: "ship" }));
    db.updateCard("c1", { skippedTryIt: skipped });
    db.updateCard("c1", { lane: "tryit" });
    expect(db.getCard("c1")!.skippedTryIt).toBeNull();
    db.updateCard("c1", { lane: "ship", skippedTryIt: skipped });
    db.updateCard("c1", { lane: "tryit", skippedTryIt: skipped });
    expect(db.getCard("c1")!.skippedTryIt).toEqual(skipped);
  });

  it("keeps skippedTryIt through Build, Check, Ship and Done", () => {
    db.insertCard(card("c1", { lane: "check" }));
    db.updateCard("c1", { lane: "ship", skippedTryIt: skipped });
    for (const lane of ["build", "check", "ship", "done"] as Lane[]) {
      db.updateCard("c1", { lane });
      expect(db.getCard("c1")!.skippedTryIt).toEqual(skipped);
    }
  });
});
