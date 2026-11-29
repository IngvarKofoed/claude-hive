// Mockup only: a made-up card and the sessions it ran, shaped like Claude Code transcripts.
window.CARD = {
  id: "adjustable-printer-font-size-3c81f0",
  title: "Adjustable printer font size",
  project: "flux",
  color: "orange",
  worktree: "~/work/flux/.claude/worktrees/adjustable-printer-font-size-3c81f0",
};

// Oldest first. `running` is true while a turn runs; `gone` means Claude Code has deleted the transcript.
window.SESSIONS = [
  { id: "po", role: "Product owner", lane: "Refine", cc: "Draft brief: adjustable printer font size", model: "Opus", kind: "Conversation", started: "27 Nov 09:12", turns: 4, uuid: "8b1f2c4e-6a0d-4f7b-9c3e-1d5a7e2b9f40" },
  { id: "setup", role: "Setup", lane: "Refine", cc: "Set up the worktree for flux", model: "Sonnet", kind: "Work", started: "27 Nov 09:12", turns: 1, uuid: "c4e19a07-2b3d-4e8f-a6c1-5f0b9d2e7a13", gone: true },
  { id: "designer", role: "Designer", lane: "Mockup", cc: "Mockup: font size field in printer settings", model: "Opus", kind: "Conversation", started: "27 Nov 10:05", turns: 3, uuid: "f2a7d913-5c6e-4b08-8d1a-3e9c0b7f6a25" },
  { id: "spec-writer", role: "Spec writer", lane: "Spec", cc: "Write spec: adjustable printer font size", model: "Opus", kind: "Conversation", started: "27 Nov 11:20", turns: 5, rides: "1 spec keeper turn", uuid: "1d9e5b72-8f3a-4c61-b0e4-7a2c6d8f1e39" },
  { id: "review-1", role: "Spec reviewer", lane: "Spec", round: "review 1", cc: "Blind review of the font size spec", model: "Fable", kind: "One-off", started: "27 Nov 11:58", turns: 1, uuid: "6e3c8a41-0d7b-4f29-9a5e-2b1f4c7d8e06" },
  { id: "review-2", role: "Spec reviewer", lane: "Spec", round: "review 2", cc: "Blind review of the font size spec", model: "Fable", kind: "One-off", started: "27 Nov 12:31", turns: 1, uuid: "a07b4d2e-9c1f-4e36-8b5a-0f6d3e9c2a71" },
  { id: "planner", role: "Planner", lane: "Plan", cc: "Plan: adjustable printer font size", model: "Opus", kind: "Work", started: "27 Nov 12:40", turns: 1, uuid: "3b8f0e6c-1a4d-4d97-b2e5-9c7a0f3d6b18" },
  { id: "developer", role: "Developer", lane: "Build", cc: "Build per-printer font size", model: "Opus", kind: "Work", started: "27 Nov 12:52", turns: 2, uuid: "d5c2a9f8-7e0b-4a13-96d4-8f1e2b5c0a37" },
  { id: "reviewer-1", role: "Reviewer", lane: "Check", round: "round 1", cc: "Review the font size branch against main", model: "Opus", kind: "Work", started: "27 Nov 14:10", turns: 1, uuid: "9a4e1c6b-3f2d-4b80-a7c9-5e0d8f1b2c64" },
  { id: "tester-1", role: "Tester", lane: "Check", round: "round 1", cc: "Run How-to-verify for font size", model: "Sonnet", kind: "Work", started: "27 Nov 14:10", turns: 1, uuid: "e8d0b3a5-6c1f-4f47-9e2a-1b7c4d0f5a92" },
  { id: "reviewer-2", role: "Reviewer", lane: "Check", round: "round 2", cc: "Review round 2: font size fixes", model: "Opus", kind: "Work", started: "29 Nov 10:42", turns: 1, running: true, uuid: "4f6a2d8e-0b9c-4e15-a3d7-6c2e9b1f0a58" },
  { id: "tester-2", role: "Tester", lane: "Check", round: "round 2", cc: "Run How-to-verify for font size", model: "Sonnet", kind: "Work", started: "29 Nov 10:42", turns: 1, running: true, uuid: "b1c7e5f0-4a2d-4c88-9f3b-0e6d2a8c7b14" },
];

