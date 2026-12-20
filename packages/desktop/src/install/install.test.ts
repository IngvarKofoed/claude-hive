import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { numericVersion, parseArgs } from "./args.js";
import type { InstallDeps, InstallFs, PackagerOptions, RunResult } from "./deps.js";
import { runInstall } from "./install.js";

const APP = "/r/packages/desktop/out/Claude Hive-darwin-arm64/Claude Hive.app";
const FW = `${APP}/Contents/Frameworks`;

function fakeFs(initial: string[] = []) {
  const files = new Set<string>(initial);
  const dirs = new Set<string>();
  const writes = new Map<string, string>();
  const removed: string[] = [];
  const add = (p: string) => {
    files.add(p);
    for (let d = p; d.includes("/"); ) { d = d.slice(0, d.lastIndexOf("/")); dirs.add(d); }
  };
  initial.forEach(add);
  const fs: InstallFs = {
    exists: (p) => files.has(p) || dirs.has(p),
    list: (p) => [...new Set([...files, ...dirs].filter((f) => f.startsWith(p + "/") && !f.slice(p.length + 1).includes("/")).map((f) => f.slice(p.length + 1)))],
    isDir: (p) => dirs.has(p),
    mkdir: () => {},
    write: (p, t) => void (writes.set(p, t), add(p)),
    copy: () => {},
    remove: (p) => void removed.push(p),
  };
  return { fs, writes, removed };
}

const BUNDLE = [
  `${FW}/Electron Framework.framework/Versions/A/Helpers/app_shim_loader`,
  `${FW}/Electron Framework.framework/Versions/A/Libraries/libffmpeg.dylib`,
  `${FW}/Squirrel.framework/Versions/A/Resources/ShipIt`,
  `${FW}/Mantle.framework/Versions/A/Mantle`,
  `${FW}/Claude Hive Helper (GPU).app/Contents/Info.plist`,
  `${FW}/Claude Hive Helper.app/Contents/Info.plist`,
];

