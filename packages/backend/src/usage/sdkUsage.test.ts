import type { SDKMessage, SDKUsageReport } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { classify } from "./classify";
import fixture from "./fixtures/usage.json";
import { collectUsageRead } from "./sdkUsage";

const report = fixture.usage_report as SDKUsageReport;

// Scripted SDK messages, shaped as a real `/usage` query sends them: init, one synthetic assistant message, the result.
const init = { type: "system", subtype: "init" } as unknown as SDKMessage;
const assistant = (text: string, usage_report?: SDKUsageReport, parent_tool_use_id: string | null = null) =>
  ({
    type: "assistant",
    parent_tool_use_id,
    message: { role: "assistant", content: [{ type: "text", text }] },
    ...(usage_report ? { usage_report } : {}),
  }) as unknown as SDKMessage;
const result = (subtype: string) => ({ type: "result", subtype }) as unknown as SDKMessage;

async function* script(...messages: SDKMessage[]): AsyncIterable<SDKMessage> {
  for (const m of messages) yield m;
}

describe("collectUsageRead (docs/specs/2026-11-29-usage-status.md, Reading `/usage`)", () => {
  it("keeps the assistant message's usage_report and text, and the result's subtype", async () => {
    let ended = 0;
    const read = await collectUsageRead(script(init, assistant(fixture.text, report), result("success")), () => ended++);
    expect(read).toEqual({ kind: "done", resultSubtype: "success", report, text: fixture.text });
    // The caller is told when the result arrives, so it can end the input.
    expect(ended).toBe(1);
    expect(classify(read, false).status).toBe("ok");
  });

  it("ignores a subagent's assistant message", async () => {
    const read = await collectUsageRead(
      script(assistant("not this", report, "toolu_1"), assistant(fixture.text, report), result("success")),
    );
    expect(read.kind === "done" && read.text).toBe(fixture.text);
  });

  it("brings back a result that isn't success, for classify() to fail", async () => {
    const read = await collectUsageRead(script(init, result("error_during_execution")));
    expect(read).toEqual({ kind: "done", resultSubtype: "error_during_execution", report: null, text: "" });
    const v = classify(read, false);
    expect(v.status).toBe("failed");
    expect(v.error).toContain("error_during_execution");
  });

  it("brings back a read with no assistant message, which classify() judges by whether a read was ok", async () => {
    const read = await collectUsageRead(script(init, result("success")));
    expect(read).toEqual({ kind: "done", resultSubtype: "success", report: null, text: "" });
    expect(classify(read, false).status).toBe("no-limits");
    expect(classify(read, true).status).toBe("failed");
  });

  it("brings back a query that ends with no result", async () => {
    const read = await collectUsageRead(script(init));
    expect(read).toEqual({ kind: "done", resultSubtype: null, report: null, text: "" });
    expect(classify(read, false).status).toBe("failed");
  });
});
