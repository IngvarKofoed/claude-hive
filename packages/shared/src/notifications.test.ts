import { describe, expect, it } from "vitest";
import {
  allOnSwitches, DEFAULT_NOTIFY_TEXTS, defaultSharedSettings, deviceSwitches, fillNotification, keyWins, newerSet,
  winningKey, type PushKey, NOTIFY_EXAMPLES, NOTIFY_KIND_OF, NOTIFY_KINDS, NOTIFY_PLACEHOLDERS, unknownPlaceholders,
  type NotifyTexts,
} from "./index";

const card = NOTIFY_EXAMPLES[0]!.values;
const chat = NOTIFY_EXAMPLES[1]!.values;
const texts = (t: Partial<NotifyTexts>): NotifyTexts => ({ ...DEFAULT_NOTIFY_TEXTS, ...t });

describe("fillNotification", () => {
  it("gives today's text from the default templates", () => {
    expect(fillNotification(DEFAULT_NOTIFY_TEXTS, card)).toEqual({
      title: "flux",
      subtitle: "Adjustable printer font size",
      message: "Round the font size up or down?",
    });
    expect(fillNotification(DEFAULT_NOTIFY_TEXTS, chat)).toEqual({
      title: "flux",
      subtitle: "Chat: Printer settings cleanup",
      message: "Should the old print dialog stay for now?",
    });
  });

  it("fills every placeholder, the lane and kind too", () => {
    expect(fillNotification(texts({ title: "{project} · {lane}" }), card).title).toBe("flux · Build");
    expect(fillNotification(texts({ message: "{kind}: {what}" }), card).message)
      .toBe("Questions: Round the font size up or down?");
  });

  it("fills in one pass, so a value that reads like a placeholder stays as it is", () => {
    const values = { ...card, card: "Rename {lane} to {project}" };
    expect(fillNotification(texts({ subtitle: "{card}" }), values).subtitle).toBe("Rename {lane} to {project}");
  });

  it("leaves unknown placeholders, and keys in another case, as typed", () => {
    const filled = fillNotification(texts({ title: "{Lane} {nope}", message: "{what} {} { lane } {{lane}}" }), card);
    expect(filled.title).toBe("{Lane} {nope}");
    expect(filled.message).toBe("Round the font size up or down? {} { lane } {Build}");
  });

  it("reads an empty title as Claude Hive, keeps an empty subtitle, and reads an empty message as today", () => {
    expect(fillNotification({ title: "", subtitle: "", message: "" }, card)).toEqual({
      title: "Claude Hive",
      subtitle: "",
      message: "Open the hive to see what it needs.",
    });
    // A template that fills to nothing counts as empty: the chat's lane.
    expect(fillNotification(texts({ title: " {lane} ", subtitle: "{lane}" }), chat)).toMatchObject({
      title: "Claude Hive",
      subtitle: "",
    });
  });

  it("trims each field at its ends and keeps the gap an empty placeholder leaves inside", () => {
    expect(fillNotification(texts({ title: "  {project} {lane} ·  {kind} " }), chat).title)
      .toBe("flux  ·  Project chat questions");
  });

  it("caps each field at 200 characters with an ellipsis", () => {
    const long = "x".repeat(250);
    const filled = fillNotification({ title: long, subtitle: long, message: long }, card);
    for (const field of [filled.title, filled.subtitle, filled.message]) {
      expect([...field]).toHaveLength(200);
      expect(field.endsWith("…")).toBe(true);
    }
    expect(fillNotification(texts({ message: "y".repeat(200) }), card).message).toBe("y".repeat(200));
  });
});

describe("unknownPlaceholders", () => {
  it("lists each unknown token once, in order, braces included", () => {
    expect(unknownPlaceholders("{nope} {project} {Lane} {nope} {what}")).toEqual(["{nope}", "{Lane}"]);
  });

  it("never lists a known key", () => {
    expect(unknownPlaceholders(NOTIFY_PLACEHOLDERS.map((p) => `{${p.key}}`).join(" "))).toEqual([]);
    expect(unknownPlaceholders("no tokens here { spaced }")).toEqual([]);
  });
});

// docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, Home's new kind
describe("a plan that has to wait", () => {
  it("falls under Stuck, whose description says so", () => {
    expect(NOTIFY_KIND_OF["plan-waits"]).toBe("stuck");
    expect(NOTIFY_KINDS.find((k) => k.id === "stuck")?.description).toBe(
      "A turn failed or stopped, a plan has to wait for code, or nothing runs and the card needs you to carry on",
    );
  });
});