// Shown only when the card is in Done (the switcher's "Done, worktree gone").
window.DONE_SESSIONS = [
  { id: "committer", role: "Committer", lane: "Ship", cc: "Commit message: adjustable printer font size", model: "Sonnet", kind: "One-off", started: "29 Nov 11:30", turns: 1, uuid: "70e3b9c1-5d2a-4f06-8b4e-9a1c7d3f2e85" },
];

var SPEC = "docs/specs/2026-11-27-adjustable-printer-font-size.md";

window.FEEDS = {
  "reviewer-2": [
    { t: "turn", n: 1, at: "29 Nov 10:42" },
    {
      t: "prompt",
      from: "hive",
      text:
        "You're the reviewer for round 2 of Check on the card \"Adjustable printer font size\".\n\nRead the spec at `" + SPEC + "`, then review the whole branch against main: `git diff 4e1a9c2...HEAD`.\n\nRound 1 found these bugs, which the developer says are fixed:\n1. The font size field accepts 0 and saves it.\n2. Existing printers get no font size after the migration, so printing falls back to 10.\n\nCheck those first, then read the whole diff again. Report spec issues only if the spec keeper would change the spec or the code after reading them. End with the reviewer report.",
    },
    { t: "thinking", text: "Round 2. First the two round-1 bugs, then the whole diff again. Start with the stat to see what changed since round 1." },
    {
      t: "tool", name: "Bash", arg: "git diff 4e1a9c2...HEAD --stat",
      input: { command: "git diff 4e1a9c2...HEAD --stat", description: "Files changed on the branch" },
      result: " src/printers/PrinterSettings.tsx        | 48 ++++++++++++++-----\n src/printers/fontSize.ts                | 31 ++++++++++++\n src/printers/fontSize.test.ts           | 64 +++++++++++++++++++++++++\n src/db/migrations/014_printer_font.sql  | 12 +++++\n src/print/render.ts                     | 17 ++++---\n " + SPEC + " |  6 ++-\n 6 files changed, 160 insertions(+), 18 deletions(-)",
    },
    {
      t: "tool", name: "Read", arg: "src/printers/fontSize.ts",
      input: { file_path: "src/printers/fontSize.ts" },
      result: "export const MIN_FONT_SIZE = 6;\nexport const MAX_FONT_SIZE = 24;\nexport const DEFAULT_FONT_SIZE = 12;\n\n/** A printer's font size, kept inside the range and rounded to whole points (half points round up). */\nexport function clampFontSize(value: number): number {\n  if (!Number.isFinite(value)) return DEFAULT_FONT_SIZE;\n  const rounded = Math.round(value);\n  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, rounded));\n}\n\nexport function fontSizeFor(printer: { fontSize: number | null }): number {\n  return printer.fontSize ?? DEFAULT_FONT_SIZE;\n}\n…",
      lines: 31,
    },
    {
      t: "tool", name: "Read", arg: "src/db/migrations/014_printer_font.sql",
      input: { file_path: "src/db/migrations/014_printer_font.sql" },
      result: "ALTER TABLE printers ADD COLUMN font_size INTEGER;\nUPDATE printers SET font_size = 12 WHERE font_size IS NULL;",
    },
    { t: "text", text: "Both round-1 bugs are fixed: `clampFontSize` keeps the value at 6 or above, and the migration gives existing printers 12." },
    {
      t: "tool", name: "Grep", arg: "fontSize  in src/",
      input: { pattern: "fontSize", path: "src/", output_mode: "content", "-n": true },
      result: "src/printers/fontSize.ts:13:export function fontSizeFor(printer: { fontSize: number | null }): number {\nsrc/printers/fontSize.ts:14:  return printer.fontSize ?? DEFAULT_FONT_SIZE;\nsrc/printers/PrinterSettings.tsx:22:  const [fontSize, setFontSize] = useState(fontSizeFor(printer));\nsrc/printers/PrinterSettings.tsx:58:        value={fontSize}\nsrc/printers/PrinterSettings.tsx:61:        onChange={(e) => setFontSize(clampFontSize(Number(e.target.value)))}\nsrc/print/render.ts:41:  const size = fontSizeFor(printer);\nsrc/print/preview.ts:57:  ctx.font = `${fontSizeFor(printer)}pt ${family}`;\n…",
      lines: 14,
    },
    {
      t: "agent", type: "Explore", model: "Sonnet", desc: "Find every place a printer's font is read",
      prompt: "Find every place in src/ that sets the font for a printout. For each, give file:line and whether it uses the printer's own size (fontSizeFor) or something else.",
      stats: "3 tool calls · 48 s",
      steps: [
        {
          t: "tool", name: "Grep", arg: "ctx.font|fontSize|FONT_SIZE  in src/print/",
          input: { pattern: "ctx.font|fontSize|FONT_SIZE", path: "src/print/", output_mode: "content", "-n": true },
          result: "src/print/render.ts:41:  const size = fontSizeFor(printer);\nsrc/print/preview.ts:57:  ctx.font = `${fontSizeFor(printer)}pt ${family}`;\nsrc/print/labels.ts:22:  ctx.font = `${DEFAULT_FONT_SIZE}pt ${family}`;",
        },
        {
          t: "tool", name: "Read", arg: "src/print/labels.ts",
          input: { file_path: "src/print/labels.ts" },
          result: "import { DEFAULT_FONT_SIZE } from \"../printers/fontSize\";\nimport type { Printer } from \"../printers/types\";\n\nexport function drawLabel(ctx: Ctx, printer: Printer, text: string) {\n…",
          lines: 88,
        },
        { t: "text", text: "Three places set the font:\n- `render.ts:41` uses `fontSizeFor(printer)` ✓\n- `preview.ts:57` uses `fontSizeFor(printer)` ✓\n- `labels.ts:22` uses `DEFAULT_FONT_SIZE` ✗: labels ignore the printer's size." },
      ],
      result: "Three places set the font:\n- render.ts:41 uses fontSizeFor(printer) ✓\n- preview.ts:57 uses fontSizeFor(printer) ✓\n- labels.ts:22 uses DEFAULT_FONT_SIZE ✗: labels ignore the printer's size.",
    },
    { t: "thinking", text: "labels.ts ignores the printer's size. The spec's Outcome says \"every printout from that printer uses its size\", and labels are printouts. That's a bug, not a spec gap." },
  ],

  "spec-writer": [
    { t: "turn", n: 1, at: "27 Nov 11:20" },
    {
      t: "prompt", from: "hive",
      text: "Write the spec for the card \"Adjustable printer font size\" in one go, at `" + SPEC + "`.\n\nThe brief:\nProblem: The printer font is too small for some users…\n\nThe Refine chat, the mockup at `docs/mockups/adjustable-printer-font-size-3c81f0/` and your comments on it follow.",
    },
    { t: "thinking", text: "Per printer, not global: the Refine chat settled that. Read the mockup and the printers table before writing." },
    { t: "tool", name: "Read", arg: "docs/mockups/adjustable-printer-font-size-3c81f0/index.html", input: { file_path: "docs/mockups/adjustable-printer-font-size-3c81f0/index.html" }, result: "<!doctype html>\n<html lang=\"en\">\n  <head>\n…", lines: 112 },
    { t: "tool", name: "Grep", arg: "CREATE TABLE printers  in src/db/", input: { pattern: "CREATE TABLE printers", path: "src/db/" }, result: "src/db/migrations/003_printers.sql" },
    {
      t: "tool", name: "Write", arg: SPEC,
      input: { file_path: SPEC, content: "# Adjustable printer font size\n\n## Outcome\n…" },
      result: "File created successfully at: " + SPEC,
    },
    {
      t: "ask",
      question: "What font size should existing printers get?",
      options: ["12 pt (Recommended)", "10 pt, as today", "Ask on first print"],
      picked: "12 pt (Recommended)",
    },
    { t: "text", text: "The spec is written. Existing printers get 12 pt. Press Review when you think it's ready." },
    { t: "end", text: "Turn 1 ended after 6 min 40 s" },
    { t: "turn", n: 2, at: "27 Nov 11:49" },
    { t: "prompt", from: "you", text: "Make the max 24, not 32." },
    {
      t: "tool", name: "Edit", arg: SPEC,
      input: { file_path: SPEC, old_string: "between 6 and 32 points", new_string: "between 6 and 24 points" },
      diff: ["- The size is a whole number between 6 and 32 points.", "+ The size is a whole number between 6 and 24 points."],
      result: "The file " + SPEC + " has been updated.",
    },
    { t: "text", text: "Done: the range is now 6 to 24 points." },
    { t: "end", text: "Turn 2 ended after 22 s" },
    { t: "turn", n: 3, at: "27 Nov 12:04", tag: "Review 1 findings" },
    { t: "prompt", from: "hive", text: "The blind review of the spec found 2 things.\n\nFix: \"How to verify\" bullet 3 names a menu that doesn't exist (Settings › Print).\nDecision: Does the size apply to labels too, or only to receipts? Options: Labels too / Receipts only." },
    { t: "tool", name: "Edit", arg: SPEC, input: { file_path: SPEC }, diff: ["- 3. Open Settings › Print and set 18.", "+ 3. Open Printers, pick a printer, and set its font size to 18."], result: "The file " + SPEC + " has been updated." },
    { t: "ask", question: "Does the size apply to labels too, or only to receipts?", options: ["Labels too (Recommended)", "Receipts only"], picked: "Labels too (Recommended)" },
    { t: "text", text: "Fixed the How-to-verify step, and the Outcome now says every printout, labels included." },
    { t: "end", text: "Turn 3 ended after 2 min 2 s" },
    { t: "turn", n: 4, at: "27 Nov 12:33", tag: "Review 2 findings" },
    { t: "prompt", from: "hive", text: "The blind review of the spec found nothing to change." },
    { t: "text", text: "Nothing to apply. The spec is ready to sign off." },
    { t: "end", text: "Turn 4 ended after 6 s" },
    { t: "turn", n: 5, at: "27 Nov 13:15", tag: "Spec keeper · blocked build" },
    {
      t: "prompt", from: "hive",
      text: "You are now the spec keeper for this card. (Instructions from roles/spec-keeper.md…)\n\nThe developer is blocked in Build:\n\"The printers table has no per-printer settings column, and the spec says to store the size in printer_settings. Add a column to printers instead?\"\n\nRead the branch with `git diff 4e1a9c2...HEAD`. Judge the issue and end with the keeper report.",
    },
    { t: "thinking", text: "The spec named a table that doesn't exist. A column on printers is what the code supports, and nothing the person signed off changes. Minor, spec-wrong." },
    {
      t: "tool", name: "Edit", arg: SPEC,
      input: { file_path: SPEC, old_string: "in printer_settings", new_string: "in a new font_size column on printers" },
      diff: ["- The size is stored in printer_settings.", "+ The size is stored in a new font_size column on printers."],
      result: "The file " + SPEC + " has been updated.",
    },
    {
      t: "tool", name: "StructuredOutput", arg: "keeper report · 1 judgment",
      input: { status: "done", judgments: [{ issueId: "i-14", verdict: "spec-wrong", level: "minor", reason: "printer_settings doesn't exist; a column on printers fits the code.", recommendation: null, repeats: null }] },
      result: "Structured output provided successfully",
    },
    { t: "end", text: "Turn 5 ended after 1 min 5 s · report: done" },
  ],

  developer: [
    { t: "turn", n: 1, at: "27 Nov 12:52" },
    { t: "prompt", from: "hive", text: "Build the card \"Adjustable printer font size\" to its plan. The spec is at `" + SPEC + "`. The plan:\n1. Migration: font_size on printers…\n2. clampFontSize and fontSizeFor…\n3. The field in PrinterSettings…\n4. Use fontSizeFor when rendering…" },
    { t: "tool", name: "TaskCreate", arg: "Migration: font_size on printers", input: { subject: "Migration: font_size on printers", description: "Add the column and backfill 12" }, result: "Task #1 created" },
    { t: "tool", name: "TaskCreate", arg: "clampFontSize and fontSizeFor", input: { subject: "clampFontSize and fontSizeFor" }, result: "Task #2 created" },
    { t: "tool", name: "Write", arg: "src/db/migrations/014_printer_font.sql", input: { file_path: "src/db/migrations/014_printer_font.sql", content: "ALTER TABLE printers ADD COLUMN font_size INTEGER;" }, result: "File created successfully" },
    {
      t: "agent", type: "general-purpose", model: "Sonnet", desc: "Write the fontSize tests",
      prompt: "Write src/printers/fontSize.test.ts covering clampFontSize (range, rounding, NaN) and fontSizeFor (null falls back to 12). Run them and report.",
      stats: "4 tool calls · 1 min 52 s",
      steps: [
        { t: "tool", name: "Read", arg: "src/printers/fontSize.ts", input: { file_path: "src/printers/fontSize.ts" }, result: "export const MIN_FONT_SIZE = 6;\n…", lines: 28 },
        { t: "tool", name: "Write", arg: "src/printers/fontSize.test.ts", input: { file_path: "src/printers/fontSize.test.ts", content: "import { describe, it, expect } from \"vitest\";\n…" }, result: "File created successfully" },
        { t: "tool", name: "Bash", arg: "npx vitest run src/printers/fontSize.test.ts", input: { command: "npx vitest run src/printers/fontSize.test.ts" }, result: " ✓ src/printers/fontSize.test.ts (11 tests) 14ms\n\n Test Files  1 passed (1)\n      Tests  11 passed (11)" },
        { t: "text", text: "11 tests, all passing." },
      ],
      result: "Wrote src/printers/fontSize.test.ts: 11 tests, all passing.",
    },
    { t: "tool", name: "Bash", arg: "npm run typecheck", input: { command: "npm run typecheck" }, error: true, result: "src/printers/PrinterSettings.tsx(61,40): error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'." },
    {
      t: "tool", name: "Edit", arg: "src/printers/PrinterSettings.tsx",
      input: { file_path: "src/printers/PrinterSettings.tsx", old_string: "clampFontSize(e.target.value)", new_string: "clampFontSize(Number(e.target.value))" },
      diff: ["-        onChange={(e) => setFontSize(clampFontSize(e.target.value))}", "+        onChange={(e) => setFontSize(clampFontSize(Number(e.target.value)))}"],
      result: "The file src/printers/PrinterSettings.tsx has been updated.",
    },
    { t: "tool", name: "TaskUpdate", arg: "#2 → completed", input: { taskId: "2", status: "completed" }, result: "Updated task #2" },
    { t: "tool", name: "StructuredOutput", arg: "developer report · done", input: { status: "done", built: "Per-printer font size: column, clamp, field, render.", departures: [], issues: [], decisions: [] }, result: "Structured output provided successfully" },
    { t: "end", text: "Turn 1 ended after 38 min · report: done" },
    { t: "turn", n: 2, at: "27 Nov 14:31" },
    { t: "prompt", from: "hive", text: "Check round 1 found bugs:\n1. The font size field accepts 0 and saves it.\n2. Existing printers get no font size after the migration.\nFix them, then end with your report." },
    { t: "tool", name: "Edit", arg: "src/db/migrations/014_printer_font.sql", input: { file_path: "src/db/migrations/014_printer_font.sql" }, diff: ["+ UPDATE printers SET font_size = 12 WHERE font_size IS NULL;"], result: "The file has been updated." },
    { t: "tool", name: "StructuredOutput", arg: "developer report · done", input: { status: "done", built: "Fixed both round-1 bugs." }, result: "Structured output provided successfully" },
    { t: "end", text: "Turn 2 ended after 6 min · report: done" },
  ],
};

