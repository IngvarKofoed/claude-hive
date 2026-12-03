import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CheckRound, CheckRun, TesterRound } from "@hive/shared";
import { CheckView, type RunState } from "./CheckView";

describe("CheckView", () => {
  it("shows the round, the summary as Markdown and each bug", () => {
    render(
      <CheckView
        check={{
          round: 2,
          summary: "Reviewed **everything** in `src/a.ts`",
          bugs: [{ where: "src/a.ts:12", problem: "Crashes on an empty list" }], smallBugs: [],
          tester: null,
        }}
      />,
    );
    expect(screen.getByText("Round 2")).toBeInTheDocument();
    expect(screen.getByText("everything").tagName).toBe("STRONG");
    expect(screen.getByText("src/a.ts").tagName).toBe("CODE");
    expect(screen.getByText("src/a.ts:12")).toBeInTheDocument();
    expect(screen.getByText("Crashes on an empty list")).toBeInTheDocument();
    expect(screen.queryByText("No bugs.")).toBeNull();
  });

  it("says No bugs. when there are none", () => {
    render(<CheckView check={{ round: 1, summary: "Clean.", bugs: [], smallBugs: [], tester: null }} />);
    expect(screen.getByText("No bugs.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Small bugs" })).toBeNull();
  });

  // docs/changelog/2026-12-03-small-bugs-in-check.md
  it("lists small bugs under their own heading, apart from the bugs", () => {
    render(
      <CheckView
        check={{
          round: 1, summary: "Clean.", bugs: [],
          smallBugs: [{ where: "docs/ARCHITECTURE.md:12", problem: "Names the old column" }], tester: null,
        }}
      />,
    );
    expect(screen.getByText("No bugs.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Small bugs" })).toBeInTheDocument();
    expect(screen.getByText(/They don't fail the round/)).toBeInTheDocument();
    expect(screen.getByText("docs/ARCHITECTURE.md:12")).toBeInTheDocument();
    expect(screen.getByText("Names the old column")).toBeInTheDocument();
  });

  it("shows a round under way's small bugs", () => {
    render(
      <CheckView
        check={null}
        run={{
          round: 1, bullets: null, url: null,
          reviewer: { summary: "Read it.", bugs: [], smallBugs: [{ where: "a.test.ts:4", problem: "Flaky" }], issues: [] },
        }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Small bugs" })).toBeInTheDocument();
    expect(screen.getByText("Flaky")).toBeInTheDocument();
  });

  it("shows no Reviewer or Tester heading for a round from before the tester", () => {
    render(<CheckView check={{ round: 1, summary: "Clean.", bugs: [], smallBugs: [], tester: null }} />);
    expect(screen.queryByRole("heading", { name: "Tester" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Reviewer" })).toBeNull();
  });
});

const tester = (over: Partial<TesterRound> = {}): TesterRound => ({
  outcome: "checked", reason: "", summary: "", bullets: [], mockup: null, app: [], shared: [], issues: [], ...over,
});
const round = (t: TesterRound): CheckRound => ({ round: 1, summary: "Read it.", bugs: [], smallBugs: [], tester: t });

describe("CheckView with a tester", () => {
  it("shows the Reviewer and Tester parts, with counts and each bullet's result and evidence", () => {
    render(
      <CheckView
        check={round(
          tester({
            bullets: [
              { n: 1, text: "Open **settings**", result: "pass", evidence: "Opened it" },
              { n: 2, text: "Print", result: "pass", evidence: "Printed" },
              { n: 3, text: "Reload", result: "fail", evidence: "Value lost" },
              { n: 4, text: "Export", result: "cant-verify", evidence: "No printer" },
            ],
          }),
        )}
      />,
    );
    expect(screen.getByRole("heading", { name: "Reviewer" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tester" })).toBeInTheDocument();
    expect(screen.getByText("2 passed · 1 failed · 1 can't verify")).toBeInTheDocument();
    expect(screen.getAllByText("Pass")).toHaveLength(2);
    expect(screen.getByText("Fail")).toBeInTheDocument();
    expect(screen.getByText("Can't verify")).toBeInTheDocument();
    expect(screen.getByText("settings").tagName).toBe("STRONG");
    expect(screen.getByText("Value lost")).toBeInTheDocument();
  });

  it("leaves the counts' empty parts out", () => {
    render(<CheckView check={round(tester({ bullets: [{ n: 1, text: "A", result: "pass", evidence: "ok" }] }))} />);
    expect(screen.getByText("1 passed")).toBeInTheDocument();
  });

  it("hides the bullets with bulletsInGuide and keeps the counts", () => {
    render(
      <CheckView
        bulletsInGuide
        check={round(tester({ bullets: [{ n: 1, text: "Open it", result: "pass", evidence: "ok" }] }))}
      />,
    );
    expect(screen.getByText("1 passed")).toBeInTheDocument();
    expect(screen.getByText("Each bullet's result is in the test guide above.")).toBeInTheDocument();
    expect(screen.queryByText("Open it")).toBeNull();
  });

  it("says the app didn't start, with each process's reason and output", () => {
    render(
      <CheckView
        check={round(
          tester({
            outcome: "app-failed",
            reason: "Nothing listened on 5300.",
            app: [{ what: "the app", reason: "Exited with 1", output: ["boom", "at line 3"] }],
          }),
        )}
      />,
    );
    expect(screen.getByText("The app didn't start")).toBeInTheDocument();
    expect(screen.getByText("Nothing listened on 5300.")).toBeInTheDocument();
    expect(screen.getByText("the app")).toBeInTheDocument();
    expect(screen.getByText("Exited with 1")).toBeInTheDocument();
    expect(screen.getByText(/boom\s+at line 3/)).toBeInTheDocument();
  });

  it("says Didn't run with the reason, and Didn't finish for didnt-finish", () => {
    const { unmount } = render(<CheckView check={round(tester({ outcome: "no-page", reason: "No page to open." }))} />);
    expect(screen.getByText("Didn't run")).toBeInTheDocument();
    expect(screen.getByText("No page to open.")).toBeInTheDocument();
    unmount();
    render(<CheckView check={round(tester({ outcome: "didnt-finish", reason: "Moved on." }))} />);
    expect(screen.getByText("Didn't finish")).toBeInTheDocument();
  });

  it("shows the kept mockup line, the shared changes and the issues", () => {
    render(
      <CheckView
        issues={[{ where: "How to verify 2", problem: "Can't be done as written", guess: "Skipped it" }]}
        check={round(
          tester({
            bullets: [{ n: 1, text: "A", result: "pass", evidence: "ok" }],
            mockup: "The label differs from the mockup.",
            shared: [{ what: "dev database", undone: true }, { what: "uploads", undone: false }],
          }),
        )}
      />,
    );
    expect(screen.getByText("The kept mockup:")).toBeInTheDocument();
    expect(screen.getByText(/The label differs from the mockup/)).toBeInTheDocument();
    expect(screen.getByText("dev database · undone")).toBeInTheDocument();
    expect(screen.getByText("uploads · still changed")).toBeInTheDocument();
    expect(screen.getByText("Can't be done as written")).toBeInTheDocument();
  });

  it("shows the tester's spec issues in the Tester part, after the kept mockup line, apart from the reviewer's", () => {
    render(
      <CheckView
        issues={[{ where: "Design", problem: "The reviewer's issue", guess: "prefs.json" }]}
        check={round(
          tester({
            bullets: [{ n: 1, text: "A", result: "cant-verify", evidence: "Can't be done." }],
            mockup: "The label differs from the mockup.",
            issues: [{ where: "How to verify 1", problem: "The tester's issue", guess: "Skipped it" }],
          }),
        )}
      />,
    );
    const order = (text: string) => screen.getByText(text, { exact: false });
    const testerHeading = screen.getByRole("heading", { name: "Tester" });
    const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    // The reviewer's issue sits before the Tester heading; the tester's after it, after the kept mockup line.
    expect(follows(order("The reviewer's issue"), testerHeading)).toBe(true);
    expect(follows(testerHeading, order("The tester's issue"))).toBe(true);
    expect(follows(order("The label differs from the mockup."), order("The tester's issue"))).toBe(true);
    expect(screen.getAllByRole("heading", { name: "Spec issues reported" })).toHaveLength(2);
  });

  it("shows a process that didn't come up in a checked round, with its reason and output", () => {
    render(
      <CheckView
        check={round(
          tester({
            bullets: [{ n: 1, text: "A", result: "pass", evidence: "ok" }],
            app: [{ what: "the worker", reason: "Stopped (exit 1).", output: ["Error: listen EADDRINUSE", "at Server.listen"] }],
          }),
        )}
      />,
    );
    expect(screen.getByText("1 passed")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Didn't come up" })).toBeInTheDocument();
    expect(screen.getByText("the worker")).toBeInTheDocument();
    expect(screen.getByText("Stopped (exit 1).")).toBeInTheDocument();
    expect(screen.getByText(/Error: listen EADDRINUSE\s+at Server.listen/)).toBeInTheDocument();
  });

  it("keeps a checked round's process that didn't come up when the bullets are in the test guide", () => {
    render(
      <CheckView
        bulletsInGuide
        check={round(tester({ app: [{ what: "the worker", reason: "Stopped (exit 1).", output: [] }] }))}
      />,
    );
    expect(screen.getByText("the worker")).toBeInTheDocument();
  });
});

describe("CheckView for a round under way", () => {
  const run = (over: Partial<CheckRun> = {}): CheckRun => ({
    round: 2,
    reviewer: { summary: "Reviewed it.", bugs: [], smallBugs: [], issues: [] },
    bullets: ["Open the **settings**", "Print"],
    url: "http://localhost:5300",
    ...over,
  });

  it("shows the reviewer's part and the tester Checking, with the address and the bullets", () => {
    render(<CheckView check={null} run={run()} />);
    expect(screen.getByText("Round 2")).toBeInTheDocument();
    expect(screen.getByText("Reviewed it.")).toBeInTheDocument();
    expect(screen.getByText("Checking")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "http://localhost:5300" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByText("To check")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("settings").tagName).toBe("STRONG");
  });

  it("says the tester hasn't started yet when there are no bullets", () => {
    render(<CheckView check={null} run={run({ bullets: null, url: null })} />);
    expect(screen.getByText("Checking")).toBeInTheDocument();
    expect(screen.getByText("The tester hasn't started yet.")).toBeInTheDocument();
    expect(screen.queryByText("To check")).toBeNull();
  });

  // The Tester part follows the card: Checking only while the card is ▶ working on the tester
  // (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, The page).
  const idle: RunState = { working: false, waiting: null };

  it("says Checking with the address while the card is working on the tester", () => {
    render(<CheckView check={null} run={run()} runState={{ working: true, waiting: null }} />);
    expect(screen.getByText("Checking")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "http://localhost:5300" })).toBeInTheDocument();
    expect(screen.getByText("To check")).toBeInTheDocument();
  });

  it("says when the tester waits for the limit, with the bullets but no link to an app that isn't running", () => {
    render(
      <CheckView
        check={null}
        run={run()}
        runState={{ working: true, waiting: { kind: "limit", name: "5-hour limit", resetsAt: null } }}
      />,
    );
    expect(screen.getByText("Checking")).toBeInTheDocument();
    expect(screen.getByText("Waiting for the limit")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("To check")).toBeInTheDocument();
  });

  it("says when the tester waits to try Claude's API again", () => {
    render(
      <CheckView check={null} run={run()} runState={{ working: true, waiting: { kind: "api", attempt: 1, of: 3, at: "2026-12-02T10:00:00Z" } }} />,
    );
    expect(screen.getByText("Checking")).toBeInTheDocument();
    expect(screen.getByText("Waiting to try Claude's API again")).toBeInTheDocument();
  });

  it("says Didn't finish, with the bullets still to check, when nothing runs after the tester began", () => {
    render(<CheckView check={null} run={run()} runState={idle} />);
    expect(screen.queryByText("Checking")).toBeNull();
    expect(screen.getByText("Didn't finish")).toBeInTheDocument();
    expect(screen.getByText("Check's chat says why. Retry starts a new tester for this round.")).toBeInTheDocument();
    expect(screen.getByText("Still to check")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("says the tester hasn't started yet when nothing runs and it never began", () => {
    render(<CheckView check={null} run={run({ bullets: null, url: null })} runState={idle} />);
    expect(screen.queryByText("Checking")).toBeNull();
    expect(screen.getByText("Not started")).toBeInTheDocument();
    expect(screen.getByText(/^The tester hasn't started yet\./)).toBeInTheDocument();
  });
});