// docs/specs/2026-12-03-pause-before-build.md, Home's new kind
describe("a paused card", () => {
  it("falls under no switch, so it never notifies", () => {
    expect(NOTIFY_KIND_OF.paused).toBeNull();
    const kinds = Object.entries(NOTIFY_KIND_OF).filter(([, kind]) => kind === null).map(([id]) => id);
    expect(kinds).toEqual(["paused"]);
  });
});

describe("keyWins", () => {
  const key = (publicKey: string, since: string | null): PushKey => ({ publicKey, since });

  it("a key with a since beats one without, whatever the public keys", () => {
    expect(keyWins(key("B", "2026-12-01T00:00:00.000Z"), key("A", null))).toBe(true);
    expect(keyWins(key("A", null), key("B", "2026-12-01T00:00:00.000Z"))).toBe(false);
  });

  it("between two with a since, the older wins", () => {
    const old = key("Z", "2026-11-01T00:00:00.000Z");
    const young = key("A", "2026-12-01T00:00:00.000Z");
    expect(keyWins(old, young)).toBe(true);
    expect(keyWins(young, old)).toBe(false);
  });

  it("a tie on since, or two without, goes to the smaller public key", () => {
    expect(keyWins(key("A", null), key("B", null))).toBe(true);
    expect(keyWins(key("B", null), key("A", null))).toBe(false);
    const at = "2026-12-01T00:00:00.000Z";
    expect(keyWins(key("A", at), key("B", at))).toBe(true);
    expect(keyWins(key("B", at), key("A", at))).toBe(false);
  });

  it("a key never wins over itself", () => {
    expect(keyWins(key("A", null), key("A", null))).toBe(false);
    expect(keyWins(key("A", "2026-12-01T00:00:00.000Z"), key("A", "2026-12-01T00:00:00.000Z"))).toBe(false);
  });

  it("winningKey picks the same key in any order", () => {
    const keys = [key("C", null), key("B", "2026-12-02T00:00:00.000Z"), key("D", "2026-12-01T00:00:00.000Z"), key("A", null)];
    expect(winningKey(keys)?.publicKey).toBe("D");
    expect(winningKey([...keys].reverse())?.publicKey).toBe("D");
    expect(winningKey([])).toBeNull();
  });
});

describe("newerSet", () => {
  it("compares savedAt, null being the oldest and an equal time not newer", () => {
    const at = (savedAt: string | null) => ({ savedAt });
    expect(newerSet(at("2026-12-02T00:00:00.000Z"), at("2026-12-01T00:00:00.000Z"))).toBe(true);
    expect(newerSet(at("2026-12-01T00:00:00.000Z"), at("2026-12-02T00:00:00.000Z"))).toBe(false);
    expect(newerSet(at("2026-12-01T00:00:00.000Z"), at("2026-12-01T00:00:00.000Z"))).toBe(false);
    expect(newerSet(at("2026-12-01T00:00:00.000Z"), at(null))).toBe(true);
    expect(newerSet(at(null), at("2026-12-01T00:00:00.000Z"))).toBe(false);
    expect(newerSet(at(null), at(null))).toBe(false);
  });
});

describe("deviceSwitches", () => {
  it("a device with no entry reads as every switch on", () => {
    expect(deviceSwitches(defaultSharedSettings(), "dev-1")).toEqual(allOnSwitches());
  });

  it("reads an entry, a missing kind as on", () => {
    const shared = defaultSharedSettings();
    shared.devices["dev-1"] = { enabled: false, kinds: { stuck: false } as never, badge: true };
    const switches = deviceSwitches(shared, "dev-1");
    expect(switches.enabled).toBe(false);
    expect(switches.kinds.stuck).toBe(false);
    expect(switches.kinds.questions).toBe(true);
  });

  it("reads a missing or non-boolean badge as on, and keeps an explicit false", () => {
    const shared = defaultSharedSettings();
    shared.devices["dev-1"] = { enabled: true, kinds: {} as never } as never;
    shared.devices["dev-2"] = { enabled: true, kinds: {} as never, badge: "no" } as never;
    shared.devices["dev-3"] = { enabled: true, kinds: {} as never, badge: false } as never;
    expect(deviceSwitches(shared, "dev-1").badge).toBe(true);
    expect(deviceSwitches(shared, "dev-2").badge).toBe(true);
    expect(deviceSwitches(shared, "dev-3").badge).toBe(false);
    expect(allOnSwitches().badge).toBe(true);
  });

  it("an id like a prototype key reads as all on", () => {
    expect(deviceSwitches(defaultSharedSettings(), "constructor")).toEqual(allOnSwitches());
  });
});
