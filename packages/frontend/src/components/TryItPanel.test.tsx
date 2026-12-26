import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppProcess, CardDetail, CheckRound, SetupReport, TesterRound } from "@hive/shared";
import { api } from "../api/client";
import { TryItPanel } from "./TryItPanel";

const doneSetup: SetupReport = {
  status: "done",
  reason: null,
  copied: [".env"],
  leftOut: [],
  installed: "npm ci",
  start: [{ what: "the app", command: "PORT=5300 npm run dev", url: "http://localhost:5300" }],
  test: "npm test",
  shared: ["the dev database"],
  notes: "", data: null,
};

function detail(over: Partial<CardDetail> = {}): CardDetail {
  return {
    id: "c1",
    projectId: "p1",
    projectName: "m",
    projectColor: "blue",
    projectIcon: null,
    title: "T",
    ideaTitle: "i",
    ideaText: "i",
    lane: "tryit",
    state: "needs-you",
    moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, parks: [], waitsFor: null,
    branch: "hive/c1",
    worktreePath: "/r/.claude/worktrees/c1",
    brief: null,
    mockup: null,
  signedOff: false,
    spec: { path: "docs/specs/x.md", text: "# T\n\n## Outcome\n\n- You get a button\n\n## Design\n\nsecret", review: "fresh", signoffAfterReview: false, signoffAfterAnswers: false },
    specPath: "docs/specs/x.md",
    plan: null,
    build: null,
    check: null,
    checkRun: null,
    smallBugsSent: [],
    setup: null,
    seed: null,
    port: null,
    feedback: null,
    shipAfterCheck: false,
    checklist: null,
    apps: [],
    appStopped: false,
    issues: [],
    decisions: [],
    chat: [],
    pastChats: {},
    history: { plans: [], builds: [], checks: [], tryit: [] },
    pending: null,
    turnRunning: false,
    landed: null,
    landing: false,
    sendBack: null,
    amendment: null,
    fromChat: null,
    sessionCount: 0,
    waitedBy: [],
    ...over,
  };
}

afterEach(() => vi.restoreAllMocks());

describe("TryItPanel setup", () => {
  it("offers Prepare it when there is no setup, and calls the API", async () => {
    const setup = vi.spyOn(api, "setup").mockResolvedValue({ ok: true });
    render(<TryItPanel detail={detail()} />);
    expect(screen.getByText("/r/.claude/worktrees/c1")).toBeInTheDocument();
    expect(screen.getByText("This worktree has no local files from your checkout yet, and no command to start it on the card's ports.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Prepare it" }));
    expect(setup).toHaveBeenCalledWith("c1");
  });

  it("shows the failure reason with the button", () => {
    render(
      <TryItPanel
        detail={detail({ setup: { ...doneSetup, status: "failed", reason: "npm ci failed" } })}
       
      />,
    );
    expect(screen.getByText("npm ci failed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Prepare it" })).toBeInTheDocument();
  });

  it("shows Preparing… without a button while it runs", () => {
    render(<TryItPanel detail={detail({ setup: { ...doneSetup, status: "running" } })} />);
    expect(screen.getByText("Preparing…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Prepare it/ })).toBeNull();
    // Test data's own button waits for the setup.
    expect(screen.getByRole("button", { name: "Prepare test data again" })).toBeDisabled();
  });

  it("shows the commands, address, tests and shared warning when done, with Prepare it again", async () => {
    const setup = vi.spyOn(api, "setup").mockResolvedValue({ ok: true });
    render(<TryItPanel detail={detail({ setup: doneSetup })} />);
    expect(screen.getByText("PORT=5300 npm run dev")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "http://localhost:5300" })).toHaveAttribute("href", "http://localhost:5300");
    expect(screen.getByText("npm test")).toBeInTheDocument();
    expect(screen.getByText(/Shared with your checkout/)).toBeInTheDocument();
    expect(screen.getByText("the dev database")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Prepare it" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Prepare it again" }));
    expect(setup).toHaveBeenCalledWith("c1");
  });
});

const proc = (over: Partial<AppProcess> = {}): AppProcess => ({
  what: "the app",
  port: 5300,
  url: "http://localhost:5300",
  state: "running",
  reason: null,
  output: [],
  devicePort: null,
  deviceReason: null,
  ...over,
});

