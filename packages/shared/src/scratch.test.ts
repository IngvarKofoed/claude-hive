import { describe, expect, it } from "vitest";
import { filesMadeLine, isScratchImage, scratchDeleteLine, scratchRemovalLine } from "./scratch";

describe("scratch words", () => {
  it("tells pictures from other files by extension", () => {
    expect(isScratchImage("cell.SVG")).toBe(true);
    expect(isScratchImage("a/b.webp")).toBe(true);
    expect(isScratchImage("page.html")).toBe(false);
    expect(isScratchImage("svg")).toBe(false);
  });

  it("words Delete's and Remove project's lines", () => {
    expect(scratchDeleteLine(0)).toBe("");
    expect(scratchDeleteLine(1)).toBe("Its 1 file is deleted too.");
    expect(scratchDeleteLine(4)).toBe("Its 4 files are deleted too.");
    expect(scratchRemovalLine(0)).toBe("");
    expect(scratchRemovalLine(1)).toBe("1 of its chats has files, deleted with it.");
    expect(scratchRemovalLine(3)).toBe("3 of its chats have files, deleted with them.");
    expect(filesMadeLine(1)).toBe("Made or changed 1 file.");
    expect(filesMadeLine(2)).toBe("Made or changed 2 files.");
  });
});