function setup(o: { cert?: boolean; devices?: unknown; root?: Uint8Array; platform?: string; env?: Record<string, string> } = {}) {
  const { fs, writes, removed } = fakeFs(BUNDLE);
  const calls: { cmd: string; args: string[] }[] = [];
  const log: string[] = [];
  const packaged: PackagerOptions[] = [];
  const run = vi.fn(async (cmd: string, args: string[]): Promise<RunResult> => {
    calls.push({ cmd, args });
    if (cmd === "/usr/bin/security" && args[0] === "find-certificate") return { code: o.cert ? 0 : 44, stdout: "", stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  });
  const fetched: string[] = [];
  const d: InstallDeps = {
    platform: o.platform ?? "darwin",
    arch: "arm64",
    env: o.env ?? {},
    home: "/home/u",
    repoRoot: "/r",
    desktopDir: "/r/packages/desktop",
    appVersion: "v0.1.0-164-g106ce0d-dirty",
    electronVersion: "45.8.2",
    electronDir: "/r/node_modules/electron",
    nodePath: "/node",
    log: (l) => void log.push(l),
    run,
    fetchJson: async (u) => {
      fetched.push(u);
      if (o.devices === undefined) throw new Error("down");
      return o.devices;
    },
    fetchBytes: async (u) => {
      fetched.push(u);
      if (o.root === undefined) throw new Error("down");
      return o.root;
    },
    fs,
    packager: async (p) => (packaged.push(p), ["/r/packages/desktop/out/Claude Hive-darwin-arm64".replace("Claude Hive", p.name)]),
    sleep: async () => {},
    randomPassword: () => "throwaway",
  };
  return { d, calls, log, packaged, writes, removed, fetched };
}

const HIVE = { addresses: [{ url: "https://mac.ts.net:4317" }], certificate: { fingerprint: "AA:BB" } };
const cmds = (c: { cmd: string; args: string[] }[]) => c.map((x) => `${x.cmd} ${x.args.join(" ")}`);

describe("args", () => {
  it("parses flags and the numeric version", () => {
    expect(parseArgs(["--try", "--remove", "--url", "http://x:1"])).toEqual({ try: true, remove: true, url: "http://x:1" });
    expect(numericVersion("v0.1.0-164-g106ce0d-dirty")).toBe("0.1.0");
    expect(numericVersion("0.0.0-unknown")).toBe("0.0.0");
    expect(numericVersion("abc")).toBe("0.0.0");
  });
});

describe("address", () => {
  it("reads the first address and the fingerprint from the hive's port", async () => {
    const t = setup({ devices: HIVE, cert: true, env: { HIVE_PORT: "5000" } });
    expect(await runInstall(t.d, parseArgs([]))).toBe(0);
    expect(t.fetched).toEqual(["http://localhost:5000/api/devices", "http://localhost:5000/api/certificate"]);
    expect(JSON.parse(t.writes.get("/r/packages/desktop/out/stage/config.json")!)).toEqual({
      url: "https://mac.ts.net:4317", fingerprint: "AA:BB", root: null, try: false,
    });
  });
  it("carries the hive's root when its SHA-256 is the fingerprint, and not otherwise", async () => {
    const der = new Uint8Array([1, 2, 3]);
    const fingerprint = createHash("sha256").update(der).digest("hex").toUpperCase().match(/../g)!.join(":");
    const t = setup({ devices: { ...HIVE, certificate: { fingerprint } }, root: der, cert: true });
    await runInstall(t.d, parseArgs([]));
    expect(JSON.parse(t.writes.get("/r/packages/desktop/out/stage/config.json")!)).toMatchObject({
      fingerprint, root: Buffer.from(der).toString("base64"),
    });
    const wrong = setup({ devices: HIVE, root: der, cert: true });
    await runInstall(wrong.d, parseArgs([]));
    expect(JSON.parse(wrong.writes.get("/r/packages/desktop/out/stage/config.json")!)).toMatchObject({ fingerprint: "AA:BB", root: null });
  });
  it("defaults to port 4317", async () => {
    const t = setup({ devices: HIVE, cert: true });
    await runInstall(t.d, parseArgs([]));
    expect(t.fetched[0]).toBe("http://localhost:4317/api/devices");
  });
  it("--url goes on without a fingerprint when the read fails", async () => {
    const t = setup({ cert: true });
    expect(await runInstall(t.d, parseArgs(["--url", "http://localhost:5200"]))).toBe(0);
    expect(JSON.parse(t.writes.get("/r/packages/desktop/out/stage/config.json")!)).toEqual({
      url: "http://localhost:5200", fingerprint: null, root: null, try: false,
    });
  });
  it("stops with no hive and no --url", async () => {
    const t = setup();
    expect(await runInstall(t.d, parseArgs([]))).toBe(1);
    expect(t.log.at(-1)).toBe("Start the hive on this Mac first, or pass --url.");
    expect(t.calls).toHaveLength(0);
  });
  it("refuses off macOS with one line", async () => {
    const t = setup({ platform: "linux" });
    expect(await runInstall(t.d, parseArgs([]))).toBe(1);
    expect(t.log).toHaveLength(1);
    expect(t.calls).toHaveLength(0);
  });
});

describe("certificate", () => {
  it("makes one when none is found, then deletes the .p12 and the key", async () => {
    const t = setup({ devices: HIVE });
    await runInstall(t.d, parseArgs([]));
    const c = cmds(t.calls);
    const req = t.calls.find((x) => x.args[0] === "req")!;
    expect(req.args).toEqual(expect.arrayContaining(["-x509", "rsa:2048", "-nodes", "3650", "-config"]));
    const cnf = t.writes.get(req.args[req.args.indexOf("-config") + 1]!)!;
    expect(cnf).toContain("basicConstraints = critical,CA:FALSE");
    expect(cnf).toContain("keyUsage = critical,digitalSignature");
    expect(cnf).toContain("extendedKeyUsage = critical,codeSigning");
    expect(cnf).toContain("CN = Claude Hive Local Signing");
    const imp = t.calls.find((x) => x.args[0] === "import")!;
    expect(imp.args).toEqual(expect.arrayContaining(["-T", "/usr/bin/codesign", "-k", "/home/u/Library/Keychains/login.keychain-db"]));
    const p12 = imp.args[1]!;
    const key = req.args[req.args.indexOf("-keyout") + 1]!;
    expect(t.removed).toEqual(expect.arrayContaining([p12, key]));
    // The keychain line comes before the first codesign, after the certificate.
    const firstSign = c.findIndex((x) => x.startsWith("/usr/bin/codesign"));
    expect(firstSign).toBeGreaterThan(c.findIndex((x) => x.includes(" import ")));
    expect(t.log.indexOf("macOS asks for your login keychain password once: choose Always Allow")).toBeGreaterThan(-1);
  });
  it("deletes the key even when the import fails", async () => {
    const t = setup({ devices: HIVE });
    const base = t.d.run;
    t.d.run = async (cmd, args, o) => (args[0] === "import" ? { code: 1, stdout: "", stderr: "bad" } : base(cmd, args, o));
    expect(await runInstall(t.d, parseArgs([]))).toBe(1);
    expect(t.removed.some((p) => p.endsWith("key.pem"))).toBe(true);
    expect(t.removed.some((p) => p.endsWith("cert.p12"))).toBe(true);
  });
  it("reuses a found one: no openssl, no import", async () => {
    const t = setup({ devices: HIVE, cert: true });
    await runInstall(t.d, parseArgs([]));
    expect(t.calls.some((x) => x.cmd === "/usr/bin/openssl")).toBe(false);
    expect(t.calls.some((x) => x.args[0] === "import")).toBe(false);
  });
});

describe("sign and install", () => {
  it("signs inside out without --deep, verifies, quits, dittos and opens", async () => {
    const t = setup({ devices: HIVE, cert: true });
    await runInstall(t.d, parseArgs([]));
    const signed = t.calls.filter((x) => x.cmd === "/usr/bin/codesign" && x.args[0] === "--force");
    expect(signed.every((x) => x.args.includes("--timestamp=none") && !x.args.includes("--deep"))).toBe(true);
    expect(signed.every((x) => x.args.slice(0, 3).join(" ") === "--force --sign Claude Hive Local Signing")).toBe(true);
    expect(signed.map((x) => x.args.at(-1))).toEqual([
      `${FW}/Electron Framework.framework/Versions/A/Helpers/app_shim_loader`,
      `${FW}/Electron Framework.framework/Versions/A/Libraries/libffmpeg.dylib`,
      `${FW}/Squirrel.framework/Versions/A/Resources/ShipIt`,
      `${FW}/Electron Framework.framework`,
      `${FW}/Mantle.framework`,
      `${FW}/Squirrel.framework`,
      `${FW}/Claude Hive Helper (GPU).app`,
      `${FW}/Claude Hive Helper.app`,
      APP,
    ]);
    const c = cmds(t.calls);
    const verify = c.findIndex((x) => x.includes("--verify --strict"));
    expect(verify).toBeGreaterThan(c.findIndex((x) => x.endsWith(`${APP}`) && x.includes("--force")) - 1);
    const quit = c.findIndex((x) => x.includes("osascript") && x.includes("local.claude-hive.app"));
    const ditto = c.findIndex((x) => x.startsWith("/usr/bin/ditto"));
    const open = c.findIndex((x) => x.startsWith("/usr/bin/open"));
    expect(verify).toBeLessThan(quit);
    expect(quit).toBeLessThan(ditto);
    expect(ditto).toBeLessThan(open);
    expect(c[ditto]).toContain("/home/u/Applications/Claude Hive.app");
  });
});

describe("packaging", () => {
  it("real build", async () => {
    const t = setup({ devices: HIVE, cert: true });
    await runInstall(t.d, parseArgs([]));
    expect(t.packaged[0]).toMatchObject({
      name: "Claude Hive", appBundleId: "local.claude-hive.app", appVersion: "0.1.0",
      buildVersion: "v0.1.0-164-g106ce0d-dirty", electronVersion: "45.8.2", asar: false, prune: false, overwrite: true, platform: "darwin",
    });
    // Electron names the app, and its data folder, from productName: the folder --remove deletes.
    expect(JSON.parse(t.writes.get("/r/packages/desktop/out/stage/package.json")!)).toMatchObject({ productName: "Claude Hive" });
  });
  it("--try", async () => {
    const t = setup({ devices: HIVE, cert: true });
    await runInstall(t.d, parseArgs(["--try"]));
    expect(t.packaged[0]).toMatchObject({ name: "Claude Hive Try", appBundleId: "local.claude-hive.try" });
    const cfg = [...t.writes].find(([p]) => p.endsWith("config.json"))!;
    expect(JSON.parse(cfg[1]).try).toBe(true);
    expect(JSON.parse(t.writes.get("/r/packages/desktop/out/stage-try/package.json")!)).toMatchObject({ productName: "Claude Hive Try" });
  });
});

describe("remove", () => {
  it("turns the login item off, quits, deletes, then deletes the identity", async () => {
    const t = setup({ cert: true });
    (t.d.fs as any).exists = () => true;
    expect(await runInstall(t.d, parseArgs(["--remove"]))).toBe(0);
    const c = cmds(t.calls);
    expect(c[0]).toBe("/home/u/Applications/Claude Hive.app/Contents/MacOS/Claude Hive --remove-login-item");
    expect(c[1]).toContain("osascript");
    expect(t.removed).toEqual(["/home/u/Applications/Claude Hive.app", "/home/u/Library/Application Support/Claude Hive"]);
    expect(c.at(-1)).toBe("/usr/bin/security delete-identity -c Claude Hive Local Signing /home/u/Library/Keychains/login.keychain-db");
    expect(t.log.at(-1)).toContain("System Settings › Notifications");
  });
  it("--remove --try leaves the certificate", async () => {
    const t = setup();
    (t.d.fs as any).exists = () => true;
    await runInstall(t.d, parseArgs(["--remove", "--try"]));
    expect(t.calls.some((x) => x.args[0] === "delete-identity")).toBe(false);
    expect(t.removed).toContain("/home/u/Applications/Claude Hive Try.app");
  });
});
