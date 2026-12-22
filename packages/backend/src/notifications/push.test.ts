// The shared key and the devices (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, The shared key;
// Devices; Sending), against a fake push service.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PushKeyPair } from "@hive/shared";
import { HiveDb } from "../db";
import { HttpError } from "../hive";
import { fakePushService, type FakePushService } from "../testing";
import { keyChangedLine, pushNote, PushDevices, refusedHint } from "./push";
import { readKey, writeKey } from "./settings";
import { makeVapidKeys } from "./webPush";

const ORIGIN = "https://mac.tail1234.ts.net:4317";
const GOOGLE = "https://fcm.googleapis.com";
const NOTE = pushNote({ title: "flux", subtitle: "Adjustable font", message: "Round up or down?" }, "/cards/c1", "hive-c1");

const pair = (since: string | null): PushKeyPair => ({ ...makeVapidKeys(), since });

describe("PushDevices", () => {
  let db: HiveDb;
  let push: FakePushService;
  let changes: number;
  let devices: PushDevices;
  let now: Date;
  let ids: number;

  /** Every fake push service a test made: a send goes to the one that holds its endpoint. */
  let services: FakePushService[];
  const service = (origin?: string) => {
    const made = fakePushService(origin);
    services.push(made);
    return made;
  };
  const route = (async (input: string | URL | Request, init?: RequestInit) =>
    services.find((s) => String(input) === s.endpoint)!.fetch(input, init)) as typeof fetch;
  const make = (target = db, timeoutMs?: number) => {
    const d = new PushDevices({
      db: target, fetch: route, log: () => {}, timeoutMs, now: () => now, newId: () => `dev-${++ids}`,
    });
    d.onChange(() => changes++);
    return d;
  };
  const body = (service = push, extra: Record<string, unknown> = {}) => ({
    name: "iPhone", opens: "home", key: devices.key().publicKey, ...service.subscription(), ...extra,
  });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    services = [];
    push = service();
    changes = 0;
    ids = 0;
    now = new Date("2026-12-19T10:00:00.000Z");
    devices = make();
  });
  afterEach(() => db.close());

  describe("the key", () => {
    it("is made once with since null, and kept across a new PushDevices on the same database", () => {
      const key = devices.key();
      expect(key.since).toBeNull();
      expect(Buffer.from(key.publicKey, "base64url")).toHaveLength(65);
      expect(make().key()).toEqual(key);
      expect(devices.keyPair()).toMatchObject({ ...key, privateJwk: { kty: "EC", crv: "P-256" } });
    });

    it("converges two backends on one key whichever order the pairs are PUT in, and never flips back", () => {
      const older = pair("2026-12-01T00:00:00.000Z");
      const younger = pair("2026-12-10T00:00:00.000Z");
      const none = pair(null);
      for (const order of [[older, younger, none], [none, younger, older], [younger, none, older]]) {
        const other = new HiveDb(":memory:");
        const backend = make(other);
        for (const offered of order) backend.adoptKey(offered);
        expect(backend.key()).toEqual({ publicKey: older.publicKey, since: older.since });
        // Offered again later, the losers change nothing.
        backend.adoptKey(none);
        backend.adoptKey(younger);
        expect(backend.key().publicKey).toBe(older.publicKey);
        other.close();
      }
    });

    it("a backend with a since never adopts a since-less key; one without takes a key that has one", () => {
      devices.register(body(), ORIGIN, []);
      const held = devices.key();
      expect(held.since).toBe("2026-12-19T10:00:00.000Z");
      expect(devices.adoptKey(pair(null))).toEqual(held);

      const fresh = new HiveDb(":memory:");
      const other = make(fresh);
      other.key();
      const answer = other.adoptKey(devices.keyPair());
      expect(answer).toEqual(held);
      expect(readKey(fresh)).toMatchObject(held);
      fresh.close();
    });

    it("between two since-less keys, the smaller public key wins", () => {
      const a = pair(null);
      const b = pair(null);
      const [small, big] = a.publicKey < b.publicKey ? [a, b] : [b, a];
      writeKey(db, big);
      expect(devices.adoptKey(small).publicKey).toBe(small.publicKey);
      expect(devices.adoptKey(big).publicKey).toBe(small.publicKey);
    });

    it("the same key with a since it lacks only stamps it, and keeps the devices", () => {
      const key = pair(null);
      writeKey(db, key);
      devices.register(body(), ORIGIN, []);
      // The device stamped it; take the stamp away to see a PUT bring it.
      writeKey(db, { ...readKey(db)!, since: null });
      expect(devices.adoptKey({ ...key, since: "2026-12-02T00:00:00.000Z" })).toEqual({
        publicKey: key.publicKey, since: "2026-12-02T00:00:00.000Z",
      });
      expect(devices.statuses()[0]!.ended).toBeNull();
    });

    it("adopting another key ends every held device, with the key-changed line", () => {
      devices.register(body(), ORIGIN, []);
      const chrome = service(GOOGLE);
      devices.register(body(chrome, { name: "Mac · Chrome", opens: "card" }), ORIGIN, []);
      changes = 0;
      const winner = pair("2026-11-01T00:00:00.000Z");
      expect(devices.adoptKey(winner).publicKey).toBe(winner.publicKey);
      const ended = devices.statuses().map((d) => d.ended?.message);
      expect(ended).toEqual([keyChangedLine("iPhone"), keyChangedLine("Mac · Chrome")]);
      expect(keyChangedLine("iPhone")).toBe(
        "The hive's key changed. iPhone turns notifications on again by itself the next time it opens the hive.");
      expect(changes).toBe(1);
    });

    it("refuses a pair whose private part doesn't make its public key, with 400", () => {
      const good = pair(null);
      const other = pair(null);
      for (const bad of [
        { ...good, publicKey: other.publicKey },
        { ...good, privateJwk: { ...good.privateJwk, d: other.privateJwk.d } },
        { ...good, privateJwk: { ...good.privateJwk, x: other.privateJwk.x } },
        { ...good, since: "later" },
        { publicKey: good.publicKey },
        null,
      ]) {
        expect(() => devices.adoptKey(bad), JSON.stringify(bad)).toThrow(expect.objectContaining({ status: 400 }));
      }
    });
  });

  describe("registering", () => {
    it("answers a new id, stamps the key's since on its first device, and keeps one row per endpoint", () => {
      expect(devices.key().since).toBeNull();
      expect(devices.register(body(), ORIGIN, [])).toEqual({ id: "dev-1" });
      expect(devices.key().since).toBe("2026-12-19T10:00:00.000Z");
      now = new Date("2026-12-19T11:00:00.000Z");
      // The same endpoint without an id answers the held id, and keeps the name it holds.
      expect(devices.register(body(push, { name: "iPhone 2" }), ORIGIN, [])).toEqual({ id: "dev-1" });
      expect(devices.statuses()).toEqual([expect.objectContaining({
        id: "dev-1", name: "iPhone", opens: "home", service: "apple", since: "2026-12-19T10:00:00.000Z",
      })]);
      expect(devices.key().since).toBe("2026-12-19T10:00:00.000Z");
      // With an id, the name is stored as given.
      devices.register(body(push, { id: "dev-1", name: "iPhone 3" }), ORIGIN, []);
      expect(devices.statuses()[0]!.name).toBe("iPhone 3");
    });

    it("replaces a known endpoint held under another id", () => {
      devices.register(body(), ORIGIN, []);
      expect(devices.register(body(push, { id: "page-id" }), ORIGIN, [])).toEqual({ id: "page-id" });
      expect(devices.devices().map((d) => d.id)).toEqual(["page-id"]);
    });

    it("accepts Google's push service for Chrome", () => {
      const chrome = service(GOOGLE);
      expect(chrome.endpoint.startsWith(`${GOOGLE}/fcm/send/`)).toBe(true);
      devices.register(body(chrome, { name: "Mac · Chrome", opens: "card" }), ORIGIN, []);
      expect(devices.statuses()[0]).toMatchObject({ name: "Mac · Chrome", service: "google", opens: "card" });
    });

    it("refuses another key with 409 and a removed id with 410", () => {
      expect(() => devices.register(body(push, { key: pair(null).publicKey }), ORIGIN, []))
        .toThrow(expect.objectContaining({ status: 409 }));
      expect(() => devices.register(body(push, { id: "gone" }), ORIGIN, ["gone"]))
        .toThrow(expect.objectContaining({ status: 410 }));
      expect(devices.devices()).toEqual([]);
    });

    it("hands a removed device's endpoint a new id, not the removed one", () => {
      devices.register(body(), ORIGIN, []);
      expect(devices.register(body(), ORIGIN, ["dev-1"])).toEqual({ id: "dev-2" });
      expect(devices.devices().map((d) => d.id)).toEqual(["dev-2"]);
    });

    it("refuses a page that isn't https, another push origin and keys of the wrong length with 400", () => {
      const good = body();
      expect(() => devices.register(good, "http://localhost:4317", [])).toThrow(expect.objectContaining({ status: 400 }));
      const bad: unknown[] = [
        null,
        { ...good, endpoint: "https://updates.push.services.mozilla.com/wpush/v2/x" },
        { ...good, endpoint: "https://web.push.apple.com.evil.example/x" },
        { ...good, endpoint: "http://web.push.apple.com/x" },
        { ...good, endpoint: "https://fcm.googleapis.com" },
        { ...good, keys: { ...good.keys, p256dh: Buffer.alloc(64, 4).toString("base64url") } },
        { ...good, keys: { ...good.keys, p256dh: Buffer.alloc(65, 2).toString("base64url") } },
        { ...good, keys: { ...good.keys, auth: Buffer.alloc(15).toString("base64url") } },
        { ...good, keys: { ...good.keys, auth: "not base64!" } },
        { ...good, name: "" },
        { ...good, opens: "settings" },
        { ...good, id: "" },
        { endpoint: good.endpoint },
      ];
      for (const b of bad) {
        expect(() => devices.register(b, ORIGIN, []), JSON.stringify(b)).toThrow(HttpError);
      }
      expect(devices.devices()).toEqual([]);
    });

    it("clears ended when the device registers again", async () => {
      devices.register(body(), ORIGIN, []);
      push.answer(410, "");
      await devices.send("dev-1", NOTE);
      expect(devices.statuses()[0]!.ended).not.toBeNull();
      devices.register(body(push, { id: "dev-1" }), ORIGIN, []);
      expect(devices.statuses()[0]!.ended).toBeNull();
    });

    it("remove drops the device and its status, and says whether it held one", async () => {
      devices.register(body(), ORIGIN, []);
      await devices.send("dev-1", NOTE);
      expect(devices.remove("dev-1")).toBe(true);
      expect(devices.remove("dev-1")).toBe(false);
      devices.register(body(push, { id: "dev-1" }), ORIGIN, []);
      expect(devices.statuses()[0]!.lastSentAt).toBeNull();
    });
  });

  // docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md
  describe("the hidden projects", () => {
    it("are stored per Web Push device, kept when it registers again, and send no change", () => {
      devices.register(body(), ORIGIN, []);
      const second = service();
      devices.register(body(second), ORIGIN, []);
      const before = changes;
      devices.setHidden("dev-1", ["p1", "p2", "p1"]);
      expect(changes).toBe(before);
      const hidden = () => devices.devices().map((d) => d.kind === "push" ? d.hidden : null);
      expect(hidden()).toEqual([["p1", "p2"], []]);
      devices.register(body(push, { id: "dev-1" }), ORIGIN, []);
      devices.register(body(), ORIGIN, []);
      expect(devices.device("dev-1")).toMatchObject({ hidden: ["p1", "p2"] });
      expect(devices.device("dev-2")).toMatchObject({ hidden: [] });
      devices.setHidden("dev-1", []);
      expect(devices.device("dev-1")).toMatchObject({ hidden: [] });
    });

    it("are refused with 404 for the Mac app and for a device it doesn't hold", () => {
      devices.register({ name: "Mac app", kind: "app" }, ORIGIN, []);
      expect(() => devices.setHidden("dev-1", ["p1"])).toThrow(expect.objectContaining({ status: 404 }));
      expect(() => devices.setHidden("nope", ["p1"])).toThrow(expect.objectContaining({ status: 404 }));
    });
  });

  describe("the Mac app", () => {
    const app = (extra: Record<string, unknown> = {}) => ({ name: "Mac app", kind: "app", ...extra });

    it("registers over plain http with no key or subscription, a new id, and doesn't stamp the key's since", () => {
      expect(devices.register(app(), "http://localhost:4317", [])).toEqual({ id: "dev-1" });
      expect(devices.key().since).toBeNull();
      expect(devices.devices()).toEqual([
        { kind: "app", id: "dev-1", name: "Mac app", opens: "card", since: "2026-12-19T10:00:00.000Z" },
      ]);
      expect(devices.statuses()).toEqual([{
        id: "dev-1", name: "Mac app", opens: "card", kind: "app", service: null, since: "2026-12-19T10:00:00.000Z",
        ended: null, lastSentAt: null, lastFailure: null,
      }]);
      // With an id, the name is stored as given, and the device keeps when this backend first held it.
      now = new Date("2026-12-19T11:00:00.000Z");
      expect(devices.register(app({ id: "dev-1", name: " Mac app 2 " }), ORIGIN, [])).toEqual({ id: "dev-1" });
      expect(devices.devices()).toEqual([
        { kind: "app", id: "dev-1", name: "Mac app 2", opens: "card", since: "2026-12-19T10:00:00.000Z" },
      ]);
    });

    it("refuses a removed id with 410, and a bad name, id or kind with 400", () => {
      expect(() => devices.register(app({ id: "gone" }), ORIGIN, ["gone"])).toThrow(expect.objectContaining({ status: 410 }));
      for (const bad of [app({ name: "" }), app({ name: 5 }), app({ id: "" }), app({ name: "x".repeat(61) }), { name: "Mac app", kind: "fax" }]) {
        expect(() => devices.register(bad, ORIGIN, []), JSON.stringify(bad)).toThrow(expect.objectContaining({ status: 400 }));
      }
      expect(devices.devices()).toEqual([]);
    });

    it("isn't ended by adopting another key, while every Web Push device is", () => {
      devices.register(body(), ORIGIN, []);
      devices.register(app(), ORIGIN, []);
      devices.adoptKey(pair("2026-11-01T00:00:00.000Z"));
      expect(devices.statuses().map((d) => [d.name, d.ended?.message ?? null])).toEqual([
        ["iPhone", keyChangedLine("iPhone")],
        ["Mac app", null],
      ]);
    });

    it("gets no Web Push, and keeps its page's reports as its last send and failure", async () => {
      devices.register(app(), ORIGIN, []);
      expect(await devices.send("dev-1", NOTE)).toEqual({ ok: false, retry: false, message: "The Mac app gets no Web Push." });
      expect(services.every((s) => s.calls.length === 0)).toBe(true);
      changes = 0;
      devices.recordFailed("dev-1", "macOS didn't show it.");
      expect(devices.statuses()[0]).toMatchObject({ lastSentAt: null, lastFailure: { at: now.toISOString(), message: "macOS didn't show it." } });
      now = new Date("2026-12-19T10:05:00.000Z");
      devices.recordShown("dev-1");
      expect(devices.statuses()[0]).toMatchObject({ lastSentAt: "2026-12-19T10:05:00.000Z", lastFailure: null });
      expect(changes).toBe(2);
    });
  });

  describe("sending", () => {
    it("sends with aes128gcm, TTL 43200, Urgency high and a VAPID header for the page's origin", async () => {
      devices.register(body(), ORIGIN, []);
      expect(await devices.send("dev-1", NOTE)).toEqual({ ok: true });
      const call = push.calls[0]!;
      expect(call.url).toBe(push.endpoint);
      expect(call.headers["content-encoding"]).toBe("aes128gcm");
      expect(call.headers.ttl).toBe("43200");
      expect(call.headers.urgency).toBe("high");
      expect(call.headers.authorization).toMatch(new RegExp(`^vapid t=[^,]+, k=${devices.key().publicKey}$`));
      expect(call.claims).toMatchObject({ aud: "https://web.push.apple.com", sub: ORIGIN });
      expect(call.payload).toEqual({ title: "flux", body: "Adjustable font\nRound up or down?", path: "/cards/c1", tag: "hive-c1" });
      expect(devices.statuses()[0]!.lastSentAt).toBe("2026-12-19T10:00:00.000Z");
    });

    it("ends only the device the service says is gone, on 404 or 410, in the service's own name", async () => {
      const chrome = service(GOOGLE);
      devices.register(body(), ORIGIN, []);
      devices.register(body(chrome, { name: "Mac · Chrome", opens: "card" }), ORIGIN, []);
      chrome.answer(404, JSON.stringify({ reason: "NotFound" }));
      expect(await devices.send("dev-2", NOTE)).toMatchObject({ ok: false, retry: false });
      const [iphone, mac] = devices.statuses();
      expect(iphone!.ended).toBeNull();
      expect(mac!.ended).toMatchObject({ message: "Google's push service answered 404: NotFound" });
      expect(await devices.send("dev-2", NOTE)).toMatchObject({ ok: false, retry: false });
      expect(chrome.calls).toHaveLength(1);
      push.answer(410, JSON.stringify({ reason: "Unregistered" }));
      await devices.send("dev-1", NOTE);
      expect(devices.statuses()[0]!.ended?.message).toBe("Apple's push service answered 410: Unregistered");
    });

    it("doesn't end a device a newer endpoint replaced meanwhile", async () => {
      devices.register(body(), ORIGIN, []);
      const newer = service();
      let release!: () => void;
      const gate = new Promise<void>((done) => (release = done));
      const slow = (async (input: string | URL | Request, init?: RequestInit) => {
        await gate;
        void input;
        void init;
        return new Response(null, { status: 410 });
      }) as typeof fetch;
      const slowDevices = new PushDevices({ db, fetch: slow, log: () => {}, now: () => now });
      const sending = slowDevices.send("dev-1", NOTE);
      devices.register(body(newer, { id: "dev-1" }), ORIGIN, []);
      release();
      await sending;
      expect(devices.statuses()[0]!.ended).toBeNull();
    });

    it("makes 403 the last failure at once, with the hint to open the hive on that device, and no retry", async () => {
      devices.register(body(), ORIGIN, []);
      push.answer(403, JSON.stringify({ reason: "BadJwtToken" }));
      expect(await devices.send("dev-1", NOTE, { lastTry: false })).toMatchObject({ ok: false, retry: false });
      expect(devices.statuses()[0]!.lastFailure?.message)
        .toBe(`Apple's push service answered 403: BadJwtToken. ${refusedHint("iPhone")}`);
      expect(refusedHint("iPhone")).toBe("Open the hive on iPhone to turn its notifications on again.");
    });

    it("marks 429, a 5xx and a network error as retryable, recording only on the last try", async () => {
      const chrome = service(GOOGLE);
      devices.register(body(chrome, { name: "Mac · Chrome", opens: "card" }), ORIGIN, []);
      for (const status of [429, 500, 503]) {
        chrome.answer(status, "");
        expect(await devices.send("dev-1", NOTE, { lastTry: false })).toMatchObject({ ok: false, retry: true });
        expect(devices.statuses()[0]!.lastFailure).toBeNull();
      }
      chrome.failWith(new TypeError("fetch failed"));
      expect(await devices.send("dev-1", NOTE)).toMatchObject({ ok: false, retry: true });
      expect(devices.statuses()[0]!.lastFailure?.message).toBe("Google's push service couldn't be reached: fetch failed");
    });

    it("counts the timeout as retryable", async () => {
      devices = make(db, 20);
      devices.register(body(), ORIGIN, []);
      push.hang();
      expect(await devices.send("dev-1", NOTE)).toEqual({
        ok: false, retry: true, message: "Apple's push service didn't answer within 0 s.",
      });
    });

    it("makes any other answer the last failure at once, and a good send clears it", async () => {
      devices.register(body(), ORIGIN, []);
      push.answer(400, JSON.stringify({ reason: "BadDeviceToken" }));
      expect(await devices.send("dev-1", NOTE, { lastTry: false })).toMatchObject({ ok: false, retry: false });
      expect(devices.statuses()[0]!.lastFailure?.message).toBe("Apple's push service answered 400: BadDeviceToken");
      await devices.send("dev-1", NOTE);
      expect(devices.statuses()[0]!.lastFailure).toBeNull();
    });

    it("says so for a device it doesn't hold", async () => {
      expect(await devices.send("nobody", NOTE)).toEqual({ ok: false, retry: false, message: "This hive holds no such device." });
      expect(push.calls).toHaveLength(0);
    });
  });
});
