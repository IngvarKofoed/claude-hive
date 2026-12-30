// The Role prompts page's backend: reading roles/, and what ROLE_TURNS adds to each role
// (docs/specs/2026-11-27-role-prompts-page.md).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LANES } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { listRoles, parseRole, PLANNED_ROLES, ROLES_DIR, type RoleEntry } from "./sessions/roles";
import { CHECK_SCHEMA, COMMIT_SCHEMA, IDEA_DRAFT_SCHEMA, PHASES_DRAFT_SCHEMA, PLAN_SCHEMA, TESTER_SCHEMA } from "./spec/reports";
import { FakeProbe, FakeRunner } from "./testing";

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "hive-roles-"));
  temps.push(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

const role = (lane: string, model = "opus", kind = "work") =>
  `---\nname: x\nlane: ${lane}\nmodel: ${model}\nkind: ${kind}\n---\nYou are the ${lane} role.\n`;

function hiveWith(entries: RoleEntry[]): Hive {
  return new Hive({
    db: new HiveDb(":memory:"), hub: new EventHub(), git, runner: new FakeRunner(), probe: new FakeProbe(),
    role: (name) => ({ name, model: "opus", kind: "conversation", instructions: "" }),
    listRoles: () => entries,
    specFormatDir: "/formats",
  });
}

describe("reading roles/", () => {
  it("reads the front matter's description, and a file without one still loads", () => {
    expect(parseRole("x", role("build").replace("kind: work\n", "kind: work\ndescription: Does a thing: well.\n")).description).toBe("Does a thing: well.");
    expect(parseRole("x", role("build")).description).toBeFalsy();
  });

  it("gives every file in roles/ a description", () => {
    const missing = listRoles(ROLES_DIR).filter((e) => !("role" in e && e.role && e.role.description?.trim()));
    expect(missing.map((e) => e.name)).toEqual([]);
  });

  // docs/specs/2026-12-03-test-data-for-try-it.md, The data folder and setup.
  it("tells setup to point the app's data into the data folder, never /tmp, and to report where it lives", () => {
    const setup = listRoles(ROLES_DIR).find((e) => e.name === "setup");
    const text = setup && "role" in setup ? setup.role.instructions : "";
    expect(text).toContain("**The app's own data:**");
    expect(text).toContain("point it into the data folder by its absolute path");
    expect(text).toContain("Never point it at `/tmp`");
    expect(text).toContain("**Report `data`:**");
  });

  // docs/changelog/2026-12-05-setup-prepares-the-project-s-own-app.md
  it("tells setup to prepare the project's own app whatever the card is about, never a tool the worktree's name points at", () => {
    const setup = listRoles(ROLES_DIR).find((e) => e.name === "setup");
    const text = setup && "role" in setup ? setup.role.instructions : "";
    expect(text).toContain("**The app:** set up the project's own app");
    expect(text).toContain("Set it up whole, whatever\n  the card is about.");
    expect(text).toContain("never narrow the setup to what they name");
    expect(text).toContain("isn't the app, unless the repo has nothing else to run");
    expect(text).toContain("**Built files come from this worktree:**");
    expect(text).toContain("the start command builds them from this worktree first");
    expect(text).toContain("also the ones it opens later, such as a simulator or worker switched on");
  });

  // docs/specs/2026-12-30-set-effort-per-role.md
  it("reads each of the five effort levels, and leaves effort out when the line is absent or empty", () => {
    for (const level of ["low", "medium", "high", "xhigh", "max"]) {
      expect(parseRole("x", role("build").replace("kind: work\n", `kind: work\neffort: ${level}\n`)).effort).toBe(level);
    }
    expect(parseRole("x", role("build"))).not.toHaveProperty("effort");
    expect(parseRole("x", role("build").replace("kind: work\n", "kind: work\neffort:\n"))).not.toHaveProperty("effort");
  });

  it("refuses an unknown effort, naming the five levels, and lists such a file as broken", () => {
    const huge = role("plan").replace("kind: work\n", "kind: work\neffort: huge\n");
    expect(() => parseRole("planner", huge))
      .toThrow('Role planner has effort "huge"; use low, medium, high, xhigh or max');
    expect(listRoles(folder({ "planner.md": huge }))).toEqual([
      { name: "planner", error: 'Role planner has effort "huge"; use low, medium, high, xhigh or max' },
    ]);
  });

  it("gives every file in roles/ the effort the spec sets for it", () => {
    const efforts = Object.fromEntries(listRoles(ROLES_DIR).map((e) => [e.name, "role" in e ? e.role.effort : e.error]));
    expect(efforts).toEqual({
      planner: "xhigh", developer: "xhigh", "spec-writer": "xhigh",
      "product-owner": "high", designer: "high", reviewer: "high", "spec-reviewer": "high", "spec-keeper": "high",
      "spec-amender": "high",
      "project-chat": "medium", tester: "medium", "idea-draft": "medium", "phases-draft": "medium",
      "feedback-reader": "medium",
      committer: "low", setup: "low", seeder: "low",
    });
  });

  it("keeps the front matter's lane", () => {
    expect(parseRole("developer", role("build")).lane).toBe("build");
  });

  it("reads every .md file, by name, and gives a broken one its error instead of failing", () => {
    const dir = folder({
      "planner.md": role("plan"),
      "broken.md": "no front matter here",
      "nomodel.md": "---\nlane: build\n---\nHi\n",
      "notes.txt": "not a role",
    });
    mkdirSync(join(dir, "sub.md"), { recursive: true }); // a folder named like a role is not one
    const entries = listRoles(dir);
    expect(entries.map((e) => e.name)).toEqual(["broken", "nomodel", "planner", "sub"]);
    expect(entries[0]).toEqual({ name: "broken", error: "Role broken has no front matter" });
    expect(entries[1]).toEqual({ name: "nomodel", error: "Role nomodel has no model" });
    expect(entries[2]).toMatchObject({ name: "planner", role: { lane: "plan", model: "opus", kind: "work" } });
    expect(entries[3]).toMatchObject({ name: "sub", error: expect.any(String) });
  });

  it("finds every real role file readable, in a known lane, and none of them still planned", () => {
    const entries = listRoles();
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry).not.toHaveProperty("error");
      if ("role" in entry) expect(LANES.map((l) => l.id)).toContain(entry.role.lane);
    }
    const names = entries.map((e) => e.name);
    for (const planned of PLANNED_ROLES) expect(names).not.toContain(planned.name);
  });
});

