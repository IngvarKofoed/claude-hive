// What Ship shows of a failed test run (docs/changelog/2026-12-08-ship-shows-the-failing-test.md).
import { describe, expect, it } from "vitest";
import { cutShort, EXCERPT_LINES, failureExcerpt } from "./failureExcerpt";

const passing = (name: string, files: number) => [
  `> @hive/${name}@0.1.0 test`,
  "> vitest run",
  "",
  ` RUN  v5.1.2 /work/packages/${name}`,
  "",
  ...Array.from({ length: files }, (_, i) => ` ✓ src/file${i}.test.ts (3 tests) 4ms`),
  "",
  ` Test Files  ${files} passed (${files})`,
  `      Tests  ${files * 3} passed (${files * 3})`,
  "   Duration  522ms",
  "",
];

// An npm workspaces run: the backend passes, the frontend fails, npm says so, and the shared package passes last.
const failing = [
  "> @hive/frontend@0.1.0 test",
  "> vitest run",
  "",
  " ❯ src/pages/ProjectChat.test.tsx (57 tests | 1 failed) 2425ms",
  "   ❯ ProjectChat page (30)",
  "     × adds the idea on Enter in the draft form's Idea 55ms",
  "",
  "⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯",
  "",
  " FAIL  src/pages/ProjectChat.test.tsx > ProjectChat page > adds the idea on Enter in the draft form's Idea",
  'AssertionError: expected "newCard" to be called with arguments: [ { projectId: \'p1\', …(3) } ]',
  ...Array.from({ length: 12 }, (_, i) => `  diff line ${i}`),
  " ❯ src/pages/ProjectChat.test.tsx:236:17",
  "",
  " Test Files  1 failed | 124 passed (125)",
  "      Tests  1 failed | 2125 passed (2126)",
  "",
  "npm error Lifecycle script `test` failed with error:",
  "npm error code 1",
  "npm error workspace @hive/frontend@0.1.0",
];
const workspaces = [...passing("backend", 3), ...failing, ...passing("shared", 11)];

describe("failureExcerpt", () => {
  it("shows a short run whole", () => {
    expect(failureExcerpt(["one", "FAIL two", "three"])).toEqual(["one", "FAIL two", "three"]);
  });

  it("shows the failure of a package that ran before a passing one, and the run's last lines", () => {
    const shown = failureExcerpt(workspaces);
    expect(shown.length).toBeLessThanOrEqual(EXCERPT_LINES);
    expect(shown[0]).toMatch(/^… \d+ lines left out …$/);
    expect(shown).toContain(" ❯ src/pages/ProjectChat.test.tsx (57 tests | 1 failed) 2425ms");
    expect(shown).toContain(" FAIL  src/pages/ProjectChat.test.tsx > ProjectChat page > adds the idea on Enter in the draft form's Idea");
    expect(shown.some((line) => line.startsWith("AssertionError:"))).toBe(true);
    expect(shown.at(-6)).toMatch(/^… \d+ lines left out …$/);
    expect(shown.slice(-5)).toEqual(workspaces.slice(-5));
    // The old tail: only the shared package's passing run.
    expect(workspaces.slice(-30).some((line) => line.includes("FAIL"))).toBe(false);
  });

  it("shows the last lines when no line says what failed", () => {
    const lines = Array.from({ length: 100 }, (_, i) => `line ${i}`);
    const shown = failureExcerpt(lines);
    expect(shown).toEqual(["… 61 lines left out …", ...lines.slice(-39)]);
  });

  it("doesn't take a passing count for a failure", () => {
    const lines = [
      "Passed!  - Failed:     0, Passed:    12, Skipped:     0, Total:    12",
      ...passing("shared", 40),
      "something went wrong",
    ];
    expect(failureExcerpt(lines)).toEqual([`… ${lines.length - 39} lines left out …`, ...lines.slice(-39)]);
  });

  it("shows the last lines when they hold the failure", () => {
    const lines = [...passing("backend", 60), " FAIL  src/a.test.ts > breaks", "Error: boom", "", " Tests  1 failed | 3 passed (4)"];
    expect(failureExcerpt(lines)).toEqual([`… ${lines.length - 39} lines left out …`, ...lines.slice(-39)]);
  });

  it("prefers a line that says it failed to an earlier ERROR or ×", () => {
    const backend = [...passing("backend", 3), "ERROR could not reach db (expected in this test)", " ✓ renders a 2×2 grid"];
    const lines = [...backend, ...failing, ...passing("shared", 11)];
    const shown = failureExcerpt(lines);
    expect(shown).not.toContain("ERROR could not reach db (expected in this test)");
    expect(shown).toContain(" ❯ src/pages/ProjectChat.test.tsx (57 tests | 1 failed) 2425ms");
  });

  it("falls back on an ERROR line when none says it failed", () => {
    const filler = Array.from({ length: 60 }, (_, i) => `line ${i}`);
    expect(failureExcerpt([...filler, "ERROR the server didn't start", ...filler])).toContain("ERROR the server didn't start");
  });

  it("reads dotnet's and a compiler's failures", () => {
    const filler = Array.from({ length: 60 }, (_, i) => `  Passed Flux.Tests.Case${i} [1 ms]`);
    const dotnet = [...filler, "  Failed Flux.Tests.Sink.MovesTheRoute [12 ms]", ...filler];
    expect(failureExcerpt(dotnet)).toContain("  Failed Flux.Tests.Sink.MovesTheRoute [12 ms]");
    const tsc = [...filler, "src/a.ts(3,5): error TS2345: Argument of type 'string' is not assignable.", ...filler];
    expect(failureExcerpt(tsc)).toContain("src/a.ts(3,5): error TS2345: Argument of type 'string' is not assignable.");
  });
});

describe("a run that was cut short", () => {
  const filler = Array.from({ length: 60 }, (_, i) => `line ${i}`);

  it("shows its last lines, not an ERROR line, but still a test that failed", () => {
    const shown = failureExcerpt(["ERROR: expected", ...filler], { cutShort: true });
    expect(shown).not.toContain("ERROR: expected");
    expect(shown.at(-1)).toBe("line 59");
    expect(failureExcerpt(["FAIL a.test.ts", ...filler], { cutShort: true })).toContain("FAIL a.test.ts");
  });

  it("names a time limit, a kill, or neither", () => {
    const run = (code: number | null, signal: string | null = null) => ({ reason: `It exited with ${code}.`, code, signal });
    expect(cutShort("timeout 300 npm test", run(124))).toMatch(/time limit in the test command itself/);
    expect(cutShort("npm test", run(124))).toBeNull();
    expect(cutShort("npm test", run(137))).toMatch(/killed, probably for running out of memory/);
    expect(cutShort("npm test", run(null, "SIGKILL"))).toMatch(/killed/);
    expect(cutShort("npm test", run(1))).toBeNull();
    expect(cutShort("npm test", { reason: "It ran longer than 20 minutes.", timedOut: true })).toBe("It ran longer than 20 minutes.");
  });
});
