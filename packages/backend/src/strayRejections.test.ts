// A stray promise rejection costs one stderr line and the hive keeps running
// (docs/specs/2026-12-15-a-turn-s-late-stop-crashes-the-hive.md). Each case runs in a child Node, plain and under tsx.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const netPath = fileURLToPath(new URL("./strayRejections.ts", import.meta.url));
const backend = fileURLToPath(new URL("..", import.meta.url));

describe.each([
  ["plain node", [] as string[]],
  ["tsx", ["--import", "tsx"]],
])("catchStrayRejections under %s", (_name, flags) => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-stray-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const run = async (body: string) => {
    const entry = join(dir, "entry.mts");
    writeFileSync(entry, `import { catchStrayRejections } from ${JSON.stringify(netPath)};\ncatchStrayRejections(console.error);\n${body}\n`);
    const child = spawn(process.execPath, [...flags, entry], { cwd: backend, stdio: ["ignore", "pipe", "pipe"], timeout: 20_000 });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c: Buffer) => (stdout += c));
    child.stderr.on("data", (c: Buffer) => (stderr += c));
    const code = await new Promise<number | null>((resolve) => child.on("exit", resolve));
    return { stdout, stderr, code };
  };

  it("prints an Error's stack and keeps running", async () => {
    const r = await run(`Promise.reject(new Error("stray one"));
await new Promise((r) => setTimeout(r, 50));
console.log("still running");`);
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("Unhandled promise rejection, the hive keeps running:");
    expect(r.stderr).toContain("Error: stray one");
    expect(r.stderr).toContain("    at ");
    expect(r.stdout).toContain("still running");
  }, 30000);

  it("prints a reason that isn't an Error and keeps running", async () => {
    const r = await run(`Promise.reject("plain words");
await new Promise((r) => setTimeout(r, 50));
console.log("still running");`);
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("Unhandled promise rejection, the hive keeps running: plain words");
    expect(r.stdout).toContain("still running");
  }, 30000);

  it("still exits 1 when a top-level await fails", async () => {
    const r = await run(`await Promise.reject(new Error("rulebooks' first read failed"));
console.log("after the await");`);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("rulebooks' first read failed");
    expect(r.stderr).not.toContain("the hive keeps running");
    expect(r.stdout).not.toContain("after the await");
  }, 30000);
});

describe("claude-hive.ts", () => {
  it("installs the net before the database claim and the first top-level await", () => {
    const text = readFileSync(fileURLToPath(new URL("./claude-hive.ts", import.meta.url)), "utf8");
    const net = text.indexOf("catchStrayRejections(console.error)");
    expect(net).toBeGreaterThan(-1);
    expect(net).toBeLessThan(text.indexOf("claimDatabase("));
    const firstAwait = text.search(/^(?:const \w+ = )?await /m);
    expect(firstAwait).toBeGreaterThan(-1);
    expect(net).toBeLessThan(firstAwait);
  });
});