describe("TryItPanel the app", () => {
  it("shows Starting… with Stop, and no link", () => {
    render(<TryItPanel detail={detail({ setup: doneSetup, apps: [proc({ state: "starting" })] })} />);
    expect(screen.getByText("Starting…")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("http://localhost:5300")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
  });

  it("shows Running with an active link, Stop and Restart", () => {
    render(<TryItPanel detail={detail({ setup: doneSetup, apps: [proc()] })} />);
    expect(screen.getByText("Running")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "http://localhost:5300" })).toHaveAttribute("href", "http://localhost:5300");
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restart" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
    expect(screen.queryByText("PORT=5300 npm run dev")).toBeNull();
  });

  it("shows Stopped with the reason, the output, Start and Restart but no link", () => {
    render(
      <TryItPanel
        detail={detail({
          setup: doneSetup,
          apps: [proc({ state: "stopped", reason: "Exited with code 1", output: ["boom", "bang"] })],
        })}
       
      />,
    );
    expect(screen.getByText("Stopped")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Exited with code 1")).toBeInTheDocument();
    expect(screen.getByText("Output")).toBeInTheDocument();
    expect(screen.getByText(/boom/)).toHaveTextContent("boom bang");
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.getByRole("button", { name: "Restart" })).toBeInTheDocument();
  });

  it("offers Start when setup is done and nothing is listed, and calls the API", async () => {
    const start = vi.spyOn(api, "appStart").mockResolvedValue({ ok: true });
    render(<TryItPanel detail={detail({ setup: doneSetup })} />);
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(start).toHaveBeenCalledWith("c1");
  });

  it("Stop and Restart call the API", async () => {
    const stop = vi.spyOn(api, "appStop").mockResolvedValue({ ok: true });
    const restart = vi.spyOn(api, "appRestart").mockResolvedValue({ ok: true });
    render(<TryItPanel detail={detail({ setup: doneSetup, apps: [proc()] })} />);
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stop).toHaveBeenCalledWith("c1");
    await userEvent.click(screen.getByRole("button", { name: "Restart" }));
    expect(restart).toHaveBeenCalledWith("c1");
  });

  it("shows an API error in the error line", async () => {
    vi.spyOn(api, "appStart").mockRejectedValue(new Error("No port free"));
    render(<TryItPanel detail={detail({ setup: doneSetup })} />);
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No port free");
  });

  it("has no app buttons before the setup is done", () => {
    render(<TryItPanel detail={detail()} />);
    for (const n of ["Start", "Stop", "Restart"]) expect(screen.queryByRole("button", { name: n })).toBeNull();
  });
});

describe("TryItPanel guide", () => {
  it("renders only the Outcome section", () => {
    render(<TryItPanel detail={detail()} />);
    expect(screen.getByText("You get a button")).toBeInTheDocument();
    expect(screen.queryByText("secret")).toBeNull();
  });

  it("says so when the spec has no Outcome section", () => {
    render(<TryItPanel detail={detail({ spec: null })} />);
    expect(screen.getByText("The spec has no Outcome section.")).toBeInTheDocument();
  });
});

const SPEC = `# T

## Outcome

**What you get:**

- A font size field.

**How to verify:**

- Open the settings.
- Print a label.
- Reload the page.

## Design

secret
`;

const testerRound = (over: Partial<TesterRound> = {}): TesterRound => ({
  outcome: "checked", reason: "", summary: "", bullets: [], mockup: null, app: [], shared: [], issues: [], ...over,
});
const withSpec = (check: CheckRound | null, over: Partial<CardDetail> = {}) =>
  detail({ spec: { path: "docs/specs/x.md", text: SPEC, review: "fresh", signoffAfterReview: false, signoffAfterAnswers: false }, check, ...over });

