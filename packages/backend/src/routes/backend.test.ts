// docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, The name, on the hive.
import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HiveEvent } from "@hive/shared";
import { createApp } from "../app";
import { BackendName } from "../backendName";
import { ProjectChats } from "../chats";
import { HiveDb } from "../db";
import { EventHub } from "../events";
import * as git from "../git";
import { Hive } from "../hive";
import { Notifier, Presence } from "../notifications";
import { FakeProbe, FakeRunner, FakeUsageSource } from "../testing";
import { UsageService } from "../usage";

interface Reply {
  status: number;
  body: any;
}

describe("GET and PUT /api/backend", () => {
  let dir: string;
  let db: HiveDb;
  let hub: EventHub;
  let notifier: Notifier;
  let server: Server;
  let port: number;
  let label: string | null;
  let events: HiveEvent[];

  const build = async (database: HiveDb) => {
    const runner = new FakeRunner();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    const chats = new ProjectChats({ db: database, hub, runner, role });
    const usage = new UsageService({ source: new FakeUsageSource(), hub });
    const hive = new Hive({ db: database, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats });
    const presence = new Presence();
    notifier = new Notifier({ hive, chats, db: database, hub, presence, log: () => {} });
    const backendName = new BackendName({ db: database, hub, label: () => label });
    const options = { chats, usage, notifier, presence, backendName };
    const probe = createApp(hive, hub, { ports: [0], ...options }).listen(0, "127.0.0.1");
    await new Promise((r) => probe.once("listening", r));
    port = (probe.address() as AddressInfo).port;
    probe.close();
    server = createApp(hive, hub, { ports: [port], ...options }).listen(port, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "hive-backend-name-"));
    db = new HiveDb(join(dir, "hive.db"));
    hub = new EventHub();
    label = "studio";
    events = [];
    hub.subscribe((e) => events.push(e));
    await build(db);
  });
  afterEach(() => {
    notifier.close();
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const send = (method: string, body?: unknown) =>
    new Promise<Reply>((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const req = httpRequest(
        {
          host: "127.0.0.1", port, method, path: "/api/backend",
          headers: { host: `127.0.0.1:${port}`, ...(payload ? { "content-type": "application/json" } : {}) },
        },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : null }));
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });

  it("answers no name and the Tailscale first label, or no label without Tailscale", async () => {
    expect((await send("GET")).body).toEqual({ name: null, label: "studio" });
    label = null;
    expect((await send("GET")).body).toEqual({ name: null, label: null });
  });

  it("stores a normalised name, answers it and tells every page", async () => {
    const r = await send("PUT", { name: "  Studio   Mac " });
    expect(r).toEqual({ status: 200, body: { name: "Studio Mac", label: "studio" } });
    expect(events).toContainEqual({ type: "backend.updated", backend: { name: "Studio Mac", label: "studio" } });
    expect((await send("GET")).body).toEqual({ name: "Studio Mac", label: "studio" });
  });

  it("clears the name with an empty string or null", async () => {
    await send("PUT", { name: "Studio" });
    expect((await send("PUT", { name: "" })).body).toEqual({ name: null, label: "studio" });
    await send("PUT", { name: "Studio" });
    expect((await send("PUT", { name: null })).body).toEqual({ name: null, label: "studio" });
    expect((await send("GET")).body.name).toBeNull();
  });

  it("refuses a bad name with its words, and keeps the old one", async () => {
    await send("PUT", { name: "Studio" });
    const r = await send("PUT", { name: "a".repeat(41) });
    expect(r).toEqual({ status: 400, body: { error: "A hive's name is at most 40 characters." } });
    expect((await send("PUT", { name: 5 })).status).toBe(400);
    expect((await send("PUT", {})).status).toBe(400);
    expect((await send("GET")).body.name).toBe("Studio");
  });

  it("keeps the name in the database across a reopen", async () => {
    await send("PUT", { name: "Studio" });
    notifier.close();
    server.close();
    db.close();
    db = new HiveDb(join(dir, "hive.db"));
    await build(db);
    expect((await send("GET")).body).toEqual({ name: "Studio", label: "studio" });
  });
});
