import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardDetail, ReviewState } from "@hive/shared";
import { api } from "../api/client";
import type { MockupInfo } from "@hive/shared";
import { planWaitLine } from "./cardFixtures";
import { LaneActionDoneProvider, laneActionsFor } from "./laneActions";
import { LaneBar, REVIEW_TEXT, ReviewStateLine, TurnStatusLine } from "./LaneBar";

function detail(review: ReviewState, over: Partial<CardDetail> = {}, text: string | null = "# Spec"): CardDetail {
  return {
    id: "c1",
    projectId: "p1",
    projectName: "m",
    projectColor: "blue",
    projectIcon: null,
    title: "T",
    ideaTitle: "i",
    ideaText: "i",
    lane: "spec",
    state: "needs-you",
    moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, parks: [], waitsFor: null,
    branch: null,
    worktreePath: null,
    brief: null,
    mockup: null,
  signedOff: false,
    spec: { path: "docs/specs/x.md", text, review, signoffAfterReview: false, signoffAfterAnswers: false },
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

/** The bar as the Spec view draws it: its review state line and every action on offer. */
function SpecBar({ d, onMoved = () => {} }: { d: CardDetail; onMoved?: () => void }) {
  return <LaneBar cardId={d.id} actions={laneActionsFor(d)} onMoved={onMoved} state={<ReviewStateLine detail={d} />} />;
}
function PlainBar({ d, onMoved = () => {} }: { d: CardDetail; onMoved?: () => void }) {
  return <LaneBar cardId={d.id} actions={laneActionsFor(d)} onMoved={onMoved} />;
}
const bar = () => within(screen.getByRole("group", { name: "Lane actions" }));

const cases: Array<[ReviewState, string, boolean, boolean]> = [
  // state, text, Review enabled, Sign off enabled
  ["none", "No review yet", true, false],
  ["running", "Review running…", false, false],
  ["applying", "Applying the review…", false, false],
  ["unfinished", "Review not finished: retry", false, false],
  ["fresh", "Reviewed: you can sign off", false, true],
  ["stale", "Changed since the review", true, false],
  ["skipped", "Review skipped by the spec writer: you can sign off", true, true],
];

describe("LaneBar, Spec's review state", () => {
  it.each(cases)("%s: says %s", (state, text, review, signoff) => {
    render(<SpecBar d={detail(state)} />);
    expect(bar().getByRole("status")).toHaveTextContent(text);
    expect(REVIEW_TEXT[state]).toBe(text);
    expect(bar().getByRole("button", { name: "Review" })).toHaveProperty("disabled", !review);
    expect(bar().getByRole("button", { name: "Sign off" })).toHaveProperty("disabled", !signoff);
  });

  it("gives Sign off's reason on its own line while it is greyed, and none when it is enabled", () => {
    const { rerender } = render(<SpecBar d={detail("stale")} />);
    // The primary, Sign off, is greyed: its reason is the bar's one line, not a tooltip alone.
    expect(bar().getByText("Review the changed spec again first")).toBeInTheDocument();
    expect(bar().getByRole("button", { name: "Sign off" })).toHaveAttribute("title", "Review the changed spec again first");
    rerender(<SpecBar d={detail("fresh")} />);
    expect(screen.queryByText(/first$/)).not.toBeInTheDocument();
  });

  it("gives a greyed Review its reason as its title", () => {
    render(<SpecBar d={detail("fresh")} />);
    expect(bar().getByRole("button", { name: "Review" })).toHaveAttribute("title", "Already reviewed");
  });

  it("greys both buttons while a turn runs, and Review while the spec isn't written", () => {
    const { rerender } = render(<SpecBar d={detail("fresh", { turnRunning: true })} />);
    expect(bar().getByRole("button", { name: "Sign off" })).toBeDisabled();
    rerender(<SpecBar d={detail("none", { turnRunning: true })} />);
    expect(bar().getByRole("button", { name: "Review" })).toBeDisabled();
    rerender(<SpecBar d={detail("none", {}, null)} />);
    expect(bar().getByRole("button", { name: "Review" })).toBeDisabled();
  });

  it("calls review and signoff, calls onMoved after sign-off and shows a refusal", async () => {
    const review = vi.spyOn(api, "review").mockResolvedValue({ ok: true });
    const signoff = vi.spyOn(api, "signoff").mockResolvedValue({} as never);
    const onMoved = vi.fn();
    const { rerender } = render(<SpecBar d={detail("none")} onMoved={onMoved} />);
    await userEvent.click(bar().getByRole("button", { name: "Review" }));
    expect(review).toHaveBeenCalledWith("c1");
    rerender(<SpecBar d={detail("fresh")} onMoved={onMoved} />);
    await userEvent.click(bar().getByRole("button", { name: "Sign off" }));
    expect(signoff).toHaveBeenCalledWith("c1");
    expect(onMoved).toHaveBeenCalled();

    signoff.mockRejectedValue(new Error("The spec changed since the review"));
    await userEvent.click(bar().getByRole("button", { name: "Sign off" }));
    expect(await bar().findByRole("alert")).toHaveTextContent("The spec changed since the review");
  });

  it.each(cases)("%s: Review & sign off sits between Review and Sign off and follows Review", (state) => {
    render(<SpecBar d={detail(state)} />);
    const buttons = bar().getAllByRole("button") as HTMLButtonElement[];
    // No Sign off & pause: the pause is a switch, not a button (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md).
    expect(buttons.map((b) => b.textContent)).toEqual(["Review", "Review & sign off", "Sign off", "Back to Refine"]);
    expect(buttons[1]!).toHaveProperty("disabled", buttons[0]!.disabled);
    expect(buttons[1]!.getAttribute("title")).toBe(buttons[0]!.getAttribute("title"));
  });

  it("calls review with a sign-off request and reports the lane action", async () => {
    const review = vi.spyOn(api, "review").mockResolvedValue({ ok: true });
    const done = vi.fn();
    render(
      <LaneActionDoneProvider value={done}>
        <SpecBar d={detail("none")} />
      </LaneActionDoneProvider>,
    );
    await userEvent.click(bar().getByRole("button", { name: "Review & sign off" }));
    expect(review).toHaveBeenCalledWith("c1", { signoff: true });
    expect(done).toHaveBeenCalledWith("review-signoff");
  });

  it.each<[ReviewState, boolean, boolean]>([
    ["running", true, true],
    ["applying", true, true],
    ["running", false, false],
    ["fresh", true, false],
    ["none", true, false],
  ])("%s with signoffAfterReview %s: status note shown %s", (state, flag, shown) => {
    const d = detail(state);
    render(<SpecBar d={{ ...d, spec: { ...d.spec!, signoffAfterReview: flag } }} />);
    const note = "signs off by itself if it asks you nothing";
    if (shown) expect(screen.getByRole("status")).toHaveTextContent(`${REVIEW_TEXT[state]} · ${note}`);
    else expect(screen.getByRole("status").textContent).not.toContain(note);
  });

  it.each<[string, ReviewState, boolean, boolean, boolean, string | null]>([
    ["applying, answered with Send & sign off", "applying", true, true, false, "signs off by itself once it's applied"],
    ["running, plain request", "running", true, false, false, "signs off by itself if it asks you nothing"],
    ["a question pending", "running", true, true, true, null],
    ["request not set", "applying", false, true, false, null],
  ])("answers note: %s", (_n, state, request, answers, pending, note) => {
    const d = detail(state);
    const spec = { ...d.spec!, signoffAfterReview: request, signoffAfterAnswers: answers };
    const withPending = pending ? { pending: { id: "q", kind: "question" as const, questions: [] } } : {};
    render(<SpecBar d={{ ...d, ...withPending, spec }} />);
    const text = screen.getByRole("status").textContent ?? "";
    if (note) expect(text).toBe(`${REVIEW_TEXT[state]} · ${note}`);
    else expect(text).toBe(REVIEW_TEXT[state]);
  });

  describe("with the pause switch on", () => {
    const amend = (over: Record<string, unknown> = {}) =>
      ({ n: 1, words: "w", points: [], summary: null, signedOff: null, reviewed: false, takenOver: false, ...over }) as CardDetail["amendment"];
    const statusOf = (d: CardDetail) => {
      const { unmount } = render(<ReviewStateLine detail={d} />);
      const text = screen.getByRole("status").textContent;
      unmount();
      return text;
    };
    it("adds the pause to both request notes", () => {
      const d = detail("running", { pauseBeforePlanner: true });
      const spec = (answers: boolean) => ({ ...d.spec!, signoffAfterReview: true, signoffAfterAnswers: answers });
      expect(statusOf({ ...d, spec: spec(false) })).toBe(
        "Review running… · signs off by itself if it asks you nothing, then pauses before the planner",
      );
      expect(statusOf({ ...d, spec: spec(true) })).toBe(
        "Review running… · signs off by itself once it's applied, then pauses before the planner",
      );
    });
    it("notes an open, untaken amendment, and only that", () => {
      const base = detail("fresh", { pauseBeforePlanner: true });
      expect(statusOf({ ...base, amendment: amend() })).toBe(
        `${REVIEW_TEXT.fresh} · pauses before the planner when the amendment signs off`,
      );
      expect(statusOf({ ...base, amendment: amend({ takenOver: true }) })).toBe(REVIEW_TEXT.fresh);
      expect(statusOf({ ...base, amendment: amend({ signedOff: "auto" }) })).toBe(REVIEW_TEXT.fresh);
      expect(statusOf({ ...base, pauseBeforePlanner: false, amendment: amend() })).toBe(REVIEW_TEXT.fresh);
    });
  });

  it("draws no state line without a spec", () => {
    expect(render(<ReviewStateLine detail={{ ...detail("none"), spec: null }} />).container).toBeEmptyDOMElement();
  });
});

const refine = (over: Partial<CardDetail> = {}): CardDetail => detail("none", { lane: "refine", spec: null, ...over });
const goodOnToMockup = () => bar().getByRole("button", { name: "Good · on to Mockup" });
const goodSkip = () => bar().getByRole("button", { name: "Good · skip to Spec" });

describe("LaneBar, Refine's Good", () => {
  it("sends skipMockup: false from 'on to Mockup', then reports the move", async () => {
    const good = vi.spyOn(api, "good").mockResolvedValue({} as never);
    const onMoved = vi.fn();
    render(<PlainBar d={refine()} onMoved={onMoved} />);
    await userEvent.click(goodOnToMockup());
    expect(good).toHaveBeenCalledWith("c1", { skipMockup: false });
    expect(onMoved).toHaveBeenCalledOnce();
  });

  it("sends skipMockup: true from 'skip to Spec'", async () => {
    const good = vi.spyOn(api, "good").mockResolvedValue({} as never);
    const onMoved = vi.fn();
    render(<PlainBar d={refine()} onMoved={onMoved} />);
    await userEvent.click(goodSkip());
    expect(good).toHaveBeenCalledWith("c1", { skipMockup: true });
    expect(onMoved).toHaveBeenCalledOnce();
  });

  it("greys both while a turn runs or a question waits, with the reason", () => {
    const { rerender } = render(<PlainBar d={refine({ turnRunning: true })} />);
    expect(goodOnToMockup()).toBeDisabled();
    expect(goodSkip()).toBeDisabled();
    expect(bar().getByText("Wait for the product owner to finish")).toBeInTheDocument();
    rerender(<PlainBar d={refine({ pending: {} as never })} />);
    expect(goodOnToMockup()).toBeDisabled();
    expect(goodSkip()).toBeDisabled();
    expect(bar().getByText("Wait for the product owner to finish")).toBeInTheDocument();
  });

  it("shows the error and doesn't report a move or the lane action", async () => {
    vi.spyOn(api, "good").mockRejectedValue(new Error("Nope"));
    const onMoved = vi.fn();
    const done = vi.fn();
    render(
      <LaneActionDoneProvider value={done}>
        <PlainBar d={refine()} onMoved={onMoved} />
      </LaneActionDoneProvider>,
    );
    await userEvent.click(goodSkip());
    expect(await bar().findByRole("alert")).toHaveTextContent("Nope");
    expect(onMoved).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
  });
});

const pages: MockupInfo = {
  folder: "docs/mockups/c1",
  current: { kind: "pages", page: "docs/mockups/c1/index.html" },
  kept: null,
  files: ["index.html"],
};
const mockupCard = (over: Partial<CardDetail> = {}): CardDetail =>
  detail("none", { lane: "mockup", spec: null, mockup: pages, ...over });
const keep = () => bar().getByRole("button", { name: "Good · keep in docs/mockups" });
const dontKeep = () => bar().getByRole("button", { name: "Good · don't keep" });

describe("LaneBar, Mockup's Good", () => {
  it("greys Keep until the designer has named a mockup, and says why", () => {
    render(<PlainBar d={mockupCard({ mockup: { ...pages, current: null, files: [] } })} />);
    expect(keep()).toBeDisabled();
    expect(dontKeep()).toBeEnabled();
    expect(bar().getByText("Keep needs a mockup: the designer hasn't named one yet.")).toBeInTheDocument();
    expect(keep()).toHaveAttribute("title", "Keep needs a mockup: the designer hasn't named one yet.");
  });

  it("greys both while the designer works or a question waits", () => {
    const { rerender } = render(<PlainBar d={mockupCard({ turnRunning: true })} />);
    expect(keep()).toBeDisabled();
    expect(dontKeep()).toBeDisabled();
    expect(bar().getByText("Wait for the designer to finish")).toBeInTheDocument();
    rerender(<PlainBar d={mockupCard({ pending: {} as never })} />);
    expect(keep()).toBeDisabled();
    expect(dontKeep()).toBeDisabled();
  });

  it("sends keep: true and keep: false, each then reporting the move", async () => {
    const good = vi.spyOn(api, "good").mockResolvedValue({} as never);
    const onMoved = vi.fn();
    render(<PlainBar d={mockupCard()} onMoved={onMoved} />);
    await userEvent.click(keep());
    expect(good).toHaveBeenLastCalledWith("c1", { keep: true });
    await userEvent.click(dontKeep());
    expect(good).toHaveBeenLastCalledWith("c1", { keep: false });
    expect(onMoved).toHaveBeenCalledTimes(2);
  });

  it("shows the error and reports nothing when the move is refused", async () => {
    vi.spyOn(api, "good").mockRejectedValue(new Error("The folder is empty"));
    const onMoved = vi.fn();
    const done = vi.fn();
    render(
      <LaneActionDoneProvider value={done}>
        <PlainBar d={mockupCard()} onMoved={onMoved} />
      </LaneActionDoneProvider>,
    );
    await userEvent.click(keep());
    expect(await bar().findByRole("alert")).toHaveTextContent("The folder is empty");
    expect(onMoved).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
  });
});

describe("LaneBar", () => {
  it("shows Stop while a turn runs and calls api.stop", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue({} as never);
    const done = vi.fn();
    render(
      <LaneActionDoneProvider value={done}>
        <PlainBar d={refine({ turnRunning: true })} />
      </LaneActionDoneProvider>,
    );
    await userEvent.click(bar().getByRole("button", { name: "Stop" }));
    expect(stop).toHaveBeenCalledWith("c1");
    expect(done).toHaveBeenCalledWith("stop");
  });

  it("shows no Stop while nothing runs", () => {
    render(<PlainBar d={refine()} />);
    expect(bar().queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("renders nothing with no actions and no state", () => {
    const { container } = render(<LaneBar cardId="c1" actions={[]} onMoved={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("is drawn for a state line alone", () => {
    render(<LaneBar cardId="c1" actions={[]} onMoved={() => {}} state={<p>Some state</p>} />);
    expect(bar().getByText("Some state")).toBeInTheDocument();
  });

  it("disables its buttons while its own call runs", async () => {
    let finish: () => void = () => {};
    vi.spyOn(api, "good").mockImplementation(() => new Promise((resolve) => { finish = () => resolve({} as never); }));
    render(<PlainBar d={refine()} />);
    await userEvent.click(goodOnToMockup());
    await waitFor(() => expect(goodOnToMockup()).toBeDisabled());
    expect(goodSkip()).toBeDisabled();
    finish();
    await waitFor(() => expect(goodOnToMockup()).toBeEnabled());
    expect(goodSkip()).toBeEnabled();
  });

  it("never shows a prompt line", () => {
    const { rerender } = render(<PlainBar d={refine()} />);
    expect(screen.queryByText(/Happy with the/)).toBeNull();
    rerender(<PlainBar d={mockupCard()} />);
    expect(screen.queryByText(/Happy with the/)).toBeNull();
  });
});

describe("LaneBar, the talk lanes' turn status", () => {
  const waitingFor = { status: "waiting", waitingFor: "where the guidance lives" } as const;
  const refine = (over: Partial<CardDetail> = {}) =>
    detail("none", { lane: "refine", spec: null, ...over });
  const TalkBar = ({ d }: { d: CardDetail }) => (
    <LaneBar cardId={d.id} actions={laneActionsFor(d)} onMoved={() => {}} state={<TurnStatusLine detail={d} />} />
  );

  it("asks before Good while the session waits, naming what it waits for, and calls nothing until you confirm", async () => {
    const good = vi.spyOn(api, "good").mockResolvedValue(undefined as never);
    const onMoved = vi.fn();
    render(<LaneBar cardId="c1" actions={laneActionsFor(refine({ turnStatus: waitingFor }))} onMoved={onMoved} />);
    await userEvent.click(bar().getByRole("button", { name: "Good · on to Mockup" }));
    expect(good).not.toHaveBeenCalled();
    const row = screen.getByRole("group", { name: "Confirm Good · on to Mockup" });
    expect(within(row).getByText(/waiting for your reply: where the guidance lives/)).toBeInTheDocument();
    await userEvent.click(within(row).getByRole("button", { name: "Good · on to Mockup" }));
    await waitFor(() => expect(good).toHaveBeenCalledWith("c1", { skipMockup: false }));
    expect(onMoved).toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: "Confirm Good · on to Mockup" })).toBeNull();
  });

  it("Cancel and Escape close the row without calling", async () => {
    const good = vi.spyOn(api, "good").mockResolvedValue(undefined as never);
    render(<LaneBar cardId="c1" actions={laneActionsFor(refine({ turnStatus: waitingFor }))} onMoved={() => {}} />);
    await userEvent.click(bar().getByRole("button", { name: "Good · on to Mockup" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group", { name: "Confirm Good · on to Mockup" })).toBeNull();
    await userEvent.click(bar().getByRole("button", { name: "Good · on to Mockup" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Confirm Good · on to Mockup" })).toBeNull();
    expect(good).not.toHaveBeenCalled();
  });

  it("drops a row a live update took down, so it doesn't come back when the session waits again", async () => {
    const { rerender } = render(
      <LaneBar cardId="c1" actions={laneActionsFor(refine({ turnStatus: waitingFor }))} onMoved={() => {}} />,
    );
    await userEvent.click(bar().getByRole("button", { name: "Good · on to Mockup" }));
    expect(screen.getByRole("group", { name: "Confirm Good · on to Mockup" })).toBeInTheDocument();
    rerender(<LaneBar cardId="c1" actions={laneActionsFor(refine({ turnStatus: null, waitsFor: null }))} onMoved={() => {}} />);
    expect(screen.queryByRole("group", { name: "Confirm Good · on to Mockup" })).toBeNull();
    rerender(<LaneBar cardId="c1" actions={laneActionsFor(refine({ turnStatus: waitingFor }))} onMoved={() => {}} />);
    expect(screen.queryByRole("group", { name: "Confirm Good · on to Mockup" })).toBeNull();
  });

  it("moves on at once when the session says ready", async () => {
    const good = vi.spyOn(api, "good").mockResolvedValue(undefined as never);
    render(<LaneBar cardId="c1" actions={laneActionsFor(refine({ turnStatus: { status: "ready", waitingFor: null } }))} onMoved={() => {}} />);
    await userEvent.click(bar().getByRole("button", { name: "Good · on to Mockup" }));
    await waitFor(() => expect(good).toHaveBeenCalled());
    expect(screen.queryByRole("group", { name: "Confirm Good · on to Mockup" })).toBeNull();
  });

  it.each([
    ["refine", "Brief ready"],
    ["mockup", "Mockup ready"],
    ["spec", "Spec ready"],
  ] as const)("says %s's ready line while the card waits", (lane, text) => {
    render(<TalkBar d={detail("none", { lane, turnStatus: { status: "ready", waitingFor: null } })} />);
    expect(bar().getByRole("status")).toHaveTextContent(text);
  });

  it("says what it waits for, and shows nothing while a turn runs, a question is pending, or it said neither", () => {
    const { rerender } = render(<TalkBar d={refine({ turnStatus: waitingFor })} />);
    expect(bar().getByRole("status")).toHaveTextContent("Waiting for your reply: where the guidance lives");
    rerender(<TalkBar d={refine({ turnStatus: waitingFor, turnRunning: true, state: "working" })} />);
    expect(screen.queryByText(/Waiting for your reply/)).toBeNull();
    rerender(<TalkBar d={refine({ turnStatus: null, waitsFor: null })} />);
    expect(screen.queryByText(/ready|Waiting for your reply/)).toBeNull();
  });
});

describe("LaneBar on a plan's wait", () => {
  it("shows Park first and primary, then Retry and Back to Spec", () => {
    const d = detail("none", { lane: "plan", spec: null, chat: [planWaitLine()] });
    render(<LaneBar cardId="c1" actions={laneActionsFor(d)} onMoved={() => {}} />);
    const buttons = within(screen.getByRole("group", { name: "Lane actions" })).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Park", "Retry", "Back to Spec"]);
    expect(buttons[0]).toHaveAttribute("data-variant", "primary");
  });
});

describe("LaneBar control", () => {
  it("draws the control on its own line after the buttons", () => {
    const d = detail("fresh");
    render(<LaneBar cardId="c1" actions={laneActionsFor(d)} onMoved={() => {}} control={<span>ctl</span>} />);
    const group = screen.getByRole("group", { name: "Lane actions" });
    const ctl = within(group).getByText("ctl");
    const last = within(group).getAllByRole("button").at(-1)!;
    expect(last.compareDocumentPosition(ctl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ctl.parentElement).not.toBe(last.parentElement);
  });
});
