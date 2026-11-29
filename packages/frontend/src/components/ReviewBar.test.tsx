import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardDetail, ReviewState } from "@hive/shared";
import { api } from "../api/client";
import { LaneActionDoneProvider } from "./laneActions";
import { REVIEW_TEXT, ReviewBar } from "./ReviewBar";

function detail(review: ReviewState, over: Partial<CardDetail> = {}, text: string | null = "# Spec"): CardDetail {
  return {
    id: "c1",
    projectId: "p1",
    projectName: "m",
    projectColor: "blue",
    title: "T",
    ideaTitle: "i",
    ideaText: "i",
    lane: "spec",
    state: "needs-you",
    moveError: null, queuePlace: null,
    branch: null,
    worktreePath: null,
    brief: null,
    mockup: null,
    spec: { path: "docs/specs/x.md", text, review, signoffAfterReview: false, signoffAfterAnswers: false },
    specPath: "docs/specs/x.md",
    plan: null,
    build: null,
    check: null,
    setup: null,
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
    ...over,
  };
}

afterEach(() => vi.restoreAllMocks());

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

describe("ReviewBar", () => {
  it.each(cases)("%s: says %s", (state, text, review, signoff) => {
    render(<ReviewBar detail={detail(state)} onMoved={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent(text);
    expect(REVIEW_TEXT[state]).toBe(text);
    expect(screen.getByRole("button", { name: "Review" })).toHaveProperty("disabled", !review);
    expect(screen.getByRole("button", { name: "Sign off" })).toHaveProperty("disabled", !signoff);
  });

  it("gives a reason beside a greyed Sign off, and none when it is enabled", () => {
    const { rerender } = render(<ReviewBar detail={detail("stale")} onMoved={() => {}} />);
    expect(screen.getByText(/Review the changed spec again/)).toBeInTheDocument();
    rerender(<ReviewBar detail={detail("fresh")} onMoved={() => {}} />);
    expect(screen.queryByText(/first$/)).not.toBeInTheDocument();
  });

  it("gives a greyed Review its reason as its title", () => {
    render(<ReviewBar detail={detail("fresh")} onMoved={() => {}} />);
    expect(screen.getByRole("button", { name: "Review" })).toHaveAttribute("title", "Already reviewed");
  });

  it("greys both buttons while a turn runs, and Review while the spec isn't written", () => {
    const { rerender } = render(<ReviewBar detail={detail("fresh", { turnRunning: true })} onMoved={() => {}} />);
    expect(screen.getByRole("button", { name: "Sign off" })).toBeDisabled();
    rerender(<ReviewBar detail={detail("none", { turnRunning: true })} onMoved={() => {}} />);
    expect(screen.getByRole("button", { name: "Review" })).toBeDisabled();
    rerender(<ReviewBar detail={detail("none", {}, null)} onMoved={() => {}} />);
    expect(screen.getByRole("button", { name: "Review" })).toBeDisabled();
  });

  it("calls review and signoff, calls onMoved after sign-off and shows a refusal", async () => {
    const review = vi.spyOn(api, "review").mockResolvedValue({ ok: true });
    const signoff = vi.spyOn(api, "signoff").mockResolvedValue({} as never);
    const onMoved = vi.fn();
    const { rerender } = render(<ReviewBar detail={detail("none")} onMoved={onMoved} />);
    await userEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(review).toHaveBeenCalledWith("c1");
    rerender(<ReviewBar detail={detail("fresh")} onMoved={onMoved} />);
    await userEvent.click(screen.getByRole("button", { name: "Sign off" }));
    expect(signoff).toHaveBeenCalledWith("c1");
    expect(onMoved).toHaveBeenCalled();

    signoff.mockRejectedValue(new Error("The spec changed since the review"));
    await userEvent.click(screen.getByRole("button", { name: "Sign off" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The spec changed since the review");
  });

  it.each(cases)("%s: Review & sign off sits between Review and Sign off and follows Review", (state) => {
    render(<ReviewBar detail={detail(state)} onMoved={() => {}} />);
    const buttons = screen.getAllByRole("button") as HTMLButtonElement[];
    expect(buttons.map((b) => b.textContent)).toEqual(["Review", "Review & sign off", "Sign off"]);
    expect(buttons[1]!).toHaveProperty("disabled", buttons[0]!.disabled);
    expect(buttons[1]!.getAttribute("title")).toBe(buttons[0]!.getAttribute("title"));
  });

  it("calls review with a sign-off request and reports the lane action", async () => {
    const review = vi.spyOn(api, "review").mockResolvedValue({ ok: true });
    const done = vi.fn();
    render(
      <LaneActionDoneProvider value={done}>
        <ReviewBar detail={detail("none")} onMoved={() => {}} />
      </LaneActionDoneProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Review & sign off" }));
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
    render(<ReviewBar detail={{ ...d, spec: { ...d.spec!, signoffAfterReview: flag } }} onMoved={() => {}} />);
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
    const withPending = pending
      ? { pending: { id: "q", kind: "question" as const, questions: [] } }
      : {};
    render(<ReviewBar detail={{ ...d, ...withPending, spec }} onMoved={() => {}} />);
    const text = screen.getByRole("status").textContent ?? "";
    if (note) expect(text).toBe(`${REVIEW_TEXT[state]} · ${note}`);
    else expect(text).toBe(REVIEW_TEXT[state]);
  });

  it("renders nothing without a spec", () => {
    const { container } = render(<ReviewBar detail={{ ...detail("none"), spec: null }} onMoved={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
