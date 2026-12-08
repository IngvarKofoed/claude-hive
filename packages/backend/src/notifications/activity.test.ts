// The Mac's idle time and lock, read with ioreg (docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md, What
// counts as in front). The fixtures are real ioreg output from macOS 26, cut down, with the user's names made generic.
import { describe, expect, it } from "vitest";
import { IDLE_ARGS, IOREG, IoregMacActivity, ROOT_ARGS, parseIdle, parseLocked, type ReadFile } from "./activity";

const IDLE = `+-o IOHIDSystem  <class IOHIDSystem, id 0x10000076b, registered, matched, active, busy 0 (262 ms), retain 14>
    {
      "IOClass" = "IOHIDSystem"
      "HIDScrollCountMaxTimeDeltaBetween" = 600
      "IOPersonalityPublisher" = "com.apple.iokit.IOHIDFamily"
      "IOMatchedAtBoot" = Yes
      "IOProbeScore" = 0
      "HIDIdleTime" = 204485583
      "HIDScrollCountIgnoreMomentumScrolls" = Yes
      "VendorID" = 1452
      "CursorState" = {}
      "HIDPowerOnDelayNS" = 500000000
      "HIDScrollCountMax" = 2000
    }

`;

const CONSOLE_USER =
  `{"kCGSSessionOnConsoleKey"=Yes,"kSCSecuritySessionID"=100026,"kCGSSessionSystemSafeBoot"=No,"kCGSessionLoginDoneKey"=Yes,` +
  `"kCGSSessionIDKey"=257,"kCGSSessionUserNameKey"="someone","kCGSSessionGroupIDKey"=20,` +
  `"CGSSessionUniqueSessionUUID"="E60D93A8-1EAF-4A60-8A99-B622B61366B5","kCGSessionLongUserNameKey"="Some One",` +
  `"kCGSSessionAuditIDKey"=100026,"kCGSSessionLoginwindowSafeLogin"=No,"kCGSSessionUserIDKey"=502}`;
const LOCKED_CONSOLE_USER = CONSOLE_USER.replace(`"kCGSSessionUserIDKey"=502}`, `"kCGSSessionUserIDKey"=502,"CGSSessionScreenIsLocked"=Yes}`);
const OTHER_USER_LOCKED =
  `{"kCGSSessionOnConsoleKey"=No,"kCGSSessionUserNameKey"="other","kCGSSessionUserIDKey"=503,"CGSSessionScreenIsLocked"=Yes}`;

function root(lines: { consoleLocked?: "Yes" | "No" | null; users?: string | null }): string {
  const out = [
    `+-o Root  <class IORegistryEntry, id 0x100000100, retain 38>`,
    `    {`,
    `      "IOKitBuildVersion" = "Darwin Kernel Version 25.6.0: Mon Oct 12 00:40:18 PDT 2026; root:xnu-12377.161.15.701.48~2/RELEASE_ARM64_T8142"`,
    `      "OS Build Version" = "25G342"`,
  ];
  if (lines.consoleLocked !== null) out.push(`      "IOConsoleLocked" = ${lines.consoleLocked ?? "No"}`);
  if (lines.users !== null) out.push(`      "IOConsoleUsers" = (${lines.users ?? CONSOLE_USER})`);
  out.push(`      "IOPlatformUUID" = "00000000-0000-0000-0000-000000000000"`, `    }`, `    `, ``);
  return out.join("\n");
}

describe("parseIdle", () => {
  it("turns HIDIdleTime's nanoseconds into milliseconds", () => {
    expect(parseIdle(IDLE)).toBe(204);
    expect(parseIdle(`"HIDIdleTime" = 61000000000`)).toBe(61_000);
    expect(parseIdle(`"HIDIdleTime" = 0`)).toBe(0);
  });

  it("takes the first HIDIdleTime", () => {
    expect(parseIdle(`"HIDIdleTime" = 5000000\n"HIDIdleTime" = 9000000000`)).toBe(5);
  });

  it("is null without one", () => {
    expect(parseIdle("")).toBeNull();
    expect(parseIdle(IDLE.replace(/"HIDIdleTime" = \d+\n/, ""))).toBeNull();
    expect(parseIdle(`"HIDIdleTime" = "soon"`)).toBeNull();
  });
});

describe("parseLocked", () => {
  it("reads the real unlocked root as unlocked", () => {
    expect(parseLocked(root({}))).toBe(false);
  });

  it("is true when IOConsoleLocked is Yes", () => {
    expect(parseLocked(root({ consoleLocked: "Yes" }))).toBe(true);
  });

  it("is true when the console user's entry has CGSSessionScreenIsLocked=Yes", () => {
    expect(parseLocked(root({ users: LOCKED_CONSOLE_USER }))).toBe(true);
    expect(parseLocked(root({ consoleLocked: null, users: `${OTHER_USER_LOCKED},${LOCKED_CONSOLE_USER}` }))).toBe(true);
  });

  it("reads a missing key as unlocked, and a lock only on another user's entry too", () => {
    expect(parseLocked(root({ consoleLocked: null }))).toBe(false);
    expect(parseLocked(root({ consoleLocked: null, users: null }))).toBe(false);
    expect(parseLocked(root({ users: `${CONSOLE_USER},${OTHER_USER_LOCKED}` }))).toBe(false);
  });

  it("is null for output that isn't the root's", () => {
    expect(parseLocked("")).toBeNull();
    expect(parseLocked(IDLE)).toBeNull();
  });
});

