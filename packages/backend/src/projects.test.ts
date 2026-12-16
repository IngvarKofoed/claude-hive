// Project colors, the removal preview and removing a project
// (docs/specs/2026-11-28-project-colors-on-a-new-projects-page.md), driven through a fake runner on throwaway repos.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROJECT_COLORS, type HiveEvent, type ProjectColor } from "@hive/shared";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, type GitService } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import { lucideCatalog, type IconCatalog } from "./projects/icons";
import type { Role, TrustProbe } from "./sessions/types";
import { deleteForGood, FakeProbe, FakeRunner, makeRepo, makeSpecFormat, settle, waitFor, type TempRepo } from "./testing";

type Internals = { landingProjects: Map<string, string>; moving: Set<string>; deleting: Set<string> };

describe("project colors and removing a project", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let events: HiveEvent[];
  let logged: string[];
  const repos: TempRepo[] = [];

  const role = (name: string): Role => ({ name, model: "opus", kind: "work", instructions: `Be the ${name}.` });
  const newHive = (gitService: GitService = git, probe: TrustProbe = new FakeProbe(), icons?: IconCatalog) => {
    const hub = new EventHub();
    hub.subscribe((e) => events.push(e));
    return new Hive({
      db, hub, git: gitService, runner, probe, role, log: (m) => logged.push(m),
      specFormatDir: format.dir, today: () => "2026-11-28", ports: fakePorts(), apps: fakeApps(), icons,
    });
  };
  const anotherRepo = (options?: Parameters<typeof makeRepo>[0]) => {
    const r = makeRepo(options);
    repos.push(r);
    return r;
  };
  const internals = () => hive as unknown as Internals;

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    events = [];
    logged = [];
    hive = newHive();
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    for (const r of repos.splice(0)) r.cleanup();
    format.cleanup();
    db.close();
  });

  const count = (table: string, id: string) =>
    (db.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${table === "cards" ? "id" : "card_id"} = ?`).get(id) as { n: number }).n;

  /** Rows for projects the test needs only as color holders, with no repo behind them. */
  const insertProjects = (colors: ProjectColor[]) =>
    colors.forEach((color, i) =>
      db.insertProject({ id: `x${i}`, name: `x${i}`, path: `/nowhere/x${i}`, trustWarning: false, color, notify: true }));

  async function addProject(root = repo.root) {
    await hive.addProject(root);
    return hive.board().projects.find((p) => p.path === realpathSync(root))!;
  }

  /** A card in Refine, with its worktree and branch, and its product owner's turn running. */
  async function inRefine(projectId: string, title = "Font") {
    const card = hive.createCard(projectId, title, "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const detail = hive.card(card.id);
    return { id: card.id, po: runner.last, worktree: detail.worktreePath!, branch: detail.branch! };
  }

  /** A card in Build with a commit on its branch, its turn ended. */
  async function inBuildWithCommit(projectId: string) {
    const card = await inRefine(projectId, "Build card");
    await card.po.end();
    writeFileSync(join(card.worktree, "feature.txt"), "the card's work\n");
    git_(card.worktree, "add", "-A");
    git_(card.worktree, "commit", "-q", "-m", "Build: the card");
    db.updateCard(card.id, { lane: "build", state: "needs-you" });
    return card;
  }

  /** A landed card: in Done, its worktree and branch removed as Ship removes them, the row still naming its branch. */
  async function landed(projectId: string) {
    const card = await inRefine(projectId, "Landed card");
    await card.po.end();
    git_(repo.root, "worktree", "remove", "--force", card.worktree);
    git_(repo.root, "branch", "-D", card.branch);
    db.updateCard(card.id, {
      lane: "done", state: "needs-you", worktreePath: null,
      landed: { commit: "abc", subject: "Landed", base: "main", remote: false, checkout: "updated" },
    });
    return card;
  }

  const git_ = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();

  // ---------- picking a color ----------

  describe("picking", () => {
    it("gives the first project blue and the second orange", async () => {
      expect((await addProject()).color).toBe("blue");
      expect((await addProject(anotherRepo().root)).color).toBe("orange");
      expect(events.filter((e) => e.type === "project.updated").map((e) => (e as any).project.color))
        .toEqual(expect.arrayContaining(["blue", "orange"]));
    });

    it("gives a ninth project blue when all 8 are used once", async () => {
      insertProjects(PROJECT_COLORS.map((c) => c.id));
      expect((await addProject()).color).toBe("blue");
    });

    it("gives the least-used color, earliest in palette order on a tie", async () => {
      insertProjects([...PROJECT_COLORS.map((c) => c.id), "blue"]);
      expect((await addProject()).color).toBe("orange");
    });

    it("frees a removed project's color for the next add", async () => {
      const first = await addProject();
      expect((await addProject(anotherRepo().root)).color).toBe("orange");
      await hive.removeProject(first.id);
      expect((await addProject(anotherRepo().root)).color).toBe("blue");
    });
  });

  describe("the backfill on open", () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "hive-colors-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("gives projects from before this change distinct colors in created_at order", () => {
      const path = join(dir, "hive.db");
      const old = new HiveDb(path);
      // Inserted newest first, so created_at, not insertion order, decides.
      old.insertProject({ id: "later", name: "later", path: "/later", trustWarning: false, color: "blue", notify: true });
      old.insertProject({ id: "earlier", name: "earlier", path: "/earlier", trustWarning: false, color: "blue", notify: true });
      old.close();
      // As the database was before this change.
      const raw = new Database(path);
      raw.prepare("UPDATE projects SET created_at = ? WHERE id = 'earlier'").run("2026-11-01T08:00:00.000Z");
      raw.prepare("UPDATE projects SET created_at = ? WHERE id = 'later'").run("2026-11-02T08:00:00.000Z");
      raw.exec("ALTER TABLE projects DROP COLUMN color");
      raw.close();

      const reopened = new HiveDb(path);
      expect(reopened.getProject("earlier")!.color).toBe("blue");
      expect(reopened.getProject("later")!.color).toBe("orange");
      reopened.close();
    });

    it("replaces an invalid key and keeps a valid one, counting the valid ones already stored", () => {
      const path = join(dir, "hive.db");
      const old = new HiveDb(path);
      old.insertProject({ id: "a", name: "a", path: "/a", trustWarning: false, color: "blue", notify: true });
      old.insertProject({ id: "b", name: "b", path: "/b", trustWarning: false, color: "blue", notify: true });
      old.insertProject({ id: "c", name: "c", path: "/c", trustWarning: false, color: "green", notify: true });
      old.close();
      const raw = new Database(path);
      raw.prepare("UPDATE projects SET created_at = ?, color = 'crimson' WHERE id = 'a'").run("2026-11-01T08:00:00.000Z");
      raw.prepare("UPDATE projects SET created_at = ?, color = NULL WHERE id = 'b'").run("2026-11-02T08:00:00.000Z");
      raw.prepare("UPDATE projects SET created_at = ? WHERE id = 'c'").run("2026-11-03T08:00:00.000Z");
      raw.close();

      const reopened = new HiveDb(path);
      // c's green was stored, so a (first) gets blue and b gets orange; c keeps green.
      expect(["a", "b", "c"].map((id) => reopened.getProject(id)!.color)).toEqual(["blue", "orange", "green"]);
      reopened.close();
    });
  });

  // ---------- the board order (docs/specs/2026-12-02-project-sorting-order.md) ----------

  describe("the project order", () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "hive-order-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    const row = (id: string, color: ProjectColor = "blue") =>
      ({ id, name: id, path: `/nowhere/${id}`, trustWarning: false, color, notify: true });
    const ids = (d: HiveDb) => d.listProjects().map((p) => p.id);

    it("lists the projects as setProjectOrder put them", () => {
      for (const id of ["a", "b", "c"]) db.insertProject(row(id));
      expect(ids(db)).toEqual(["a", "b", "c"]);
      db.setProjectOrder(["c", "a", "b"]);
      expect(ids(db)).toEqual(["c", "a", "b"]);
    });

    it("keeps the order when the database file is reopened", () => {
      const path = join(dir, "hive.db");
      const first = new HiveDb(path);
      for (const id of ["a", "b", "c"]) first.insertProject(row(id));
      first.setProjectOrder(["b", "c", "a"]);
      first.close();
      const reopened = new HiveDb(path);
      expect(ids(reopened)).toEqual(["b", "c", "a"]);
      reopened.close();
    });

    it("puts a project added after a reorder last", () => {
      for (const id of ["a", "b"]) db.insertProject(row(id));
      db.setProjectOrder(["b", "a"]);
      db.insertProject(row("c"));
      expect(ids(db)).toEqual(["b", "a", "c"]);
    });

    it("backfills positions in created_at order on a database from before, and changes nothing the second time", () => {
      const path = join(dir, "hive.db");
      const old = new HiveDb(path);
      old.insertProject(row("later"));
      old.insertProject(row("earlier"));
      old.close();
      const raw = new Database(path);
      raw.prepare("UPDATE projects SET created_at = ? WHERE id = 'earlier'").run("2026-11-01T08:00:00.000Z");
      raw.prepare("UPDATE projects SET created_at = ? WHERE id = 'later'").run("2026-11-02T08:00:00.000Z");
      raw.exec("ALTER TABLE projects DROP COLUMN position");
      raw.close();

      const once = new HiveDb(path);
      expect(ids(once)).toEqual(["earlier", "later"]);
      once.setProjectOrder(["later", "earlier"]);
      once.close();
      const twice = new HiveDb(path);
      expect(ids(twice)).toEqual(["later", "earlier"]);
      twice.close();
    });

    it("assigns a color backfill by created_at even after a reorder", () => {
      const path = join(dir, "hive.db");
      const old = new HiveDb(path);
      old.insertProject(row("a"));
      old.insertProject(row("b"));
      old.setProjectOrder(["b", "a"]);
      old.close();
      const raw = new Database(path);
      raw.prepare("UPDATE projects SET created_at = ? WHERE id = 'a'").run("2026-11-01T08:00:00.000Z");
      raw.prepare("UPDATE projects SET created_at = ? WHERE id = 'b'").run("2026-11-02T08:00:00.000Z");
      raw.exec("ALTER TABLE projects DROP COLUMN color");
      raw.close();
      const reopened = new HiveDb(path);
      expect(reopened.getProject("a")!.color).toBe("blue");
      expect(reopened.getProject("b")!.color).toBe("orange");
      expect(ids(reopened)).toEqual(["b", "a"]);
      reopened.close();
    });

    it("reorderProjects emits one projects.reordered with every id, and none when nothing changes", () => {
      for (const id of ["a", "b", "c"]) db.insertProject(row(id));
      events.length = 0;
      const answer = hive.reorderProjects(["c", "a"]);
      expect(answer.projects.map((p) => p.id)).toEqual(["c", "b", "a"]);
      expect(events.filter((e) => e.type === "projects.reordered")).toEqual([
        { type: "projects.reordered", projectIds: ["c", "b", "a"] },
      ]);
      events.length = 0;
      hive.reorderProjects(["c", "a"]);
      hive.reorderProjects([]);
      expect(events.filter((e) => e.type === "projects.reordered")).toEqual([]);
    });
  });

  // ---------- the notify switch (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md) ----------

  describe("the notify switch", () => {
    it("starts on for a new project", async () => {
      const a = await addProject();
      expect(a.notify).toBe(true);
      expect(db.getProject(a.id)!.notify).toBe(true);
    });

    it("saves { notify: false } across a re-read of the database, and sends project.updated once", () => {
      const dir = mkdtempSync(join(tmpdir(), "hive-notify-"));
      try {
        const path = join(dir, "hive.db");
        db.close();
        db = new HiveDb(path);
        hive.close();
        hive = newHive();
        db.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "teal", notify: true });
        events = [];
        const summary = hive.updateProject("p", { notify: false });
        expect(summary).toEqual({
          id: "p", name: "flux", path: "/flux", trustWarning: false, color: "teal", notify: false, notifyPhone: true,
          icon: null,
        });
        expect(events).toEqual([{ type: "project.updated", project: summary }]);
        hive.close();
        db.close();
        db = new HiveDb(path);
        hive = newHive();
        expect(db.getProject("p")!.notify).toBe(false);
        expect(hive.projects().projects[0]!.notify).toBe(false);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("keeps notify on a color-only patch, and changes both in one patch with one event", async () => {
      const a = await addProject();
      hive.updateProject(a.id, { notify: false });
      events = [];
      expect(hive.updateProject(a.id, { color: "pink" })).toMatchObject({ color: "pink", notify: false });
      const both = hive.updateProject(a.id, { color: "green", notify: true });
      expect(both).toMatchObject({ color: "green", notify: true });
      expect(events.filter((e) => e.type === "project.updated")).toHaveLength(2);
    });

    it("answers 400 for a notify that isn't a boolean, and saves nothing from a patch it refuses", async () => {
      const a = await addProject();
      for (const body of [{ notify: "no" }, { notify: 0 }, { notify: null }, { color: "green", notify: "yes" }]) {
        expect(() => hive.updateProject(a.id, body as any))
          .toThrow(expect.objectContaining({ status: 400, message: "notify must be true or false." }));
      }
      expect(db.getProject(a.id)).toMatchObject({ color: "blue", notify: true });
    });

    it("turns on every project in a database from before the column", () => {
      const dir = mkdtempSync(join(tmpdir(), "hive-notify-"));
      try {
        const path = join(dir, "hive.db");
        const old = new HiveDb(path);
        old.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "blue", notify: false });
        old.close();
        const raw = new Database(path);
        raw.exec("ALTER TABLE projects DROP COLUMN notify");
        raw.close();
        const reopened = new HiveDb(path);
        expect(reopened.getProject("p")!.notify).toBe(true);
        reopened.close();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  // ---------- the iPhone's switch (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md) ----------

  describe("the iPhone's switch", () => {
    it("starts on for a new project", async () => {
      const a = await addProject();
      expect(a.notifyPhone).toBe(true);
      expect(db.getProject(a.id)!.notifyPhone).toBe(true);
    });

    it("saves { notifyPhone: false } across a re-read of the database, apart from notify, and sends project.updated once", () => {
      const dir = mkdtempSync(join(tmpdir(), "hive-notify-phone-"));
      try {
        const path = join(dir, "hive.db");
        db.close();
        db = new HiveDb(path);
        hive.close();
        hive = newHive();
        db.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "teal", notify: true });
        events = [];
        const summary = hive.updateProject("p", { notifyPhone: false });
        expect(summary).toEqual({
          id: "p", name: "flux", path: "/flux", trustWarning: false, color: "teal", notify: true, notifyPhone: false,
          icon: null,
        });
        expect(events).toEqual([{ type: "project.updated", project: summary }]);
        hive.close();
        db.close();
        db = new HiveDb(path);
        hive = newHive();
        expect(db.getProject("p")).toMatchObject({ notify: true, notifyPhone: false });
        expect(hive.projects().projects[0]).toMatchObject({ notify: true, notifyPhone: false });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("answers 400 for a notifyPhone that isn't a boolean, and saves nothing from a patch it refuses", async () => {
      const a = await addProject();
      for (const body of [{ notifyPhone: "no" }, { notifyPhone: 1 }, { notifyPhone: null }, { notify: false, notifyPhone: "x" }]) {
        expect(() => hive.updateProject(a.id, body as any))
          .toThrow(expect.objectContaining({ status: 400, message: "notifyPhone must be true or false." }));
      }
      expect(db.getProject(a.id)).toMatchObject({ notify: true, notifyPhone: true });
      expect(() => hive.updateProject(a.id, {})).toThrow(expect.objectContaining({ status: 400, message: "Send a color, an icon or a notify switch." }));
    });

    it("turns the iPhone on for every project in a database from before the column", () => {
      const dir = mkdtempSync(join(tmpdir(), "hive-notify-phone-"));
      try {
        const path = join(dir, "hive.db");
        const old = new HiveDb(path);
        old.insertProject({
          id: "p", name: "flux", path: "/flux", trustWarning: false, color: "blue", notify: false, notifyPhone: false,
        });
        old.close();
        const raw = new Database(path);
        raw.exec("ALTER TABLE projects DROP COLUMN notify_phone");
        raw.close();
        const reopened = new HiveDb(path);
        expect(reopened.getProject("p")).toMatchObject({ notify: false, notifyPhone: true });
        reopened.close();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  // ---------- changing and reading the color ----------

  describe("updateProject", () => {
    it("stores the key, allows a color another project uses, and sends project.updated", async () => {
      const a = await addProject();
      await addProject(anotherRepo().root);
      events = [];
      const summary = hive.updateProject(a.id, { color: "orange" });
      expect(summary).toEqual({ ...a, color: "orange" });
      expect(db.getProject(a.id)!.color).toBe("orange");
      expect(events).toEqual([{ type: "project.updated", project: summary }]);
    });

    it("answers 400 for a missing or unknown key, and 404 for an unknown project or one being removed", async () => {
      const a = await addProject();
      for (const body of [{ color: "crimson" }, { color: "Blue" }, { color: null }]) {
        expect(() => hive.updateProject(a.id, body as any))
          .toThrow(expect.objectContaining({ status: 400, message: "Pick one of the palette's colors." }));
      }
      for (const body of [{}, undefined]) {
        expect(() => hive.updateProject(a.id, body as any))
          .toThrow(expect.objectContaining({ status: 400, message: "Send a color, an icon or a notify switch." }));
      }
      expect(() => hive.updateProject("nope", { color: "green" }))
        .toThrow(expect.objectContaining({ status: 404, message: "No such project." }));
      (hive as unknown as { removingProjects: Set<string> }).removingProjects.add(a.id);
      expect(() => hive.updateProject(a.id, { color: "green" }))
        .toThrow(expect.objectContaining({ status: 404, message: "No such project." }));
      expect(db.getProject(a.id)!.color).toBe("blue");
    });

    it("carries the color on the board, the project list, the card and For you", async () => {
      const a = await addProject();
      hive.updateProject(a.id, { color: "teal" });
      const card = await inRefine(a.id);
      await card.po.end();
      expect(hive.board().projects[0]!.color).toBe("teal");
      expect(hive.projects().projects).toEqual(hive.board().projects);
      expect(hive.card(card.id).projectColor).toBe("teal");
      expect(hive.forYou().items.map((i) => [i.card.id, i.projectColor])).toEqual([[card.id, "teal"]]);
    });

    it("lists projects in board order", async () => {
      await addProject();
      await addProject(anotherRepo().root);
      expect(hive.projects().projects.map((p) => p.color)).toEqual(["blue", "orange"]);
    });
  });

  // ---------- the icon (docs/specs/2026-12-15-icons-for-projects.md) ----------

  describe("the icon", () => {
    const printerNode = () => lucideCatalog().node("printer")!;
    const updates = () => events.filter((e) => e.type === "project.updated");

    it("stores the name with the catalog's shapes, and sends one project.updated carrying it", async () => {
      const a = await addProject();
      expect(a.icon).toBeNull();
      await settle();
      events = [];
      const summary = hive.updateProject(a.id, { icon: "printer" });
      expect(summary).toEqual({ ...a, icon: { name: "printer", node: printerNode() } });
      expect(summary.icon!.node.length).toBeGreaterThan(0);
      expect(db.getProject(a.id)!.icon).toEqual({ name: "printer", node: printerNode() });
      expect(events).toEqual([{ type: "project.updated", project: summary }]);
    });

    it("never stores shapes from the request", async () => {
      const a = await addProject();
      hive.updateProject(a.id, { icon: "printer", node: [["script", {}]] } as any);
      expect(db.getProject(a.id)!.icon!.node).toEqual(printerNode());
    });

    it("clears it with null, with one project.updated", async () => {
      const a = await addProject();
      hive.updateProject(a.id, { icon: "printer" });
      await settle();
      events = [];
      const summary = hive.updateProject(a.id, { icon: null });
      expect(summary.icon).toBeNull();
      expect(db.getProject(a.id)!.icon).toBeNull();
      expect(updates()).toEqual([{ type: "project.updated", project: summary }]);
    });

    it("saves an icon and a color from one body", async () => {
      const a = await addProject();
      await settle();
      events = [];
      const summary = hive.updateProject(a.id, { color: "teal", icon: "cloud-sun" });
      expect(summary).toMatchObject({ color: "teal", icon: { name: "cloud-sun" } });
      expect(updates()).toEqual([{ type: "project.updated", project: summary }]);
    });

    it("refuses a name Lucide doesn't have, anything but a name or null, and saves nothing from that body", async () => {
      const a = await addProject();
      hive.updateProject(a.id, { icon: "printer" });
      await settle();
      events = [];
      expect(() => hive.updateProject(a.id, { icon: "nope" }))
        .toThrow(expect.objectContaining({ status: 400, message: "Lucide has no icon called “nope”." }));
      for (const icon of ["__proto__", "constructor", "Printer", ""]) {
        expect(() => hive.updateProject(a.id, { icon }))
          .toThrow(expect.objectContaining({ status: 400, message: `Lucide has no icon called “${icon}”.` }));
      }
      for (const icon of [1, true, { name: "printer" }, ["printer"]]) {
        expect(() => hive.updateProject(a.id, { icon } as any))
          .toThrow(expect.objectContaining({ status: 400, message: "icon must be an icon's name or null." }));
      }
      expect(() => hive.updateProject(a.id, { color: "green", icon: "nope" })).toThrow(expect.objectContaining({ status: 400 }));
      expect(() => hive.updateProject(a.id, { color: "crimson" as ProjectColor, icon: null })).toThrow(expect.objectContaining({ status: 400 }));
      expect(db.getProject(a.id)).toMatchObject({ color: "blue", icon: { name: "printer" } });
      expect(updates()).toEqual([]);
    });

    it("answers 500 naming why when the catalog can't be read, and every stored icon still reads", async () => {
      const a = await addProject();
      hive.updateProject(a.id, { icon: "printer" });
      hive.close();
      const broken: IconCatalog = {
        node: () => { throw new Error("Couldn't read Lucide's icon-nodes.json: ENOENT"); },
        body: () => { throw new Error("Couldn't read Lucide's icon-nodes.json: ENOENT"); },
      };
      hive = newHive(git, new FakeProbe(), broken);
      events = [];
      const why = "Couldn't load Lucide's icons: Couldn't read Lucide's icon-nodes.json: ENOENT";
      expect(() => hive.updateProject(a.id, { icon: "cloud" })).toThrow(expect.objectContaining({ status: 500, message: why }));
      expect(() => hive.projectIcons()).toThrow(expect.objectContaining({ status: 500, message: why }));
      expect(hive.projects().projects[0]!.icon).toEqual({ name: "printer", node: printerNode() });
      // Clearing and the other fields don't need the catalog.
      expect(hive.updateProject(a.id, { icon: null }).icon).toBeNull();
      expect(hive.updateProject(a.id, { color: "pink" }).color).toBe("pink");
    });

    it("carries the icon on the board, the project list, the card and For you, and null without one", async () => {
      const a = await addProject();
      const b = await addProject(anotherRepo().root);
      hive.updateProject(a.id, { icon: "printer" });
      const withIcon = await inRefine(a.id, "With");
      await withIcon.po.end();
      const without = await inRefine(b.id, "Without");
      await without.po.end();
      const icon = { name: "printer", node: printerNode() };
      expect(hive.board().projects.map((p) => p.icon)).toEqual([icon, null]);
      expect(hive.projects().projects).toEqual(hive.board().projects);
      expect(hive.card(withIcon.id).projectIcon).toEqual(icon);
      expect(hive.card(without.id).projectIcon).toBeNull();
      const items = new Map(hive.forYou().items.map((i) => [i.card.id, i.projectIcon]));
      expect(items.get(withIcon.id)).toEqual(icon);
      expect(items.get(without.id)).toBeNull();
    });

    it("keeps the icon when the database file is opened again", async () => {
      const dir = mkdtempSync(join(tmpdir(), "hive-icon-"));
      try {
        const path = join(dir, "hive.db");
        hive.close();
        db.close();
        db = new HiveDb(path);
        hive = newHive();
        const a = await addProject();
        hive.updateProject(a.id, { icon: "printer" });
        hive.close();
        db.close();
        db = new HiveDb(path);
        hive = newHive();
        expect(hive.projects().projects[0]!.icon).toEqual({ name: "printer", node: printerNode() });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("reads null for every project in a database from before the column, and for a row that doesn't read", () => {
      const dir = mkdtempSync(join(tmpdir(), "hive-icon-"));
      try {
        const path = join(dir, "hive.db");
        const old = new HiveDb(path);
        old.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "blue", notify: true });
        old.insertProject({ id: "q", name: "mill", path: "/mill", trustWarning: false, color: "green", notify: true });
        old.close();
        const raw = new Database(path);
        raw.exec("ALTER TABLE projects DROP COLUMN icon");
        raw.close();
        const reopened = new HiveDb(path);
        expect(reopened.listProjects().map((p) => p.icon)).toEqual([null, null]);
        reopened.db.prepare("UPDATE projects SET icon = ? WHERE id = 'p'").run("{not json");
        reopened.db.prepare("UPDATE projects SET icon = ? WHERE id = 'q'").run(JSON.stringify({ name: "x", node: "M0 0" }));
        expect(reopened.listProjects().map((p) => p.icon)).toEqual([null, null]);
        reopened.close();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("drops what a stored row shouldn't hand the page", () => {
      db.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "blue", notify: true });
      db.db.prepare("UPDATE projects SET icon = ? WHERE id = 'p'")
        .run(JSON.stringify({ name: "x", node: [["path", { d: "M0 0", onClick: "alert(1)", style: "x" }]] }));
      expect(db.getProject("p")!.icon).toEqual({ name: "x", node: [["path", { d: "M0 0" }]] });
    });
  });

  // ---------- the removal preview ----------

  describe("projectRemoval", () => {
    it("counts an idea, a Build card with a commit and a landed card as 3 cards, 1 with work not on main", async () => {
      const project = await addProject();
      hive.createCard(project.id, "Idea", "Just an idea.");
      await inBuildWithCommit(project.id);
      await landed(project.id);
      expect(await hive.projectRemoval(project.id)).toEqual({ cards: 3, unlanded: 1, chats: 0 });
    });

    it("counts a clean branch whose worktree has uncommitted changes", async () => {
      const project = await addProject();
      const card = await inRefine(project.id);
      expect(await hive.projectRemoval(project.id)).toEqual({ cards: 1, unlanded: 0, chats: 0 });
      writeFileSync(join(card.worktree, "draft.txt"), "not committed\n");
      expect(await hive.projectRemoval(project.id)).toEqual({ cards: 1, unlanded: 1, chats: 0 });
    });

    it("counts a card whose branch git can't find", async () => {
      const project = await addProject();
      const card = await inRefine(project.id);
      await card.po.end();
      db.updateCard(card.id, { branch: "hive/never-made" });
      expect(await hive.projectRemoval(project.id)).toEqual({ cards: 1, unlanded: 1, chats: 0 });
    });

    it("counts the project's chats, which go with it", async () => {
      const project = await addProject();
      db.insertChat({ id: "chat-1", projectId: project.id, title: "Hi", sessionId: "s-1" });
      db.insertChat({ id: "chat-2", projectId: project.id, title: "Again", sessionId: "s-2" });
      const other = await addProject(anotherRepo().root);
      db.insertChat({ id: "chat-3", projectId: other.id, title: "Elsewhere", sessionId: "s-3" });
      expect(await hive.projectRemoval(project.id)).toEqual({ cards: 0, unlanded: 0, chats: 2 });
    });

    it("gives 0 and 0 for a project with no cards, and 404 for an unknown one", async () => {
      const project = await addProject();
      expect(await hive.projectRemoval(project.id)).toEqual({ cards: 0, unlanded: 0, chats: 0 });
      await expect(hive.projectRemoval("nope")).rejects.toMatchObject({ status: 404, message: "No such project." });
    });

    it("never fetches: a git service whose mainBase throws still answers", async () => {
      const project = await addProject();
      await inBuildWithCommit(project.id);
      hive.close();
      hive = newHive({ ...git, mainBase: async () => { throw new Error("fetch must not run"); } });
      expect(await hive.projectRemoval(project.id)).toEqual({ cards: 1, unlanded: 1, chats: 0 });
    });
  });

  // ---------- the Ideas page (docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md, The route) ----------

  describe("projectIdeas", () => {
    it("lists only the project's cards in Ideas, oldest first, with their text and the chat each came from", async () => {
      const project = await addProject();
      const other = await addProject(anotherRepo().root);
      db.insertChat({ id: "chat-1", projectId: project.id, title: "About fonts", sessionId: "s-1" });
      const typed = hive.createCard(project.id, "Typed", "Line one.\nLine two.");
      const started = await inRefine(project.id, "Started");
      await started.po.end();
      const fromChat = hive.createCard(project.id, "From a chat", "Talked over first.", "chat-1");
      hive.createCard(other.id, "Elsewhere", "Another project's idea.");

      const answer = hive.projectIdeas(project.id);
      expect(answer.project).toEqual(hive.board().projects.find((p) => p.id === project.id));
      expect(answer.ideas).toEqual([
        { card: typed, text: "Line one.\nLine two.", fromChat: null },
        { card: fromChat, text: "Talked over first.", fromChat: { id: "chat-1", title: "About fonts" } },
      ]);
    });

    it("gives no chat once the chat is deleted, and an empty list for a project with no ideas", async () => {
      const project = await addProject();
      db.insertChat({ id: "chat-1", projectId: project.id, title: "About fonts", sessionId: "s-1" });
      hive.createCard(project.id, "From a chat", "Talked over first.", "chat-1");
      db.deleteChat("chat-1");
      expect(hive.projectIdeas(project.id).ideas.map((i) => i.fromChat)).toEqual([null]);
      const empty = await addProject(anotherRepo().root);
      expect(hive.projectIdeas(empty.id).ideas).toEqual([]);
    });

    it("leaves out a card being deleted", async () => {
      const project = await addProject();
      const kept = hive.createCard(project.id, "Kept", "Stays.");
      const going = hive.createCard(project.id, "Going", "Being deleted.");
      internals().deleting.add(going.id);
      expect(hive.projectIdeas(project.id).ideas.map((i) => i.card.id)).toEqual([kept.id]);
    });

    it("answers 404 for an unknown project and for one being removed", async () => {
      const project = await addProject();
      expect(() => hive.projectIdeas("nope")).toThrow(expect.objectContaining({ status: 404, message: "No such project." }));
      (hive as unknown as { removingProjects: Set<string> }).removingProjects.add(project.id);
      expect(() => hive.projectIdeas(project.id))
        .toThrow(expect.objectContaining({ status: 404, message: "No such project." }));
    });
  });

  // ---------- removing ----------

  describe("removeProject", () => {
    it("deletes every card as Delete card does, then the project, leaving the repo's main and checkout alone", async () => {
      const project = await addProject();
      const idea = hive.createCard(project.id, "Idea", "Just an idea.");
      const build = await inBuildWithCommit(project.id);
      const done = await landed(project.id);
      const main = repo.git("rev-parse", "main");
      const status = repo.git("status", "--porcelain");
      events = [];

      expect(await hive.removeProject(project.id)).toEqual({ left: [] });

      expect(repo.git("worktree", "list")).not.toContain(".claude/worktrees");
      expect(repo.git("branch", "--list", "hive/*")).toBe("");
      expect(existsSync(build.worktree)).toBe(false);
      expect(repo.git("rev-parse", "main")).toBe(main);
      expect(repo.git("status", "--porcelain")).toBe(status);
      expect(existsSync(repo.root)).toBe(true);
      for (const id of [idea.id, build.id, done.id]) {
        for (const table of ["cards", "sessions", "events", "pending_items", "issues", "decisions"]) expect(count(table, id)).toBe(0);
      }
      expect(db.getProject(project.id)).toBeUndefined();
      expect(hive.board()).toEqual({ projects: [], cards: [], chats: [] });
      expect(events.map((e) => e.type)).toEqual(["card.deleted", "card.deleted", "card.deleted", "project.deleted"]);
      expect(events.at(-1)).toEqual({ type: "project.deleted", projectId: project.id });
      expect(hive.isRemoving(project.id)).toBe(false);
    });

    it("interrupts every card's running turn before its first await, and their late ends write nothing", async () => {
      const project = await addProject();
      const one = await inRefine(project.id, "One");
      const two = await inRefine(project.id, "Two");
      // Turns that end only when the test says so, after the removal.
      for (const turn of [one.po, two.po]) turn.interrupt = async () => { turn.interrupted = true; };

      const removal = hive.removeProject(project.id);
      expect([one.po.interrupted, two.po.interrupted]).toEqual([true, true]);
      await removal;

      events = [];
      await one.po.end({ kind: "error", message: "interrupted" });
      await two.po.end({ kind: "ok" });
      await waitFor(() => !hive.isDeleting(one.id) && !hive.isDeleting(two.id));
      expect(logged).toEqual([]);
      expect(events).toEqual([]);
      for (const id of [one.id, two.id]) expect(count("events", id)).toBe(0);
    });

    it("deletes the project's chats too, stopping a running chat turn, before project.deleted", async () => {
      const hub = new EventHub();
      hub.subscribe((e) => events.push(e));
      const chats = new ProjectChats({ db, hub, runner, role });
      hive.close();
      hive = new Hive({
        db, hub, git, runner, probe: new FakeProbe(), role, log: (m) => logged.push(m), specFormatDir: format.dir,
        today: () => "2026-11-28", ports: fakePorts(), apps: fakeApps(), chats,
      });
      const project = await addProject();
      const idle = chats.create(project.id, "How do cards move?");
      await runner.last.end();
      const talking = chats.create(project.id, "And the board?");
      const turn = runner.last;
      events = [];

      expect(await hive.removeProject(project.id)).toEqual({ left: [] });
      expect(turn.interrupted).toBe(true);
      expect(db.listChats(project.id)).toEqual([]);
      expect(db.getProject(project.id)).toBeUndefined();
      expect(events.map((e) => e.type)).toEqual(["projectChat.deleted", "projectChat.deleted", "project.deleted"]);
      expect(events.filter((e) => e.type === "projectChat.deleted").map((e) => (e as { chatId: string }).chatId).sort())
        .toEqual([idle.id, talking.id].sort());
      await settle();
      expect(logged).toEqual([]);
    });

    it("deletes a chat's rows without the chats service, so the project row can go", async () => {
      const project = await addProject();
      db.insertChat({ id: "chat-1", projectId: project.id, title: "Hi", sessionId: "s-1" });
      db.addChatEvent("chat-1", "chat", { from: "you", text: "Hi" }, "e-1");
      await hive.removeProject(project.id);
      expect(db.getChat("chat-1")).toBeUndefined();
      expect(db.getProject(project.id)).toBeUndefined();
    });

    it("is refused while a card lands, moves or is being deleted, and leaves everything in place", async () => {
      const project = await addProject();
      const card = await inRefine(project.id);
      const refusals: [keyof Internals, string][] = [
        ["landingProjects", "A card of this project is landing on main. Wait for it to finish."],
        ["moving", "A card of this project is moving. Try again in a moment."],
        ["deleting", "A card of this project is being deleted. Try again in a moment."],
      ];
      for (const [mark, message] of refusals) {
        if (mark === "landingProjects") internals().landingProjects.set(project.id, card.id);
        else internals()[mark].add(card.id);
        await expect(hive.removeProject(project.id)).rejects.toMatchObject({ status: 409, message });
        if (mark === "landingProjects") internals().landingProjects.delete(project.id);
        else internals()[mark].delete(card.id);
        expect(hive.isRemoving(project.id)).toBe(false);
        expect(hive.isDeleting(card.id)).toBe(false);
        expect(card.po.interrupted).toBe(false);
        expect(count("cards", card.id)).toBe(1);
        expect(db.getProject(project.id)).toBeDefined();
        expect(existsSync(card.worktree)).toBe(true);
      }
    });

    it("marks the project and its cards as gone while it runs, and prefixes each line left behind with the card", async () => {
      const project = await addProject();
      const card = await inRefine(project.id, "Font size");
      await card.po.end();
      hive.close();
      hive = newHive({ ...git, removeWorktree: async () => { throw new Error("the worktree is locked"); } });

      const removal = hive.removeProject(project.id);
      expect(hive.isRemoving(project.id)).toBe(true);
      expect(hive.isDeleting(card.id)).toBe(true);
      expect(() => hive.createCard(project.id, "New", "Another idea."))
        .toThrow(expect.objectContaining({ status: 404, message: "No such project." }));
      expect(() => hive.updateProject(project.id, { color: "green" }))
        .toThrow(expect.objectContaining({ status: 404, message: "No such project." }));
      await expect(hive.projectRemoval(project.id)).rejects.toMatchObject({ status: 404 });
      await expect(hive.removeProject(project.id)).rejects.toMatchObject({ status: 404 });

      const { left } = await removal;
      expect(left.length).toBeGreaterThan(0);
      for (const line of left) expect(line.startsWith("Font size: ")).toBe(true);
      expect(left[0]).toBe(`Font size: The worktree ${card.worktree}: the worktree is locked.`);
      expect(db.getProject(project.id)).toBeUndefined();
    });

    it("keeps the cards already deleted when it fails partway, and puts the rest back with Retry", async () => {
      const project = await addProject();
      const one = await inRefine(project.id, "One");
      const two = await inRefine(project.id, "Two");
      // Delete card's rows go through deleteCards, which takes a card's waiting ideas with it.
      const realDelete = db.deleteCards.bind(db);
      let calls = 0;
      vi.spyOn(db, "deleteCards").mockImplementation((ids: readonly string[]) => {
        if (++calls === 2) throw new Error("the disk is full");
        return realDelete(ids);
      });

      await expect(hive.removeProject(project.id)).rejects.toThrow("the disk is full");
      await settle();

      expect(count("cards", one.id)).toBe(0);
      expect(count("cards", two.id)).toBe(1);
      expect(db.getProject(project.id)).toBeDefined();
      expect(hive.isRemoving(project.id)).toBe(false);
      expect(hive.isDeleting(two.id)).toBe(false);
      expect(db.sessionsFor(two.id).some((s) => s.turnRunning)).toBe(false);
      const detail = hive.card(two.id);
      expect(detail.state).toBe("needs-you");
      expect(detail.turnRunning).toBe(false);
      expect(detail.chat.at(-1)).toMatchObject({ kind: "error", actions: ["retry"] });

      // The card works again: Retry starts its turn, and Delete card isn't refused by a stale mark.
      vi.mocked(db.deleteCards).mockRestore();
      const before = runner.turns.length;
      hive.retry(two.id);
      expect(runner.turns.length).toBe(before + 1);
      await runner.last.end();
      expect(await deleteForGood(hive, two.id)).toEqual({ left: [] });
    });
  });

  // ---------- the trust probe ----------

  describe("the trust probe", () => {
    /** A probe whose answer the test gives. */
    function heldProbe() {
      let answer!: (loads: boolean) => void;
      const probe: TrustProbe & { answer(loads: boolean): void } = {
        loadsProjectClaudeMd: () => new Promise<boolean>((resolve) => (answer = resolve)),
        answer: (loads) => answer(loads),
      };
      return probe;
    }

    it("stands down when its project was removed before it answered", async () => {
      const withClaudeMd = anotherRepo({ claudeMd: true });
      const probe = heldProbe();
      hive.close();
      hive = newHive(git, probe);
      const project = await addProject(withClaudeMd.root); // starts the probe, which waits
      const setTrust = vi.spyOn(db, "setTrustWarning");
      await hive.removeProject(project.id);
      events = [];
      probe.answer(false);
      await settle();
      expect(events).toEqual([]);
      expect(setTrust).not.toHaveBeenCalled();
      expect(logged).toEqual([]);
    });

    it("keeps a color changed while it ran", async () => {
      const withClaudeMd = anotherRepo({ claudeMd: true });
      const probe = heldProbe();
      hive.close();
      hive = newHive(git, probe);
      const project = await addProject(withClaudeMd.root);
      hive.updateProject(project.id, { color: "pink" });
      events = [];
      probe.answer(false);
      await settle();
      expect(events).toEqual([{ type: "project.updated", project: { ...project, color: "pink", trustWarning: true } }]);
    });
  });
});
