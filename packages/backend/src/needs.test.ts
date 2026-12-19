// docs/specs/2026-12-19-run-a-backend-on-linux.md, What the backend needs, at startup.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { missingNeeds, needLine, type MissingNeedsOptions } from "./needs";

const SPEC = "/home/me/.claude/skills/spec-format";
const LINUX_FILES = [
  "/usr/bin/git", "/usr/bin/openssl", "/usr/bin/lsof", "/usr/bin/tailscale", "/opt/google/chrome/chrome",
  `${SPEC}/format.md`, `${SPEC}/review.md`,
];
const MAC_FILES = [
  "/usr/bin/git", "/usr/bin/openssl", "/usr/sbin/lsof", "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", `${SPEC}/format.md`, `${SPEC}/review.md`,
];

/** The needs missing on a machine whose files are these, with PATH /usr/bin:/bin:/usr/sbin. */
function missing(os: "linux" | "macos", files: string[], extra: Partial<MissingNeedsOptions> = {}) {
  const set = new Set(files);
  return missingNeeds({
    os, specFormatDir: SPEC, env: { PATH: "/usr/bin:/bin:/usr/sbin" },
    isFile: (path) => set.has(path), isExecutable: (path) => set.has(path), ...extra,
  });
}
const without = (files: string[], ...gone: string[]) => files.filter((f) => !gone.includes(f));
const lines = (os: "linux" | "macos", files: string[]) => missing(os, files).map(needLine);

describe("what the backend needs", () => {
  it("says nothing when everything's there, on Linux and on macOS", () => {
    expect(lines("linux", LINUX_FILES)).toEqual([]);
    expect(lines("macos", MAC_FILES)).toEqual([]);
  });

  it("names lsof with what it's for and the apt command", () => {
    expect(lines("linux", without(LINUX_FILES, "/usr/bin/lsof"))).toEqual([
      "Missing: lsof, which finds free card ports and stops what a card's app leaves on them. Install it with: sudo apt install lsof",
    ]);
  });

  it("names Google Chrome for Check's tester, where the .deb is, and looks at /opt/google/chrome/chrome on Linux", () => {
    const [line, ...rest] = lines("linux", without(LINUX_FILES, "/opt/google/chrome/chrome"));
    expect(rest).toEqual([]);
    expect(line).toMatch(/^Missing: Google Chrome, which Check's tester /);
    expect(line).toContain(".deb from google.com/chrome");
    // The Mac's path doesn't count on Linux.
    expect(lines("linux", [...without(LINUX_FILES, "/opt/google/chrome/chrome"), MAC_FILES[4]!])).toHaveLength(1);
  });

  it("names git, openssl and Tailscale, Tailscale pointing at the setup doc", () => {
    expect(lines("linux", without(LINUX_FILES, "/usr/bin/git", "/usr/bin/openssl", "/usr/bin/tailscale"))).toEqual([
      "Missing: git, which every worktree, checkpoint and landing runs on. Install it with: sudo apt install git",
      "Missing: openssl, which makes the hive's own certificate for other devices. Install it with: sudo apt install openssl",
      "Missing: Tailscale, which lets other devices, and other hives' pages, reach this backend. See docs/linux-setup.md.",
    ]);
  });

  it("looks for openssl at /usr/bin/openssl only, not elsewhere on PATH", () => {
    const files = [...without(LINUX_FILES, "/usr/bin/openssl"), "/bin/openssl"];
    expect(missing("linux", files).map((n) => n.name)).toEqual(["openssl"]);
  });

  it("finds git and lsof on PATH only when they may be run", () => {
    const set = new Set(LINUX_FILES);
    const found = missingNeeds({
      os: "linux", specFormatDir: SPEC, env: { PATH: "/usr/bin" },
      isFile: (path) => set.has(path), isExecutable: (path) => set.has(path) && path !== "/usr/bin/lsof",
    });
    expect(found.map((n) => n.name)).toEqual(["lsof"]);
    expect(missing("linux", LINUX_FILES, { env: { PATH: "/opt/nothing" } }).map((n) => n.name)).toEqual([
      "git", "lsof", "Tailscale",
    ]);
  });

  it("counts the spec format missing with only format.md, and says to copy it from the Mac", () => {
    expect(lines("linux", without(LINUX_FILES, `${SPEC}/review.md`))).toEqual([
      "Missing: the spec format, which the spec writer, the planner and the spec review read. Copy " +
        `~/.claude/skills/spec-format/ from the Mac into ${SPEC}.`,
    ]);
  });

  it("gives the Mac's own hints on macOS", () => {
    const mac = lines("macos", without(MAC_FILES, "/usr/bin/git", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"));
    expect(mac).toEqual([
      "Missing: git, which every worktree, checkpoint and landing runs on. Install it with: xcode-select --install",
      "Missing: Google Chrome, which Check's tester opens the card's app in. Install Google Chrome from google.com/chrome.",
    ]);
    // Chrome is looked for in /Applications on macOS, the app's Tailscale counts as a file.
    expect(lines("macos", without(MAC_FILES, "/Applications/Tailscale.app/Contents/MacOS/Tailscale"))).toEqual([
      "Missing: Tailscale, which lets other devices, and other hives' pages, reach this backend. Install the Tailscale " +
        "app from tailscale.com/download.",
    ]);
    expect(lines("macos", [...MAC_FILES.slice(0, 3), "/usr/bin/tailscale", ...MAC_FILES.slice(4)])).toEqual([]);
  });

  it("reads the real disk by default: an empty folder has no spec format", () => {
    const dir = mkdtempSync(join(tmpdir(), "hive-needs-"));
    try {
      const names = () => missingNeeds({ os: "macos", specFormatDir: dir }).map((n) => n.name);
      expect(names()).toContain("the spec format");
      writeFileSync(join(dir, "format.md"), "x");
      writeFileSync(join(dir, "review.md"), "x");
      expect(names()).not.toContain("the spec format");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
