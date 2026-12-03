import { describe, expect, it } from "vitest";
import type { CheckRound, TesterRound } from "@hive/shared";
import { testGuide } from "./testGuide";

const SPEC = `# T

## Outcome

**What you get:**

- A **font size** field per printer.

**How to verify:**

- Open the settings
  and set the size to 24.
- Print a label.
- Reload the page.

## Design

secret
`;

const tester = (over: Partial<TesterRound> = {}): TesterRound => ({
  outcome: "checked",
  reason: "",
  summary: "",
  bullets: [],
  mockup: null,
  app: [],
  shared: [],
  issues: [],
  ...over,
});
const round = (t: TesterRound | null): CheckRound => ({ round: 2, summary: "S", bugs: [], smallBugs: [], tester: t });

describe("testGuide", () => {
  it("pairs bullets with results by text, whitespace collapsed", () => {
    const guide = testGuide(
      SPEC,
      round(
        tester({
          bullets: [
            { n: 1, text: "Open the settings and   set the size to 24.", result: "pass", evidence: "ok" },
            { n: 2, text: "Print a label.", result: "cant-verify", evidence: "No printer" },
            { n: 3, text: "Reload the page.", result: "fail", evidence: "Size lost" },
          ],
        }),
      ),
    );
    expect(guide.passed).toEqual(["Open the settings\nand set the size to 24."]);
    expect(guide.yours).toEqual([
      { text: "Print a label.", reason: "No printer" },
      { text: "Reload the page.", reason: "Size lost" },
    ]);
    expect(guide.round).toBe(2);
    expect(guide.why).toBeNull();
    expect(guide.whatYouGet).toBe("- A **font size** field per printer.");
  });

  it("gives a bullet reworded after the round to you, with no reason", () => {
    const guide = testGuide(
      SPEC,
      round(tester({ bullets: [{ n: 1, text: "Print a label.", result: "pass", evidence: "ok" }] })),
    );
    expect(guide.passed).toEqual(["Print a label."]);
    expect(guide.yours.map((b) => b.reason)).toEqual([null, null]);
  });

  it("gives every bullet to you with why when the round has no tester", () => {
    const guide = testGuide(SPEC, round(null));
    expect(guide.yours).toHaveLength(3);
    expect(guide.passed).toEqual([]);
    expect(guide.why).toBe("Check ran no tester in this round.");
    expect(guide.whatYouGet).not.toBeNull();
    expect(testGuide(SPEC, null).why).toBe("No Check round is kept.");
  });

  it("uses the tester's reason when it didn't check", () => {
    const guide = testGuide(SPEC, round(tester({ outcome: "no-page", reason: "No page to open." })));
    expect(guide.why).toBe("No page to open.");
    expect(guide.yours).toHaveLength(3);
    expect(guide.round).toBeNull();
  });

  it("finds no bullets in a spec without How to verify", () => {
    expect(testGuide("## Outcome\n\n- You get a button\n", null).yours).toEqual([]);
  });
});