// docs/specs/2026-11-30-chat-about-this-works-like-claude-code-s.md: the roles that chat with the person say that the
// AskUserQuestion rule is about asking, so a reply to their words in prose is right.
describe("the real role files and the ask rule", () => {
  const text = (name: string) => readFileSync(join(ROLES_DIR, `${name}.md`), "utf8");

  it("tells the chat roles the rule is about asking, and leaves the hands-off roles alone", () => {
    for (const name of ["product-owner", "designer", "spec-writer", "project-chat"]) {
      expect(text(name), name).toContain("never in your reply");
      expect(text(name), name).toContain("That rule is about asking.");
    }
    for (const name of ["developer", "planner"]) {
      expect(text(name), name).not.toContain("That rule is about asking.");
    }
  });
});

describe("Hive.roles()", () => {
  const files = (names: Record<string, string>): RoleEntry[] =>
    Object.entries(names).map(([name, lane]) => ({ name, role: parseRole(name, role(lane)) }));

  it("orders lanes as the board does, each lane's own role first, and roles with no lane last", () => {
    const hive = hiveWith(files({
      committer: "ship", reviewer: "check", "spec-reviewer": "spec", setup: "refine", "spec-writer": "spec",
      "product-owner": "refine", designer: "mockup", developer: "build", planner: "plan", stray: "nowhere", tester: "check",
    }));
    expect(hive.roles().roles.map((r) => `${r.lane ?? "-"}:${r.name}`)).toEqual([
      "refine:product-owner", "refine:setup",
      "mockup:designer",
      "spec:spec-writer", "spec:spec-reviewer",
      "plan:planner",
      "build:developer",
      "check:reviewer", "check:tester",
      "ship:committer",
      "-:manager", "-:stray",
    ]);
  });

  it("adds the spec-format files, the report and the hive tools each role's sessions get", () => {
    const roles = hiveWith(files({
      planner: "plan", "product-owner": "refine", reviewer: "check", committer: "ship", "spec-writer": "spec",
    })).roles().roles;
    const by = (name: string) => roles.find((r) => r.name === name)!;

    expect(by("planner")).toMatchObject({
      model: "opus", kind: "work", instructions: "You are the plan role.",
      extras: [join("/formats", "format.md")],
    });
    expect(by("planner").tools.map((t) => t.name)).toEqual(["list_cards", "read_card"]);
    expect(by("planner").report).toBe(PLAN_SCHEMA);
    expect(by("reviewer").report).toBe(CHECK_SCHEMA);
    expect(by("committer").report).toBe(COMMIT_SCHEMA);
    expect(by("spec-writer")).toMatchObject({ extras: [join("/formats", "format.md")], report: null });
    // The three talk roles say ready or waiting (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md).
    expect(by("spec-writer").tools.map((t) => t.name)).toEqual(["set_status", "list_cards", "read_card", "make_idea", "make_phases"]);
    expect(by("product-owner").tools.map((t) => t.name)).toEqual(
      ["write_brief", "set_status", "list_cards", "read_card", "make_idea", "make_phases"]);
    const status = by("spec-writer").tools[0]!.input as { properties: Record<string, unknown> };
    expect(Object.keys(status.properties)).toEqual(["status", "waitingFor"]);

    const [brief] = by("product-owner").tools;
    expect(brief!.name).toBe("write_brief");
    expect(brief!.description).toContain("Replace the card's brief");
    const input = brief!.input as { properties: Record<string, { type: string; description?: string }> };
    expect(Object.keys(input.properties)).toEqual([
      "title", "problem", "whoItsFor", "whatDoneLooksLike", "outOfScope", "openPoints",
    ]);
    expect(input.properties.whatDoneLooksLike).toMatchObject({ type: "array", description: expect.any(String) });
    expect(by("product-owner").report).toBeNull();
  });

  it("lists the designer under Mockup, with the set_mockup tool (docs/specs/2026-11-28-mockup-lane-and-designer-role.md)", () => {
    const real = listRoles().find((e) => e.name === "designer");
    expect(real).toMatchObject({ role: { lane: "mockup", model: "opus", kind: "conversation" } });
    expect(PLANNED_ROLES.map((p) => p.name)).not.toContain("designer");

    const designer = hiveWith([real!]).roles().roles.find((r) => r.name === "designer")!;
    expect(designer).toMatchObject({ lane: "mockup", model: "opus", kind: "conversation", report: null, extras: [] });
    expect(designer).not.toHaveProperty("planned");
    expect(designer.tools.map((t) => t.name)).toEqual(["set_mockup", "set_status", "list_cards", "read_card", "make_idea", "make_phases"]);
    const input = designer.tools[0]!.input as { properties: Record<string, unknown> };
    expect(Object.keys(input.properties)).toEqual(["page", "link"]);
  });

  it("lists the project chat with its idea tools, and the idea draft with its report and none (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md)", () => {
    const real = listRoles().filter((e) => e.name === "project-chat" || e.name === "idea-draft");
    expect(real.map((e) => e.name)).toEqual(["idea-draft", "project-chat"]);
    for (const entry of real) expect(entry).toMatchObject({ role: { lane: "ideas", model: "opus", kind: "conversation" } });

    const roles = hiveWith(real).roles().roles;
    const chat = roles.find((r) => r.name === "project-chat")!;
    expect(chat).toMatchObject({ report: null, extras: [], taskTools: false });
    expect(chat.description).toBe(
      "Talks a project over with you, reading your checkout and its cards, makes files in its own scratch folder and ideas when you ask, changing nothing in the repo.");
    const tools = ["list_cards", "read_card", "make_idea", "make_phases", "start_idea", "edit_idea"];
    expect(chat.tools.map((t) => t.name)).toEqual(tools);
    const inputs = chat.tools.map((t) => Object.keys((t.input as { properties: Record<string, unknown> }).properties));
    expect(inputs).toEqual([[], ["card"], ["title", "text", "waitsFor", "start", "images"], ["phases", "waitsFor", "start"], ["card"],
      ["card", "title", "text", "waitsFor"]]);
    expect(chat.instructions).toContain("AskUserQuestion");
    expect(chat.instructions).toContain("Never change anything");
    for (const tool of tools) expect(chat.instructions).toContain(tool);
    // Reading changes nothing and needs no ask: its description doesn't end with the idea tools' "only when asked" line.
    const readCard = chat.tools.find((t) => t.name === "read_card")!;
    expect(readCard.description).not.toContain("Use it only when the person asked");
    expect(chat.tools.find((t) => t.name === "make_idea")!.description).toContain("Use it only when the person asked");
    const draft = roles.find((r) => r.name === "idea-draft")!;
    expect(draft.report).toBe(IDEA_DRAFT_SCHEMA);
    expect(draft.tools).toEqual([]);
  });

  it("describes a talk role's idea tools with the card's variant, and keeps the chat's for a project chat (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md)", () => {
    const real = listRoles().filter((e) => ["product-owner", "designer", "spec-writer", "project-chat"].includes(e.name));
    const roles = hiveWith(real).roles().roles;
    const inputs = (name: string, tool: string) => {
      const found = roles.find((r) => r.name === name)!.tools.find((t) => t.name === tool)!;
      return { keys: Object.keys((found.input as { properties: Record<string, unknown> }).properties), description: found.description };
    };
    for (const name of ["product-owner", "designer", "spec-writer"]) {
      const idea = inputs(name, "make_idea");
      expect(idea.keys).toEqual(["title", "text", "waitsForThisCard"]);
      expect(idea.description).toContain("this card");
      expect(idea.description).not.toContain("Add & start");
      expect(idea.description).toContain("never starts or changes an idea");
      expect(inputs(name, "make_phases").keys).toEqual(["phases"]);
      expect(inputs(name, "make_phases").description).toContain("phase 1");
    }
    expect(inputs("project-chat", "make_idea").keys).toEqual(["title", "text", "waitsFor", "start", "images"]);
    expect(inputs("project-chat", "make_phases").keys).toEqual(["phases", "waitsFor", "start"]);
  });

  it("lists the phases draft with its report, read from roles/ (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md)", () => {
    const real = listRoles().filter((e) => e.name === "phases-draft");
    expect(real).toHaveLength(1);
    expect(real[0]).toMatchObject({ role: { lane: "ideas", model: "opus", kind: "conversation" } });
    const draft = hiveWith(real).roles().roles.find((r) => r.name === "phases-draft")!;
    expect(draft.report).toBe(PHASES_DRAFT_SCHEMA);
    expect(draft.tools).toEqual([]);
    expect(draft.instructions).toContain("Make it phases");
  });

  // docs/specs/2026-12-02-tester-in-check-for-web-apps.md, The browser and The role.
  it("reads the real tester as Check, Sonnet and work, no longer planned, with its report and its own browser", () => {
    const real = listRoles().find((e) => e.name === "tester");
    expect(real).toMatchObject({ role: { lane: "check", model: "sonnet", kind: "work" } });
    expect(PLANNED_ROLES.map((p) => p.name)).not.toContain("tester");
    const tester = hiveWith([real!]).roles().roles.find((r) => r.name === "tester")!;
    expect(tester).not.toHaveProperty("planned");
    expect(tester.report).toBe(TESTER_SCHEMA);
    expect(tester.browser).toBe(true);
    expect(tester.tools).toEqual([]);
    expect(tester.instructions).toContain("cant-verify");
  });

  it("lists the seeder in Try it with its line, a report, no hive tools and no browser", () => {
    const real = listRoles().find((e) => e.name === "seeder");
    const seeder = hiveWith([real!]).roles().roles.find((r) => r.name === "seeder")!;
    expect(seeder.lane).toBe("tryit");
    expect(seeder.description).toBeTruthy();
    expect(seeder.report).not.toBeNull();
    expect(seeder.tools).toEqual([]);
    expect(seeder.browser).toBe(false);
  });

  // docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, The tools for card roles.
  it("gives the six roles your words reach list_cards and read_card, and the others neither", () => {
    const roles = hiveWith(files({
      "product-owner": "refine", designer: "mockup", "spec-writer": "spec", planner: "plan", developer: "build",
      reviewer: "check", tester: "check", seeder: "tryit", setup: "refine", "spec-reviewer": "spec",
      "spec-keeper": "spec", "feedback-reader": "tryit", "spec-amender": "spec", committer: "ship",
    })).roles().roles;
    const reads = (name: string) => {
      const names = roles.find((r) => r.name === name)!.tools.map((t) => t.name);
      return names.includes("list_cards") && names.includes("read_card");
    };
    for (const name of ["product-owner", "designer", "spec-writer", "planner", "developer", "reviewer"]) {
      expect(reads(name), name).toBe(true);
    }
    for (const name of ["tester", "seeder", "setup", "spec-reviewer", "spec-keeper", "feedback-reader", "spec-amender", "committer"]) {
      const names = roles.find((r) => r.name === name)!.tools.map((t) => t.name);
      expect(names, name).not.toContain("list_cards");
      expect(names, name).not.toContain("read_card");
    }
    const tools = roles.find((r) => r.name === "planner")!.tools;
    expect(tools.find((t) => t.name === "list_cards")!.description)
      .toContain("/hive:list in the person's words asks you to call this.");
    expect(tools.find((t) => t.name === "list_cards")!.description).toContain(
      "In a project chat, it also says which cards came from this chat, and gives an idea from this chat still in " +
        "Ideas with its text as it is now: read it before you set Waits for, or start or change an idea.");
    expect(tools.find((t) => t.name === "read_card")!.description).toContain(
      "/hive:read <card> in the person's words asks you to call this on that card: by its id, or, when it's named in " +
        "words, after finding it with list_cards.");
  });

  it("gives only the tester a browser", () => {
    const roles = hiveWith(files({ tester: "check", reviewer: "check", developer: "build" })).roles().roles;
    expect(roles.filter((r) => r.browser).map((r) => r.name)).toEqual(["tester"]);
  });

  it("says which roles get Claude Code's task-list tools: only the developer", () => {
    const roles = hiveWith(files({ developer: "build", planner: "plan" })).roles().roles;
    expect(roles.find((r) => r.name === "developer")!.taskTools).toBe(true);
    expect(roles.find((r) => r.name === "planner")!.taskTools).toBe(false);
  });

  it("sends each role's effort, and null for a role without one (docs/specs/2026-12-30-set-effort-per-role.md)", () => {
    const roles = hiveWith(listRoles(ROLES_DIR)).roles().roles;
    expect(roles.find((r) => r.name === "planner")!.effort).toBe("xhigh");
    expect(roles.find((r) => r.name === "committer")!.effort).toBe("low");
    expect(hiveWith(files({ developer: "build" })).roles().roles.find((r) => r.name === "developer")!.effort).toBeNull();
  });

  it("lists a broken file with its error and nothing else, even when ROLE_TURNS names it", () => {
    const [entry] = hiveWith([{ name: "planner", error: "Role planner has no front matter" }])
      .roles().roles.filter((r) => !r.planned);
    expect(entry).toEqual({
      name: "planner", lane: null, model: null, effort: null, kind: null, instructions: "", extras: [], report: null, tools: [],
      taskTools: false, browser: false, description: null, error: "Role planner has no front matter",
    });
  });

  it("lists the roles still to be written, unless a file of that name exists, and gives an unknown lane none", () => {
    const roles = hiveWith(files({ tester: "check", odd: "somewhere" })).roles().roles;
    expect(roles.filter((r) => r.planned).map((r) => r.name)).toEqual(["manager"]);
    expect(roles.find((r) => r.name === "manager")).toEqual({
      name: "manager", lane: null, model: null, effort: null, kind: null, instructions: "", extras: [], report: null, tools: [],
      taskTools: false, browser: false, planned: true,
      description: expect.stringContaining("Answers a hands-off session"),
    });
    expect(roles.find((r) => r.name === "tester")).not.toHaveProperty("planned");
    expect(roles.find((r) => r.name === "odd")!.lane).toBeNull();
  });
});
