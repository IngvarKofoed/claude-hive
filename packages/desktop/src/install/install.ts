import { createHash } from "node:crypto";
import { join } from "node:path";
import { appIdentity, IDENTITY, numericVersion, type InstallOptions } from "./args.js";
import type { InstallDeps, RunResult } from "./deps.js";
import { signOrder } from "./sign.js";

/** A step that failed or can't go on: its message is the one line the command prints. */
export class Stop extends Error {}

const CODESIGN = "/usr/bin/codesign";
const SECURITY = "/usr/bin/security";
const OPENSSL = "/usr/bin/openssl";

const keychain = (d: InstallDeps) => join(d.home, "Library", "Keychains", "login.keychain-db");
const appsDir = (d: InstallDeps) => join(d.home, "Applications");
const outDir = (d: InstallDeps) => join(d.desktopDir, "out");

function must(res: RunResult, what: string): RunResult {
  if (res.code !== 0) {
    const why = (res.stderr || res.stdout).trim().split("\n").pop() ?? "";
    throw new Stop(`${what} failed${why ? `: ${why}` : "."}`);
  }
  return res;
}

export interface Address {
  url: string;
  fingerprint: string | null;
  /**
   * The hive's root as base64 DER, read from GET /api/certificate and kept only when its SHA-256 is the fingerprint: the
   * hive serves its leaf alone, so the app needs the root itself to check a chain ends there.
   */
  root: string | null;
}

/** SHA-256 over DER in uppercase colon hex, the form the hive reports. */
const colonHex = (der: Uint8Array) => createHash("sha256").update(der).digest("hex").toUpperCase().match(/../g)!.join(":");

/** The root, when the hive gives it and it's the fingerprint's; null otherwise. */
async function readRoot(d: InstallDeps, base: string, fingerprint: string): Promise<string | null> {
  try {
    const der = await d.fetchBytes(`${base}/api/certificate`);
    return colonHex(der) === fingerprint.toUpperCase() ? Buffer.from(der).toString("base64") : null;
  } catch {
    return null;
  }
}

/** Step 1. */
export async function readAddress(d: InstallDeps, opts: InstallOptions): Promise<Address> {
  const base = `http://localhost:${d.env.HIVE_PORT ?? 4317}`;
  const endpoint = `${base}/api/devices`;
  type Info = { addresses?: { url?: string }[]; certificate?: { fingerprint?: string } | null };
  let info = null as Info | null;
  try {
    info = (await d.fetchJson(endpoint)) as Info | null;
  } catch {
    info = null;
  }
  const fingerprint = info?.certificate?.fingerprint ?? null;
  const root = fingerprint ? await readRoot(d, base, fingerprint) : null;
  if (opts.url) {
    d.log(`Address: ${opts.url}${fingerprint ? "" : " (no fingerprint: the hive's root isn't trusted by the app)"}`);
    return { url: opts.url, fingerprint, root };
  }
  const url = info?.addresses?.[0]?.url;
  if (!url) throw new Stop("Start the hive on this Mac first, or pass --url.");
  d.log(`Address: ${url}`);
  return { url, fingerprint, root };
}

/** Step 2. */
export async function compileAndFetch(d: InstallDeps): Promise<void> {
  d.log("Compiling the app...");
  must(await d.run(join(d.repoRoot, "node_modules", ".bin", "tsc"), ["-p", d.desktopDir], { cwd: d.repoRoot }), "Compiling");
  d.fs.copy(join(d.desktopDir, "src", "preload.cjs"), join(d.desktopDir, "dist", "preload.cjs"));
  d.log("Fetching Electron's binary...");
  must(await d.run(d.nodePath, [join(d.electronDir, "install.js")], { cwd: d.electronDir }), "Fetching Electron");
}

