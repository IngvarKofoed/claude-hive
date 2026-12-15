// A summary of a long spec for a project chat's read_card (docs/specs/2026-12-14-project-chat-reads-a-card.md, A read
// too long to send whole): a one-off Haiku query with no tools, hooks or MCP servers and no transcript kept, in the
// shape of the trust probe and the `/usage` read. Options checked against the SDK's own types (0.3.332): `maxTurns`,
// `persistSession`, `strictMcpConfig`, `settings`, `tools` and `abortController` all exist. Its tokens aren't counted.
import { query } from "@anthropic-ai/claude-agent-sdk";
import { tmpdir } from "node:os";
import { InputQueue, SETTING_SOURCES } from "./sdkRunner";
import type { SpecSummary } from "./types";

export const SUMMARY_TIMEOUT_MS = 90_000;

const PROMPT =
  "Summarize the spec below for someone who has to answer questions about it. Write plain Markdown, under 12,000 " +
  "characters. Keep the summary paragraph, the Outcome, every Key decision, the Non-goals, the Open questions and " +
  "the lines of the `## Amendments` section. Shorten the Design. Reply with the summary only.\n\n--- SPEC ---\n";

export class SdkSpecSummary implements SpecSummary {
  constructor(private readonly timeoutMs = SUMMARY_TIMEOUT_MS) {}

  async summarize(specText: string): Promise<string> {
    const input = new InputQueue();
    input.push(PROMPT + specText);
    const abortController = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, this.timeoutMs);
    try {
      const q = query({
        prompt: input,
        options: {
          // The OS temp folder, so no project's settings or CLAUDE.md load; the user's settings give the login.
          cwd: tmpdir(),
          model: "haiku",
          settingSources: [...SETTING_SOURCES],
          settings: { disableAllHooks: true },
          strictMcpConfig: true,
          tools: [],
          maxTurns: 1,
          persistSession: false,
          abortController,
        },
      });
      let text = "";
      let failure: string | null = null;
      for await (const m of q) {
        if (m.type !== "result") continue;
        if (m.subtype === "success" && !m.is_error) text = m.result;
        else failure = m.subtype === "success" ? m.result : m.subtype;
        input.end();
      }
      if (timedOut) throw new Error(`the summary took more than ${Math.round(this.timeoutMs / 1000)} s`);
      if (failure !== null) throw new Error(`the summary call failed: ${failure}`);
      if (!text.trim()) throw new Error("the summary call came back empty");
      return text.trim();
    } catch (err) {
      if (timedOut) throw new Error(`the summary took more than ${Math.round(this.timeoutMs / 1000)} s`);
      throw err;
    } finally {
      clearTimeout(timer);
      input.end();
    }
  }
}
