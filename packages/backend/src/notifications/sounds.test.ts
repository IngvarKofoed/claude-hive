// The system sounds (docs/specs/2026-11-30-notification-sounds-and-texts.md, Playing a sound), on fakes: the real
// folder and afplay never run here.
import { describe, expect, it } from "vitest";
import { AFPLAY, listSystemSounds, MacSystemSounds, type RunFile, type SoundDeps } from "./sounds";

type Done = Parameters<RunFile>[3];

function fake(options: { platform?: NodeJS.Platform; files?: string[] | (() => string[]) } = {}) {
  const runs: { file: string; args: string[]; timeout: number; done: Done; killed: boolean }[] = [];
  const deps: SoundDeps = {
    platform: options.platform ?? "darwin",
    readdir: () => (typeof options.files === "function" ? options.files() : options.files ?? []),
    execFile: (file, args, { timeout }, done) => {
      const run = { file, args, timeout, done, killed: false };
      runs.push(run);
      return {
        kill: () => {
          run.killed = true;
          // As execFile does: the killed child's callback comes with an error.
          setTimeout(() => done(Object.assign(new Error("killed"), { killed: true, signal: "SIGTERM" }), ""), 0);
        },
      };
    },
  };
  return { sounds: new MacSystemSounds(deps), runs };
}

describe("listSystemSounds", () => {
  it("lists the .aiff names without the extension, sorted, and nothing else", () => {
    const { sounds } = fake({ files: ["Tink.aiff", "Glass.aiff", "README.txt", "Basso.aiff", "._Pop.aiff", "Ping.aif"] });
    expect(sounds.list()).toEqual(["Basso", "Glass", "Tink"]);
  });

  it("is empty off macOS, without reading the folder", () => {
    let read = false;
    expect(listSystemSounds({ platform: "linux", readdir: () => { read = true; return ["Glass.aiff"]; } })).toEqual([]);
    expect(read).toBe(false);
  });

  it("is empty when the folder can't be read", () => {
    const { sounds } = fake({ files: () => { throw new Error("ENOENT"); } });
    expect(sounds.list()).toEqual([]);
  });

  it("reads the folder afresh on every call", () => {
    let files = ["Glass.aiff"];
    const { sounds } = fake({ files: () => files });
    expect(sounds.list()).toEqual(["Glass"]);
    files = ["Glass.aiff", "Hero.aiff"];
    expect(sounds.list()).toEqual(["Glass", "Hero"]);
  });
});

describe("MacSystemSounds.play", () => {
  it("runs afplay on the sound's file, with an argument array and a 10 s timeout, and answers ok when it ends", async () => {
    const { sounds, runs } = fake();
    const played = sounds.play("Glass");
    expect(runs).toHaveLength(1);
    expect(runs[0]!.file).toBe(AFPLAY);
    expect(runs[0]!.args).toEqual(["/System/Library/Sounds/Glass.aiff"]);
    expect(runs[0]!.timeout).toBe(10_000);
    runs[0]!.done(null, "");
    await expect(played).resolves.toEqual({ ok: true });
  });

  it("stops a play still running when a new one starts, and the one cut short answers ok", async () => {
    const { sounds, runs } = fake();
    const first = sounds.play("Glass");
    const second = sounds.play("Hero");
    expect(runs[0]!.killed).toBe(true);
    expect(runs[1]!.killed).toBe(false);
    await expect(first).resolves.toEqual({ ok: true });
    runs[1]!.done(null, "");
    await expect(second).resolves.toEqual({ ok: true });
    // Nothing is left running to stop.
    const third = sounds.play("Pop");
    expect(runs[1]!.killed).toBe(false);
    runs[2]!.done(null, "");
    await third;
  });

  it("answers a failure with what afplay said", async () => {
    const { sounds, runs } = fake();
    const played = sounds.play("Glass");
    runs[0]!.done(Object.assign(new Error("Command failed"), { code: 1 }), "Error: AudioFileOpen failed ('dta?')\n");
    await expect(played).resolves.toEqual({ ok: false, message: "Error: AudioFileOpen failed ('dta?')" });
  });

  it("answers an exit code, a timeout or an afplay that can't run in words", async () => {
    const { sounds, runs } = fake();
    const exited = sounds.play("Glass");
    runs[0]!.done(Object.assign(new Error("Command failed"), { code: 2 }), "");
    await expect(exited).resolves.toEqual({ ok: false, message: "afplay exited with code 2." });
    const timedOut = sounds.play("Glass");
    runs[1]!.done(Object.assign(new Error("killed"), { killed: true, signal: "SIGTERM" }), "");
    await expect(timedOut).resolves.toEqual({ ok: false, message: "afplay didn't finish within 10 seconds." });
    const missing = sounds.play("Glass");
    runs[2]!.done(Object.assign(new Error("spawn /usr/bin/afplay ENOENT"), { code: "ENOENT" }), "");
    await expect(missing).resolves.toEqual({ ok: false, message: "afplay couldn't run: spawn /usr/bin/afplay ENOENT" });
  });

  it("answers that sounds need macOS off macOS, and runs nothing", async () => {
    const { sounds, runs } = fake({ platform: "linux" });
    expect(sounds.macos).toBe(false);
    await expect(sounds.play("Glass")).resolves.toEqual({ ok: false, message: "Sounds need macOS." });
    expect(runs).toHaveLength(0);
  });
});
