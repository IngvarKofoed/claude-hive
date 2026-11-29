// The transcript reader on a mocked SDK: the tests never read ~/.claude/projects
// (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, Reading a transcript).
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as sdk from "@anthropic-ai/claude-agent-sdk";
import type { SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { SdkTranscripts } from "./sdkTranscripts";

vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  getSessionInfo: vi.fn(),
  getSessionMessages: vi.fn(),
  listSubagents: vi.fn(),
  getSubagentMessages: vi.fn(),
}));

const message = (uuid: string, parent: string | null): SessionMessage => ({
  type: "assistant", uuid, session_id: "s1", parent_tool_use_id: parent, parent_agent_id: null,
  message: { role: "assistant", content: [{ type: "text", text: uuid }] },
});

describe("SdkTranscripts", () => {
  beforeEach(() => vi.resetAllMocks());

  it("reads the title from the session's file in the folder it ran in", async () => {
    vi.mocked(sdk.getSessionInfo).mockResolvedValue({ sessionId: "s1", summary: "Draft the brief", lastModified: 0 });
    expect(await new SdkTranscripts().info("s1", "/repo/.claude/worktrees/c1")).toEqual({ title: "Draft the brief" });
    expect(sdk.getSessionInfo).toHaveBeenCalledWith("s1", { dir: "/repo/.claude/worktrees/c1" });
  });

  it("gives null for a file that isn't there, or a read that throws", async () => {
    vi.mocked(sdk.getSessionInfo).mockResolvedValueOnce(undefined);
    expect(await new SdkTranscripts().info("s1", "/gone")).toBeNull();
    vi.mocked(sdk.getSessionInfo).mockRejectedValueOnce(new Error("Invalid sessionId"));
    expect(await new SdkTranscripts().info("s1", "/gone")).toBeNull();
  });

  it("reads the messages with system messages, then each subagent's, keeping their parent_tool_use_id", async () => {
    vi.mocked(sdk.getSessionMessages).mockResolvedValue([message("m1", null)]);
    vi.mocked(sdk.listSubagents).mockResolvedValue(["a1", "a2"]);
    vi.mocked(sdk.getSubagentMessages).mockImplementation(async (_s, agentId) =>
      agentId === "a1" ? [message("a1-1", "toolu_1")] : [message("a2-1", "toolu_2"), message("a2-2", "toolu_2")]);

    const messages = await new SdkTranscripts().messages("s1", "/work");
    expect(sdk.getSessionMessages).toHaveBeenCalledWith("s1", { dir: "/work", includeSystemMessages: true });
    expect(sdk.listSubagents).toHaveBeenCalledWith("s1", { dir: "/work" });
    expect(sdk.getSubagentMessages).toHaveBeenCalledWith("s1", "a1", { dir: "/work" });
    expect(messages.map((m) => [m.uuid, m.parent_tool_use_id])).toEqual([
      ["m1", null], ["a1-1", "toolu_1"], ["a2-1", "toolu_2"], ["a2-2", "toolu_2"],
    ]);
  });

  it("gives no messages for a missing file", async () => {
    vi.mocked(sdk.getSessionMessages).mockResolvedValue([]);
    vi.mocked(sdk.listSubagents).mockResolvedValue([]);
    expect(await new SdkTranscripts().messages("s1", "/gone")).toEqual([]);
  });
});
