// The transcript reader on the Claude Agent SDK's session functions; the options were checked against the SDK's own type
// definitions (0.3.332). The hive stores no copy of a transcript: the feed is read from Claude Code's files on request
// (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, Reading a transcript).
import { getSessionInfo, getSessionMessages, getSubagentMessages, listSubagents } from "@anthropic-ai/claude-agent-sdk";
import type { TranscriptMessage, TranscriptReader } from "./types";

export class SdkTranscripts implements TranscriptReader {
  async info(sessionId: string, cwd: string): Promise<{ title: string } | null> {
    try {
      const info = await getSessionInfo(sessionId, { dir: cwd });
      return info ? { title: info.summary } : null;
    } catch {
      return null;
    }
  }

  async messages(sessionId: string, cwd: string): Promise<TranscriptMessage[]> {
    try {
      const main = await getSessionMessages(sessionId, { dir: cwd, includeSystemMessages: true });
      const agents = await listSubagents(sessionId, { dir: cwd });
      // Each subagent message keeps the parent_tool_use_id of the Agent call that started it, which nests it in the feed.
      const subagents = await Promise.all(agents.map((agentId) => getSubagentMessages(sessionId, agentId, { dir: cwd })));
      return [...main, ...subagents.flat()] as TranscriptMessage[];
    } catch {
      return [];
    }
  }
}