/** A fake execFile: answers each pair of args from `answers`, counting calls. */
function fakeExec(answers: { idle?: string | Error | Promise<string>; root?: string | Error }) {
  const calls: { file: string; args: string[]; timeout: number }[] = [];
  const exec: ReadFile = async (file, args, options) => {
    calls.push({ file, args, timeout: options.timeout });
    const answer = args.includes("IOHIDSystem") ? (answers.idle ?? IDLE) : (answers.root ?? root({}));
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { exec, calls };
}

function activity(answers: Parameters<typeof fakeExec>[0] = {}, platform: NodeJS.Platform = "darwin") {
  const { exec, calls } = fakeExec(answers);
  const logs: string[] = [];
  let now = 1_000_000;
  const reader = new IoregMacActivity({ platform, execFile: exec, log: (m) => logs.push(m), now: () => now });
  return { reader, calls, logs, advance: (ms: number) => (now += ms) };
}

describe("IoregMacActivity", () => {
  it("runs both ioreg calls, with no shell and a 2 s timeout, and reads idle and lock", async () => {
    const { reader, calls, logs } = activity({ root: root({ consoleLocked: "Yes" }) });
    expect(await reader.read()).toEqual({ idleMs: 204, locked: true });
    expect(calls).toEqual([
      { file: IOREG, args: IDLE_ARGS, timeout: 2_000 },
      { file: IOREG, args: ROOT_ARGS, timeout: 2_000 },
    ]);
    expect(IOREG).toBe("/usr/sbin/ioreg");
    expect(logs).toEqual([]);
  });

  it("is null off macOS, without running anything", async () => {
    const { reader, calls } = activity({}, "linux");
    expect(await reader.read()).toBeNull();
    expect(calls).toEqual([]);
  });

  it("is null, with a log line, when a call fails", async () => {
    const { reader, logs } = activity({ root: new Error("ioreg: exited with 1") });
    expect(await reader.read()).toBeNull();
    expect(logs).toEqual(["Stay quiet: couldn't read the Mac's idle time: ioreg: exited with 1"]);
  });

  it("is null, with a log line, when a call times out", async () => {
    const timedOut = Object.assign(new Error("Command failed"), { killed: true, signal: "SIGTERM" });
    const { reader, logs } = activity({ idle: timedOut });
    expect(await reader.read()).toBeNull();
    expect(logs).toEqual(["Stay quiet: couldn't read the Mac's idle time: ioreg took longer than 2 s"]);
  });

  it("is null, with a log line, on output it can't parse", async () => {
    const noIdle = activity({ idle: "nothing here" });
    expect(await noIdle.reader.read()).toBeNull();
    expect(noIdle.logs).toEqual(["Stay quiet: couldn't read the Mac's idle time: ioreg gave no HIDIdleTime"]);
    const noRoot = activity({ root: "" });
    expect(await noRoot.reader.read()).toBeNull();
    expect(noRoot.logs).toEqual(["Stay quiet: couldn't read the Mac's idle time: ioreg gave no root entry"]);
  });

  it("shares one pair of calls within 1 s, in flight or done, and reads again after it", async () => {
    let release!: (out: string) => void;
    const slow = new Promise<string>((resolve) => (release = resolve));
    const { reader, calls, advance } = activity({ idle: slow });
    const first = reader.read();
    const second = reader.read();
    expect(calls).toHaveLength(2);
    release(IDLE);
    expect(await first).toEqual({ idleMs: 204, locked: false });
    expect(await second).toEqual({ idleMs: 204, locked: false });
    advance(999);
    expect(await reader.read()).toEqual({ idleMs: 204, locked: false });
    expect(calls).toHaveLength(2);
    advance(1);
    await reader.read();
    expect(calls).toHaveLength(4);
  });

  it("keeps a failed read for 1 s too, logging it once", async () => {
    const { reader, calls, logs, advance } = activity({ root: new Error("boom") });
    expect(await reader.read()).toBeNull();
    expect(await reader.read()).toBeNull();
    expect(calls).toHaveLength(2);
    expect(logs).toHaveLength(1);
    advance(1_000);
    expect(await reader.read()).toBeNull();
    expect(logs).toHaveLength(2);
  });

  it.runIf(process.platform === "darwin")("reads this Mac's idle time and lock for real", async () => {
    const logs: string[] = [];
    const reading = await new IoregMacActivity({ log: (m) => logs.push(m) }).read();
    expect(logs).toEqual([]);
    expect(reading).not.toBeNull();
    expect(typeof reading!.idleMs).toBe("number");
    expect(reading!.idleMs).toBeGreaterThanOrEqual(0);
    expect(typeof reading!.locked).toBe("boolean");
  });
});
