// A project chat's summary, as the board and the chat list show it. Pure, and free of hive.ts, so hive.ts can import it
// while chats/index.ts imports hive.ts (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md).
import type { ProjectChatSummary } from "@hive/shared";
import type { ChatRow } from "../db";

/**
 * asking while a question waits, working while a turn runs, otherwise idle. `scratchFiles`: the files in the chat's
 * scratch folder, counted by the caller (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md).
 */
export function chatSummary(row: ChatRow, scratchFiles: number): ProjectChatSummary {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    state: row.pending ? "asking" : row.turnRunning ? "working" : "idle",
    updatedAt: row.updatedAt,
    scratchFiles,
  };
}