/** Step 3: returns the `.icns` path. */
export async function makeIcon(d: InstallDeps): Promise<string> {
  d.log("Making the icon...");
  const out = outDir(d);
  const set = join(out, "icon.iconset");
  const icns = join(out, "icon.icns");
  d.fs.remove(set);
  d.fs.mkdir(set);
  const source = join(d.repoRoot, "packages", "frontend", "public", "app-icon-512.png");
  const sizes: [string, number][] = [
    ["icon_16x16", 16], ["icon_16x16@2x", 32], ["icon_32x32", 32], ["icon_32x32@2x", 64],
    ["icon_128x128", 128], ["icon_128x128@2x", 256], ["icon_256x256", 256], ["icon_256x256@2x", 512],
    ["icon_512x512", 512],
  ];
  for (const [name, px] of sizes) {
    must(await d.run("/usr/bin/sips", ["-z", String(px), String(px), source, "--out", join(set, `${name}.png`)]), "sips");
  }
  must(await d.run("/usr/bin/iconutil", ["-c", "icns", set, "-o", icns]), "iconutil");
  d.fs.remove(set);
  return icns;
}

/** Step 4: returns the built `.app`. */
export async function packageApp(d: InstallDeps, opts: InstallOptions, address: Address, icon: string): Promise<string> {
  const id = appIdentity(opts);
  d.log(`Packaging ${id.name}...`);
  const out = outDir(d);
  const stage = join(out, opts.try ? "stage-try" : "stage");
  d.fs.remove(stage);
  d.fs.mkdir(stage);
  const version = numericVersion(d.appVersion);
  d.fs.write(
    join(stage, "package.json"),
    // Electron names the app, and its data folder in ~/Library/Application Support, from productName.
    JSON.stringify({
      name: opts.try ? "claude-hive-try" : "claude-hive-app", productName: id.name, version, type: "module", main: "dist/main.js",
    }, null, 2) + "\n",
  );
  d.fs.copy(join(d.desktopDir, "dist"), join(stage, "dist"));
  d.fs.copy(join(d.desktopDir, "assets"), join(stage, "assets"));
  d.fs.write(
    join(stage, "config.json"),
    JSON.stringify({ url: address.url, fingerprint: address.fingerprint, root: address.root, try: opts.try }, null, 2) + "\n",
  );
  const paths = await d.packager({
    dir: stage,
    name: id.name,
    appBundleId: id.bundleId,
    appVersion: version,
    buildVersion: d.appVersion,
    electronVersion: d.electronVersion,
    icon,
    out,
    asar: false,
    prune: false,
    overwrite: true,
    platform: "darwin",
    arch: d.arch,
  });
  const dir = paths[0];
  if (!dir) throw new Stop("Packaging made no app.");
  return join(dir, `${id.name}.app`);
}

