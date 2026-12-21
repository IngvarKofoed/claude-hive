import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { changedPaths, listScratch, resolveScratch, sameListing } from "./scratch";

const folder = () => mkdtempSync(join(tmpdir(), "hive-scratch-"));

describe("listScratch", () => {
  it("lists files by path, marks pictures, and skips symlinks, dotfiles and dependency folders", () => {
    const dir = folder();
    writeFileSync(join(dir, "b.svg"), "<svg/>");
    mkdirSync(join(dir, "sub"));
    writeFileSync(join(dir, "sub", "a.html"), "<p>hi</p>");
    writeFileSync(join(dir, ".hidden"), "x");
    mkdirSync(join(dir, ".git"));
    writeFileSync(join(dir, ".git", "HEAD"), "x");
    for (const dep of ["node_modules", ".venv", "venv", "__pycache__", "target"]) {
      mkdirSync(join(dir, dep));
      writeFileSync(join(dir, dep, "x.js"), "x");
    }
    symlinkSync("/etc/hostname", join(dir, "link.txt"));
    const { files, stopped } = listScratch(dir);
    expect(stopped).toBe(false);
    expect(files.map((f) => [f.path, f.image, f.bytes])).toEqual([["b.svg", true, 6], ["sub/a.html", false, 9]]);
  });

  it("stops at the bound and says so", () => {
    const dir = folder();
    for (let i = 0; i < 7; i++) writeFileSync(join(dir, `f${i}.txt`), "x");
    const listing = listScratch(dir, 5);
    expect(listing.files).toHaveLength(5);
    expect(listing.stopped).toBe(true);
  });

  it("lists a missing folder as empty", () => {
    expect(listScratch(join(folder(), "nope"))).toEqual({ files: [], stopped: false });
  });
});

describe("changedPaths", () => {
  it("finds new and changed files, never deleted ones", () => {
    const dir = folder();
    writeFileSync(join(dir, "same.txt"), "x");
    writeFileSync(join(dir, "grows.txt"), "x");
    writeFileSync(join(dir, "touched.txt"), "x");
    writeFileSync(join(dir, "gone.txt"), "x");
    const before = listScratch(dir);
    writeFileSync(join(dir, "grows.txt"), "xx");
    utimesSync(join(dir, "touched.txt"), new Date(2020, 1, 1), new Date(2020, 1, 1));
    writeFileSync(join(dir, "new.svg"), "<svg/>");
    rmSync(join(dir, "gone.txt"));
    const after = listScratch(dir);
    expect(changedPaths(before.files, after.files)).toEqual(["grows.txt", "new.svg", "touched.txt"]);
    expect(sameListing(before, after)).toBe(false);
    expect(sameListing(after, listScratch(dir))).toBe(true);
  });
});

describe("resolveScratch", () => {
  it("resolves a file inside the folder", () => {
    const dir = folder();
    mkdirSync(join(dir, "sub"));
    writeFileSync(join(dir, "sub", "a.svg"), "<svg/>");
    const target = resolveScratch(dir, "sub/a.svg");
    expect(target?.file).toBe(join("sub", "a.svg"));
  });

  it("refuses ../, dotfiles, a missing file, a folder and a symlink out of the folder", () => {
    const outside = folder();
    writeFileSync(join(outside, "secret"), "x");
    const dir = folder();
    writeFileSync(join(dir, ".env"), "x");
    mkdirSync(join(dir, "sub"));
    symlinkSync(join(outside, "secret"), join(dir, "out.txt"));
    symlinkSync(outside, join(dir, "outdir"));
    expect(resolveScratch(dir, "../" + "x")).toBeNull();
    expect(resolveScratch(dir, ".env")).toBeNull();
    expect(resolveScratch(dir, "nope.txt")).toBeNull();
    expect(resolveScratch(dir, "sub")).toBeNull();
    expect(resolveScratch(dir, "out.txt")).toBeNull();
    expect(resolveScratch(dir, "outdir/secret")).toBeNull();
    expect(resolveScratch(dir, "")).toBeNull();
  });
});
