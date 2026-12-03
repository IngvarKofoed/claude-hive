// Sending to the iPhone (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, Sending to the iPhone).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HiveDb } from "../db";
import { HttpError } from "../hive";
import { fakePushService, type FakePushService } from "../testing";
import { endpointHash, PhonePush, phoneNote, REFUSED_HINT } from "./phone";

const ORIGIN = "https://mac.tail1234.ts.net:4317";
const NOTE = phoneNote({ title: "flux", subtitle: "Adjustable font", message: "Round up or down?" }, "/cards/c1", "hive-c1");

describe("PhonePush", () => {
  let db: HiveDb;
  let push: FakePushService;
  let changes: number;
  let phone: PhonePush;
  const logs: string[] = [];

  const make = (timeoutMs?: number) => {
    const p = new PhonePush({ db, fetch: push.fetch, log: (m) => logs.push(m), timeoutMs });
    p.onChange(() => changes++);
    return p;
  };

  beforeEach(() => {
    db = new HiveDb(":memory:");
    push = fakePushService();
    changes = 0;
    logs.length = 0;
    phone = make();
  });
  afterEach(() => db.close());

  it("makes the key once, and keeps it across a new PhonePush on the same database", () => {
    const key = phone.publicKey();
    expect(Buffer.from(key, "base64url")).toHaveLength(65);
    expect(phone.publicKey()).toBe(key);
    expect(make().publicKey()).toBe(key);
  });

  it("holds no subscription at first, and says so on a send", async () => {
    expect(phone.status()).toEqual({ since: null, endpointHash: null, lastSentAt: null, lastFailure: null, ended: null });
    expect(await phone.send(NOTE)).toEqual({ ok: false, retry: false, message: "No iPhone has turned notifications on yet." });
    expect(push.calls).toHaveLength(0);
  });

  it("stores a subscription, hashing its endpoint, and keeps it across a re-read", () => {
    phone.subscribe(push.subscription(), ORIGIN);
    const status = make().status();
    expect(status.since).not.toBeNull();
    expect(status.endpointHash).toBe(endpointHash(push.endpoint));
    expect(status.endpointHash).not.toMatch(/=/);
    expect(changes).toBe(1);
  });

  it("sends with aes128gcm, TTL 43200, Urgency high and a VAPID header for the subscribed origin, a body the iPhone decrypts", async () => {
    phone.subscribe(push.subscription(), ORIGIN);
    expect(await phone.send(NOTE)).toEqual({ ok: true });
    expect(push.calls).toHaveLength(1);
    const call = push.calls[0]!;
    expect(call.url).toBe(push.endpoint);
    expect(call.headers["content-encoding"]).toBe("aes128gcm");
    expect(call.headers.ttl).toBe("43200");
    expect(call.headers.urgency).toBe("high");
    expect(call.headers.authorization).toMatch(new RegExp(`^vapid t=[^,]+, k=${phone.publicKey()}$`));
    expect(call.claims).toMatchObject({ aud: "https://web.push.apple.com", sub: ORIGIN });
    expect(call.payload).toEqual({ title: "flux", body: "Adjustable font\nRound up or down?", path: "/cards/c1", tag: "hive-c1" });
    expect(phone.status().lastSentAt).not.toBeNull();
  });

  it("puts the message alone in the body when the subtitle is empty", () => {
    expect(phoneNote({ title: "t", subtitle: "", message: "m" }, "/", "g").body).toBe("m");
  });

  it("clears the subscription and keeps when and why on 404 or 410", async () => {
    for (const status of [404, 410]) {
      phone.subscribe(push.subscription(), ORIGIN);
      push.answer(status, JSON.stringify({ reason: "Unregistered" }));
      expect(await phone.send(NOTE)).toMatchObject({ ok: false, retry: false });
      const now = phone.status();
      expect(now.since).toBeNull();
      expect(now.endpointHash).toBeNull();
      expect(now.ended).toMatchObject({ message: `Apple's push service answered ${status}: Unregistered` });
      expect(now.lastFailure).toBeNull();
    }
  });

  it("a new subscription clears ended", async () => {
    phone.subscribe(push.subscription(), ORIGIN);
    push.answer(410, "");
    await phone.send(NOTE);
    expect(phone.status().ended).not.toBeNull();
    phone.subscribe(push.subscription(), ORIGIN);
    expect(phone.status().ended).toBeNull();
  });

  it("makes 403 the last failure at once, with the words to turn notifications on again, and no retry", async () => {
    phone.subscribe(push.subscription(), ORIGIN);
    push.answer(403, JSON.stringify({ reason: "BadJwtToken" }));
    const result = await phone.send(NOTE, { lastTry: false });
    expect(result).toMatchObject({ ok: false, retry: false });
    expect(phone.status().lastFailure?.message).toBe(`Apple's push service answered 403: BadJwtToken. ${REFUSED_HINT}`);
    expect(REFUSED_HINT).toBe("Open the hive from your iPhone's home screen to turn notifications on again.");
  });

  it("marks 429, a 5xx and a network error as retryable, recording only on the last try", async () => {
    phone.subscribe(push.subscription(), ORIGIN);
    for (const status of [429, 500, 503]) {
      push.answer(status, JSON.stringify({ reason: "TooManyRequests" }));
      expect(await phone.send(NOTE, { lastTry: false })).toMatchObject({ ok: false, retry: true });
      expect(phone.status().lastFailure).toBeNull();
    }
    push.failWith(new TypeError("fetch failed"));
    expect(await phone.send(NOTE, { lastTry: false })).toMatchObject({ ok: false, retry: true });
    expect(phone.status().lastFailure).toBeNull();
    push.failWith(new TypeError("fetch failed"));
    expect(await phone.send(NOTE)).toMatchObject({ ok: false, retry: true });
    expect(phone.status().lastFailure?.message).toBe("Apple's push service couldn't be reached: fetch failed");
  });

  it("counts the timeout as retryable", async () => {
    phone = make(20);
    phone.subscribe(push.subscription(), ORIGIN);
    push.hang();
    expect(await phone.send(NOTE)).toEqual({
      ok: false, retry: true, message: "Apple's push service didn't answer within 0 s.",
    });
    expect(phone.status().lastFailure).not.toBeNull();
  });

  it("makes any other answer the last failure at once", async () => {
    phone.subscribe(push.subscription(), ORIGIN);
    push.answer(400, JSON.stringify({ reason: "BadDeviceToken" }));
    expect(await phone.send(NOTE, { lastTry: false })).toMatchObject({ ok: false, retry: false });
    expect(phone.status().lastFailure?.message).toBe("Apple's push service answered 400: BadDeviceToken");
  });

  it("a good send clears the last failure", async () => {
    phone.subscribe(push.subscription(), ORIGIN);
    push.answer(400, "");
    await phone.send(NOTE);
    expect(phone.status().lastFailure).not.toBeNull();
    await phone.send(NOTE);
    expect(phone.status().lastFailure).toBeNull();
  });

  it("refuses an endpoint off Apple's push host, and keys of the wrong length, with 400", () => {
    const good = push.subscription();
    const bad: unknown[] = [
      null,
      { ...good, endpoint: "https://fcm.googleapis.com/fcm/send/x" },
      { ...good, endpoint: "https://web.push.apple.com.evil.example/x" },
      { ...good, endpoint: "http://web.push.apple.com/x" },
      { ...good, keys: { ...good.keys, p256dh: Buffer.alloc(64, 4).toString("base64url") } },
      { ...good, keys: { ...good.keys, p256dh: Buffer.alloc(65, 2).toString("base64url") } },
      { ...good, keys: { ...good.keys, auth: Buffer.alloc(15).toString("base64url") } },
      { ...good, keys: { ...good.keys, auth: "not base64!" } },
      { endpoint: good.endpoint },
    ];
    for (const body of bad) {
      expect(() => phone.subscribe(body, ORIGIN), JSON.stringify(body)).toThrow(HttpError);
    }
    expect(phone.status().since).toBeNull();
  });

  it("keeps when it was turned on for the same endpoint again, and starts afresh for a new one", async () => {
    let now = new Date("2026-12-03T10:00:00Z");
    phone = new PhonePush({ db, fetch: push.fetch, now: () => now, log: () => {} });
    phone.subscribe(push.subscription(), ORIGIN);
    now = new Date("2026-12-03T11:00:00Z");
    phone.subscribe(push.subscription(), ORIGIN);
    expect(phone.status().since).toBe("2026-12-03T10:00:00.000Z");
    const other = fakePushService();
    phone.subscribe(other.subscription(), ORIGIN);
    expect(phone.status().since).toBe("2026-12-03T11:00:00.000Z");
    expect(phone.status().endpointHash).toBe(endpointHash(other.endpoint));
  });
});
