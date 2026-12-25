// Hive.landedNotices: the cards that landed on main in the last 12 h, for the notifier
// (docs/specs/2026-12-25-notification-when-a-card-lands-on-main.md, The landed waits).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { APP_HOLD_MS } from "./notifications";
import { HiveDb, type CardRow } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role } from "./sessions/types";
import { FakeProbe, FakeRunner, makeSpecFormat } from "./testing";

const role = (name: string): Role => ({ name, model: "opus", kind: "conversation", instructions: `Be the ${name}.` });

describe("Hive.landedNotices", () => {
  let db: HiveDb;
  let hive: Hive;
  let format: ReturnType<typeof makeSpecFormat>;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    format = makeSpecFormat();
    hive = new Hive({
      db, hub: new EventHub(), git, runner: new FakeRunner(), probe: new FakeProbe(), role, log: () => {},
      specFormatDir: format.dir, today: () => "2026-12-25", ports: fakePorts(), apps: fakeApps(),
    });
    db.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "blue" });
    const card: Parameters<HiveDb["insertCard"]>[0] = {
      id: "c1", projectId: "p", title: "Adjustable printer font size", ideaTitle: "x", ideaText: "y", lane: "done",
      state: "needs-you", branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
      reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
      feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false,
    } as Parameters<HiveDb["insertCard"]>[0] & Partial<CardRow>;
    db.insertCard(card);
  });
  afterEach(() => {
    hive.close();
    format.cleanup();
    db.close();
  });

  it("names the project, card, landing time and a 7-character commit, and drops landings older than 12 h", () => {
    const at = new Date(Date.now() - 60_000).toISOString();
    db.addEvent("c1", "landed", { commit: "abcdef0123456789" }, "e1", at);
    expect(hive.landedNotices()).toEqual([
      { cardId: "c1", projectId: "p", project: "flux", card: "Adjustable printer font size", at, commit: "abcdef0" },
    ]);
    db.addEvent("c1", "landed", { commit: "0000000" }, "e0", new Date(Date.now() - APP_HOLD_MS - 1000).toISOString());
    expect(hive.landedNotices()).toHaveLength(1);
  });

  it("is empty once the card is in the bin", () => {
    db.addEvent("c1", "landed", { commit: "abcdef0123456789" }, "e1", new Date().toISOString());
    db.setBinned("c1", [], { at: new Date().toISOString(), stopped: [] });
    expect(hive.landedNotices()).toEqual([]);
  });
});