describe("TryItPanel test guide with a tester's round", () => {
  it("lists passed bullets under the tester's count and the rest as yours, with its reason", () => {
    const check: CheckRound = {
      round: 2, summary: "S", bugs: [], smallBugs: [],
      tester: testerRound({
        bullets: [
          { n: 1, text: "Open the settings.", result: "pass", evidence: "Opened" },
          { n: 2, text: "Print a label.", result: "cant-verify", evidence: "No printer here" },
          { n: 3, text: "Reload the page.", result: "fail", evidence: "Size was lost" },
        ],
      }),
    };
    render(<TryItPanel detail={withSpec(check)} />);
    expect(screen.getByRole("heading", { name: "What you get" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Yours to try" })).toBeInTheDocument();
    expect(screen.getByText("No printer here")).toBeInTheDocument();
    expect(screen.getByText("Size was lost")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "The tester passed 1, in Check round 2" })).toBeInTheDocument();
    expect(screen.queryByText("Opened")).toBeNull();
  });

  it("says why when the round has no tester, and lists every bullet as yours", () => {
    render(<TryItPanel detail={withSpec({ round: 1, summary: "S", bugs: [], smallBugs: [], tester: null })} />);
    expect(screen.getByText("Check ran no tester in this round.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Yours to try" })).toBeInTheDocument();
    expect(screen.getByText("Print a label.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /The tester passed/ })).toBeNull();
  });
});

describe("TryItPanel shared note", () => {
  it("lists what the tester changed, undone or still changed", () => {
    const check: CheckRound = {
      round: 1, summary: "S", bugs: [], smallBugs: [],
      tester: testerRound({ shared: [{ what: "the dev database", undone: true }, { what: "a upload folder", undone: false }] }),
    };
    render(<TryItPanel detail={detail({ check })} />);
    expect(screen.getByRole("note")).toHaveTextContent("Shared with your checkout");
    expect(screen.getByText("the dev database · undone")).toBeInTheDocument();
    expect(screen.getByText("a upload folder · still changed")).toBeInTheDocument();
  });
});

describe("TryItPanel holds only the app and the test guide", () => {
  it("has no Send back, Accept, feedback box or earlier feedback", () => {
    const history = { plans: [], builds: [], checks: [], tryit: [{ kind: "feedback" as const, text: "first" }] };
    render(<TryItPanel detail={detail({ history, setup: doneSetup })} />);
    for (const name of ["Send back", "Accept", "Retry", "Back to Build", "Back to Spec", "Edit"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("Your earlier feedback")).toBeNull();
    expect(screen.getByRole("heading", { name: "The app" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Test guide" })).toBeInTheDocument();
  });
});

describe("TryItPanel test data", () => {
  const seed = (over: Partial<NonNullable<CardDetail["seed"]>> = {}): NonNullable<CardDetail["seed"]> => ({
    state: "running", reason: null, summary: null, made: [], where: null, rules: ["Use 3 printers"],
    startedAt: "2026-12-03T10:00:00", endedAt: null, laterVisit: false, lane: "tryit", changed: [], ...over,
  });

  it("shows Test data as None prepared, with Prepare test data again, for a card with no seed", () => {
    render(<TryItPanel detail={detail({ setup: doneSetup })} />);
    expect(screen.getByRole("heading", { name: "Test data" })).toBeInTheDocument();
    expect(screen.getByText("None prepared: the seeder hasn't run for this card.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Prepare test data again" })).toBeEnabled();
  });

  it("says the app starts once the seeder is done, in place of its buttons, and shows Preparing with the rules", () => {
    render(<TryItPanel detail={detail({ setup: doneSetup, seed: seed() })} />);
    expect(screen.getByText("Starts once the seeder is done.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restart" })).toBeNull();
    expect(screen.getByText("▶ Preparing")).toBeInTheDocument();
    expect(screen.getByText("Use 3 printers")).toBeInTheDocument();
    const guide = screen.getByRole("heading", { name: "Test guide" });
    const data = screen.getByRole("heading", { name: "Test data" });
    const app = screen.getByRole("heading", { name: "The app" });
    expect(app.compareDocumentPosition(data) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(data.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows Ready with the made list and the where line, and the app's buttons are back", () => {
    render(
      <TryItPanel detail={detail({ setup: doneSetup, seed: seed({ state: "ready", made: ["3 printers"], where: ".hive-data" }) })} />,
    );
    expect(screen.getByText("✓ Ready")).toBeInTheDocument();
    expect(screen.getByText("3 printers")).toBeInTheDocument();
    expect(screen.getByText(".hive-data")).toBeInTheDocument();
    expect(screen.queryByText("Starts once the seeder is done.")).toBeNull();
    expect(screen.getByRole("button", { name: "Restart" })).toBeInTheDocument();
  });
});