// The other sessions get a short feed in the same shape.
window.genericFeed = function (s) {
  var tools = {
    "Product owner": { name: "mcp__hive__write_brief", arg: "Adjustable printer font size", input: { title: "Adjustable printer font size", problem: "The printer font is too small for some users…" } },
    Designer: { name: "mcp__hive__set_mockup", arg: "docs/mockups/adjustable-printer-font-size-3c81f0/index.html", input: { page: "docs/mockups/adjustable-printer-font-size-3c81f0/index.html" } },
    "Spec reviewer": { name: "StructuredOutput", arg: "review report · 2 findings", input: { status: "done", findings: [{ kind: "decision", where: "Outcome", what: "What do existing printers get?" }] } },
    Planner: { name: "StructuredOutput", arg: "plan · 4 steps, 2 chunks", input: { status: "done", steps: ["Migration", "clampFontSize", "Field", "Render"] } },
    Reviewer: { name: "StructuredOutput", arg: "reviewer report · 2 bugs", input: { status: "done", bugs: [{ where: "PrinterSettings.tsx:61", what: "accepts 0" }] } },
    Tester: { name: "Bash", arg: "PORT=5213 npm run dev", input: { command: "PORT=5213 npm run dev", run_in_background: true } },
    Committer: { name: "StructuredOutput", arg: "commit message", input: { status: "done", message: "Let each printer set its own font size" } },
  };
  var tool = tools[s.role] || tools.Planner;
  return [
    { t: "turn", n: 1, at: s.started },
    { t: "prompt", from: "hive", text: "You're the " + s.role.toLowerCase() + " for the card \"Adjustable printer font size\" in " + s.lane + ".\n\n(The role's first message: the card, its brief and what the lane needs…)" },
    { t: "thinking", text: "Read the card's spec and the code it touches first." },
    { t: "tool", name: "Read", arg: SPEC, input: { file_path: SPEC }, result: "# Adjustable printer font size\n\n## Outcome\n…", lines: 184 },
    { t: "tool", name: tool.name, arg: tool.arg, input: tool.input, result: tool.name === "StructuredOutput" ? "Structured output provided successfully" : "OK" },
    { t: "text", text: "Done." },
    { t: "end", text: "Turn 1 ended after 3 min 10 s" },
  ];
};