/** Step 5: makes the signing certificate when the login keychain has none. */
export async function ensureCertificate(d: InstallDeps): Promise<void> {
  const found = await d.run(SECURITY, ["find-certificate", "-c", IDENTITY, keychain(d)]);
  if (found.code === 0) {
    d.log(`Certificate: reusing "${IDENTITY}".`);
    return;
  }
  d.log(`Certificate: making "${IDENTITY}"...`);
  const dir = join(outDir(d), "cert");
  d.fs.remove(dir);
  d.fs.mkdir(dir);
  const cnf = join(dir, "openssl.cnf");
  const key = join(dir, "key.pem");
  const pem = join(dir, "cert.pem");
  const p12 = join(dir, "cert.p12");
  const password = d.randomPassword();
  d.fs.write(
    cnf,
    [
      "[req]",
      "distinguished_name = dn",
      "x509_extensions = ext",
      "prompt = no",
      "[dn]",
      `CN = ${IDENTITY}`,
      "[ext]",
      "basicConstraints = critical,CA:FALSE",
      "keyUsage = critical,digitalSignature",
      "extendedKeyUsage = critical,codeSigning",
      "subjectKeyIdentifier = hash",
      "",
    ].join("\n"),
  );
  try {
    must(
      await d.run(OPENSSL, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650", "-config", cnf, "-keyout", key, "-out", pem]),
      "openssl req",
    );
    must(
      await d.run(OPENSSL, ["pkcs12", "-export", "-inkey", key, "-in", pem, "-name", IDENTITY, "-passout", `pass:${password}`, "-out", p12]),
      "openssl pkcs12",
    );
    must(await d.run(SECURITY, ["import", p12, "-k", keychain(d), "-T", CODESIGN, "-P", password]), "security import");
  } finally {
    d.fs.remove(p12);
    d.fs.remove(key);
    d.fs.remove(dir);
  }
}

/** Step 6. */
export async function signApp(d: InstallDeps, app: string): Promise<void> {
  d.log("macOS asks for your login keychain password once: choose Always Allow");
  const paths = signOrder(d.fs, app);
  d.log(`Signing ${paths.length} items...`);
  for (const p of paths) {
    must(await d.run(CODESIGN, ["--force", "--sign", IDENTITY, "--timestamp=none", p]), `codesign ${p}`);
  }
  must(await d.run(CODESIGN, ["--verify", "--strict", "--verbose=2", app]), "codesign --verify");
  d.log("Signature verified.");
}

async function quitRunning(d: InstallDeps, bundleId: string): Promise<void> {
  await d.run("/usr/bin/osascript", [
    "-e",
    `if application id "${bundleId}" is running then tell application id "${bundleId}" to quit`,
  ]);
  await d.sleep(2000);
}

/** Step 7. */
export async function installApp(d: InstallDeps, opts: InstallOptions, app: string): Promise<void> {
  const id = appIdentity(opts);
  d.log(`Installing to ~/Applications/${id.name}.app...`);
  await quitRunning(d, id.bundleId);
  d.fs.mkdir(appsDir(d));
  const target = join(appsDir(d), `${id.name}.app`);
  d.fs.remove(target);
  must(await d.run("/usr/bin/ditto", [app, target]), "ditto");
  must(await d.run("/usr/bin/open", [target]), "open");
  d.log(`Opened ${id.name}.`);
}

export async function install(d: InstallDeps, opts: InstallOptions): Promise<void> {
  const address = await readAddress(d, opts);
  await compileAndFetch(d);
  const icon = await makeIcon(d);
  const app = await packageApp(d, opts, address, icon);
  await ensureCertificate(d);
  await signApp(d, app);
  await installApp(d, opts, app);
}

export async function remove(d: InstallDeps, opts: InstallOptions): Promise<void> {
  const id = appIdentity(opts);
  const target = join(appsDir(d), `${id.name}.app`);
  if (d.fs.exists(target)) {
    d.log("Turning off the login item...");
    await d.run(join(target, "Contents", "MacOS", id.name), ["--remove-login-item"]);
  } else {
    d.log(`${id.name} isn't installed: no login item to turn off.`);
  }
  d.log(`Quitting ${id.name}...`);
  await quitRunning(d, id.bundleId);
  d.log(`Deleting ${id.name} and its data...`);
  d.fs.remove(target);
  d.fs.remove(join(d.home, "Library", "Application Support", id.name));
  if (opts.try) {
    d.log(`Leaving the "${IDENTITY}" certificate for the real app.`);
  } else {
    d.log("Deleting the signing certificate...");
    const res = await d.run(SECURITY, ["delete-identity", "-c", IDENTITY, keychain(d)]);
    if (res.code !== 0) d.log(`No "${IDENTITY}" certificate to delete.`);
  }
  d.log("macOS may keep the app's entry in System Settings › Notifications; you can turn it off there.");
}

/** The whole command: refuses anywhere but macOS, and ends with the one line a failure prints. */
export async function runInstall(d: InstallDeps, opts: InstallOptions): Promise<number> {
  if (d.platform !== "darwin") {
    d.log("The Mac app is for macOS only.");
    return 1;
  }
  try {
    if (opts.remove) await remove(d, opts);
    else await install(d, opts);
    return 0;
  } catch (e) {
    d.log(e instanceof Error ? e.message : String(e));
    return 1;
  }
}
