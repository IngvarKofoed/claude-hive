// docs/specs/2026-12-20-update-a-hive-from-settings.md, The backend: GET and POST /api/update, and health's startedAt.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UPDATE_EXIT_CODE, UPDATE_REFUSALS, type HiveEvent } from "@hive/shared";
import { createApp } from "../app";
import { ProjectChats } from "../chats";
import { HiveDb } from "../db";
import { EventHub } from "../events";
import * as git from "../git";
import { Hive } from "../hive";
import { Notifier, Presence } from "../notifications";
import { FakeProbe, FakeRunner, FakeUsageSource, makeRepo, waitFor, type TempRepo } from "../testing";
import { HiveUpdate, UPDATE_EXIT_DELAY_MS } from "../update";
import { UsageService } from "../usage";

interface Reply {
  status: number;
  body: any;
}

const STARTED = "2026-12-20T10:00:00.000Z";

describe("/api/update", () => {
  let dir: string;
  let repo: TempRepo;
  let db: HiveDb;
  let hub: EventHub;
  let notifier: Notifier;
  let server: Server;
  let port: number;
  let events: HiveEvent[];
  let exit: ReturnType<typeof vi.fn<(code: number) => void>>;

  /** A commit pushed to origin's main from a second clone. */
  const push = () => {
    const pusher = join(dir, "pusher");
    execFileSync("git", ["clone", "-q", join(dir, "origin.git"), pusher]);
    writeFileSync(join(pusher, "new.txt"), "new\n");
    execFileSync("git", ["add", "-A"], { cwd: pusher });
    execFileSync("git", ["-c", "user.name=P", "-c", "user.email=p@p", "commit", "-q", "-m", "new"], { cwd: pusher });
    execFileSync("git", ["push", "-q", "origin", "main"], { cwd: pusher });
  };

  const build = async (withUpdate: boolean) => {
    const runner = new FakeRunner();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    const chats = new ProjectChats({ db, hub, runner, role });
    const usage = new UsageService({ source: new FakeUsageSource(), hub });
    const hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats });
    const presence = new Presence();
    notifier = new Notifier({ hive, chats, db, hub, presence, log: () => {} });
    const update = withUpdate
      ? new HiveUpdate({
          root: repo.root, commit: repo.git("rev-parse", "HEAD"), version: "v1", byScript: true, last: null,
          startedAt: STARTED, running: () => 2, landings: () => hive.landingCount(), hub, exit,
        })
      : undefined;
    const options = { chats, usage, notifier, presence, update };
    const probe = createApp(hive, hub, { ports: [0], ...options }).listen(0, "127.0.0.1");
    await new Promise((r) => probe.once("listening", r));
    port = (probe.address() as AddressInfo).port;
    probe.close();
    server = createApp(hive, hub, { ports: [port], ...options }).listen(port, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-update-route-"));
    repo = makeRepo();
    execFileSync("git", ["clone", "-q", "--bare", repo.root, join(dir, "origin.git")]);
    repo.git("remote", "add", "origin", join(dir, "origin.git"));
    repo.git("fetch", "-q", "origin");
    db = new HiveDb(":memory:");
    hub = new EventHub();
    events = [];
    hub.subscribe((e) => events.push(e));
    exit = vi.fn<(code: number) => void>();
  });
  afterEach(() => {
    notifier.close();
    server.close();
    db.close();
    repo.cleanup();
    rmSync(dir, { recursive: true, force: true });
  });

  const send = (method: string, path: string) =>
    new Promise<Reply>((resolve, reject) => {
      const req = httpRequest(
        { host: "127.0.0.1", port, method, path, headers: { host: `127.0.0.1:${port}` } },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : null }));
        },
      );
      req.on("error", reject);
      req.end();
    });

  it("answers UpdateInfo", async () => {
    await build(true);
    push();
    const r = await send("GET", "/api/update");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      version: "v1", startedAt: STARTED, behind: 1, refusal: null, running: { turns: 2, landings: 0 }, last: null,
    });
  });

  it("answers 409 with the refusal's words, and sends nothing", async () => {
    await build(true);
    const r = await send("POST", "/api/update");
    expect(r).toEqual({ status: 409, body: { error: UPDATE_REFUSALS.upToDate } });
    expect(events.filter((e) => e.type === "hive.updating")).toEqual([]);
    expect(exit).not.toHaveBeenCalled();
  });

  it("answers 202 with startedAt after sending hive.updating, exits with 75 after half a second, and refuses a second press", async () => {
    await build(true);
    push();
    const r = await send("POST", "/api/update");
    expect(r).toEqual({ status: 202, body: { startedAt: STARTED } });
    expect(events.filter((e) => e.type === "hive.updating")).toEqual([{ type: "hive.updating", startedAt: STARTED }]);
    expect(exit).not.toHaveBeenCalled();
    const again = await send("POST", "/api/update");
    expect(again).toEqual({ status: 409, body: { error: UPDATE_REFUSALS.alreadyUpdating } });
    await waitFor(() => exit.mock.calls.length > 0, UPDATE_EXIT_DELAY_MS * 10);
    expect(exit).toHaveBeenCalledWith(UPDATE_EXIT_CODE);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("health carries the hive's startedAt", async () => {
    await build(true);
    const r = await send("GET", "/api/health");
    expect(r.body).toMatchObject({ status: "ok", startedAt: STARTED });
  });

  it("isn't there without update, and health still carries a startedAt", async () => {
    await build(false);
    expect((await send("GET", "/api/update")).status).toBe(404);
    expect((await send("POST", "/api/update")).status).toBe(404);
    const health = await send("GET", "/api/health");
    expect(Number.isNaN(Date.parse(health.body.startedAt))).toBe(false);
  });
});
