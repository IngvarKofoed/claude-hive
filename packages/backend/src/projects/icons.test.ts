// Lucide's catalog (docs/specs/2026-12-15-icons-for-projects.md, Storage and API), read from the pinned
// `lucide-static`. The real files are checked too, so a later upgrade that brings a shape the page doesn't draw, or an
// attribute the sanitizer would drop, fails here first.
import { describe, expect, it, vi } from "vitest";
import { ICON_SHAPES, plainIconNode, type ProjectIconCatalog } from "@hive/shared";
import { buildCatalog, lucideCatalog, readLucide, type LoadedCatalog } from "./icons";

describe("the real catalog", () => {
  const catalog = lucideCatalog();
  const body = JSON.parse(catalog.body()) as ProjectIconCatalog;

  it("has every icon of lucide-static 1.92.0, A to Z, each with its shapes and tags", () => {
    expect(body.version).toBe("1.92.0");
    expect(body.icons).toHaveLength(2197);
    const names = body.icons.map((i) => i.name);
    expect(names).toEqual([...names].sort());
    for (const icon of body.icons) {
      expect(icon.node.length).toBeGreaterThan(0);
      expect(Array.isArray(icon.tags)).toBe(true);
    }
    expect(body.icons.find((i) => i.name === "cloud-sun")!.tags).toContain("weather");
  });

  it("draws every shape with one the page knows, and the sanitizer changes none", () => {
    const shapes = new Set<string>(ICON_SHAPES);
    for (const icon of body.icons) {
      for (const [shape] of icon.node) expect(shapes.has(shape), `${icon.name}: ${shape}`).toBe(true);
      expect(plainIconNode(icon.node), icon.name).toEqual(icon.node);
    }
  });

  it("gives the PATCH a name's shapes, and nothing for a name it doesn't have", () => {
    expect(catalog.node("printer")).toEqual(body.icons.find((i) => i.name === "printer")!.node);
    expect(catalog.node("nope")).toBeUndefined();
    expect(catalog.node("__proto__")).toBeUndefined();
    expect(catalog.node("constructor")).toBeUndefined();
  });
});

describe("buildCatalog", () => {
  it("keeps only icons whose node reads, with plain attributes and string tags", () => {
    const loaded = buildCatalog(
      "9.9.9",
      { zeta: [["path", { d: "M0 0", onClick: "x" }]], alpha: [["circle", { r: "1" }]], broken: "M0 0" },
      { zeta: ["last", 3], alpha: "not a list" },
    );
    expect(JSON.parse(loaded.body)).toEqual({
      version: "9.9.9",
      icons: [
        { name: "alpha", node: [["circle", { r: "1" }]], tags: [] },
        { name: "zeta", node: [["path", { d: "M0 0" }]], tags: ["last"] },
      ],
    });
    expect([...loaded.nodes.keys()]).toEqual(["alpha", "zeta"]);
  });

  it("refuses icon files that aren't a map", () => {
    expect(() => buildCatalog("1", [], {})).toThrow("icon-nodes.json isn't a map of icons.");
  });
});

describe("lucideCatalog", () => {
  const tiny = (): LoadedCatalog => buildCatalog("1", { a: [["path", { d: "M0 0" }]] }, {});

  it("reads once, on first use", () => {
    const read = vi.fn(tiny);
    const catalog = lucideCatalog(read);
    expect(read).not.toHaveBeenCalled();
    catalog.node("a");
    catalog.body();
    catalog.node("b");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("throws a failed read's reason, and reads again on the next call", () => {
    const read = vi.fn<() => LoadedCatalog>()
      .mockImplementationOnce(() => { throw new Error("Couldn't read Lucide's tags.json: ENOENT"); })
      .mockImplementation(tiny);
    const catalog = lucideCatalog(read);
    expect(() => catalog.body()).toThrow("Couldn't read Lucide's tags.json: ENOENT");
    expect(catalog.node("a")).toEqual([["path", { d: "M0 0" }]]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("reads lucide-static from node_modules", () => {
    expect(readLucide().nodes.size).toBe(2197);
  });
});
