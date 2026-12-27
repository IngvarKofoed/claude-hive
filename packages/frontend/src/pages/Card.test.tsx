import { useRef, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AmendmentInfo, CardDetail, ErrorAction, ForYouItem, ForYouResponse, PendingItem, ShipPlan } from "@hive/shared";
import { api } from "../api/client";
import type { CardLive } from "../components/cardState";
import { cardDetail, planWaitLine } from "../components/cardFixtures";
import { ForYouProvider, useForYou } from "../components/forYou";
import { tagText } from "../components/ForYouEntry";
import { FROM_FOR_YOU } from "../components/fromForYou";
import { ThemeProvider } from "../components/theme";
import { LaneView, lookBackLanes } from "./Card";
import { cardRoutes } from "./cardRoutes";
import { ForYou } from "./ForYou";
import { skippedLanes } from "../components/skippedLanes";
import { PHONE_QUERY, VISIBLE_SCREEN_SETTLE_MS } from "../components/phone";
import { mockMedia } from "../test-setup";

// The full page is rendered through the card's route frame, with its header stubbed and its live state handed in, so
// these tests reach no backend.
vi.mock("../components/Header", () => ({ Header: () => null }));
const liveCard = vi.hoisted(() => ({ current: null as CardLive | null }));
vi.mock("../components/useCardLive", () => ({
  useCardLive: () => ({ live: liveCard.current, error: null, reload: async () => {}, gone: false }),
}));

const detail: CardDetail = cardDetail();

afterEach(() => vi.restoreAllMocks());

/** The lane bar at the top of the right column; every lane action on offer is in it. */
const laneBar = () => within(screen.getByRole("group", { name: "Lane actions" }));
/** The Send row next to the reply box's Send button, where Refine, Mockup and Spec repeat the lane's actions. */
const sendRow = () => within(screen.getByRole("button", { name: "Send" }).parentElement!);

function show(over: Partial<CardDetail>) {
  render(
    <MemoryRouter>
      <LaneView live={{ detail: { ...detail, ...over }, streaming: "", activity: null, activityWait: false }} onMoved={() => {}} />
    </MemoryRouter>,
  );
}

describe("LaneView", () => {
  it("gives Mockup the Designer chat with its Good buttons, and the Mockup panel above the Brief", () => {
    show({ mockup: { folder: "docs/mockups/c1", current: null, kept: null, files: [] } });
    expect(screen.getByRole("heading", { name: "Designer" })).toBeInTheDocument();
    for (const place of [laneBar(), sendRow()]) {
      expect(place.getByRole("button", { name: "Good · keep in docs/mockups" })).toBeInTheDocument();
      expect(place.getByRole("button", { name: "Good · don't keep" })).toBeInTheDocument();
    }
    expect(screen.getByText("The designer's mockup shows here once it has one.")).toBeInTheDocument();
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings.indexOf("Mockup")).toBeGreaterThan(-1);
    expect(headings.indexOf("Mockup")).toBeLessThan(headings.indexOf("Brief"));
  });

  it("shows the amendment band above the Spec when the card carries one", () => {
    show({ lane: "spec", amendment: { ...amendment, summary: null, signedOff: null } });
    const band = screen.getByRole("note");
    expect(within(band).getByText("Amendment 1")).toBeInTheDocument();
    expect(within(band).getByText("Make it per printer")).toBeInTheDocument();
    expect(within(band).queryByText("Settings are now per printer.")).toBeNull();
  });

  it("gives Refine two Good buttons, in the bar and in the Send row", () => {
    show({ lane: "refine" });
    for (const place of [laneBar(), sendRow()]) {
      expect(place.getByRole("button", { name: "Good · on to Mockup" })).toBeInTheDocument();
      expect(place.getByRole("button", { name: "Good · skip to Spec" })).toBeInTheDocument();
    }
  });

  it("offers Keep it after all in Spec for a mockup that wasn't kept", () => {
    show({
      lane: "spec",
      mockup: { folder: "docs/mockups/c1", current: { kind: "pages", page: "docs/mockups/c1/index.html" }, kept: false, files: ["index.html"] },
    });
    expect(screen.getByRole("button", { name: "Keep it after all" })).toBeInTheDocument();
  });

  it("gives Ship its panel and a Landing chat", async () => {
    vi.spyOn(api, "shipPlan").mockResolvedValue({
      base: "origin/main",
      uncommitted: [],
      unpushed: 0,
      tests: "npm test",
      noTestsReason: null,
      checkoutBlocks: false,
      wouldQueue: null,
    });
    show({ lane: "ship" });
    expect(await laneBar().findByRole("button", { name: "Land on main" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Landing" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Land on main will:" })).toBeInTheDocument();
  });

  it("shows the Done panel", () => {
    show({ lane: "done", landed: { commit: "abcdef1234", subject: "Add it", base: "origin/main", remote: true, checkout: "updated" } });
    expect(screen.getByText("abcdef1")).toBeInTheDocument();
  });
});

