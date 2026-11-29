import { describe, expect, it } from "vitest";
import { resumeCommand, shellQuote } from "./sessionWords";

describe("the resume command", () => {
  it("leaves a plain path bare", () => {
    expect(resumeCommand("/work/flux/.claude/worktrees/c1", "s1")).toBe(
      "cd /work/flux/.claude/worktrees/c1 && claude --resume s1 --fork-session",
    );
  });

  it("quotes a folder with a space or another shell character, so cd finds it", () => {
    expect(resumeCommand("/Users/me/Documents/My App/.claude/worktrees/c1", "s1")).toBe(
      "cd '/Users/me/Documents/My App/.claude/worktrees/c1' && claude --resume s1 --fork-session",
    );
    expect(shellQuote("/tmp/$HOME & (x)")).toBe("'/tmp/$HOME & (x)'");
    expect(shellQuote("/tmp/it's")).toBe("'/tmp/it'\\''s'");
    expect(shellQuote("/tmp/~me")).toBe("'/tmp/~me'");
  });

  it("leaves out cd without a folder", () => {
    expect(resumeCommand(null, "s1")).toBe("claude --resume s1 --fork-session");
  });
});