// What arrives while the reviewer's turn runs: appended one by one on the page.
window.LIVE = [
  { wait: 900, e: { t: "stream", text: "One bug: label printing still uses the default size. `labels.ts:22` sets the font from `DEFAULT_FONT_SIZE`, so a printer set to 18 pt prints its labels at 12. Running the tests before I write the report." } },
  { wait: 4200, e: { t: "tool", name: "Bash", arg: "npx vitest run src/printers src/print", input: { command: "npx vitest run src/printers src/print" }, running: true } },
  { wait: 4500, done: { result: " ✓ src/printers/fontSize.test.ts (11 tests) 15ms\n ✓ src/print/render.test.ts (6 tests) 31ms\n\n Test Files  2 passed (2)\n      Tests  17 passed (17)" } },
  { wait: 1500, e: { t: "tool", name: "StructuredOutput", arg: "reviewer report · 1 bug", input: { status: "done", summary: "Round-1 bugs fixed. One new bug: labels ignore the printer's size.", bugs: [{ where: "src/print/labels.ts:22", what: "Uses DEFAULT_FONT_SIZE, not fontSizeFor(printer)" }], specIssues: [] }, result: "Structured output provided successfully" } },
  { wait: 800, e: { t: "end", text: "Turn 1 ended after 3 min 48 s · report: done" }, finish: true },
];