describe("the live Build lane's right column", () => {
  const plan = { steps: [], chunks: [], tests: ["t"] } as unknown as CardDetail["plan"];
  const check = { round: 1, summary: "Off by one", bugs: [{ where: "a.ts:3", problem: "floor, not round" }], smallBugs: [], tester: null };

  it("shows no Plan panel, and the empty line when there's no checklist", () => {
    show({ lane: "build", plan });
    expect(screen.queryByRole("heading", { name: "Plan" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Checklist" })).toBeInTheDocument();
    expect(screen.getByText("The developer's checklist shows here once it starts one.")).toBeInTheDocument();
    expect(screen.queryByText(/Sent back from/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Check found" })).toBeNull();
  });

  // docs/changelog/2026-12-03-small-bugs-in-check.md
  it("shows the small bugs riding along on a trip that cleared Check's round", () => {
    show({
      lane: "build", feedback: "It crashes with no printers.", check: null,
      smallBugsSent: [{ where: "docs/ARCHITECTURE.md:12", problem: "Names the old column" }],
    });
    expect(screen.getByRole("heading", { name: "Small bugs from Check" })).toBeInTheDocument();
    expect(screen.getByText("Names the old column")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Check found" })).toBeNull();
  });

  it("shows the small bugs once, inside Check found, on Check's own trip", () => {
    const small = { where: "a.test.ts:4", problem: "Flaky" };
    show({ lane: "build", check: { ...check, smallBugs: [small] }, smallBugsSent: [small] });
    expect(screen.getByRole("heading", { name: "Check found" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Small bugs from Check" })).toBeNull();
    expect(screen.getAllByText("Flaky")).toHaveLength(1);
  });

  const noTester = {
    outcome: "checked" as const, reason: "", summary: "", bullets: [], mockup: null, app: [], shared: [], issues: [],
  };

  it("shows Check found for a round whose only failure is a tester's fail", () => {
    show({
      lane: "build",
      check: {
        round: 1, summary: "Clean code", bugs: [], smallBugs: [],
        tester: { ...noTester, bullets: [{ n: 1, text: "Reload", result: "fail", evidence: "Value lost" }] },
      },
    });
    expect(screen.getByRole("heading", { name: "Check found" })).toBeInTheDocument();
    expect(screen.getByText("Value lost")).toBeInTheDocument();
  });

  it("shows Check found for a round whose only failure is an app process that didn't come up", () => {
    show({
      lane: "build",
      check: {
        round: 1, summary: "Clean code", bugs: [], smallBugs: [],
        tester: { ...noTester, outcome: "app-failed", reason: "Nothing listened.", app: [{ what: "the app", reason: "Exited", output: [] }] },
      },
    });
    expect(screen.getByRole("heading", { name: "Check found" })).toBeInTheDocument();
    expect(screen.getByText("The app didn't start")).toBeInTheDocument();
  });

  it("shows Check found with the process and its output for a checked round whose only failure is a process that didn't come up", () => {
    show({
      lane: "build",
      check: {
        round: 1, summary: "Clean code", bugs: [], smallBugs: [],
        tester: {
          ...noTester,
          bullets: [{ n: 1, text: "Reload", result: "pass", evidence: "ok" }],
          app: [{ what: "the worker", reason: "Stopped (exit 1).", output: ["Error: listen EADDRINUSE"] }],
        },
      },
    });
    expect(screen.getByRole("heading", { name: "Check found" })).toBeInTheDocument();
    expect(screen.getByText("the worker")).toBeInTheDocument();
    expect(screen.getByText("Stopped (exit 1).")).toBeInTheDocument();
    expect(screen.getByText("Error: listen EADDRINUSE")).toBeInTheDocument();
  });

  it("leaves Check found out for a round with only passes", () => {
    show({
      lane: "build",
      check: {
        round: 1, summary: "Clean code", bugs: [], smallBugs: [],
        tester: { ...noTester, bullets: [{ n: 1, text: "Reload", result: "pass", evidence: "ok" }] },
      },
    });
    expect(screen.queryByRole("heading", { name: "Check found" })).toBeNull();
  });

  it("titles Check's chat Reviewer and tester, and shows the round under way from checkRun", () => {
    show({
      lane: "check",
      state: "working",
      check: { round: 1, summary: "Older round", bugs: [], smallBugs: [], tester: null },
      checkRun: { round: 2, reviewer: { summary: "Round two read", bugs: [], smallBugs: [], issues: [] }, bullets: ["Open it"], url: "http://localhost:5300" },
    });
    expect(screen.getByRole("heading", { name: "Reviewer and tester" })).toBeInTheDocument();
    expect(screen.getByText("Round 2")).toBeInTheDocument();
    expect(screen.getByText("Round two read")).toBeInTheDocument();
    expect(screen.getByText("Checking")).toBeInTheDocument();
    expect(screen.queryByText("Older round")).toBeNull();
  });

  it("says the round's tester didn't finish while nothing runs on the card, not Checking", () => {
    show({
      lane: "check",
      state: "needs-you",
      checkRun: { round: 2, reviewer: { summary: "Round two read", bugs: [], smallBugs: [], issues: [] }, bullets: ["Open it"], url: "http://localhost:5300" },
    });
    expect(screen.queryByText("Checking")).toBeNull();
    expect(screen.getByText("Didn't finish")).toBeInTheDocument();
    expect(screen.getByText("Still to check")).toBeInTheDocument();
  });

  it("says Checking with the limit's line while the card waits for it", () => {
    show({
      lane: "check",
      state: "working",
      waiting: { kind: "limit", name: "5-hour limit", resetsAt: null },
      checkRun: { round: 2, reviewer: { summary: "Round two read", bugs: [], smallBugs: [], issues: [] }, bullets: ["Open it"], url: "http://localhost:5300" },
    });
    expect(screen.getByText("Checking")).toBeInTheDocument();
    expect(screen.getAllByText("Waiting for the limit").length).toBeGreaterThan(0);
  });

  it("shows the empty line for an empty list", () => {
    show({ lane: "build", checklist: [] });
    expect(screen.getByText("The developer's checklist shows here once it starts one.")).toBeInTheDocument();
  });

  it("lists the checklist with each item's status", () => {
    show({
      lane: "build",
      checklist: [
        { id: "1", text: "Read", status: "completed" },
        { id: "2", text: "Write", status: "in_progress" },
        { id: "3", text: "Test", status: "pending" },
      ],
    });
    const rows = screen.getAllByRole("listitem").filter((r) => r.hasAttribute("data-status"));
    expect(rows.map((r) => [r.textContent, r.getAttribute("data-status")])).toEqual([
      ["✓Done: Read", "completed"],
      ["▶In progress: Write", "in_progress"],
      ["○Waiting: Test", "pending"],
    ]);
    expect(screen.queryByText("The developer's checklist shows here once it starts one.")).toBeNull();
  });

  it("names where the feedback came from and keeps its text", () => {
    show({ lane: "build", feedback: "Line one\nLine two" });
    expect(screen.getByRole("heading", { name: "Sent back from Try it" })).toBeInTheDocument();
    expect(screen.getByText(/Line one/).textContent).toBe("Line one\nLine two");
    document.body.innerHTML = "";
    show({ lane: "build", feedback: "Conflict", shipAfterCheck: true });
    expect(screen.getByRole("heading", { name: "Sent back from Ship" })).toBeInTheDocument();
  });

  // docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md: a screenshot sent back shows as a thumbnail, never a marker.
  it("shows the feedback's screenshot above its words", () => {
    const id = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
    show({ lane: "build", feedback: `It crashes here.\n\n[[image:${id}]]` });
    const panel = screen.getByRole("heading", { name: "Sent back from Try it" }).closest("section") ?? document.body;
    expect(within(panel as HTMLElement).getByRole("button", { name: "Open image 1 of 1" }).querySelector("img"))
      .toHaveAttribute("src", `/api/images/${id}`);
    expect(screen.getByText("It crashes here.")).toBeInTheDocument();
    expect(screen.queryByText(/\[\[image:/)).toBeNull();
  });

  it("puts Check found above the checklist", () => {
    show({ lane: "build", check });
    const found = screen.getByRole("heading", { name: "Check found" });
    const list = screen.getByRole("heading", { name: "Checklist" });
    expect(found.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

const chat = (from: "you" | "product-owner" | "designer" | "spec-writer" | "hive", text: string, id: string) =>
  ({ kind: "message", id, at: "t", from, text }) as const;

const specCard: CardDetail = {
  ...detail,
  lane: "spec",
  ideaTitle: "Bigger font",
  ideaText: "Some users can't read the labels.",
  brief: {
    title: "Adjustable printer font",
    problem: "Labels are too small to read.",
    whoItsFor: "Operators",
    whatDoneLooksLike: ["Font size per printer"],
    outOfScope: [],
    openPoints: [],
  },
  spec: { path: "docs/specs/x.md", text: "# The spec", review: "none", signoffAfterReview: false, signoffAfterAnswers: false },
  specPath: "docs/specs/x.md",
  chat: [chat("spec-writer", "Here's the spec.", "s1")],
  pastChats: { refine: [chat("product-owner", "Per printer, or for all?", "r1"), chat("you", "Per printer.", "r2")] },
};

function page(card: CardDetail, url: string) {
  liveCard.current = { detail: card, streaming: "", activity: null, activityWait: false };
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>{cardRoutes}</Routes>
    </MemoryRouter>,
  );
}

const amendment: AmendmentInfo = {
  n: 1,
  words: "Make it per printer",
  points: [{ what: "Per printer", kind: "spec", why: "the what was wrong" }],
  summary: "Settings are now per printer.",
  signedOff: "auto",
  reviewed: false,
  takenOver: false,
};
const emptyHistory = { plans: [], builds: [], checks: [], tryit: [] };
const done = (history: Partial<CardDetail["history"]>, over: Partial<CardDetail> = {}): CardDetail => ({
  ...specCard,
  lane: "done",
  history: { ...emptyHistory, ...history },
  ...over,
});
const foldOf = (heading: string) => screen.getByText(heading).closest("details");

describe("looking back at the later lanes' rounds", () => {
  const buildRound = (summary: string) => ({
    summary,
    departures: [],
    issues: [{ where: "Rounds", problem: `${summary} problem`, guess: "built it so" }],
    decisions: [{ what: `${summary} decision`, alternative: "the other way" }],
  });

  it("lists Build rounds newest on top by position, newest open, older folded, files only on the newest", () => {
    const files = [{ path: "src/a.ts", added: 1, removed: 2 }];
    page(
      done(
        { builds: [buildRound("Third"), buildRound("Second"), buildRound("First")] },
        { build: { summary: "x", departures: [], files } as CardDetail["build"] },
      ),
      "/cards/c1?lane=build",
    );
    const headings = screen.getAllByText(/^Round \d$/).map((h) => h.textContent);
    expect(headings).toEqual(["Round 3", "Round 2", "Round 1"]);
    expect(screen.getByRole("heading", { name: "Round 3" })).toBeInTheDocument();
    expect(foldOf("Round 2")).not.toHaveAttribute("open");
    expect(foldOf("Round 1")).not.toHaveAttribute("open");
    expect(screen.getByText("Third problem")).toBeInTheDocument();
    expect(screen.getByText("Third decision")).toBeInTheDocument();
    expect(screen.getAllByText("src/a.ts")).toHaveLength(1);
    expect(screen.getAllByText("Files changed")).toHaveLength(1);
  });

  it("doesn't carry a fold you opened in one lane over to another", () => {
    const check = (summary: string) => ({ round: 1, summary, bugs: [], smallBugs: [], issues: [], tester: null });
    page(
      done({ builds: [buildRound("Second"), buildRound("First")], checks: [check("Newer"), check("Older")] }),
      "/cards/c1?lane=build",
    );
    (foldOf("Round 1") as HTMLDetailsElement).open = true;
    fireEvent.click(within(screen.getByRole("list", { name: "Lanes" })).getByRole("link", { name: "✓ Check" }));
    expect(screen.getByText("Older")).toBeInTheDocument();
    expect(foldOf("Round 1")).not.toHaveAttribute("open");
  });

  it("shows one round open with nothing folded", () => {
    page(done({ builds: [buildRound("Only")] }), "/cards/c1?lane=build");
    expect(screen.getByRole("heading", { name: "Round 1" })).toBeInTheDocument();
    expect(document.querySelector("details")).toBeNull();
  });

  it("numbers plans by position", () => {
    const plan = (summary: string) => ({ summary, steps: [], chunks: [], tests: [] }) as unknown as CardDetail["plan"];
    page(done({ plans: [plan("B")!, plan("A")!] }), "/cards/c1?lane=plan");
    expect(screen.getAllByText(/^Plan \d$/).map((h) => h.textContent)).toEqual(["Plan 2", "Plan 1"]);
  });

  it("shows Check rounds with their reported spec issues", () => {
    const record = (n: number, summary: string, issues: { where: string; problem: string; guess: string }[]) => ({
      round: 1,
      summary,
      bugs: [], smallBugs: [],
      tester: null,
      issues,
      n,
    });
    page(
      done({
        checks: [
          record(2, "Newest summary", [{ where: "Spec §4", problem: "Unclear order", guess: "oldest first" }]),
          record(1, "Older summary", []),
        ],
      }),
      "/cards/c1?lane=check",
    );
    expect(screen.getAllByText(/^Round \d$/).map((h) => h.textContent)).toEqual(["Round 2", "Round 1"]);
    expect(screen.getByText("Unclear order")).toBeInTheDocument();
    expect(screen.getByText("Built as: oldest first")).toBeInTheDocument();
    expect(foldOf("Round 1")).not.toHaveAttribute("open");
  });

  it("shows Accepted, then Feedback rounds as written, counting only feedback", () => {
    page(
      done({
        tryit: [
          { kind: "accepted" },
          { kind: "feedback", text: "second line one\nsecond line two" },
          { kind: "feedback", text: "first" },
        ],
      }),
      "/cards/c1?lane=tryit",
    );
    expect(screen.getByText("Accepted")).toBeInTheDocument();
    expect(screen.getAllByText(/^Feedback \d$/).map((h) => h.textContent)).toEqual(["Feedback 2", "Feedback 1"]);
    expect(screen.getByText(/second line one/).textContent).toBe("second line one\nsecond line two");
    expect(foldOf("Feedback 1")).not.toHaveAttribute("open");
  });

  it("shows an amendment round with its words, summary and sign-off, apart from the feedback count", () => {
    page(
      done({
        tryit: [
          { kind: "amendment", amendment },
          { kind: "feedback", text: "first" },
        ],
      }),
      "/cards/c1?lane=tryit",
    );
    // The heading shows on the left, over your words, and on the right, over the summary.
    expect(screen.getAllByRole("heading", { name: "Amendment 1" })).toHaveLength(2);
    expect(screen.getByText("Make it per printer")).toBeInTheDocument();
    expect(screen.getByText("Settings are now per printer.")).toBeInTheDocument();
    expect(screen.getByText("signed off on its own, review skipped")).toBeInTheDocument();
    expect(foldOf("Feedback 1")).not.toBeNull();
  });

  it("shows no Accepted when the card wasn't accepted", () => {
    page(done({ tryit: [{ kind: "feedback", text: "only" }] }), "/cards/c1?lane=tryit");
    expect(screen.queryByText("Accepted")).toBeNull();
    expect(screen.getByRole("heading", { name: "Feedback 1" })).toBeInTheDocument();
  });

  it("falls back to today's view when a lane's list is empty", () => {
    page(done({}), "/cards/c1?lane=build");
    expect(screen.getByText("No build report is kept.")).toBeInTheDocument();
    document.body.innerHTML = "";
    page(done({}), "/cards/c1?lane=check");
    expect(screen.getByText("No Check round is kept.")).toBeInTheDocument();
    document.body.innerHTML = "";
    page(done({}), "/cards/c1?lane=tryit");
    expect(screen.getByText("No feedback or acceptance is kept.")).toBeInTheDocument();
    document.body.innerHTML = "";
    page(done({}), "/cards/c1?lane=plan");
    expect(screen.getByText("No plan is kept.")).toBeInTheDocument();
  });
});

describe("looking back at a finished lane", () => {
  it("shows Refine's chat read-only next to the brief, with the way back to the current lane", () => {
    page(specCard, "/cards/c1?lane=refine");
    expect(screen.getByText(/Looking back at Refine/)).toBeInTheDocument();
    expect(screen.getByText("Per printer, or for all?")).toBeInTheDocument();
    expect(screen.getByText("Per printer.")).toBeInTheDocument();
    expect(screen.getByText("Labels are too small to read.")).toBeInTheDocument();
    // Nothing to type into or press: no reply box, no Send, no Good, no Review. Only the title row's Delete is left.
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Card menu"]);
    // The spec writer's live chat isn't shown while looking back.
    expect(screen.queryByText("Here's the spec.")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to Spec" })).toBeInTheDocument();
  });

  it("shows a typed idea's own title and text for Ideas, alone on the right, with no chat panel", () => {
    page(specCard, "/cards/c1?lane=ideas");
    expect(screen.getByText("Bigger font")).toBeInTheDocument();
    expect(screen.getByText("Some users can't read the labels.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Idea" })).toBeInTheDocument();
    // A typed idea never had a chat (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md, The card page).
    expect(screen.queryByText("No chat in this lane.")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Project chat" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  describe("an idea made from a project chat", () => {
    const copy: CardDetail["chat"] = [
      { kind: "message", id: "k1", at: "t", from: "you", text: "Could the font be bigger?" },
      { kind: "message", id: "k2", at: "t", from: "project-chat", text: "It is set in the print dialog." },
    ];
    const idea = (over: Partial<CardDetail>): CardDetail => ({ ...specCard, lane: "ideas", pastChats: {}, ...over });

    it("shows the copy in a Project chat panel on the left, with a link to the chat", () => {
      page(idea({ chat: copy, fromChat: { id: "ch7", title: "Font" } }), "/cards/c1");
      expect(screen.getByRole("heading", { name: "Project chat" })).toBeInTheDocument();
      expect(screen.getByText("It is set in the print dialog.")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Open the chat" })).toHaveAttribute("href", "/projects/p1/chat/ch7");
      expect(screen.getByRole("textbox", { name: "Title" })).toBeInTheDocument();
    });

    it("shows the copy without the link when the chat is gone", () => {
      page(idea({ chat: copy, fromChat: null }), "/cards/c1");
      expect(screen.getByText("Could the font be bigger?")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Open the chat" })).toBeNull();
    });

    it("shows no left panel for a typed idea", () => {
      page(idea({ chat: [] }), "/cards/c1");
      expect(screen.queryByRole("heading", { name: "Project chat" })).toBeNull();
      expect(screen.getByRole("textbox", { name: "Title" })).toBeInTheDocument();
    });

    it("titles the look-back at Ideas 'Project chat', with the copy on the left of the idea", () => {
      page({ ...specCard, pastChats: { ideas: copy } }, "/cards/c1?lane=ideas");
      expect(screen.getByRole("heading", { name: "Project chat" })).toBeInTheDocument();
      const said = screen.getByText("It is set in the print dialog.");
      expect(said.compareDocumentPosition(screen.getByText("Bigger font")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it("says where the spec is when it can't be read, as on a landed card", () => {
    const landed = { commit: "abcdef1234", subject: "Add it", base: "origin/main", remote: true, checkout: "updated" };
    page({ ...specCard, lane: "done", spec: null, landed, pastChats: {} }, "/cards/c1?lane=spec");
    expect(screen.getByText("The spec can't be shown here: it's on main at docs/specs/x.md.")).toBeInTheDocument();
    expect(screen.getByText("No chat in this lane.")).toBeInTheDocument();
  });

  it("doesn't say the spec is on main for a card that hasn't landed", () => {
    page({ ...specCard, lane: "plan", spec: null, landed: null, pastChats: {} }, "/cards/c1?lane=spec");
    expect(screen.getByText("The spec can't be shown here.")).toBeInTheDocument();
  });

  it("shows the current lane for anything that isn't a finished lane", () => {
    for (const lane of ["spec", "plan", "mockup", "done", "nonsense"]) {
      page(specCard, `/cards/c1?lane=${lane}`);
      expect(screen.queryByText(/Looking back/)).toBeNull();
      expect(screen.getByRole("heading", { name: "Spec writer" })).toBeInTheDocument();
      document.body.innerHTML = "";
    }
  });

  it("in Ship, a skipped Try it is a dash in the strip and its bullets aren't repeated in Check's panel", () => {
    vi.spyOn(api, "shipPlan").mockResolvedValue({
      base: "origin/main", uncommitted: [], unpushed: 0, tests: "npm test", noTestsReason: null, checkoutBlocks: false, wouldQueue: null,
    });
    const text = "# T\n\n## Outcome\n\n**How to verify:**\n\n- Open the settings.\n";
    page(
      {
        ...specCard,
        lane: "ship",
        spec: { ...specCard.spec!, text },
        skippedTryIt: { reason: "No visible effect.", movedOn: null },
        check: {
          round: 1, summary: "S", bugs: [], smallBugs: [],
          tester: { outcome: "checked", reason: "", summary: "", mockup: null, app: [], shared: [], issues: [], bullets: [{ n: 1, text: "Open the settings.", result: "pass", evidence: "ok" }] },
        },
        chat: [],
      },
      "/cards/c1",
    );
    const strip = screen.getByRole("list", { name: "Lanes" });
    expect(within(strip).getByText("– Try it")).not.toHaveAttribute("href");
    expect(screen.getByRole("heading", { name: "Try it skipped" })).toBeInTheDocument();
    expect(screen.getAllByText("Open the settings.")).toHaveLength(1);
    expect(screen.getByText("Each bullet's result is in the test guide above.")).toBeInTheDocument();
  });

  it("links finished lanes in the strip, skips Mockup, and links the current lane only as the way back", () => {
    page(specCard, "/cards/c1");
    const strip = screen.getByRole("list", { name: "Lanes" });
    expect(within(strip).getByRole("link", { name: "✓ Ideas" })).toHaveAttribute("href", "/cards/c1?lane=ideas");
    expect(within(strip).getByRole("link", { name: "✓ Refine" })).toHaveAttribute("href", "/cards/c1?lane=refine");
    expect(within(strip).getByText("– Mockup")).not.toHaveAttribute("href");
    expect(within(strip).queryByRole("link", { name: /Spec/ })).toBeNull();
    expect(within(strip).queryByRole("link", { name: /Plan/ })).toBeNull();

    fireEvent.click(within(strip).getByRole("link", { name: "✓ Refine" }));
    expect(screen.getByText(/Looking back at Refine/)).toBeInTheDocument();
    expect(within(strip).getByText("✓ Refine")).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(strip).getByRole("link", { name: "● Spec" }));
    expect(screen.queryByText(/Looking back/)).toBeNull();
    expect(screen.getByRole("heading", { name: "Spec writer" })).toBeInTheDocument();
  });

  it("gives an idea's page the editor and no badge, as on the board", () => {
    page({ ...specCard, lane: "ideas", pastChats: {} }, "/cards/c1");
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Bigger font");
    expect(screen.getByRole("combobox", { name: "Idea" })).toHaveValue("Some users can't read the labels.");
    expect(screen.queryByText("● needs you")).toBeNull();
  });

  it("counts every lane before the current one as finished, except a skipped one", () => {
    expect(lookBackLanes("ideas")).toEqual([]);
    expect(lookBackLanes("plan", ["mockup"])).toEqual(["ideas", "refine", "spec"]);
    expect(lookBackLanes("plan")).toEqual(["ideas", "refine", "mockup", "spec"]);
    expect(skippedLanes(specCard)).toEqual(["mockup"]);
  });

  const withMockup = (over: Partial<NonNullable<CardDetail["mockup"]>> = {}): CardDetail => ({
    ...specCard,
    pastChats: { ...specCard.pastChats, mockup: [chat("designer", "Here's a first mockup.", "m1")] },
    mockup: {
      folder: "docs/mockups/c1",
      current: { kind: "pages", page: "docs/mockups/c1/index.html" },
      kept: true,
      files: ["index.html"],
      ...over,
    },
  });

  it("links Mockup in the strip for a card that made one, and looks back at the Designer chat and the mockup", () => {
    page({ ...withMockup(), worktreePath: "/r/.claude/worktrees/c1" }, "/cards/c1");
    const strip = screen.getByRole("list", { name: "Lanes" });
    expect(within(strip).getByRole("link", { name: "✓ Mockup" })).toHaveAttribute("href", "/cards/c1?lane=mockup");
    fireEvent.click(within(strip).getByRole("link", { name: "✓ Mockup" }));
    expect(screen.getByText(/Looking back at Mockup/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Designer" })).toBeInTheDocument();
    expect(screen.getByText("Here's a first mockup.")).toBeInTheDocument();
    expect(screen.getByText("Kept in docs/mockups/c1/")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "index.html" })).toHaveAttribute("href", "/api/cards/c1/mockup/index.html");
  });

  it("shows no Mockup look-back for a skipped lane, even when asked for by address", () => {
    page(specCard, "/cards/c1?lane=mockup");
    expect(screen.queryByText(/Looking back/)).toBeNull();
  });
});

describe("the card page's top band", () => {
  const kept = { ...specCard, branch: "hive/bigger-font-1", worktreePath: "/repo/.claude/worktrees/bigger-font-1" };

  it("has no breadcrumb, and keeps the branch and path inside the title's hover card", () => {
    page(kept, "/cards/c1");
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
    expect(screen.queryByText(/›/)).toBeNull();
    const tooltip = screen.getByRole("tooltip");
    expect(within(tooltip).getByText("hive/bigger-font-1")).toBeInTheDocument();
    expect(within(tooltip).getByText("/repo/.claude/worktrees/bigger-font-1")).toBeInTheDocument();
    expect(screen.getAllByText("hive/bigger-font-1")).toHaveLength(1);
    expect(screen.getAllByText("/repo/.claude/worktrees/bigger-font-1")).toHaveLength(1);
  });

  it("puts the lane strip and the card's ☰ menu in one group beside the title's, inside one band", () => {
    page(kept, "/cards/c1");
    const strip = screen.getByRole("list", { name: "Lanes" });
    const menu = screen.getByRole("button", { name: "Card menu" });
    const endGroup = strip.parentElement!;
    expect(menu.parentElement!.parentElement).toBe(endGroup);
    expect(screen.queryByRole("button", { name: "Delete card" })).toBeNull();
    const titleGroup = screen.getByRole("heading", { level: 1, name: "T" }).closest("div")!.parentElement!;
    expect(titleGroup).toContainElement(screen.getByText("● needs you"));
    expect(titleGroup).not.toBe(endGroup);
    expect(titleGroup.parentElement).toBe(endGroup.parentElement);
  });

  it("puts Sessions with their count and Tokens in the ☰ menu after the lane strip, and only Delete card at 0", () => {
    page({ ...kept, sessionCount: 7 }, "/cards/c1");
    vi.spyOn(api, "tokens").mockResolvedValue({ lanes: [] });
    expect(screen.queryByRole("link", { name: /^Sessions/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Card menu" }));
    expect(screen.getByRole("link", { name: /^Sessions\s*7/ })).toHaveAttribute("href", "/cards/c1/sessions");
    expect(screen.getByRole("link", { name: /^Tokens/ })).toHaveAttribute("href", "/cards/c1/tokens");
    cleanup();
    page({ ...kept, sessionCount: 0 }, "/cards/c1");
    fireEvent.click(screen.getByRole("button", { name: "Card menu" }));
    expect(screen.queryByRole("link", { name: /^Sessions/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete card" })).toBeInTheDocument();
  });

  it("shows the queue place beside ▶ working in the top band", () => {
    vi.spyOn(api, "shipPlan").mockResolvedValue({
      base: "origin/main", uncommitted: [], unpushed: 0, tests: "npm test", noTestsReason: null, checkoutBlocks: false, wouldQueue: null,
    });
    page({ ...kept, lane: "ship", state: "working", queuePlace: 2 }, "/cards/c1");
    expect(screen.getByText("▶ working")).toBeInTheDocument();
    expect(screen.getAllByText("Queued · 2nd").length).toBeGreaterThan(0);
  });

  // docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md: the title opens the card's lane view.
  it("makes the title a link to the card on every lane, an idea and a landed card included, with no copy line", () => {
    const cases: CardDetail[] = [
      kept,
      { ...specCard, lane: "ideas", pastChats: {} },
      done({}),
      ...(["refine", "plan", "build", "check"] as const).map((lane) => ({ ...kept, lane })),
    ];
    for (const card of cases) {
      page(card, "/cards/c1");
      const heading = screen.getByRole("heading", { level: 1, name: "T" });
      expect(within(heading).getByRole("link", { name: "T" }), card.lane).toHaveAttribute("href", "/cards/c1");
      expect(screen.queryByRole("button", { name: "T" })).toBeNull();
      expect(screen.queryByText("Click to copy the path")).toBeNull();
      cleanup();
    }
  });

  it("links the title to the card from a look-back too", () => {
    page(kept, "/cards/c1?lane=refine");
    expect(screen.getByRole("status")).toHaveTextContent("Looking back at Refine");
    expect(screen.getByRole("link", { name: "T" })).toHaveAttribute("href", "/cards/c1");
  });

  it("shows no badge on a landed card", () => {
    page(done({}), "/cards/c1");
    expect(screen.queryByText("● needs you")).toBeNull();
    expect(screen.queryByText("▶ working")).toBeNull();
  });

  it("opens the delete confirm in the strip's group, after the strip", () => {
    page(kept, "/cards/c1");
    const endGroup = screen.getByRole("list", { name: "Lanes" }).parentElement!;
    fireEvent.click(screen.getByRole("button", { name: "Card menu" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete card" }));
    const confirm = screen.getByRole("group", { name: "Delete this card" });
    expect(confirm.parentElement).toBe(endGroup);
    expect(endGroup.lastElementChild).toBe(confirm);
  });
});

describe("the card page's chat panels", () => {
  it("frames the chat in a chat lane, with Good in Send's row in Refine", () => {
    show({ lane: "refine" });
    expect(screen.getByRole("log").closest("[data-framed]")).not.toBeNull();
    expect(sendRow().getByRole("button", { name: "Good · on to Mockup" })).toBeInTheDocument();
  });

  it("frames Ship's Landing chat, like Plan, Build and Check", async () => {
    vi.spyOn(api, "shipPlan").mockResolvedValue({
      base: "origin/main",
      uncommitted: [],
      unpushed: 0,
      tests: "npm test",
      noTestsReason: null,
      checkoutBlocks: false,
      wouldQueue: null,
    });
    show({ lane: "ship" });
    await laneBar().findByRole("button", { name: "Land on main" });
    expect(screen.getByRole("log").closest("[data-framed]")).not.toBeNull();
    for (const lane of ["plan", "build", "check"] as const) {
      cleanup();
      show({ lane });
      expect(screen.getByRole("log").closest("[data-framed]"), lane).not.toBeNull();
    }
  });
});

describe("the card page's project label", () => {
  it("puts the project's dot and name before the title, and the hover card still names the project", () => {
    page({ ...specCard, projectName: "flux-app", projectColor: "orange", worktreePath: "/r/w", branch: "hive/x" }, "/cards/c1");
    const label = screen.getByTitle("flux-app");
    expect(label.querySelector("[data-project-color]")).toHaveAttribute("data-project-color", "orange");
    expect(label).toHaveTextContent("flux-app");
    const title = screen.getByRole("link", { name: specCard.title });
    expect(title).toHaveAttribute("href", "/cards/c1");
    expect(label.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(screen.getByRole("tooltip")).getByText("flux-app")).toBeInTheDocument();
  });
});

// docs/specs/2026-11-28-back-to-for-you-after-a-lane-action.md
describe("back to For you after a lane action", () => {
  type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };
  const deferred = <T,>(): Deferred<T> => {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  };
  const entry = (kind: ForYouItem["kind"], lane: CardDetail["lane"]): ForYouItem => ({
    card: { id: "c1", projectId: "p1", title: "T", lane, state: "needs-you", moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null },
    projectName: "m",
    projectColor: "blue",
    projectIcon: null,
    since: new Date().toISOString(),
    kind,
    text: "Waiting for you",
    pending: null,
    actions: [],
    app: null,
    mockup: null,
    whatYouGet: null,
    idea: null,
  });
  const cleanPlan: ShipPlan = {
    base: "origin/main",
    uncommitted: [],
    unpushed: 0,
    tests: "npm test",
    noTestsReason: null,
    checkoutBlocks: false,
    wouldQueue: null,
  };
  const errorLine = (...actions: ErrorAction[]) =>
    ({ kind: "error", id: "e1", at: "t", message: "The turn failed.", actions }) as const;
  const refineCard: CardDetail = { ...detail, lane: "refine", chat: [chat("product-owner", "Ready when you are.", "p1")] };
  const tryItCard: CardDetail = { ...specCard, lane: "tryit", spec: { ...specCard.spec!, review: "fresh" }, chat: [] };

  let go: (to: string) => void = () => {};
  function Nav() {
    const navigate = useNavigate();
    go = (to) => void navigate(to);
    return null;
  }
  function Where() {
    return <p data-testid="where">{useLocation().pathname}</p>;
  }
  const where = () => screen.getByTestId("where").textContent;

  /** The card page inside the app's providers, with a stand-in For you page unless one is given. */
  function open(card: CardDetail, opts: { url?: string; state?: unknown; forYou?: ReactNode } = {}) {
    const { url = "/cards/c1", forYou = <p>Home page</p> } = opts;
    // An explicit `state: undefined` is a visit with no state, not a default.
    const state = "state" in opts ? opts.state : FROM_FOR_YOU;
    liveCard.current = { detail: card, streaming: "", activity: null, activityWait: false };
    const [pathname, search = ""] = url.split("?");
    // For you's In progress column loads the board: an empty one here, so nothing reaches fetch.
    vi.spyOn(api, "board").mockResolvedValue({ projects: [], cards: [], chats: [] });
    // ThemeProvider, outermost as in main.tsx: Home's comb reads the theme.
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={[{ pathname, search: search ? `?${search}` : "", state }]}>
          <ForYouProvider>
            <Nav />
            <Where />
            <Routes>
              {cardRoutes}
              <Route path="/" element={forYou} />
            </Routes>
          </ForYouProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
  }

  it("goes back to For you after Good, once the list has reloaded, and the card isn't listed (How to verify 1)", async () => {
    const reloaded = deferred<ForYouResponse>();
    const forYou = vi
      .spyOn(api, "forYou")
      .mockResolvedValueOnce({ chats: [], items: [entry("your-turn", "refine")] })
      .mockReturnValueOnce(reloaded.promise);
    const good = vi.spyOn(api, "good").mockResolvedValue({} as never);
    open(refineCard, { forYou: <ForYou /> });
    await waitFor(() => expect(forYou).toHaveBeenCalledTimes(1));
    await act(async () => fireEvent.click(laneBar().getByRole("button", { name: "Good · on to Mockup" })));
    expect(good).toHaveBeenCalledWith("c1", { skipMockup: false });
    expect(forYou).toHaveBeenCalledTimes(2);
    // The reload is held: still on the card.
    expect(where()).toBe("/cards/c1");
    expect(screen.getByRole("heading", { name: "Product owner" })).toBeInTheDocument();
    await act(async () => reloaded.resolve({ items: [], chats: [] }));
    expect(where()).toBe("/");
    const list = document.querySelector("main > div:last-child")!;
    expect(list.children).toHaveLength(0);
    expect(screen.queryByText(/Nothing is waiting/)).toBeNull();
    expect(screen.queryByText("m · T")).toBeNull();
  });

  it("keeps the memory while looking back at a lane, and goes back to For you after Review (How to verify 2)", async () => {
    for (const way of ["Back to Spec link", "● Spec in the strip"]) {
      const forYou = vi
        .spyOn(api, "forYou")
        .mockResolvedValueOnce({ chats: [], items: [entry("your-turn", "spec")] })
        .mockResolvedValueOnce({ chats: [], items: [] });
      vi.spyOn(api, "review").mockResolvedValue({} as never);
      open(specCard, { forYou: <ForYou /> });
      await waitFor(() => expect(forYou).toHaveBeenCalledTimes(1));
      const strip = screen.getByRole("list", { name: "Lanes" });
      fireEvent.click(within(strip).getByRole("link", { name: "✓ Refine" }));
      expect(screen.getByText(/Looking back at Refine/)).toBeInTheDocument();
      if (way === "Back to Spec link") fireEvent.click(screen.getByRole("link", { name: "Back to Spec" }));
      else fireEvent.click(within(strip).getByRole("link", { name: "● Spec" }));
      expect(screen.queryByText(/Looking back/)).toBeNull();
      await act(async () => fireEvent.click(laneBar().getByRole("button", { name: "Review" })));
      await waitFor(() => expect(where()).toBe("/"));
      expect(forYou).toHaveBeenCalledTimes(2);
      const list = document.querySelector("main > div:last-child")!;
      expect(list.children).toHaveLength(0);
      expect(screen.queryByText(/Nothing is waiting/)).toBeNull();
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it("lands on a fresh For you after Accept, with the card as Ship · land on main from the first render (How to verify 3)", async () => {
    const firstRender: string[][] = [];
    function FirstRender() {
      const { items } = useForYou();
      const seen = useRef(false);
      if (!seen.current) {
        seen.current = true;
        firstRender.push(items.map(tagText));
      }
      return <ForYou />;
    }
    vi.spyOn(api, "forYou")
      .mockResolvedValueOnce({ chats: [], items: [entry("try-it", "tryit")] })
      .mockResolvedValueOnce({ chats: [], items: [entry("land", "ship")] });
    vi.spyOn(api, "accept").mockResolvedValue({} as never);
    open(tryItCard, { forYou: <FirstRender /> });
    await act(async () => fireEvent.click(laneBar().getByRole("button", { name: "Accept" })));
    await waitFor(() => expect(where()).toBe("/"));
    expect(firstRender).toEqual([["Ship · land on main"]]);
    expect(screen.getByText("Ship · land on main")).toBeInTheDocument();
  });

  it("stays on the card with the refusal when Land on main is refused (How to verify 4)", async () => {
    const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [entry("land", "ship")] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(cleanPlan);
    const land = vi
      .spyOn(api, "land")
      .mockRejectedValue(new Error("The card's worktree has uncommitted work. Commit it, or discard it and land."));
    open({ ...detail, lane: "ship" });
    const button = await laneBar().findByRole("button", { name: "Land on main" });
    await waitFor(() => expect(button).toBeEnabled());
    await act(async () => fireEvent.click(button));
    expect(land).toHaveBeenCalledWith("c1");
    expect(await laneBar().findByRole("alert")).toHaveTextContent("uncommitted work");
    expect(where()).toBe("/cards/c1");
    expect(forYou).toHaveBeenCalledTimes(1);
  });

  it("stays on a card opened from the board or a typed address (How to verify 5)", async () => {
    for (const state of [null, undefined, { from: "board" }]) {
      const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [entry("your-turn", "refine")] });
      const good = vi.spyOn(api, "good").mockResolvedValue({} as never);
      open(refineCard, { state });
      await act(async () => fireEvent.click(laneBar().getByRole("button", { name: "Good · on to Mockup" })));
      expect(good).toHaveBeenCalledTimes(1);
      expect(where()).toBe("/cards/c1");
      expect(forYou).toHaveBeenCalledTimes(1);
      cleanup();
      vi.restoreAllMocks();
    }
  });

  const mockupCard: CardDetail = {
    ...detail,
    lane: "mockup",
    mockup: { folder: "docs/mockups/c1", current: { kind: "pages", page: "docs/mockups/c1/index.html" }, kept: null, files: ["index.html"] },
  };
  const goesBack: { action: string; card: CardDetail; call: keyof typeof api; args: unknown[]; before?: () => void }[] = [
    { action: "Good · skip to Spec", card: refineCard, call: "good", args: ["c1", { skipMockup: true }] },
    { action: "Good · keep in docs/mockups", card: mockupCard, call: "good", args: ["c1", { keep: true }] },
    { action: "Good · don't keep", card: mockupCard, call: "good", args: ["c1", { keep: false }] },
    { action: "Sign off", card: { ...specCard, spec: { ...specCard.spec!, review: "fresh" } }, call: "signoff", args: ["c1"] },
    { action: "Resume", card: { ...detail, lane: "plan", paused: true }, call: "resume", args: ["c1"] },
    {
      action: "Send back",
      card: tryItCard,
      call: "feedback",
      args: ["c1", "The label overlaps."],
      before: () =>
        fireEvent.change(screen.getByRole("combobox", { name: "What you found" }), { target: { value: "The label overlaps." } }),
    },
    { action: "Retry", card: { ...tryItCard, chat: [errorLine("retry")] }, call: "retry", args: ["c1"] },
    { action: "Land on main", card: { ...detail, lane: "ship" }, call: "land", args: ["c1"] },
    { action: "Back to Try it", card: { ...detail, lane: "ship" }, call: "backToTryIt", args: ["c1"] },
    { action: "Retry", card: { ...detail, lane: "plan", chat: [errorLine("retry", "back-to-spec")] }, call: "retry", args: ["c1"] },
    { action: "Back to Spec", card: { ...detail, lane: "build", chat: [errorLine("retry", "back-to-spec")] }, call: "backToSpec", args: ["c1"] },
    { action: "Back to Build", card: { ...detail, lane: "check", chat: [errorLine("back-to-build", "move-on")] }, call: "backToBuild", args: ["c1"] },
    { action: "Move on", card: { ...detail, lane: "check", chat: [errorLine("back-to-build", "move-on")] }, call: "moveOn", args: ["c1"] },
    { action: "Review", card: { ...specCard, chat: [errorLine("review")] }, call: "review", args: ["c1"] },
  ];

  it.each(goesBack)("goes back to For you after $action in $card.lane", async ({ action, card, call, args, before }) => {
    const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    const spy = vi.spyOn(api, call as "retry").mockResolvedValue({} as never);
    vi.spyOn(api, "shipPlan").mockResolvedValue(cleanPlan);
    open(card);
    before?.();
    const buttons = await screen.findAllByRole("button", { name: action });
    // Review on a Spec card with an error line shows twice: the bar's and the line's. The line's is the last.
    const button = buttons.at(-1)!;
    await waitFor(() => expect(button).toBeEnabled());
    await act(async () => fireEvent.click(button));
    expect(spy).toHaveBeenCalledWith(...args);
    await waitFor(() => expect(where()).toBe("/"));
    expect(forYou).toHaveBeenCalledTimes(2);
  });

  it("goes back to For you after Discard them and land", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue({ ...cleanPlan, uncommitted: ["?? notes.txt"] });
    const land = vi.spyOn(api, "land").mockResolvedValue({ ok: true });
    open({ ...detail, lane: "ship" });
    const button = await laneBar().findByRole("button", { name: "Discard them and land" });
    await waitFor(() => expect(button).toBeEnabled());
    await act(async () => fireEvent.click(button));
    expect(land).toHaveBeenCalledWith("c1", { discard: true });
    await waitFor(() => expect(where()).toBe("/"));
  });

  // docs/changelog/2026-12-24-prepare-again-discards-files.md
  it("lists the files and asks before Discard them, prepare again & land", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue({ ...cleanPlan, uncommitted: ["?? left.log"] });
    const land = vi.spyOn(api, "land").mockResolvedValue({ ok: true });
    const line = {
      kind: "error" as const, id: "e1", at: "2026-12-24T08:00:00.000Z", message: "The tests didn't finish.",
      actions: ["prepare-and-land" as const, "retry" as const, "back-to-build" as const],
    };
    open({ ...detail, lane: "ship", chat: [line] });
    const name = "Discard them, prepare again & land";
    const button = await laneBar().findByRole("button", { name });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(land).not.toHaveBeenCalled();
    const row = within(laneBar().getByRole("group", { name: `Confirm ${name}` }));
    expect(row.getByText("?? left.log")).toBeTruthy();
    await act(async () => fireEvent.click(row.getByRole("button", { name })));
    expect(land).toHaveBeenCalledWith("c1", { discard: true, prepare: true });
  });

  it("stays on the card after Stop, Send, answering a question and Try it's app Start", async () => {
    const question: PendingItem = {
      id: "q1",
      kind: "question",
      questions: [{ question: "Round up or down?", header: "Size", multiSelect: false, options: [{ label: "Up", description: "" }] }],
    };
    const setupDone: CardDetail["setup"] = {
      status: "done",
      reason: null,
      copied: [],
      leftOut: [],
      installed: "npm ci",
      start: [{ what: "app", command: "npm run dev", dir: ".", port: 5230, url: "http://localhost:5230" }],
      test: "npm test",
      shared: [],
      notes: "", data: null,
    };
    const cases: {
      name: string;
      card: CardDetail;
      prepare?: () => void;
      press: () => void;
      spy: () => ReturnType<typeof vi.spyOn>;
    }[] = [
      {
        name: "Stop in a running Plan card's footer",
        card: { ...detail, lane: "plan", state: "working", turnRunning: true },
        press: () => fireEvent.click(laneBar().getByRole("button", { name: "Stop" })),
        spy: () => vi.spyOn(api, "stop").mockResolvedValue({} as never),
      },
      {
        name: "Stop beside Send in Refine",
        card: { ...refineCard, state: "working", turnRunning: true },
        press: () => fireEvent.click(sendRow().getByRole("button", { name: "Stop" })),
        spy: () => vi.spyOn(api, "stop").mockResolvedValue({} as never),
      },
      {
        name: "Send in Refine's chat",
        card: refineCard,
        prepare: () =>
          fireEvent.change(screen.getByRole("combobox", { name: "Your reply" }), { target: { value: "Per printer." } }),
        press: () => fireEvent.click(screen.getByRole("button", { name: "Send" })),
        spy: () => vi.spyOn(api, "sendMessage").mockResolvedValue({} as never),
      },
      {
        name: "answering a pending question",
        card: { ...detail, lane: "plan", pending: question },
        prepare: () => fireEvent.click(screen.getByRole("button", { name: "Up" })),
        press: () => fireEvent.click(screen.getByRole("button", { name: "Send" })),
        spy: () => vi.spyOn(api, "answer").mockResolvedValue({} as never),
      },
      {
        name: "Try it's app Start",
        card: { ...tryItCard, setup: setupDone },
        press: () => fireEvent.click(screen.getByRole("button", { name: "Start" })),
        spy: () => vi.spyOn(api, "appStart").mockResolvedValue({} as never),
      },
    ];
    for (const { name, card, prepare, press, spy } of cases) {
      const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
      const called = spy();
      open(card);
      prepare?.();
      await act(async () => press());
      expect(called, name).toHaveBeenCalled();
      await act(async () => {});
      expect(where(), name).toBe("/cards/c1");
      expect(forYou, name).toHaveBeenCalledTimes(1);
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it("doesn't go back when Good's answer arrives after you went to another page or card", async () => {
    for (const elsewhere of ["/board", "/cards/c2"]) {
      const answered = deferred<unknown>();
      const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
      vi.spyOn(api, "good").mockReturnValue(answered.promise as never);
      open(refineCard);
      await act(async () => fireEvent.click(laneBar().getByRole("button", { name: "Good · on to Mockup" })));
      act(() => go(elsewhere));
      await act(async () => answered.resolve({}));
      await act(async () => {});
      expect(where(), elsewhere).toBe(elsewhere);
      expect(forYou, elsewhere).toHaveBeenCalledTimes(1);
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it("doesn't go back when the list's reload arrives after you went to another page or card", async () => {
    for (const elsewhere of ["/board", "/cards/c2"]) {
      const reloaded = deferred<ForYouResponse>();
      vi.spyOn(api, "forYou").mockResolvedValueOnce({ chats: [], items: [] }).mockReturnValueOnce(reloaded.promise);
      vi.spyOn(api, "good").mockResolvedValue({} as never);
      open(refineCard);
      await act(async () => fireEvent.click(laneBar().getByRole("button", { name: "Good · on to Mockup" })));
      expect(where()).toBe("/cards/c1");
      act(() => go(elsewhere));
      await act(async () => reloaded.resolve({ items: [], chats: [] }));
      expect(where(), elsewhere).toBe(elsewhere);
      cleanup();
      vi.restoreAllMocks();
    }
  });
});

// docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md
describe("the lane bar and the Send row", () => {
  const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const clean: ShipPlan = {
    base: "origin/main", uncommitted: [], unpushed: 0, tests: "npm test", noTestsReason: null, checkoutBlocks: false, wouldQueue: null,
  };
  const err = (...actions: ErrorAction[]) =>
    ({ kind: "error", id: "e1", at: "t", message: "The turn failed.", actions }) as const;
  const refine: CardDetail = { ...detail, lane: "refine", chat: [chat("product-owner", "Ready.", "p1")] };

  it("Refine (How to verify 1): Good sits above the Brief in the bar and in the Send row", () => {
    show({ ...refine });
    const group = screen.getByRole("group", { name: "Lane actions" });
    expect(before(group, screen.getByRole("heading", { name: "Brief" }))).toBe(true);
    expect(group.closest("section")).toBeNull();
    for (const place of [laneBar(), sendRow()]) {
      expect(place.getByRole("button", { name: "Good · on to Mockup" })).toBeEnabled();
      expect(place.getByRole("button", { name: "Good · skip to Spec" })).toBeEnabled();
    }
  });

  it("Refine with a turn running: both places show Stop and greyed Goods with their reason", () => {
    show({ ...refine, state: "working", turnRunning: true });
    // The reason line sits under the Send row, inside the same form.
    const form = within(screen.getByRole("button", { name: "Send" }).closest("form")!);
    for (const place of [laneBar(), form]) {
      expect(place.getByRole("button", { name: "Stop" })).toBeInTheDocument();
      expect(place.getByRole("button", { name: "Good · on to Mockup" })).toBeDisabled();
      expect(place.getByRole("button", { name: "Good · skip to Spec" })).toBeDisabled();
      expect(place.getByText("Wait for the product owner to finish")).toBeInTheDocument();
    }
  });

  describe("Spec (How to verify 2)", () => {
    const spec = specCard.spec!;

    it("puts the review state and the three buttons in the bar, outside the Spec panel, and in the Send row", () => {
      show({ ...specCard });
      const group = screen.getByRole("group", { name: "Lane actions" });
      const panel = screen.getByRole("heading", { name: "Spec" }).closest("section")!;
      expect(panel.contains(group)).toBe(false);
      expect(laneBar().getByRole("status")).toHaveTextContent("No review yet");
      for (const place of [laneBar(), sendRow()]) {
        for (const name of ["Review", "Review & sign off", "Sign off"]) {
          expect(place.getByRole("button", { name })).toBeInTheDocument();
        }
      }
      // The state line is the bar's alone.
      expect(screen.getAllByRole("status")).toHaveLength(1);
    });

    it("draws neither the review state nor the three buttons before the spec is written, and offers only Stop, Retry and Back", () => {
      for (const early of [{ ...spec, text: null }, null]) {
        show({ ...specCard, spec: early });
        // Idle, the bar holds only Back to Refine (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md).
        expect(laneBar().getAllByRole("button").map((b) => b.textContent)).toEqual(["Back to Refine"]);
        expect(laneBar().getByRole("button", { name: "Back to Refine" })).toBeEnabled();
        expect(screen.queryByRole("status")).toBeNull();
        for (const name of ["Review", "Review & sign off", "Sign off", "Park"]) {
          expect(screen.queryByRole("button", { name })).toBeNull();
        }
        cleanup();
      }
      show({ ...specCard, spec: { ...spec, text: null }, state: "working", turnRunning: true });
      expect(laneBar().getAllByRole("button").map((b) => b.textContent)).toEqual(["Back to Refine", "Stop"]);
      expect(laneBar().getByRole("button", { name: "Back to Refine" })).toBeDisabled();
      expect(screen.queryByRole("button", { name: "Park" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Review" })).toBeNull();
      expect(screen.queryByRole("status")).toBeNull();
      cleanup();
      show({ ...specCard, spec: { ...spec, text: null }, chat: [err("retry")] });
      expect(laneBar().getByRole("button", { name: "Retry" })).toBeInTheDocument();
      expect(laneBar().queryByRole("button", { name: "Review" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Park" })).toBeNull();
    });

    it("offers Back to Mockup beside Back to Refine before the spec is written, for a card that had a mockup, in the bar and the Send row", () => {
      const mockup = { folder: "docs/mockups/c1", current: { kind: "pages" as const, page: "docs/mockups/c1/index.html" }, kept: true, files: ["index.html"] };
      show({ ...specCard, spec: { ...spec, text: null }, mockup });
      for (const place of [laneBar(), sendRow()]) {
        expect(place.getByRole("button", { name: "Back to Mockup" })).toBeEnabled();
        expect(place.getByRole("button", { name: "Back to Refine" })).toBeEnabled();
      }
      cleanup();
      show({ ...specCard, spec: { ...spec, text: null }, mockup, signedOff: true });
      expect(screen.queryByRole("button", { name: "Back to Mockup" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Back to Refine" })).toBeNull();
    });

    it("keeps the bar and the Spec panel's title out of the spec's scrolling body", () => {
      show({ ...specCard });
      const panel = screen.getByRole("heading", { name: "Spec" }).closest("section")!;
      const text = screen.getByRole("heading", { name: "The spec" });
      const body = [...panel.children].find((child) => child.contains(text))!;
      expect(body).toBeDefined();
      expect(body.contains(screen.getByRole("group", { name: "Lane actions" }))).toBe(false);
      expect(body.contains(screen.getByRole("heading", { name: "Spec" }))).toBe(false);
    });
  });

  describe("Try it (How to verify 3)", () => {
    const tryit: CardDetail = {
      ...specCard,
      lane: "tryit",
      spec: { ...specCard.spec!, text: "# T\n\n## Outcome\n\n- You get a button\n", review: "fresh" },
      chat: [chat("spec-writer", "Reading your words.", "t1")],
      setup: {
        status: "done", reason: null, copied: [], leftOut: [], installed: "npm ci",
        start: [{ what: "app", command: "npm run dev", dir: ".", port: 5230, url: "http://localhost:5230" }],
        test: "npm test", shared: [], notes: "", data: null,
      },
      apps: [{ what: "app", port: 5230, url: "http://localhost:5230", state: "running", reason: null, output: [], devicePort: null, deviceReason: null }],
      check: { round: 1, summary: "All fine", bugs: [], smallBugs: [], tester: null },
      build: { summary: "Built it", departures: [], files: [] } as CardDetail["build"],
      plan: { summary: "The plan", steps: [], chunks: [], tests: [] } as unknown as CardDetail["plan"],
    };

    it("puts your call on the left and the bar, the app, the Test guide, Check, Build and Plan on the right", () => {
      show(tryit);
      const left = screen.getByRole("heading", { name: "Your call" }).closest("section")!;
      expect(within(left).getByText("Reading your words.")).toBeInTheDocument();
      expect(within(left).getByRole("combobox", { name: "What you found" })).toBeInTheDocument();
      expect(within(left).getByRole("button", { name: "Send back" })).toBeInTheDocument();
      expect(within(left).getByRole("button", { name: "Accept" })).toBeInTheDocument();
      const group = screen.getByRole("group", { name: "Lane actions" });
      expect(left.contains(group)).toBe(false);
      const link = screen.getByRole("link", { name: "http://localhost:5230" });
      const guide = screen.getByRole("heading", { name: "Test guide" });
      const h2 = (name: string) => screen.getByRole("heading", { level: 2, name });
      expect(left.contains(link)).toBe(false);
      expect(left.contains(guide)).toBe(false);
      const order = [group, link, guide, h2("Check"), h2("Build"), h2("Plan")];
      for (let i = 0; i < order.length - 1; i++) expect(before(order[i]!, order[i + 1]!), `step ${i}`).toBe(true);
      expect(laneBar().getByRole("button", { name: "Accept" })).toBeEnabled();
    });

    it("while the seeder runs, shows Stop on the bar and greys Send back and Accept with its line", () => {
      const seed = { state: "running" as const, reason: null, summary: null, made: [], where: null, rules: [], startedAt: null, endedAt: null, laterVisit: false, lane: "tryit" as const, changed: [] };
      show({ ...tryit, seed, turnRunning: true });
      expect(laneBar().getByRole("button", { name: "Stop" })).toBeEnabled();
      expect(laneBar().getByRole("button", { name: "Accept" })).toBeDisabled();
      expect(laneBar().getByRole("button", { name: "Send back" })).toBeDisabled();
      expect(screen.getAllByText("The seeder is preparing the test data. Wait for it, or Stop it to try the app as it is.").length).toBeGreaterThan(0);
    });

    it("enables Send back in both the bar and the footer once you type", async () => {
      show(tryit);
      const left = within(screen.getByRole("heading", { name: "Your call" }).closest("section")!);
      expect(laneBar().getByRole("button", { name: "Send back" })).toBeDisabled();
      expect(left.getByRole("button", { name: "Send back" })).toBeDisabled();
      await userEvent.type(left.getByRole("combobox", { name: "What you found" }), "It crashes");
      expect(laneBar().getByRole("button", { name: "Send back" })).toBeEnabled();
      expect(left.getByRole("button", { name: "Send back" })).toBeEnabled();
    });

    it("says the keeper is reading once, in the log, with your words in the box's place", () => {
      show({
        ...tryit,
        turnRunning: true,
        sendBack: { text: "The slider should be a dropdown." },
        chat: [chat("hive", "The spec keeper is reading your feedback.", "n1")],
      });
      const left = within(screen.getByRole("heading", { name: "Your call" }).closest("section")!);
      expect(left.getAllByText(/The spec keeper is reading your feedback/)).toHaveLength(1);
      expect(left.getByText("The slider should be a dropdown.")).toBeInTheDocument();
      expect(left.queryByRole("combobox", { name: "What you found" })).toBeNull();
    });

    it("sends the words from the bar's Send back too", async () => {
      const feedback = vi.spyOn(api, "feedback").mockResolvedValue({} as never);
      show(tryit);
      await userEvent.type(screen.getByRole("combobox", { name: "What you found" }), "It crashes");
      await userEvent.click(laneBar().getByRole("button", { name: "Send back" }));
      expect(feedback).toHaveBeenCalledWith("c1", "It crashes");
      await waitFor(() => expect(screen.getByRole("combobox", { name: "What you found" })).toHaveValue(""));
    });
  });

  describe("Accept & land on main reads the plan first", () => {
    const plan: ShipPlan = {
      base: "origin/main", uncommitted: [], unpushed: 0, tests: "npm test", noTestsReason: null, checkoutBlocks: false, wouldQueue: null,
    };
    const landBtn = () => laneBar().getByRole("button", { name: "Accept & land on main" });
    const tryItCard: CardDetail = { ...detail, lane: "tryit", chat: [] };

    it("sends { land: true } at once for a clean plan, with no question", async () => {
      vi.spyOn(api, "shipPlan").mockResolvedValue(plan);
      const accept = vi.spyOn(api, "accept").mockResolvedValue({} as never);
      show(tryItCard);
      await userEvent.click(landBtn());
      await waitFor(() => expect(accept).toHaveBeenCalledWith("c1", { land: true }));
      expect(screen.queryByRole("group", { name: "Confirm Accept & land on main" })).toBeNull();
    });

    it("asks with the fresh files when the plan was clean at load, and both choices send their bodies", async () => {
      const shipPlan = vi.spyOn(api, "shipPlan").mockResolvedValue(plan);
      const accept = vi.spyOn(api, "accept").mockResolvedValue({} as never);
      show(tryItCard);
      await waitFor(() => expect(shipPlan).toHaveBeenCalled());
      shipPlan.mockResolvedValue({ ...plan, uncommitted: ["?? after.png"] });
      await userEvent.click(landBtn());
      const row = within(await screen.findByRole("group", { name: "Confirm Accept & land on main" }));
      expect(row.getByText("?? after.png")).toBeInTheDocument();
      expect(row.getByText(/what the app and its test data wrote while you tried it/)).toBeInTheDocument();
      expect(accept).not.toHaveBeenCalled();
      await userEvent.click(row.getByRole("button", { name: "Commit them and land" }));
      await waitFor(() => expect(accept).toHaveBeenCalledWith("c1", { land: true, commit: true }));
      await userEvent.click(landBtn());
      await userEvent.click(within(await screen.findByRole("group", { name: "Confirm Accept & land on main" })).getByRole("button", { name: "Discard them and land" }));
      await waitFor(() => expect(accept).toHaveBeenLastCalledWith("c1", { land: true, discard: true }));
    });

    it("reloads the plan after a refusal for files, so the next press asks", async () => {
      const shipPlan = vi.spyOn(api, "shipPlan").mockResolvedValue(plan);
      const accept = vi.spyOn(api, "accept").mockRejectedValue(new Error("The card's worktree has uncommitted files that wouldn't land."));
      show(tryItCard);
      await waitFor(() => expect(shipPlan).toHaveBeenCalled());
      shipPlan.mockResolvedValue({ ...plan, uncommitted: ["?? x.log"] });
      shipPlan.mockResolvedValueOnce(plan);
      // The press reads the plan (clean), sends, and is refused; the refusal reads it again.
      await userEvent.click(landBtn());
      await waitFor(() => expect(accept).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(shipPlan.mock.calls.length).toBeGreaterThan(2));
      await userEvent.click(landBtn());
      expect(await screen.findByRole("group", { name: "Confirm Accept & land on main" })).toBeInTheDocument();
      expect(accept).toHaveBeenCalledTimes(1);
    });
  });

  describe("Ship (How to verify 4)", () => {
    const ship: CardDetail = { ...detail, lane: "ship", chat: [chat("spec-writer", "Landing it.", "l1")] };

    it("puts the framed Landing chat on the left, and Land on main and Back to Try it in the bar above what landing will do", async () => {
      vi.spyOn(api, "shipPlan").mockResolvedValue(clean);
      show(ship);
      const will = await screen.findByRole("heading", { name: "Land on main will:" });
      const left = screen.getByRole("heading", { name: "Landing" }).closest("section")!;
      expect(left.contains(screen.getByRole("log"))).toBe(true);
      expect(screen.getByRole("log").closest("[data-framed]")).not.toBeNull();
      const group = screen.getByRole("group", { name: "Lane actions" });
      expect(left.contains(group)).toBe(false);
      expect(laneBar().getByRole("button", { name: "Land on main" })).toBeInTheDocument();
      expect(laneBar().getByRole("button", { name: "Back to Try it" })).toBeInTheDocument();
      expect(before(group, will)).toBe(true);
      expect(left.contains(will)).toBe(false);
    });

    it("says a queued card's place in the bar", async () => {
      vi.spyOn(api, "shipPlan").mockResolvedValue(clean);
      show({ ...ship, state: "working", queuePlace: 2 });
      await screen.findByRole("heading", { name: "Land on main will:" });
      expect(laneBar().getByText("Queued to land on main.")).toBeInTheDocument();
      expect(laneBar().getByRole("button", { name: "Land on main" })).toBeDisabled();
      expect(laneBar().getByRole("button", { name: "Leave the queue" })).toBeEnabled();
    });

    it("greys Land on main with uncommitted work and offers Discard them and land in the bar", async () => {
      vi.spyOn(api, "shipPlan").mockResolvedValue({ ...clean, uncommitted: ["?? notes.txt"] });
      show(ship);
      await screen.findByText("?? notes.txt");
      expect(laneBar().getByRole("button", { name: "Land on main" })).toBeDisabled();
      expect(laneBar().getByRole("button", { name: "Commit them and land" })).toBeEnabled();
      expect(laneBar().getByRole("button", { name: "Discard them and land" })).toBeEnabled();
      expect(laneBar().getByText("Uncommitted work in the card's worktree won't land.")).toBeInTheDocument();
      expect(screen.getByText("Uncommitted files in the card's worktree won't land unless you commit them:")).toBeInTheDocument();
    });

    it("looks back at Try it with your call on the left and the Test guide and amendments on the right, nothing to press", () => {
      const card: CardDetail = {
        ...specCard,
        lane: "ship",
        pastChats: { tryit: [chat("you", "The label overlaps.", "y1")] },
        history: {
          ...emptyHistory,
          tryit: [
            { kind: "accepted" },
            { kind: "amendment", amendment },
            { kind: "feedback", text: "first" },
          ],
        },
      };
      page(card, "/cards/c1?lane=tryit");
      const left = screen.getByRole("heading", { name: "Your call" }).closest("section")!;
      expect(within(left).getByText("The label overlaps.")).toBeInTheDocument();
      expect(within(left).getByText("Accepted")).toBeInTheDocument();
      expect(within(left).getByRole("heading", { name: "Amendment 1" })).toBeInTheDocument();
      expect(within(left).getByText("Make it per printer")).toBeInTheDocument();
      expect(within(left).getByText("Feedback 1")).toBeInTheDocument();
      const right = screen.getByRole("heading", { level: 2, name: "Try it" }).closest("section")!;
      expect(within(right).getByRole("heading", { name: "Test guide" })).toBeInTheDocument();
      expect(within(right).getByText("Settings are now per printer.")).toBeInTheDocument();
      expect(within(right).getByText("signed off on its own, review skipped")).toBeInTheDocument();
      expect(within(right).queryByText("Make it per printer")).toBeNull();
      expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Card menu"]);
    });
  });

  describe("Ideas", () => {
    const idea = { lane: "ideas" as const, ideaTitle: "Bigger font", ideaText: "Make it bigger.", chat: [] };

    it("has Start in the bar, not inside the Idea panel", () => {
      show(idea);
      const panel = screen.getByRole("heading", { name: "Idea" }).closest("section")!;
      expect(laneBar().getByRole("button", { name: "Start" })).toBeEnabled();
      expect(within(panel).queryByRole("button", { name: "Start" })).toBeNull();
    });

    it("greys Start with its reason when the title or the text is empty", async () => {
      show(idea);
      await userEvent.clear(screen.getByRole("textbox", { name: "Title" }));
      expect(laneBar().getByRole("button", { name: "Start" })).toBeDisabled();
      expect(laneBar().getByText("The idea needs a title and a text.")).toBeInTheDocument();
      await userEvent.type(screen.getByRole("textbox", { name: "Title" }), "New");
      expect(laneBar().getByRole("button", { name: "Start" })).toBeEnabled();
      await userEvent.clear(screen.getByRole("combobox", { name: "Idea" }));
      expect(laneBar().getByRole("button", { name: "Start" })).toBeDisabled();
      expect(laneBar().getByText("The idea needs a title and a text.")).toBeInTheDocument();
    });

    describe("waiting for another card", () => {
      const options = [{ id: "w1", title: "Phase 1", lane: "build" as const, loop: false }];
      const link = (lane: CardDetail["lane"] | null, title: string | null = "Phase 1") => ({ id: "w1", title, lane });

      it("greys Start with its reason as soon as a card is picked, before saving, and lifts it for Nothing", async () => {
        vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
        show(idea);
        await screen.findByRole("option", { name: "Phase 1" });
        expect(laneBar().getByRole("button", { name: "Start" })).toBeEnabled();
        await userEvent.selectOptions(screen.getByLabelText("Waits for"), "w1");
        expect(laneBar().getByRole("button", { name: "Start" })).toBeDisabled();
        expect(laneBar().getByText("Start waits until “Phase 1” is on main.")).toBeInTheDocument();
        await userEvent.selectOptions(screen.getByLabelText("Waits for"), "");
        expect(laneBar().getByRole("button", { name: "Start" })).toBeEnabled();
      });

      it("follows the live link: once the card it waits for lands, Start and the picker's note say so without a reload", async () => {
        const waitOptions = vi.spyOn(api, "waitOptions").mockResolvedValue({ options: [{ ...options[0]!, lane: "ship" }] });
        const view = (lane: CardDetail["lane"]) => (
          <MemoryRouter>
            <LaneView live={{ detail: { ...detail, ...idea, waitsFor: link(lane) }, streaming: "", activity: null, activityWait: false }} onMoved={() => {}} />
          </MemoryRouter>
        );
        const { rerender } = render(view("ship"));
        await screen.findByRole("option", { name: "Phase 1" });
        expect(laneBar().getByRole("button", { name: "Start" })).toBeDisabled();
        expect(screen.getByText("Start waits until “Phase 1” is on main. It's in Ship now.")).toBeInTheDocument();

        // The card it waits for lands: the idea's card.updated brings the link in Done, as useCardLive merges it.
        waitOptions.mockResolvedValue({ options: [{ ...options[0]!, lane: "done" }] });
        rerender(view("done"));
        expect(laneBar().getByRole("button", { name: "Start" })).toBeEnabled();
        expect(screen.getByText("✓ Phase 1 is on main")).toBeInTheDocument();
        await waitFor(() => expect(waitOptions).toHaveBeenCalledTimes(2));
      });

      it("Save sends the pick with the title and text", async () => {
        vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
        const save = vi.spyOn(api, "updateIdea").mockResolvedValue({} as never);
        show(idea);
        await screen.findByRole("option", { name: "Phase 1" });
        await userEvent.selectOptions(screen.getByLabelText("Waits for"), "w1");
        await userEvent.click(screen.getByRole("button", { name: "Save" }));
        expect(save).toHaveBeenCalledWith("c1", { title: "Bigger font", text: "Make it bigger.", waitsFor: "w1" });
      });

      it("Start saves a changed pick first, then moves the card, once the pick is cleared", async () => {
        vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
        const order: string[] = [];
        vi.spyOn(api, "updateIdea").mockImplementation(async (_id, body) => {
          order.push(`save ${String(body.waitsFor)}`);
          return {} as never;
        });
        vi.spyOn(api, "moveCard").mockImplementation(async () => {
          order.push("move");
          return undefined;
        });
        show({ ...idea, waitsFor: link("done") });
        await screen.findByRole("option", { name: "Phase 1" });
        await userEvent.selectOptions(screen.getByLabelText("Waits for"), "");
        await userEvent.click(laneBar().getByRole("button", { name: "Start" }));
        expect(order).toEqual(["save null", "move"]);
      });

      describe("the line under the title", () => {
        beforeEach(() => {
          vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
        });
        const onPage = (over: Partial<CardDetail>) => page({ ...specCard, pastChats: {}, ...over }, "/cards/c1");

        it("in Ideas: Waits for with the lane, or ✓ is on main once it landed, or ✓ the card it waited for", () => {
          onPage({ lane: "ideas", waitsFor: link("build") });
          expect(screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "Waits for Phase 1 Build")).toBeInTheDocument();
          expect(screen.getAllByRole("link", { name: "Phase 1" })[0]).toHaveAttribute("href", "/cards/w1");
          cleanup();
          onPage({ lane: "ideas", waitsFor: link("done") });
          // The line under the title, not the Idea panel picker's note, which says it too.
          expect(screen.getAllByText(/✓ .*is on main/).find((el) => el.tagName === "SPAN")).toHaveTextContent("✓ Phase 1 is on main");
          cleanup();
          onPage({ lane: "ideas", waitsFor: link(null, null) });
          expect(screen.getAllByText("✓ The card it waited for is on main").find((el) => el.tagName === "SPAN")).toBeDefined();
        });

        it("after Start: Waited for, with ✓ on main or the lane; nothing when the card is gone", () => {
          onPage({ lane: "refine", waitsFor: link("done") });
          expect(screen.getByText(/^Waited for/)).toHaveTextContent("Waited for Phase 1 ✓ on main");
          cleanup();
          onPage({ lane: "refine", waitsFor: link("build") });
          expect(screen.getByText(/^Waited for/)).toHaveTextContent("Waited for Phase 1 Build");
          cleanup();
          onPage({ lane: "refine", waitsFor: link(null, null) });
          expect(screen.queryByText(/Waited for/)).toBeNull();
        });

        it("while ideas wait for it: names the direct ones as links and counts the rest", () => {
          const waitedBy = [
            { id: "a", title: "Phase 2", through: null },
            { id: "b", title: "Side idea", through: null },
            { id: "c", title: "Phase 3", through: { id: "a", title: "Phase 2" } },
            { id: "d", title: "Phase 4", through: { id: "c", title: "Phase 3" } },
          ];
          onPage({ lane: "build", waitedBy });
          expect(screen.getByText(/^Waiting for this card/)).toHaveTextContent(
            "Waiting for this card: Phase 2, Side idea · 2 more after them",
          );
          expect(screen.getByRole("link", { name: "Phase 2" })).toHaveAttribute("href", "/cards/a");
          cleanup();
          onPage({ lane: "build", waitedBy: waitedBy.slice(0, 1) });
          expect(screen.getByText(/^Waiting for this card/)).toHaveTextContent("Waiting for this card: Phase 2");
          expect(screen.queryByText(/more after them/)).toBeNull();
        });
      });
    });

    it("starts without saving when nothing changed", async () => {
      const save = vi.spyOn(api, "updateIdea").mockResolvedValue({} as never);
      const move = vi.spyOn(api, "moveCard").mockResolvedValue(undefined);
      show(idea);
      await userEvent.click(laneBar().getByRole("button", { name: "Start" }));
      expect(save).not.toHaveBeenCalled();
      expect(move).toHaveBeenCalledWith("c1", { lane: "refine" });
    });

    it("saves unsaved edits first, then moves the card", async () => {
      const order: string[] = [];
      vi.spyOn(api, "updateIdea").mockImplementation(async () => {
        order.push("save");
        return {} as never;
      });
      vi.spyOn(api, "moveCard").mockImplementation(async () => {
        order.push("move");
        return undefined;
      });
      show(idea);
      await userEvent.type(screen.getByRole("combobox", { name: "Idea" }), " More.");
      await userEvent.click(laneBar().getByRole("button", { name: "Start" }));
      expect(order).toEqual(["save", "move"]);
    });

    it("doesn't move the card when the save fails, and shows the error in the bar", async () => {
      vi.spyOn(api, "updateIdea").mockRejectedValue(new Error("Disk full"));
      const move = vi.spyOn(api, "moveCard").mockResolvedValue(undefined);
      show(idea);
      await userEvent.type(screen.getByRole("combobox", { name: "Idea" }), " More.");
      await userEvent.click(laneBar().getByRole("button", { name: "Start" }));
      expect(await laneBar().findByRole("alert")).toHaveTextContent("Disk full");
      expect(move).not.toHaveBeenCalled();
    });

    it("shows a failed move in the bar", async () => {
      vi.spyOn(api, "moveCard").mockRejectedValue(new Error("Branch exists"));
      show(idea);
      await userEvent.click(laneBar().getByRole("button", { name: "Start" }));
      expect(await laneBar().findByRole("alert")).toHaveTextContent("Branch exists");
    });
  });

  describe("Mockup, Plan, Build and Check", () => {
    const named = { folder: "docs/mockups/c1", current: { kind: "pages" as const, page: "docs/mockups/c1/index.html" }, kept: null, files: ["index.html"] };
    const cases: { lane: CardDetail["lane"]; card: Partial<CardDetail>; panel: string }[] = [
      { lane: "mockup", card: { mockup: named }, panel: "Mockup" },
      { lane: "plan", card: { chat: [err("retry", "back-to-spec")] }, panel: "Plan" },
      { lane: "build", card: { chat: [err("retry", "back-to-spec")] }, panel: "Checklist" },
      { lane: "check", card: { chat: [err("back-to-build", "move-on")], check: { round: 1, summary: "S", bugs: [], smallBugs: [], tester: null } }, panel: "Check" },
    ];

    it.each(cases)("draws the bar at the top of $lane's right column", ({ lane, card, panel }) => {
      show({ lane, ...card });
      const group = screen.getByRole("group", { name: "Lane actions" });
      const wrapper = group.parentElement!;
      const column = wrapper.parentElement!;
      expect(column.firstElementChild).toBe(wrapper);
      expect(column.contains(screen.getByRole("heading", { level: 2, name: panel }))).toBe(true);
      const chatPanel = screen.getByRole("log").closest("section")!;
      expect(chatPanel.contains(group)).toBe(false);
    });

    it("draws no bar for a Build card waiting on a question", () => {
      const pending: PendingItem = {
        id: "q1",
        kind: "question",
        questions: [{ question: "Up or down?", header: "Size", multiSelect: false, options: [{ label: "Up", description: "" }] }],
      };
      show({ lane: "build", turnRunning: false, pending, chat: [] });
      expect(screen.queryByRole("group", { name: "Lane actions" })).toBeNull();
    });
  });
});

// docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md: Park is in the card's menu, not among the lane actions
describe("no Park among the lane actions", () => {
  const noPark = () => expect(screen.queryByRole("button", { name: "Park" })).toBeNull();

  it("draws none on a Refine card's lane bar or Send row", () => {
    show({ lane: "refine", turnRunning: false });
    expect(laneBar().getAllByRole("button").length).toBeGreaterThan(0);
    expect(sendRow().queryByRole("button", { name: "Park" })).toBeNull();
    noPark();
  });

  it("draws none on a Spec card's lane bar", () => {
    show({ ...specCard });
    expect(laneBar().queryByRole("button", { name: "Park" })).toBeNull();
    noPark();
  });

  it("draws none on a Try it card's Send back row", () => {
    show({ ...specCard, lane: "tryit", chat: [] });
    expect(screen.getAllByRole("button", { name: "Send back" }).length).toBeGreaterThan(0);
    noPark();
  });

  it.each(["plan", "build", "check"] as const)("draws no lane bar on a %s card with nothing running and no error line", (lane) => {
    show({ ...specCard, lane, turnRunning: false, state: "needs-you", chat: [] });
    expect(screen.queryByRole("group", { name: "Lane actions" })).toBeNull();
    noPark();
  });

  it("draws none in the phone's dock", () => {
    mockMedia({ [PHONE_QUERY]: true });
    for (const lane of ["refine", "tryit", "build"] as const) {
      page({ ...specCard, lane, turnRunning: false, chat: [] }, "/cards/c1");
      noPark();
      cleanup();
    }
  });
});

describe("a parked idea", () => {
  const parked = {
    lane: "ideas" as const, ideaTitle: "Bigger font", ideaText: "Make it bigger.", chat: [], pastChats: {},
    parks: [
      { lane: "refine" as const, branch: "hive/old", at: "2026-11-20T10:00:00Z" },
      { lane: "build" as const, branch: "hive/x", at: "2026-12-03T10:00:00Z" },
    ],
  };
  const text = "Parked from Build on 3 Dec. The work is kept on hive/x. Its brief and spec are in History.";
  const parkedLine = () => screen.getByText((_, el) => el?.tagName === "P" && el.textContent === text);

  it("says where it was parked from, above the Idea panel, with History linking to the card's History", () => {
    page({ ...specCard, ...parked }, "/cards/c1");
    const line = parkedLine();
    expect(within(line).getByRole("link", { name: "History" })).toHaveAttribute("href", "/cards/c1/history");
    const panel = screen.getByRole("heading", { name: "Idea" }).closest("section")!;
    expect(line.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says it on the phone too, where an idea with no chat has no tabs", () => {
    mockMedia({ [PHONE_QUERY]: true });
    page({ ...specCard, ...parked }, "/cards/c1");
    expect(parkedLine()).toBeInTheDocument();
  });

  it("is absent on an idea that was never parked", () => {
    page({ ...specCard, ...parked, parks: [] }, "/cards/c1");
    expect(screen.queryByText(/Parked from/)).toBeNull();
  });
});

describe("the reply box takes the cursor when you arrive (docs/specs/2026-12-01-cursor-in-the-reply-box-when-a-chat-open.md)", () => {
  const reply = () => screen.getByRole("combobox", { name: "Your reply" });
  const lane = (over: Partial<CardDetail>) => (
    <MemoryRouter>
      <LaneView live={{ detail: { ...detail, ...over }, streaming: "", activity: null, activityWait: false }} onMoved={() => {}} />
    </MemoryRouter>
  );

  it("empties the reply box of words left in it when the card changes lane, as after a / button partway through", () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const { rerender } = render(lane({ lane: "refine" }));
    fireEvent.change(reply(), { target: { value: "Looks good" } });
    expect(reply()).toHaveValue("Looks good");
    rerender(lane({ lane: "mockup", mockup: { folder: "docs/mockups/c1", current: null, kept: null, files: [] } }));
    expect(screen.getByRole("heading", { name: "Designer" })).toBeInTheDocument();
    expect(reply()).toHaveValue("");
  });

  it("follows the card to the new lane's reply box when it moves on while you're on its page", () => {
    const { rerender } = render(lane({ lane: "refine" }));
    expect(screen.getByRole("heading", { name: "Product owner" })).toBeInTheDocument();
    expect(reply()).toHaveFocus();
    // Good · on to Mockup: the button you pressed has focus when the card moves.
    act(() => laneBar().getByRole("button", { name: "Good · on to Mockup" }).focus());
    rerender(lane({ lane: "mockup", mockup: { folder: "docs/mockups/c1", current: null, kept: null, files: [] } }));
    expect(screen.getByRole("heading", { name: "Designer" })).toBeInTheDocument();
    expect(reply()).toHaveFocus();
    rerender(lane({ lane: "refine" }));
    act(() => laneBar().getByRole("button", { name: "Good · skip to Spec" }).focus());
    rerender(lane({ ...specCard, chat: [] }));
    expect(screen.getByRole("heading", { name: "Spec writer" })).toBeInTheDocument();
    expect(reply()).toHaveFocus();
  });

  it.each([
    ["Plan", { lane: "plan" }],
    ["Build", { lane: "build" }],
    ["Check", { lane: "check", check: { round: 1, summary: "S", bugs: [], smallBugs: [], tester: null } }],
    ["Ship", { lane: "ship" }],
    ["Done", { lane: "done", landed: { commit: "abcdef1234", subject: "Add it", base: "origin/main", remote: true, checkout: "updated" } }],
  ] as [string, Partial<CardDetail>][])("leaves focus alone in %s, which has no reply box", async (_name, over) => {
    vi.spyOn(api, "shipPlan").mockResolvedValue({
      base: "origin/main", uncommitted: [], unpushed: 0, tests: "npm test", noTestsReason: null, checkoutBlocks: false, wouldQueue: null,
    });
    render(lane(over));
    if (over.lane === "ship") await screen.findByRole("heading", { name: "Land on main will:" });
    expect(screen.queryByRole("combobox", { name: "Your reply" })).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it("leaves Try it's feedback box alone", () => {
    render(lane({ ...specCard, lane: "tryit", spec: { ...specCard.spec!, review: "fresh" }, chat: [] }));
    expect(screen.getByRole("combobox", { name: "What you found" })).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("gives a look-back no focus, and the lane's reply box the cursor when you go back to it", () => {
    page(specCard, "/cards/c1?lane=refine");
    expect(screen.getByText(/Looking back at Refine/)).toBeInTheDocument();
    expect(document.body).toHaveFocus();
    fireEvent.click(screen.getByRole("link", { name: "Back to Spec" }));
    expect(screen.getByRole("heading", { name: "Spec writer" })).toBeInTheDocument();
    expect(reply()).toHaveFocus();
  });
});

describe("Esc on the card page (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md)", () => {
  const running: CardDetail = { ...detail, lane: "refine", state: "working", turnRunning: true };

  it("lets the open ☰ menu take Esc first (How to verify 3), and stops the reply on the next", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    page(running, "/cards/c1");
    await userEvent.click(screen.getByRole("button", { name: "Card menu" }));
    expect(screen.getByRole("button", { name: "Delete card" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Delete card" })).toBeNull();
    expect(stop).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledWith("c1");
  });

  it("lets the Delete card question take Esc first, and stops the reply on the next", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    page(running, "/cards/c1");
    await userEvent.click(screen.getByRole("button", { name: "Card menu" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.getByRole("group", { name: "Delete this card" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Delete this card" })).toBeNull();
    expect(stop).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("puts nothing back after the card left the lane and came back (Back to Spec)", async () => {
    vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    const reviewed = { ...specCard.spec!, review: "fresh" as const };
    const lane = (over: Partial<CardDetail>) => (
      <MemoryRouter>
        <LaneView live={{ detail: { ...specCard, spec: reviewed, ...over }, streaming: "", activity: null, activityWait: false }} onMoved={() => {}} />
      </MemoryRouter>
    );
    const { rerender } = render(lane({}));
    const reply = () => screen.getByRole<HTMLTextAreaElement>("combobox", { name: "Your reply" });
    await userEvent.type(reply(), "Is the font per printer?{Enter}");
    await waitFor(() => expect(reply()).toHaveValue(""));
    const talked = [...specCard.chat, chat("you", "Is the font per printer?", "y1"), chat("spec-writer", "Yes, it is.", "s2")];
    rerender(lane({ chat: talked }));

    // Signed off, the planner blocked, and Back to Spec started the writer with no Spec line of its own.
    rerender(lane({ lane: "plan", chat: [], state: "needs-you" }));
    rerender(lane({ chat: talked, state: "working", turnRunning: true }));
    act(() => reply().blur());
    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
    await act(async () => {});
    expect(reply()).toHaveValue("");
  });

  it("closes a confirm row on Esc and stops nothing", async () => {
    // Good is greyed while a turn runs, so its row only shows between turns; Chat.test.tsx puts a row beside a running
    // reply.
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    page({ ...detail, lane: "refine", turnStatus: { status: "waiting", waitingFor: "per printer or all printers" } }, "/cards/c1");
    await userEvent.click(laneBar().getByRole("button", { name: "Good · on to Mockup" }));
    expect(screen.getByRole("group", { name: "Confirm Good · on to Mockup" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Confirm Good · on to Mockup" })).toBeNull();
    expect(stop).not.toHaveBeenCalled();
  });
});

// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Card page: two tabs and a dock on the phone.
describe("the card page on the phone", () => {
  const dock = () => within(screen.getByRole("region", { name: "The lane's actions" }));
  const tab = (name: string | RegExp) => screen.getByRole("tab", { name });
  const phonePage = (card: CardDetail, url = "/cards/c1") => {
    mockMedia({ [PHONE_QUERY]: true });
    page(card, url);
  };
  const question: PendingItem = {
    id: "q1",
    kind: "question",
    questions: [{ question: "Per printer?", header: "Scope", multiSelect: false, options: [{ label: "Yes", description: "" }] }],
  };

  it("names its two tabs for the left panel and the right column, in every lane", () => {
    const titles: [CardDetail["lane"], string, string][] = [
      ["refine", "Product owner", "Brief"], ["mockup", "Designer", "Mockup"], ["spec", "Spec writer", "Spec"],
      ["plan", "Planner", "Plan"], ["build", "Developer", "Build"], ["check", "Reviewer and tester", "Check"],
      ["tryit", "Your call", "Try it"], ["done", "Done", "Spec"],
    ];
    for (const [lane, left, right] of titles) {
      phonePage({ ...specCard, lane, mockup: { folder: "docs/mockups/c1", current: null, kept: null, files: [] } });
      expect([lane, screen.getAllByRole("tab").map((t) => t.textContent)]).toEqual([lane, [left, right]]);
      cleanup();
    }
  });

  it("opens on the chat tab, with the other pane hidden, and switches", async () => {
    phonePage({ ...specCard, lane: "refine" });
    expect(tab("Product owner")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Here's the spec.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Brief", hidden: true })).not.toBeVisible();
    await userEvent.click(tab("Brief"));
    expect(tab("Brief")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Brief" })).toBeVisible();
    expect(screen.getByText("Here's the spec.")).not.toBeVisible();
  });

  it("puts a dot on the chat tab while a question waits there and you're on the other tab", async () => {
    phonePage({ ...specCard, lane: "refine", pending: question, state: "needs-you" });
    expect(screen.queryByRole("img", { name: "A question waits" })).toBeNull();
    await userEvent.click(tab("Brief"));
    expect(within(tab(/^Product owner/)).getByRole("img", { name: "A question waits" })).toBeInTheDocument();
  });

  it("holds Mockup's Good buttons in the dock, once, with the reply box and Send, and draws no lane bar", () => {
    phonePage({ ...specCard, lane: "mockup", mockup: { folder: "docs/mockups/c1", current: null, kept: null, files: [] } });
    for (const name of ["Good · keep in docs/mockups", "Good · don't keep"]) {
      expect(screen.getAllByRole("button", { name })).toHaveLength(1);
      expect(dock().getByRole("button", { name })).toBeInTheDocument();
    }
    expect(dock().getByRole("combobox", { name: "Your reply" })).toBeInTheDocument();
    expect(dock().getByRole("button", { name: "Send" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Lane actions" })).toBeNull();
  });

  it("keeps the dock on the other tab too", async () => {
    phonePage({ ...specCard, lane: "refine" });
    await userEvent.click(tab("Brief"));
    expect(dock().getByRole("button", { name: "Good · on to Mockup" })).toBeVisible();
  });

  it("holds Try it's feedback form in the dock: Send back and Accept, once each", () => {
    phonePage({ ...specCard, lane: "tryit", chat: [] });
    expect(dock().getByRole("combobox", { name: "What you found" })).toBeInTheDocument();
    for (const name of ["Send back", "Accept"]) {
      expect(screen.getAllByRole("button", { name })).toHaveLength(1);
      expect(dock().getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole("group", { name: "Lane actions" })).toBeNull();
  });

  it("holds Build's lane actions in the dock, and Stop only once", () => {
    phonePage({ ...specCard, lane: "build", turnRunning: true, state: "working", chat: [] });
    expect(dock().getByRole("group", { name: "Lane actions" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Stop" })).toHaveLength(1);
    expect(dock().getByRole("button", { name: "Stop" })).toBeInTheDocument();
  });

  it("draws no dock in a lane with no actions", () => {
    phonePage({ ...specCard, lane: "done", turnRunning: false, state: "working", chat: [] });
    expect(screen.queryByRole("region", { name: "The lane's actions" })).toBeNull();
  });

  it("keeps Spec's review state at the top of the Spec tab, and its Sign off in the dock", async () => {
    phonePage({ ...specCard, spec: { ...specCard.spec!, review: "fresh" }, reviewedSpecHash: "h" } as CardDetail);
    await userEvent.click(tab("Spec"));
    expect(screen.getByText("Reviewed: you can sign off")).toBeVisible();
    expect(dock().getByRole("button", { name: "Sign off" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Sign off" })).toHaveLength(1);
  });

  it("has the tabs and no dock when looking back", () => {
    phonePage(specCard, "/cards/c1?lane=refine");
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Product owner", "Brief"]);
    expect(screen.getByText("Per printer, or for all?")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "The lane's actions" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("goes back to the chat tab when the lane changes", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    liveCard.current = { detail: { ...specCard, lane: "refine" }, streaming: "", activity: null, activityWait: false };
    const { rerender } = render(
      <MemoryRouter initialEntries={["/cards/c1"]}>
        <Routes>{cardRoutes}</Routes>
      </MemoryRouter>,
    );
    await userEvent.click(tab("Brief"));
    liveCard.current = { detail: { ...specCard, lane: "mockup", mockup: { folder: "f", current: null, kept: null, files: [] } }, streaming: "", activity: null, activityWait: false };
    rerender(
      <MemoryRouter initialEntries={["/cards/c1"]}>
        <Routes>{cardRoutes}</Routes>
      </MemoryRouter>,
    );
    expect(tab("Designer")).toHaveAttribute("aria-selected", "true");
  });

  it("opens the Lanes sheet from the lane's name: finished lanes look back, the current one closes it", async () => {
    phonePage(specCard);
    await userEvent.click(screen.getByRole("button", { name: "Lanes: Spec" }));
    const sheet = within(screen.getByRole("dialog", { name: "Lanes" }));
    expect(sheet.getByRole("link", { name: "Refine" })).toHaveAttribute("href", "/cards/c1?lane=refine");
    expect(sheet.queryByRole("link", { name: /Plan/ })).toBeNull();
    await userEvent.click(sheet.getByRole("button", { name: /Spec/ }));
    expect(screen.queryByRole("dialog", { name: "Lanes" })).toBeNull();
  });

  // Check round 1: a press on an item in the sheet starts with a mousedown, which the desktop menu's click-outside
  // listener took for a press outside and closed the sheet on, so the item's click never landed.
  it("follows History and opens Delete card from the card's ☰ sheet with a real press", async () => {
    vi.spyOn(api, "tokens").mockResolvedValue({ lanes: [] });
    vi.spyOn(api, "visits").mockResolvedValue({ visits: [] });
    phonePage({ ...specCard, sessionCount: 3 });
    await userEvent.click(screen.getByRole("button", { name: "Card menu" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Card" })).getByRole("button", { name: "Delete card" }));
    expect(screen.getByRole("group", { name: "Delete this card" })).toBeInTheDocument();
    cleanup();

    phonePage({ ...specCard, sessionCount: 3 });
    await userEvent.click(screen.getByRole("button", { name: "Card menu" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Card" })).getByRole("link", { name: "History" }));
    expect(screen.queryByRole("dialog", { name: "Card" })).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("starts the card's ☰ sheet with the project, branch and path, then History, Sessions, Tokens, Park and Delete card", async () => {
    vi.spyOn(api, "tokens").mockResolvedValue({ lanes: [] });
    phonePage({ ...specCard, sessionCount: 3, branch: "hive/bigger-font-1", worktreePath: "/repo/.claude/worktrees/bigger-font-1" });
    await userEvent.click(screen.getByRole("button", { name: "Card menu" }));
    const sheet = screen.getByRole("dialog", { name: "Card" });
    const terms = [...sheet.querySelectorAll("dt")].map((dt) => dt.textContent);
    expect(terms).toEqual(["Project", "Branch", "Path"]);
    expect(within(sheet).getByText("hive/bigger-font-1")).toBeInTheDocument();
    expect(within(sheet).getByText("/repo/.claude/worktrees/bigger-font-1")).toBeInTheDocument();
    const rows = [...sheet.querySelectorAll("a, button")].map((el) => el.textContent).filter((t) => t !== "");
    expect(rows).toEqual(["History", "Sessions3", "Tokens", "Park", "Delete card"]);
    // The title wraps in full, with no hover card on the phone.
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  // docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md, Chat about this on the phone.
  describe("Chat about this", () => {
    const ownBox = () => screen.queryByLabelText("Your message");
    const reply = () => document.getElementById("reply") as HTMLTextAreaElement;

    it("puts the cursor in the dock's reply box in Refine, at the end of its text, and posts { talk: true }", async () => {
      const answer = vi.spyOn(api, "answer").mockResolvedValue(undefined);
      const sendMessage = vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
      phonePage({ ...specCard, lane: "refine", pending: question, state: "needs-you" });
      expect(reply()).toHaveAttribute("placeholder", "Talk it over: the question stays unanswered");
      await userEvent.type(reply(), "Per printer");
      act(() => reply().blur());
      await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
      expect(answer).toHaveBeenCalledWith("q1", { talk: true });
      expect(ownBox()).toBeNull();
      expect(screen.queryByRole("button", { name: "Back to the question" })).toBeNull();
      expect(document.activeElement).toBe(reply());
      expect(reply().selectionStart).toBe("Per printer".length);
      expect(reply().selectionEnd).toBe("Per printer".length);
      await userEvent.keyboard(", or all?");
      await userEvent.click(dock().getByRole("button", { name: "Send" }));
      expect(sendMessage).toHaveBeenCalledWith("c1", { text: "Per printer, or all?" });
    });

    it("focuses the reply box on a wide window too", async () => {
      vi.spyOn(api, "answer").mockResolvedValue(undefined);
      page({ ...specCard, lane: "refine", pending: question, state: "needs-you" }, "/cards/c1");
      await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
      expect(ownBox()).toBeNull();
      expect(document.activeElement).toBe(reply());
    });

    it("shows the talk box in the dock for a talking question in Build, with no question card, and sends { chat }", async () => {
      const answer = vi.spyOn(api, "answer").mockResolvedValue(undefined);
      phonePage({ ...specCard, lane: "build", pending: { ...question, talking: true } as typeof question, state: "needs-you", chat: [] });
      expect(screen.queryByRole("button", { name: "Chat about this" })).toBeNull();
      const box = dock().getByPlaceholderText("Your words for the developer: the question stays unanswered");
      await userEvent.type(box, "go on");
      await userEvent.click(dock().getByRole("button", { name: "Send" }));
      expect(answer).toHaveBeenCalledWith("q1", { chat: "go on" });
    });
  });

  // docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md, Revealing the focused field: jsdom has no
  // scrollIntoView and no visual viewport, so both are stubbed, and the settle runs on fake timers.
  describe("a field that takes the cursor in the lane view", () => {
    const original = Object.getOwnPropertyDescriptor(window, "visualViewport");
    let scrollIntoView: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      Object.defineProperty(window, "visualViewport", { configurable: true, value: new EventTarget() });
      scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView as unknown as Element["scrollIntoView"];
    });

    afterEach(() => {
      vi.useRealTimers();
      if (original) Object.defineProperty(window, "visualViewport", original);
      else delete (window as { visualViewport?: unknown }).visualViewport;
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });

    const revealsOf = (field: Element) => scrollIntoView.mock.contexts.filter((el) => el === field).length;

    function focusOwnWords(): HTMLElement {
      vi.useFakeTimers();
      const field = screen.getByLabelText("Your own words for: Per printer?");
      act(() => field.focus());
      return field;
    }

    it("is scrolled into view at once, and again once the visible screen settles", () => {
      phonePage({ ...specCard, lane: "refine", pending: question, state: "needs-you" });
      const field = focusOwnWords();
      expect(revealsOf(field)).toBe(1);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
      act(() => {
        vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS);
      });
      expect(revealsOf(field)).toBe(2);
    });

    it("isn't scrolled on a wide window", () => {
      page({ ...specCard, lane: "refine", pending: question, state: "needs-you" }, "/cards/c1");
      const field = focusOwnWords();
      act(() => {
        vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS * 10);
      });
      expect(revealsOf(field)).toBe(0);
    });
  });
});

// docs/specs/2026-12-03-pause-before-build.md, While it's paused
describe("a paused card in Plan", () => {
  const plan = {
    status: "done" as const, blockedReason: null, missing: null, waitsFor: null,
    steps: [{ title: "Add the setting", detail: "A size per printer.", chunk: "core", check: "unit test" }],
    chunks: [{ name: "core", owns: ["src/fonts.ts"], model: "opus" as const }], tests: ["clamps to 8–48"],
  };

  it("says it's paused, with no plan yet, and its lane bar offers Resume then Back to Spec", () => {
    show({ lane: "plan", plan: null, paused: true, chat: [] });
    expect(screen.getByText("No plan yet: the card is paused before the planner.")).toBeInTheDocument();
    expect(laneBar().getAllByRole("button").map((b) => b.textContent)).toEqual(["Resume", "Back to Spec"]);
  });

  it("shows a plan from an earlier sign-off under a line that says it's from before the spec changed", () => {
    show({ lane: "plan", plan, paused: true, chat: [] });
    const line = screen.getByText("Paused before the planner. This is the plan from before the spec changed.");
    const panel = screen.getByRole("heading", { name: "Plan" }).closest("section")!;
    expect(panel.contains(line)).toBe(true);
    expect(within(panel).getByText("Add the setting")).toBeInTheDocument();
    expect(line.compareDocumentPosition(within(panel).getByText("Add the setting")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says nothing of a pause on a card that isn't paused", () => {
    show({ lane: "plan", plan, paused: false, chat: [] });
    expect(screen.queryByText(/Paused before the planner/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
  });
});

describe("no Sign off & pause in Spec", () => {
  // docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md: Pause before the planner replaces it.
  it("shows no Sign off & pause in the lane bar or the Send row of a written, reviewed spec", () => {
    show({ ...specCard, spec: { ...specCard.spec!, review: "fresh" } });
    for (const place of [laneBar(), sendRow()]) {
      expect(place.getByRole("button", { name: "Sign off" })).toBeEnabled();
      expect(place.queryByRole("button", { name: "Sign off & pause" })).toBeNull();
    }
    expect(screen.queryByText("Sign off & pause")).toBeNull();
  });
});

describe("the Plan panel while the plan waits", () => {
  it("names the card it waits for", () => {
    show({ lane: "plan", plan: null, chat: [planWaitLine()] });
    expect(screen.getByText("No plan yet: it waits for “Phase 1” to land.")).toBeInTheDocument();
  });

  it("says a named card that landed is on main now, and Retry plans it", () => {
    show({ lane: "plan", plan: null, chat: [planWaitLine({ id: "w1", title: "Phase 1", lane: "done" })] });
    expect(screen.getByText("No plan yet: “Phase 1” is on main now, so Retry plans it.")).toBeInTheDocument();
  });

  it("says it waits for code that isn't in the worktree when no card is named", () => {
    show({ lane: "plan", plan: null, chat: [planWaitLine(null)] });
    expect(screen.getByText("No plan yet: it waits for code that isn't in this card's worktree.")).toBeInTheDocument();
  });

  it("says the planner is writing while a Retry runs", () => {
    show({ lane: "plan", plan: null, turnRunning: true, chat: [planWaitLine()] });
    expect(screen.getByText("The planner is writing the plan…")).toBeInTheDocument();
  });
});

// docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md, Where it shows
describe("the pause switch on the card page", () => {
  const pauseName = { name: "Pause before the planner" };
  const view = (card: Partial<CardDetail>) => (
    <MemoryRouter>
      <LaneView live={{ detail: { ...specCard, ...card }, streaming: "", activity: null, activityWait: false }} onMoved={() => {}} />
    </MemoryRouter>
  );

  it("shows one in the lane bar and one on the Send row, in Spec with a written spec", () => {
    render(view({}));
    expect(laneBar().getAllByRole("switch", pauseName)).toHaveLength(1);
    expect(within(screen.getByRole("button", { name: "Send" }).closest("form")!).getAllByRole("switch", pauseName)).toHaveLength(1);
    expect(screen.getAllByRole("switch", pauseName)).toHaveLength(2);
    expect(screen.queryByText(/Sign off & pause/)).toBeNull();
  });

  it("shows none before the spec is written, or while the card waits for Claude's API", () => {
    const { unmount } = render(view({ spec: { ...specCard.spec!, text: null }, state: "working", turnRunning: true }));
    expect(screen.queryByRole("switch")).toBeNull();
    unmount();
    render(view({ state: "working", waiting: { kind: "limit", name: "5-hour limit", resetsAt: null } }));
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("flips through the api from the lane bar, and both follow a live pauseBeforePlanner", async () => {
    const spy = vi.spyOn(api, "pauseBeforePlanner").mockResolvedValue({} as never);
    const { rerender } = render(view({}));
    await userEvent.click(laneBar().getByRole("switch", pauseName));
    expect(spy).toHaveBeenCalledWith("c1", true);
    rerender(view({ pauseBeforePlanner: true }));
    for (const sw of screen.getAllByRole("switch", pauseName)) expect(sw).toBeChecked();
    rerender(view({ pauseBeforePlanner: false }));
    for (const sw of screen.getAllByRole("switch", pauseName)) expect(sw).not.toBeChecked();
  });

  it("puts it in the phone's dock with DOCK_FOLDS' attribute, and not on the Spec tab", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    page(specCard, "/cards/c1");
    const dockRegion = screen.getByRole("region", { name: "The lane's actions" });
    const inDock = within(dockRegion).getByRole("switch", pauseName);
    expect(inDock.closest("[data-dock-fold]")).not.toBeNull();
    // Between the actions and the reply box.
    const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(within(dockRegion).getByRole("button", { name: "Review" }), inDock)).toBe(true);
    expect(follows(inDock, within(dockRegion).getByRole("combobox"))).toBe(true);
    await userEvent.click(screen.getByRole("tab", { name: "Spec" }));
    expect(screen.getAllByRole("switch", pauseName)).toHaveLength(1);
  });
});
