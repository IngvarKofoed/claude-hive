import { describe, expect, it } from "vitest";
import { machineWords } from "./machine";

describe("machineWords", () => {
  it("says this Mac and the Mac on macOS, whatever the label", () => {
    expect(machineWords("macos", "mac")).toEqual({ this: "this Mac", the: "the Mac" });
    expect(machineWords("macos", null)).toEqual({ this: "this Mac", the: "the Mac" });
  });

  it("names a Linux machine by its label, or this machine with none", () => {
    expect(machineWords("linux", "pc")).toEqual({ this: "pc", the: "pc" });
    expect(machineWords("linux", null)).toEqual({ this: "this machine", the: "this machine" });
    expect(machineWords("linux", "")).toEqual({ this: "this machine", the: "this machine" });
  });
});
