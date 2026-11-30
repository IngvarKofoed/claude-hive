// The terminal-notifier sender (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Sending), on a fake run:
// the real helper never runs here.
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { defaultSenderDeps, literal, noteArgs, parseVersion, TerminalNotifierSender, tooOld, type Note, type RunResult, type SenderDeps } from "./sender";

const OK: RunResult = { code: 0, stdout: "", stderr: "", timedOut: false, error: null };

interface Call {
  file: string;
  args: string[];
  timeout: number;
}

function fake(options: {
  files?: string[];
  path?: string;
  platform?: NodeJS.Platform;
  version?: string;
  send?: () => RunResult;
  image?: string | null;
} = {}) {
  const calls: Call[] = [];
  const looked: string[] = [];
  const logged: string[] = [];
  let clock = Date.parse("2026-11-29T10:00:00.000Z");
  const files = new Set(options.files ?? ["/opt/homebrew/bin/terminal-notifier"]);
  const deps: SenderDeps = {
    platform: options.platform ?? "darwin",
    exists: (path) => {
      looked.push(path);
      return files.has(path);
    },
    run: async (file, args, { timeout }) => {
      calls.push({ file, args, timeout });
      if (args[0] === "-version") return { ...OK, stdout: `terminal-notifier ${options.version ?? "3.1.0"}.\n` };
      if (args[0] === "-help") return { ...OK, stdout: `terminal-notifier (${options.version ?? "3.1.0"}) is a tool.\n` };
      return options.send ? options.send() : OK;
    },
    path: options.path ?? "/usr/bin:/bin",
    now: () => new Date(clock),
    log: (m) => logged.push(m),
    image: options.image ?? null,
  };
  return {
    sender: new TerminalNotifierSender(deps),
    calls,
    looked,
    logged,
    files,
    sends: () => calls.filter((c) => c.args[0] !== "-version" && c.args[0] !== "-help"),
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

const note: Note = {
  title: "flux",
  subtitle: "Printer font size",
  message: "Reply to the product owner, or say Good.",
  open: "http://127.0.0.1:4317/cards/c1",
  group: "hive-c1",
  sound: "none",
};

describe("finding the helper", () => {
  it("looks at Homebrew's places before PATH", async () => {
    const both = fake({ files: ["/opt/homebrew/bin/terminal-notifier", "/usr/local/bin/terminal-notifier"] });
    expect((await both.sender.status({ fresh: true })).helper).toEqual({
      path: "/opt/homebrew/bin/terminal-notifier", version: "3.1.0",
    });
    const intel = fake({ files: ["/usr/local/bin/terminal-notifier", "/usr/bin/terminal-notifier"] });
    expect((await intel.sender.status({ fresh: true })).helper?.path).toBe("/usr/local/bin/terminal-notifier");
  });

  it("falls back to PATH, and reports it missing when it's nowhere", async () => {
    const onPath = fake({ files: ["/home/me/bin/terminal-notifier"], path: "/usr/bin:/home/me/bin" });
    expect((await onPath.sender.status({ fresh: true })).helper?.path).toBe("/home/me/bin/terminal-notifier");
    expect(onPath.looked).toEqual([
      "/opt/homebrew/bin/terminal-notifier", "/usr/local/bin/terminal-notifier",
      "/usr/bin/terminal-notifier", "/home/me/bin/terminal-notifier",
    ]);
    const nowhere = fake({ files: [] });
    expect(await nowhere.sender.status({ fresh: true })).toEqual({
      macos: true, helper: null, helperTooOld: false, lastFailure: null, lastSentAt: null,
    });
  });

  it("reads the version from -version, or from -help's first line", async () => {
    expect(parseVersion("terminal-notifier 3.1.0.\n")).toBe("3.1.0");
    expect(parseVersion("nothing here")).toBeNull();
    const { sender, calls } = fake();
    await sender.status({ fresh: true });
    expect(calls).toEqual([{ file: "/opt/homebrew/bin/terminal-notifier", args: ["-version"], timeout: 10_000 }]);
  });

  it("flags a version below 3.0 as too old and still sends; an unknown version isn't flagged", async () => {
    expect(tooOld("2.0.0")).toBe(true);
    expect(tooOld("3.0.0")).toBe(false);
    expect(tooOld(null)).toBe(false);
    const old = fake({ version: "2.0.0" });
    expect((await old.sender.status({ fresh: true })).helperTooOld).toBe(true);
    expect(await old.sender.send(note)).toEqual({ ok: true });
    expect(old.sends()).toHaveLength(1);
  });

  it("looks again on a fresh status, but at most once a minute before a send", async () => {
    const { sender, looked, files, tick, sends } = fake();
    await sender.send(note);
    const afterFirst = looked.length;
    tick(30_000);
    await sender.send(note);
    expect(looked.length).toBe(afterFirst);
    await sender.status({ fresh: false });
    expect(looked.length).toBe(afterFirst);
    // Uninstalled meanwhile: a fresh look sees it at once.
    files.clear();
    expect((await sender.status({ fresh: true })).helper).toBeNull();
    files.add("/opt/homebrew/bin/terminal-notifier");
    tick(61_000);
    await sender.send(note);
    expect(sends()).toHaveLength(3);
  });

  it("reports macos false on another platform and sends nothing", async () => {
    const linux = fake({ platform: "linux" });
    expect(await linux.sender.status({ fresh: true })).toEqual({
      macos: false, helper: null, helperTooOld: false, lastFailure: null, lastSentAt: null,
    });
    expect(await linux.sender.send(note)).toEqual({ ok: false, message: "Notifications need macOS." });
    expect(linux.calls).toEqual([]);
    expect((await linux.sender.status({ fresh: true })).lastFailure).toBeNull();
  });

  it("sends nothing without the helper, and records no failure", async () => {
    const { sender, sends } = fake({ files: [] });
    expect(await sender.send(note)).toEqual({ ok: false, message: "terminal-notifier isn't installed, so nothing is sent." });
    expect(sends()).toEqual([]);
    expect((await sender.status({ fresh: false })).lastFailure).toBeNull();
  });
});

describe("a send", () => {
  it("passes the argument array, with no -sound for None, -sound default for macOS default, and a 10 s timeout", async () => {
    const { sender, sends } = fake();
    await sender.send(note);
    await sender.send({ ...note, sound: "default" });
    expect(sends()).toEqual([
      {
        file: "/opt/homebrew/bin/terminal-notifier",
        args: [
          "-title", "flux", "-subtitle", "Printer font size", "-message", "Reply to the product owner, or say Good.",
          "-open", "http://127.0.0.1:4317/cards/c1", "-group", "hive-c1",
        ],
        timeout: 10_000,
      },
      {
        file: "/opt/homebrew/bin/terminal-notifier",
        args: [
          "-title", "flux", "-subtitle", "Printer font size", "-message", "Reply to the product owner, or say Good.",
          "-open", "http://127.0.0.1:4317/cards/c1", "-group", "hive-c1", "-sound", "default",
        ],
        timeout: 10_000,
      },
    ]);
  });

  it("passes a named sound as -sound and its name", async () => {
    const { sender, sends } = fake();
    await sender.send({ ...note, sound: "Glass" });
    expect(sends()[0]!.args).toEqual([
      "-title", "flux", "-subtitle", "Printer font size", "-message", "Reply to the product owner, or say Good.",
      "-open", "http://127.0.0.1:4317/cards/c1", "-group", "hive-c1", "-sound", "Glass",
    ]);
  });

  it("leaves -subtitle out when the subtitle is empty", async () => {
    const { sender, sends, logged } = fake();
    await sender.send({ ...note, subtitle: "", sound: "default" });
    expect(sends()[0]!.args).toEqual([
      "-title", "flux", "-message", "Reply to the product owner, or say Good.",
      "-open", "http://127.0.0.1:4317/cards/c1", "-group", "hive-c1", "-sound", "default",
    ]);
    expect(logged).toEqual(["Notification sent: flux"]);
  });

  it("passes template values that start with [ or - through literal()", async () => {
    const { sender, sends } = fake();
    await sender.send({ ...note, title: "[flux] Build", subtitle: "- Printer font size", message: "{what}" });
    expect(sends()[0]!.args.slice(0, 6)).toEqual([
      "-title", "\\[flux] Build", "-subtitle", " - Printer font size", "-message", "\\{what}",
    ]);
  });

  it("passes a hostile card title as one argument", async () => {
    const { sender, sends } = fake();
    const title = `Fix "quotes"; rm -rf / $(whoami) \`id\``;
    await sender.send({ ...note, subtitle: title });
    const args = sends()[0]!.args;
    expect(args).toHaveLength(10);
    expect(args[args.indexOf("-subtitle") + 1]).toBe(title);
  });

  it("escapes a value the helper would read as a property list or an option", () => {
    expect(literal("[WIP] Fix it")).toBe("\\[WIP] Fix it");
    expect(literal("(draft) x")).toBe("\\(draft) x");
    expect(literal('"quoted"')).toBe('\\"quoted"');
    expect(literal("<data>")).toBe("\\<data>");
    expect(literal("{a}")).toBe("\\{a}");
    expect(literal("-v flag")).toBe(" -v flag");
    expect(literal("Plain [x]")).toBe("Plain [x]");
  });

  it("records a non-zero exit, stderr output or a timeout as the last failure; a good send clears it", async () => {
    let next: RunResult = OK;
    const { sender, tick } = fake({ send: () => next });

    next = { ...OK, code: 2, stderr: "'x' is not a valid URL.\n" };
    expect(await sender.send(note)).toEqual({ ok: false, message: "'x' is not a valid URL." });
    expect((await sender.status({ fresh: false })).lastFailure).toEqual({
      at: "2026-11-29T10:00:00.000Z", message: "'x' is not a valid URL.", blocked: false,
    });

    tick(1000);
    next = { ...OK, code: 0, stderr: "[!] -sender is no longer supported\n" };
    expect((await sender.send(note)).ok).toBe(false);

    tick(1000);
    next = { ...OK, code: null, timedOut: true };
    const timedOut = await sender.send(note);
    expect(timedOut).toEqual({
      ok: false,
      message: "terminal-notifier didn't finish within 10 seconds. macOS may be asking whether it may send notifications.",
    });

    tick(1000);
    next = OK;
    expect(await sender.send(note)).toEqual({ ok: true });
    const status = await sender.status({ fresh: false });
    expect(status.lastFailure).toBeNull();
    expect(status.lastSentAt).toBe("2026-11-29T10:00:03.000Z");
  });

  it("marks exit code 3 as blocked by macOS", async () => {
    const { sender, logged } = fake({
      send: () => ({ ...OK, code: 3, stderr: "Notifications are turned off for this application.\n" }),
    });
    await sender.send(note);
    expect((await sender.status({ fresh: false })).lastFailure).toMatchObject({
      message: "Notifications are turned off for this application.", blocked: true,
    });
    expect(logged.some((line) => line.includes("macOS blocks it"))).toBe(true);
  });

  it("logs every outcome", async () => {
    let next: RunResult = OK;
    const { sender, logged } = fake({ send: () => next });
    await sender.send(note);
    next = { ...OK, code: 1, stderr: "" };
    await sender.send(note);
    expect(logged).toEqual([
      "Notification sent: flux · Printer font size",
      'Notification "flux · Printer font size" didn\'t go out: terminal-notifier exited with code 1.',
    ]);
  });
});

describe("the image", () => {
  const IMAGE = "/hive/assets/hive-icon.png";
  const HELPER = "/opt/homebrew/bin/terminal-notifier";

  it("is added last by noteArgs, after -sound, or right after -group when the sound is None", () => {
    expect(noteArgs(note)).toEqual([
      "-title", "flux", "-subtitle", "Printer font size", "-message", "Reply to the product owner, or say Good.",
      "-open", "http://127.0.0.1:4317/cards/c1", "-group", "hive-c1",
    ]);
    expect(noteArgs(note, IMAGE)).toEqual([...noteArgs(note), "-contentImage", IMAGE]);
    const withSound = noteArgs({ ...note, sound: "Glass" }, IMAGE);
    expect(withSound.slice(-4)).toEqual(["-sound", "Glass", "-contentImage", IMAGE]);
    const none = noteArgs(note, IMAGE);
    expect(none.slice(-4)).toEqual(["-group", "hive-c1", "-contentImage", IMAGE]);
  });

  it("goes out as -contentImage, last, when the file exists", async () => {
    const { sender, sends, logged } = fake({ files: [HELPER, IMAGE], image: IMAGE });
    expect(await sender.send({ ...note, sound: "default" })).toEqual({ ok: true });
    expect(sends()[0]!.args.slice(-4)).toEqual(["-sound", "default", "-contentImage", IMAGE]);
    expect(logged).toEqual(["Notification sent: flux · Printer font size"]);
  });

  it("goes out without it when the file is missing, logging that once and recording no failure", async () => {
    const { sender, sends, logged } = fake({ image: IMAGE });
    expect(await sender.send(note)).toEqual({ ok: true });
    expect(sends()[0]!.args).not.toContain("-contentImage");
    expect((await sender.status({ fresh: false })).lastFailure).toBeNull();
    expect(logged).toEqual([
      `Notification image not found at ${IMAGE}, so it goes out without one.`,
      "Notification sent: flux · Printer font size",
    ]);
  });

  it("is looked for on every send, not cached with the helper's minute", async () => {
    const { sender, sends, files, tick } = fake({ image: IMAGE });
    await sender.send(note);
    expect(sends()[0]!.args).not.toContain("-contentImage");
    files.add(IMAGE);
    tick(1000);
    await sender.send(note);
    expect(sends()[1]!.args.slice(-2)).toEqual(["-contentImage", IMAGE]);
  });

  it("isn't looked for or attached when the image is null", async () => {
    const { sender, sends, looked } = fake({ files: [HELPER, IMAGE], image: null });
    await sender.send(note);
    expect(looked).not.toContain(IMAGE);
    expect(sends()[0]!.args).not.toContain("-contentImage");
  });

  it("defaults to the PNG shipped in packages/backend/assets", () => {
    const image = defaultSenderDeps().image;
    expect(image).toMatch(/^\//);
    expect(image!.endsWith("packages/backend/assets/hive-icon.png")).toBe(true);
    expect(existsSync(image!)).toBe(true);
  });
});

describe("execRun", () => {
  const node = process.execPath;

  it("reports the exit code and stderr, never through a shell", async () => {
    const { execRun } = await import("./sender");
    expect(await execRun(node, ["-e", "process.stderr.write('no'); process.exit(3)"], { timeout: 5000 }))
      .toEqual({ code: 3, stdout: "", stderr: "no", timedOut: false, error: null });
    const echoed = await execRun(node, ["-e", "process.stdout.write(process.argv[1])", "$(whoami); `id`"], { timeout: 5000 });
    expect(echoed.stdout).toBe("$(whoami); `id`");
  });

  it("reports a timeout, and a file that can't run", async () => {
    const { execRun } = await import("./sender");
    const slow = await execRun(node, ["-e", "setTimeout(() => {}, 5000)"], { timeout: 200 });
    expect(slow).toMatchObject({ code: null, timedOut: true, error: null });
    const missing = await execRun("/nowhere/terminal-notifier", [], { timeout: 1000 });
    expect(missing.error).toMatch(/ENOENT/);
    expect(missing.timedOut).toBe(false);
  });
});
