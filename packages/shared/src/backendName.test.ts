import { describe, expect, it } from "vitest";
import { normalBackendName } from "./backendName";

describe("normalBackendName", () => {
  it("trims and collapses whitespace, tabs and newlines included", () => {
    expect(normalBackendName("  Studio \t\n Mac ")).toEqual({ ok: true, name: "Studio Mac" });
  });
  it("gives null for empty, blank and null", () => {
    for (const v of ["", "   ", null, undefined]) expect(normalBackendName(v)).toEqual({ ok: true, name: null });
  });
  it("allows 40 characters and refuses 41", () => {
    expect(normalBackendName("a".repeat(40))).toEqual({ ok: true, name: "a".repeat(40) });
    expect(normalBackendName("a".repeat(41))).toEqual({ ok: false, error: "A hive's name is at most 40 characters." });
  });
  it("refuses a control character", () => {
    expect(normalBackendName("Stu\u0007dio")).toEqual({ ok: false, error: "A hive's name can't hold a control character." });
  });
});
