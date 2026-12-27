import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, CardDetail, LaneActionState, ProjectSummary } from "@hive/shared";

// New idea listens to the hive's events; nothing here sends one.
vi.mock("../api/events", () => ({ useHiveEvents: () => {}, useStreamOpen: () => {}, subscribe: () => () => {}, onStreamOpen: () => () => {} }));

import { api } from "../api/client";
import { planWaitLine } from "./cardFixtures";
import { applyCardEvent, type CardLive } from "./cardState";
import { Chat, PastChat, isAtBottom } from "./Chat";
import { ConfirmRow } from "./ConfirmRow";
import { forgetSent } from "./escToStop";
import { laneActionsFor, useLaneActionPress, useStillAsking } from "./laneActions";
import { hiveCommandsOf } from "./hiveCommands";
import { paste, picture, stubImages } from "./imageTestUtils";
import { COMMAND_WITHOUT_IMAGES } from "@hive/shared";
import { NewIdea } from "./NewIdea";
import { NewIdeaProvider } from "./newIdeaContext";
import { CardDockProvider } from "./cardDock";
import dockStyles from "./ui/Dock.module.css";
import type { FileMatches } from "@hive/shared";

const base: CardDetail = {
  id: "c1",
  projectId: "p1",
  projectName: "m",
  projectColor: "blue",
  projectIcon: null,
  title: "T",
  ideaTitle: "i",
  ideaText: "i",
  lane: "refine",
  state: "needs-you",
  moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, parks: [], waitsFor: null,
  branch: null,
  worktreePath: null,
  brief: null,
  mockup: null,
  signedOff: false,
  spec: null,
  specPath: null,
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
};
const message = (id: string) => ({ kind: "message", id, at: "t", from: "product-owner", text: `msg ${id}` }) as const;
const withChat = (...ids: string[]): CardDetail => ({ ...base, chat: ids.map(message) });

afterEach(() => vi.restoreAllMocks());

/** jsdom has no layout: give the log a scroll box to follow. */
function boxOf(log: HTMLElement, box: { scrollHeight: number; scrollTop: number; clientHeight: number }) {
  for (const key of ["scrollHeight", "clientHeight"] as const) {
    Object.defineProperty(log, key, { configurable: true, get: () => box[key] });
  }
  Object.defineProperty(log, "scrollTop", {
    configurable: true,
    get: () => box.scrollTop,
    set: (v: number) => {
      box.scrollTop = v;
    },
  });
}

const newMessages = () => screen.queryByRole("button", { name: /New messages/ });

describe("isAtBottom", () => {
  it("counts a few pixels short as the bottom", () => {
    expect(isAtBottom({ scrollHeight: 1000, scrollTop: 600, clientHeight: 400 })).toBe(true);
    expect(isAtBottom({ scrollHeight: 1000, scrollTop: 595, clientHeight: 400 })).toBe(true);
    expect(isAtBottom({ scrollHeight: 1000, scrollTop: 500, clientHeight: 400 })).toBe(false);
  });
});

describe("Chat's activity line", () => {
  it("hands activityWait to its log, so Ship's retry line shows still with no logo", () => {
    const running = { ...base, turnRunning: true };
    const { container, rerender } = render(<Chat detail={running} streaming="" activity="Trying the committer again in 30 s" activityWait />);
    expect(screen.getByText("Trying the committer again in 30 s").closest("p")).not.toHaveAttribute("data-working");
    expect(container.querySelector("svg[aria-hidden] polygon")).toBeNull();
    rerender(<Chat detail={running} streaming="" activity="Trying the committer again in 30 s" />);
    expect(screen.getByText("Trying the committer again in 30 s").closest("p")).toHaveAttribute("data-working");
  });
});

describe("Chat framing", () => {
  it("marks only a framed chat", () => {
    const { container, rerender } = render(<Chat detail={base} streaming="" activity={null} framed />);
    expect(container.firstElementChild).toHaveAttribute("data-framed");
    rerender(<Chat detail={base} streaming="" activity={null} />);
    expect(container.firstElementChild).not.toHaveAttribute("data-framed");
  });

  it("leaves a look-back chat unframed", () => {
    const { container } = render(<PastChat items={[message("a")]} />);
    expect(container.querySelector("[data-framed]")).toBeNull();
  });

  it("puts the node for the end of the Send row inside it", () => {
    render(<Chat detail={base} streaming="" activity={null} framed sendRowEnd={<button>Good</button>} />);
    const send = screen.getByRole("button", { name: "Send" });
    expect(send.parentElement).toContainElement(screen.getByRole("button", { name: "Good" }));
  });
});

describe("Chat's footer, Send row and actions", () => {
  it("lets a footer take the reply box's place", () => {
    render(<Chat detail={base} streaming="" activity={null} framed footer={<p>My own form</p>} />);
    expect(screen.getByText("My own form")).toBeInTheDocument();
    expect(screen.queryByLabelText("Your reply")).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("shows the Send row's note under the Send row", () => {
    render(<Chat detail={base} streaming="" activity={null} framed sendRowNote={<p>Why it is greyed</p>} />);
    const note = screen.getByText("Why it is greyed");
    const send = screen.getByRole("button", { name: "Send" });
    expect(send.closest("form")).toContainElement(note);
    // After the row of buttons, not before it.
    expect(send.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("holds the nodes it's given at the Send row's end, after Send", () => {
    render(
      <Chat detail={base} streaming="" activity={null} framed sendRowEnd={<><button>One</button><button>Two</button></>} />,
    );
    const send = screen.getByRole("button", { name: "Send" });
    const one = screen.getByRole("button", { name: "One" });
    const two = screen.getByRole("button", { name: "Two" });
    expect(send.parentElement).toContainElement(one);
    expect(send.parentElement).toContainElement(two);
    expect(send.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(one.compareDocumentPosition(two) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("draws no end node without one", () => {
    render(<Chat detail={base} streaming="" activity={null} framed />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("takes Stop from a passed actions list, not from the card", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue({} as never);
    const running = { ...base, turnRunning: true };
    const { rerender } = render(<Chat detail={running} streaming="" activity={null} actions={[]} />);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    rerender(<Chat detail={base} streaming="" activity={null} actions={laneActionsFor(running)} />);
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stop).toHaveBeenCalledWith("c1");
  });

  it("shows Stop beside Send for a Refine turn that runs, from the card when no list is passed", () => {
    render(<Chat detail={{ ...base, turnRunning: true }} streaming="" activity={null} />);
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
  });
});

describe("Chat following", () => {
  it("follows from the bottom, and shows New messages when scrolled up", () => {
    const { rerender } = render(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
    const log = screen.getByRole("log");
    const box = { scrollHeight: 1000, scrollTop: 600, clientHeight: 400 };
    boxOf(log, box);

    // At the bottom: new text moves the log to its end.
    box.scrollHeight = 1200;
    rerender(<Chat detail={withChat("a")} streaming="more" activity={null} framed />);
    expect(box.scrollTop).toBe(1200);
    expect(newMessages()).toBeNull();

    // Scrolled up: nothing moves, and the button appears.
    box.scrollTop = 100;
    fireEvent.scroll(log);
    box.scrollHeight = 1400;
    rerender(<Chat detail={withChat("a")} streaming="more text" activity={null} framed />);
    expect(box.scrollTop).toBe(100);
    expect(newMessages()).toBeInTheDocument();

    // Clicking it goes to the bottom and hides it.
    fireEvent.click(newMessages()!);
    expect(box.scrollTop).toBe(1400);
    expect(newMessages()).toBeNull();
  });

  it("doesn't show the button for the activity line or for streamed text clearing", () => {
    const { rerender } = render(<Chat detail={withChat("a")} streaming="text" activity={null} framed />);
    const log = screen.getByRole("log");
    boxOf(log, { scrollHeight: 1000, scrollTop: 0, clientHeight: 400 });
    fireEvent.scroll(log);
    rerender(<Chat detail={withChat("a")} streaming="text" activity="Reading" framed />);
    expect(newMessages()).toBeNull();
    rerender(<Chat detail={withChat("a")} streaming="" activity="Reading" framed />);
    expect(newMessages()).toBeNull();
  });

  it("hides the button when you scroll down to the bottom yourself", () => {
    const { rerender } = render(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
    const log = screen.getByRole("log");
    const box = { scrollHeight: 1000, scrollTop: 0, clientHeight: 400 };
    boxOf(log, box);
    fireEvent.scroll(log);
    rerender(<Chat detail={withChat("a", "b")} streaming="" activity={null} framed />);
    expect(newMessages()).toBeInTheDocument();
    box.scrollTop = 600;
    fireEvent.scroll(log);
    expect(newMessages()).toBeNull();
  });

  it("stays at the bottom when the log's box shrinks, but not when scrolled up", () => {
    let resized: () => void = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      render(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
      const log = screen.getByRole("log");
      const box = { scrollHeight: 1000, scrollTop: 600, clientHeight: 400 };
      boxOf(log, box);

      // The footer grows (Stop, a hint, an error line): the log gets shorter with no scroll event.
      box.clientHeight = 360;
      act(() => resized());
      expect(box.scrollTop).toBe(1000);

      box.scrollTop = 100;
      fireEvent.scroll(log);
      box.clientHeight = 320;
      act(() => resized());
      expect(box.scrollTop).toBe(100);

      // Back at the bottom, the box shrinks and the browser sends a scroll event before the resize callback: the log
      // was at its bottom before the shrink, so it still follows (a project chat's draft form opening under it).
      box.scrollTop = 680;
      fireEvent.scroll(log);
      box.clientHeight = 260;
      fireEvent.scroll(log);
      act(() => resized());
      expect(box.scrollTop).toBe(1000);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("goes to the bottom when you send", async () => {
    vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
    render(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
    const log = screen.getByRole("log");
    const box = { scrollHeight: 1000, scrollTop: 0, clientHeight: 400 };
    boxOf(log, box);
    fireEvent.scroll(log);
    fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "hello" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(box.scrollTop).toBe(1000);
  });
});

describe("Chat working line", () => {
  const running: CardDetail = { ...withChat("a"), turnRunning: true };
  const question: CardDetail["pending"] = {
    id: "q1", kind: "question",
    questions: [{ question: "Which?", header: "Pick", options: [{ label: "A", description: "a" }], multiSelect: false }],
  };
  const activityLine = (container: HTMLElement) => container.querySelector('[class*="line"]');

  it("shows Thinking… in the activity line while a turn runs and nothing else shows, before a pending card", () => {
    const { container, rerender } = render(<Chat detail={running} streaming="" activity={null} framed />);
    expect(activityLine(container)).toHaveTextContent("Thinking…");
    expect(screen.getByRole("log")).toHaveTextContent("Thinking…");
    // The line's place is under the streaming bubble and above a pending card: a tool's line shows beside a question.
    rerender(<Chat detail={{ ...running, pending: question }} streaming="" activity="reading src/app.ts…" framed />);
    const line = activityLine(container)!;
    expect(line.compareDocumentPosition(screen.getByText("Which?")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("puts a tool's line in its place, and hides both while text streams or a question waits", () => {
    const { container, rerender } = render(<Chat detail={running} streaming="" activity="reading src/app.ts…" framed />);
    expect(activityLine(container)).toHaveTextContent("reading src/app.ts…");
    expect(screen.queryByText("Thinking…")).toBeNull();
    rerender(<Chat detail={running} streaming="Hel" activity={null} framed />);
    expect(activityLine(container)).toBeNull();
    rerender(<Chat detail={{ ...running, pending: question }} streaming="" activity={null} framed />);
    expect(activityLine(container)).toBeNull();
    rerender(<Chat detail={base} streaming="" activity={null} framed />);
    expect(activityLine(container)).toBeNull();
  });

  it("follows a Refine turn through the card's events", () => {
    const shown = (state: CardLive) => {
      const { container, unmount } = render(<Chat detail={state.detail} streaming={state.streaming} activity={state.activity} framed />);
      const text = activityLine(container)?.textContent ?? null;
      unmount();
      return text;
    };
    let state: CardLive = { detail: { ...base, lane: "refine" }, streaming: "", activity: null, activityWait: false };
    const step = (event: Parameters<typeof applyCardEvent>[1]) => (state = applyCardEvent(state, event));
    const you = { kind: "message", id: "m1", at: "t", from: "you", text: "Per printer" } as const;
    const reply = { kind: "message", id: "m2", at: "t", from: "product-owner", text: "Ok" } as const;

    step({ type: "chat.message", cardId: "c1", item: you });
    step({ type: "turn.started", cardId: "c1" });
    expect(shown(state)).toBe("Thinking…");
    step({ type: "chat.activity", cardId: "c1", text: "reading src/app.ts…" });
    expect(shown(state)).toBe("reading src/app.ts…");
    step({ type: "chat.activity", cardId: "c1", text: null });
    expect(shown(state)).toBe("Thinking…");
    step({ type: "chat.delta", cardId: "c1", text: "Ok" });
    expect(shown(state)).toBeNull();
    step({ type: "chat.message", cardId: "c1", item: reply });
    expect(shown(state)).toBe("Thinking…");
    step({ type: "pending.updated", cardId: "c1", pending: question });
    expect(shown(state)).toBeNull();
    step({ type: "pending.updated", cardId: "c1", pending: null });
    expect(shown(state)).toBe("Thinking…");
    step({ type: "turn.ended", cardId: "c1" });
    expect(shown(state)).toBeNull();
  });

  it("shows Thinking… for a card fetched mid-turn, with no event applied", () => {
    const { container } = render(<Chat detail={running} streaming="" activity={null} framed />);
    expect(activityLine(container)).toHaveTextContent("Thinking…");
  });

  it("shows the error and no Thinking… when the send is rejected", async () => {
    vi.spyOn(api, "sendMessage").mockRejectedValue(new Error("Backend is down"));
    const { container } = render(<Chat detail={base} streaming="" activity={null} framed />);
    fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "hello" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Backend is down");
    expect(activityLine(container)).toBeNull();
  });

  it("keeps a log at its bottom at the bottom when the line appears or goes, and never shows New messages when scrolled up", () => {
    const { rerender } = render(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
    const log = screen.getByRole("log");
    const box = { scrollHeight: 1000, scrollTop: 600, clientHeight: 400 };
    boxOf(log, box);

    box.scrollHeight = 1030;
    rerender(<Chat detail={{ ...withChat("a"), turnRunning: true }} streaming="" activity={null} framed />);
    expect(box.scrollTop).toBe(1030);
    box.scrollHeight = 1000;
    rerender(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
    expect(box.scrollTop).toBe(1000);
    expect(newMessages()).toBeNull();

    box.scrollTop = 0;
    fireEvent.scroll(log);
    box.scrollHeight = 1030;
    rerender(<Chat detail={{ ...withChat("a"), turnRunning: true }} streaming="" activity={null} framed />);
    expect(box.scrollTop).toBe(0);
    expect(newMessages()).toBeNull();
    rerender(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
    expect(newMessages()).toBeNull();
  });
});

describe("Chat reply box placeholder", () => {
  const ask = (extra: object = {}): CardDetail["pending"] =>
    ({
      id: "q1", kind: "question",
      questions: [{ question: "Which?", header: "Pick", options: [{ label: "A", description: "a" }], multiSelect: false }],
      ...extra,
    }) as CardDetail["pending"];
  const box = () => screen.getByLabelText("Your reply");

  it("invites talking it over only while a question you can chat about waits", () => {
    const { rerender } = render(<Chat detail={{ ...withChat("a"), pending: ask() }} streaming="" activity={null} framed />);
    expect(box()).toHaveAttribute("placeholder", "Talk it over: the question stays unanswered");
    rerender(<Chat detail={{ ...withChat("a"), pending: ask({ duringReview: true }) }} streaming="" activity={null} framed />);
    expect(box()).not.toHaveAttribute("placeholder");
    rerender(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
    expect(box()).not.toHaveAttribute("placeholder");
  });
});

describe("Chat error line buttons", () => {
  const failed: CardDetail = {
    ...base,
    lane: "check",
    state: "needs-you",
    chat: [{ kind: "error", id: "e1", at: "t", message: "The reviewer failed.", actions: ["retry"] }],
  };

  it("sends one request for a double press, and greys the button while its call runs", async () => {
    let finish: () => void = () => {};
    const retry = vi.spyOn(api, "retry").mockImplementation(() => new Promise<never>((resolve) => { finish = () => resolve(undefined as never); }));
    render(<Chat detail={failed} streaming="" activity={null} framed />);
    const button = screen.getByRole("button", { name: "Retry" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled());
    await act(async () => finish());
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled());
  });

  it("shows a refusal under the chat and presses again after it", async () => {
    const retry = vi.spyOn(api, "retry").mockRejectedValueOnce(new Error("Nope")).mockResolvedValue(undefined as never);
    render(<Chat detail={failed} streaming="" activity={null} framed />);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(retry).toHaveBeenCalledTimes(2));
  });
});

describe("Chat while the card waits", () => {
  const limit = { kind: "limit", name: "5-hour limit", resetsAt: null } as const;
  const waiting = (lane: CardDetail["lane"], w: CardDetail["waiting"]): CardDetail => ({
    ...base, lane, state: "working", turnRunning: false, waiting: w,
  });

  it("shows the limit's wait line where Thinking sits, with Stop, in a lane with no reply box", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    render(<Chat detail={waiting("check", limit)} streaming="" activity={null} framed />);
    expect(screen.getByText("Waiting for the limit")).toBeInTheDocument();
    expect(screen.queryByText("Thinking…")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stop).toHaveBeenCalledWith("c1");
  });

  it("keeps the Stop next to Send in Spec, and the line goes with the wait", () => {
    const { rerender } = render(<Chat detail={waiting("spec", limit)} streaming="" activity={null} framed />);
    expect(screen.getByText("Waiting for the limit")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    rerender(<Chat detail={waiting("spec", null)} streaming="" activity={null} framed />);
    expect(screen.queryByText(/Waiting for the limit/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("counts an api wait down each second, and reads minutes from a minute up", () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    try {
      const at = (s: number) => new Date(Date.now() + s * 1000).toISOString();
      const { rerender } = render(
        <Chat detail={waiting("plan", { kind: "api", attempt: 1, of: 3, at: at(24) })} streaming="" activity={null} framed />,
      );
      expect(screen.getByText("Trying again in 24 s")).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(3000); });
      expect(screen.getByText("Trying again in 21 s")).toBeInTheDocument();
      rerender(<Chat detail={waiting("plan", { kind: "api", attempt: 2, of: 3, at: at(120) })} streaming="" activity={null} framed />);
      expect(screen.getByText("Trying again in 2 min")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Chat's reply box on arrival", () => {
  const box = () => screen.getByLabelText("Your reply");
  const question: CardDetail["pending"] = {
    id: "q1", kind: "question",
    questions: [{ question: "Which?", header: "Pick", options: [{ label: "A", description: "a" }], multiSelect: false }],
  };
  const permission: CardDetail["pending"] = { id: "p1", kind: "permission", toolName: "Bash", detail: "ls" };
  const spec = (review: "none" | "running" | "applying"): CardDetail => ({
    ...base,
    lane: "spec",
    specPath: "docs/specs/x.md",
    spec: { path: "docs/specs/x.md", text: "# Spec", review, signoffAfterReview: false, signoffAfterAnswers: false },
  });

  it("puts the cursor in a Refine card's reply box when nothing waits", () => {
    render(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
    expect(box()).toHaveFocus();
  });

  it.each([
    ["question", question],
    ["permission", permission],
  ])("leaves the box alone while a %s waits, and after it's answered", (_kind, pending) => {
    const { rerender } = render(<Chat detail={{ ...withChat("a"), pending }} streaming="" activity={null} framed />);
    expect(box()).not.toHaveFocus();
    rerender(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
    expect(box()).not.toHaveFocus();
  });

  it.each([["running"], ["applying"]] as const)(
    "leaves a Spec card's greyed box alone while its review is %s, and after it ends",
    (review) => {
      const { rerender } = render(<Chat detail={spec(review)} streaming="" activity={null} framed />);
      expect(box()).toBeDisabled();
      expect(box()).not.toHaveFocus();
      rerender(<Chat detail={spec("none")} streaming="" activity={null} framed />);
      expect(box()).toBeEnabled();
      expect(box()).not.toHaveFocus();
    },
  );

  it("leaves focus where you put it while the turn streams and ends", () => {
    const running: CardDetail = { ...withChat("a"), turnRunning: true };
    const { rerender } = render(
      <div>
        <button type="button">The brief</button>
        <Chat detail={running} streaming="" activity={null} framed />
      </div>,
    );
    expect(box()).toHaveFocus();
    const brief = screen.getByRole("button", { name: "The brief" });
    act(() => brief.focus());
    const again = (detail: CardDetail, streaming: string) =>
      rerender(
        <div>
          <button type="button">The brief</button>
          <Chat detail={detail} streaming={streaming} activity={null} framed />
        </div>,
      );
    again(running, "Per printer");
    again({ ...withChat("a", "b"), turnRunning: true }, "");
    again(withChat("a", "b"), "");
    expect(brief).toHaveFocus();
  });
});

describe("Esc stops the reply (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md)", () => {
  beforeEach(() => forgetSent());
  const box = () => screen.getByLabelText<HTMLTextAreaElement>("Your reply");
  const you = (id: string, text: string) => ({ kind: "message", id, at: "t", from: "you", text }) as const;
  const line = (text: string) => ({ kind: "message", id: `p-${text}`, at: "t", from: "product-owner", text }) as const;
  const question: CardDetail["pending"] = {
    id: "q1", kind: "question",
    questions: [{ question: "Which?", header: "Pick", options: [{ label: "A", description: "a" }], multiSelect: false }],
  };
  const spec = (review: "none" | "running" | "applying", over: Partial<CardDetail> = {}): CardDetail => ({
    ...base,
    lane: "spec",
    state: "working",
    turnRunning: true,
    specPath: "docs/specs/x.md",
    spec: { path: "docs/specs/x.md", text: "# Spec", review, signoffAfterReview: false, signoffAfterAnswers: false },
    ...over,
  });
  const limit = { kind: "limit", name: "5-hour limit", resetsAt: null } as const;

  /** A Refine card: you send "Fix the font" from the box, and the product owner's reply starts. */
  async function sendThenRun(over: Partial<CardDetail> = {}) {
    vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
    const view = render(<Chat detail={base} streaming="" activity={null} framed />);
    await userEvent.type(box(), "Fix the font{Enter}");
    await waitFor(() => expect(box()).toHaveValue(""));
    expect(api.sendMessage).toHaveBeenCalledWith("c1", { text: "Fix the font" });
    const running: CardDetail = { ...base, state: "working", turnRunning: true, chat: [you("y1", "Fix the font")], ...over };
    view.rerender(<Chat detail={running} streaming="Let me" activity={null} framed />);
    return view;
  }

  it("stops a Refine reply, and your message comes back with the cursor at its end", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    await sendThenRun();
    act(() => box().blur());
    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledWith("c1");
    await waitFor(() => expect(box()).toHaveValue("Fix the font"));
    expect(box()).toHaveFocus();
    expect(box().selectionStart).toBe("Fix the font".length);
    expect(box().selectionEnd).toBe("Fix the font".length);
    // The sent copy stays in the chat.
    expect(screen.getByRole("log")).toHaveTextContent("Fix the font");
  });

  it("forgets what the box sent once the lane's chat goes, so a card back in the lane gets nothing back", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    const view = await sendThenRun({ turnRunning: false, state: "needs-you", chat: [you("y1", "Fix the font"), line("Done.")] });
    // The card leaves the lane (the page keys the chat by lane) and comes back with a turn that wrote no line of its
    // own, such as Back to Spec or a parked card started again.
    view.unmount();
    render(
      <Chat
        detail={{ ...base, state: "working", turnRunning: true, chat: [you("y1", "Fix the font"), line("Done.")] }}
        streaming="Revising"
        activity={null}
        framed
      />,
    );
    act(() => box().blur());
    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
    await act(async () => {});
    expect(box()).toHaveValue("");
    expect(box()).not.toHaveFocus();
  });

  it("brings your message back when an amendment's takeover note came just before it", async () => {
    vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    const amended = spec("none", { turnRunning: false, state: "needs-you", chat: [line("Amendment 1 is in the spec.")] });
    const view = render(<Chat detail={amended} streaming="" activity={null} framed />);
    await userEvent.type(box(), "Make it 32, not 24{Enter}");
    await waitFor(() => expect(box()).toHaveValue(""));
    // The server writes the takeover note, then your line, then the writer's reply starts.
    const chat = [
      line("Amendment 1 is in the spec."),
      { kind: "message", id: "n1", at: "t", from: "hive", text: "You're in the chat, so Sign off is yours for Amendment 1." } as const,
      you("y1", "Make it 32, not 24"),
      { kind: "message", id: "w1", at: "t", from: "spec-writer", text: "Changing the limit." } as const,
    ];
    view.rerender(<Chat detail={{ ...amended, state: "working", turnRunning: true, chat }} streaming="" activity={null} framed />);
    act(() => box().blur());
    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(box()).toHaveValue("Make it 32, not 24"));
    expect(box()).toHaveFocus();
  });

  it("puts nothing back while a review is applied and the writer asks, after a reply that wrote no text", async () => {
    vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    const written = spec("none", { turnRunning: false, state: "needs-you", chat: [line("The spec is written.")] });
    const view = render(<Chat detail={written} streaming="" activity={null} framed />);
    await userEvent.type(box(), "Tighten the Outcome{Enter}");
    await waitFor(() => expect(box()).toHaveValue(""));
    // The writer edited the spec with tool calls only, so no line of its own; then you pressed Review.
    const asking: CardDetail = spec("applying", {
      turnRunning: true,
      state: "needs-you",
      pending: { ...question!, duringReview: true } as CardDetail["pending"],
      chat: [
        line("The spec is written."),
        you("y1", "Tighten the Outcome"),
        { kind: "message", id: "n1", at: "t", from: "hive", text: "The review found two fixes. The spec writer is applying them." } as const,
        { kind: "message", id: "w1", at: "t", from: "spec-writer", text: "One question first." } as const,
      ],
    });
    view.rerender(<Chat detail={asking} streaming="" activity={null} framed />);
    expect(box()).toBeEnabled();
    act(() => box().blur());
    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
    await act(async () => {});
    expect(box()).toHaveValue("");
    expect(box()).not.toHaveFocus();
  });

  it("leaves what you typed meanwhile (How to verify 2)", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    await sendThenRun();
    await userEvent.type(box(), "draft");
    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
    await act(async () => {});
    expect(box()).toHaveValue("draft");
  });

  it("shows a stop that fails in the error line, and puts nothing back", async () => {
    vi.spyOn(api, "stop").mockRejectedValue(new Error("Nothing runs."));
    await sendThenRun();
    await userEvent.keyboard("{Escape}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing runs.");
    expect(box()).toHaveValue("");
  });

  it("stops while a question waits, with focus outside its fields, and your message comes back", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    const view = await sendThenRun();
    const asking: CardDetail = {
      ...base, state: "needs-you", turnRunning: true, pending: question,
      chat: [you("y1", "Fix the font"), { kind: "message", id: "p1", at: "t", from: "product-owner", text: "One thing first." }],
    };
    view.rerender(<Chat detail={asking} streaming="" activity={null} framed />);
    act(() => box().blur());
    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(box()).toHaveValue("Fix the font"));
  });

  it.each([
    ["no reply is running", { ...base }, false],
    ["the card is in Build and the developer is working", { ...base, lane: "build", state: "working", turnRunning: true }, true],
    ["the card is in Spec and its review is running", spec("running"), true],
    ["Spec applies a review with nothing asked", spec("applying"), true],
    ["the card waits for Claude's API", spec("none", { turnRunning: false, waiting: limit }), true],
  ] as [string, CardDetail, boolean][])("does nothing when %s", async (_name, detail, stopShown) => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    render(<Chat detail={detail} streaming="" activity={null} framed />);
    // Stop is on offer where a turn runs or waits: Esc leaves it to the button.
    expect(screen.queryByRole("button", { name: "Stop" }) !== null).toBe(stopShown);
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(true);
    expect(stop).not.toHaveBeenCalled();
  });

  it("does nothing while you type in a question card's own-words field as the reply runs", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    render(<Chat detail={{ ...base, state: "needs-you", turnRunning: true, pending: question }} streaming="" activity={null} framed />);
    const own = screen.getByRole("textbox", { name: "Your own words for: Which?" });
    await userEvent.type(own, "Neither");
    await userEvent.keyboard("{Escape}");
    expect(stop).not.toHaveBeenCalled();
    expect(own).toHaveValue("Neither");
  });

  it("lets an open New idea form take Esc first (How to verify 3), and stops on the next", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    const project = { id: "p1", name: "flux", path: "/r/p1" } as unknown as ProjectSummary;
    vi.spyOn(api, "board").mockResolvedValue({ projects: [project], cards: [], chats: [] } as BoardResponse);
    render(
      <NewIdeaProvider>
        <NewIdea />
        <Chat detail={{ ...base, state: "working", turnRunning: true }} streaming="Let me" activity={null} framed />
      </NewIdeaProvider>,
    );
    const button = screen.getByRole("button", { name: "New idea" });
    await userEvent.click(button);
    await screen.findByLabelText("Idea");
    // Focus on the form's own button, outside any typing field: only the mark keeps Esc from the chat.
    act(() => button.focus());
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("Idea")).toBeNull();
    expect(stop).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("lets a confirm row take Esc first, and stops on the next", async () => {
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    const good: LaneActionState = {
      id: "good", label: "Good · on to Mockup", primary: true, enabled: true, reason: null,
      confirm: "The product owner is waiting for your reply.",
    };
    function Both() {
      const [open, setOpen] = useState(true);
      return (
        <>
          {open ? <ConfirmRow action={good} onConfirm={() => {}} onCancel={() => setOpen(false)} /> : null}
          <Chat detail={{ ...base, state: "working", turnRunning: true }} streaming="" activity={null} framed />
        </>
      );
    }
    render(<Both />);
    act(() => box().blur());
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Confirm Good · on to Mockup" })).toBeNull();
    expect(stop).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
  });
});

describe("Chat: Park on a plan's wait line", () => {
  const waiting: CardDetail = { ...base, lane: "plan", state: "needs-you", chat: [planWaitLine()] };

  it("asks with the waits-for wording, and confirming calls api.park", async () => {
    const park = vi.spyOn(api, "park").mockResolvedValue(undefined as never);
    render(<MemoryRouter><Chat detail={waiting} streaming="" activity={null} framed /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Park" }));
    expect(park).not.toHaveBeenCalled();
    const row = screen.getByRole("group", { name: "Confirm Park" });
    expect(row).toHaveTextContent("It goes back to Ideas and waits for “Phase 1”.");
    fireEvent.click(within(row).getByRole("button", { name: "Park" }));
    await waitFor(() => expect(park).toHaveBeenCalledWith("c1"));
  });

  it("calls nothing on Cancel", () => {
    const park = vi.spyOn(api, "park").mockResolvedValue(undefined as never);
    render(<MemoryRouter><Chat detail={waiting} streaming="" activity={null} framed /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Park" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(park).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: "Confirm Park" })).toBeNull();
  });
});

describe("Chat's pause switch slot", () => {
  const after = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  it("is a line of its own after the Send row's buttons and before the note", () => {
    render(
      <Chat
        detail={base} streaming="" activity={null} framed
        sendRowEnd={<button>Good</button>} sendRowSwitch={<span>the switch</span>} sendRowNote={<p>Why</p>}
      />,
    );
    const sw = screen.getByText("the switch");
    expect(after(screen.getByRole("button", { name: "Good" }), sw)).toBe(true);
    expect(after(sw, screen.getByText("Why"))).toBe(true);
    expect(sw.parentElement).not.toBe(screen.getByRole("button", { name: "Good" }).parentElement);
  });
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: the reply box and Chat about this list the card's files.
describe("Chat's @ list", () => {
  afterEach(() => vi.restoreAllMocks());
  const CONC: FileMatches = {
    entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] }],
    more: 0,
    from: "worktree",
    projectName: "m",
  };

  it("asks for the card's files, and sends the picked path in backticks with no @", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue(CONC);
    const send = vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
    render(<Chat detail={base} streaming="" activity={null} framed />);
    await userEvent.type(screen.getByLabelText("Your reply"), "Look at @conc");
    expect(files).toHaveBeenLastCalledWith({ cardId: "c1" }, "conc");
    const list = await screen.findByRole("listbox");
    expect(list.closest("[data-place]")).toHaveAttribute("data-place", "above");
    await userEvent.keyboard("{Enter}");
    expect(send).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(send).toHaveBeenCalledWith("c1", { text: "Look at `docs/CONCEPT.md`" });
  });

  it("opens the list over the phone's dock, inside the dock", async () => {
    vi.spyOn(api, "files").mockResolvedValue(CONC);
    const slot = document.createElement("div");
    document.body.append(slot);
    try {
      render(
        <CardDockProvider value={{ slot, scroller: null }}>
          <Chat detail={base} streaming="" activity={null} framed docked />
        </CardDockProvider>,
      );
      await userEvent.type(screen.getByLabelText("Your reply"), "@spec");
      const list = await screen.findByRole("listbox");
      const panel = list.closest("[data-place]")!;
      expect(panel).toHaveAttribute("data-place", "dock");
      expect(panel.closest(`.${dockStyles.dock}`)).not.toBeNull();
    } finally {
      slot.remove();
    }
  });

  it("closes the list on Esc and keeps a confirm row open, then the row takes the next Esc", async () => {
    vi.spyOn(api, "files").mockResolvedValue(CONC);
    const stop = vi.spyOn(api, "stop").mockResolvedValue(undefined as never);
    const good: LaneActionState = {
      id: "good", label: "Good · on to Mockup", primary: true, enabled: true, reason: null,
      confirm: "The product owner is waiting for your reply.",
    };
    function Both() {
      const [open, setOpen] = useState(true);
      return (
        <>
          {open ? <ConfirmRow action={good} onConfirm={() => {}} onCancel={() => setOpen(false)} /> : null}
          <Chat detail={{ ...base, state: "working", turnRunning: true }} streaming="" activity={null} framed />
        </>
      );
    }
    render(<Both />);
    await userEvent.type(screen.getByLabelText("Your reply"), "@conc");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByRole("group", { name: "Confirm Good · on to Mockup" })).toBeInTheDocument();
    expect(stop).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Confirm Good · on to Mockup" })).toBeNull();
    expect(stop).not.toHaveBeenCalled();
  });
});

// docs/specs/2026-12-14-commands-in-all-chats.md: the reply box's / list.
describe("Chat's / list", () => {
  /** The card page's Send row, as pages/Card.tsx's useSendRow builds it: the actions as `hive:` entries and a confirm row. */
  function WithSendRow({ detail }: { detail: CardDetail }) {
    const actions = laneActionsFor(detail);
    const { press, confirming, cancel, confirm } = useLaneActionPress(detail.id, { onMoved: () => {} });
    const asking = useStillAsking(actions, confirming, cancel);
    return (
      <Chat
        detail={detail}
        streaming=""
        activity={null}
        framed
        actions={actions}
        hiveCommands={hiveCommandsOf(actions.filter((a) => a.id !== "stop"), (a) => void press(a))}
        sendRowNote={asking ? <ConfirmRow action={asking} onConfirm={() => void confirm()} onCancel={cancel} /> : null}
      />
    );
  }
  const reply = () => screen.getByLabelText<HTMLTextAreaElement>("Your reply");
  const waiting: CardDetail = { ...base, turnStatus: { status: "waiting", waitingFor: "per printer or all printers" } };

  it("lists the Send row's actions without Stop, and Claude Code's commands for the card", async () => {
    const commands = vi.spyOn(api, "commands").mockResolvedValue({
      commands: [{ name: "context", description: "Show context usage", argumentHint: "", aliases: [], builtin: true }],
    });
    render(<WithSendRow detail={{ ...base, state: "working", turnRunning: true }} />);
    await userEvent.type(reply(), "/");
    const rows = await screen.findAllByRole("option");
    expect(commands).toHaveBeenCalledWith({ cardId: "c1" });
    expect(rows.map((r) => r.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("/context")]));
    expect(rows.some((r) => /\/hive:stop|\/hive:send-back|\/hive:park/.test(r.textContent ?? ""))).toBe(false);
  });

  it("opens the same confirm row Good opens when /hive:good is picked while the session waits", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const good = vi.spyOn(api, "good").mockResolvedValue(undefined as never);
    render(<WithSendRow detail={waiting} />);
    await userEvent.type(reply(), "/good");
    expect(await screen.findByRole("option", { name: /^\/hive:good/ })).toHaveTextContent("Good · on to Mockup");
    await userEvent.keyboard("{Enter}");
    expect(reply()).toHaveValue("");
    expect(screen.getByRole("group", { name: "Confirm Good · on to Mockup" })).toHaveTextContent(
      "The product owner is waiting for your reply: per printer or all printers",
    );
    expect(good).not.toHaveBeenCalled();
  });

  it("greys Send with the hint when a command carries a file", async () => {
    stubImages();
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    vi.spyOn(api, "uploadFile").mockResolvedValue({ id: "00000000-0000-4000-8000-000000000009", bytes: 1, name: "app.log" });
    render(<WithSendRow detail={base} />);
    await userEvent.type(reply(), "/context ");
    paste(reply(), [new File(["x"], "app.log", { type: "text/plain" })]);
    expect(await screen.findByText("app.log")).toBeInTheDocument();
    expect(await screen.findByText(COMMAND_WITHOUT_IMAGES)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("greys Send with the hint when a command carries an image", async () => {
    stubImages();
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const send = vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
    render(<WithSendRow detail={base} />);
    await userEvent.type(reply(), "/context ");
    paste(reply(), [picture()]);
    await waitFor(() => expect(screen.getByRole("img", { name: "Image to send" })).toBeInTheDocument());
    expect(await screen.findByText(COMMAND_WITHOUT_IMAGES)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    // Words that aren't a command send with their image.
    await userEvent.clear(reply());
    await userEvent.type(reply(), "see this");
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("lists everything partway through a message, with no row selected", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({
      commands: [{ name: "context", description: "Show context usage", argumentHint: "", aliases: [], builtin: true }],
    });
    vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [] });
    render(<WithSendRow detail={base} />);
    await userEvent.type(reply(), "Compare this with /");
    await screen.findByRole("option", { name: /^\/context/ });
    const rows = screen.getAllByRole("option");
    const names = rows.map((r) => r.textContent ?? "");
    expect(names.some((n) => n.startsWith("/hive:good"))).toBe(true);
    expect(names.some((n) => n.startsWith("/hive:list"))).toBe(true);
    expect(names.some((n) => n.startsWith("/hive:read"))).toBe(true);
    expect(rows.filter((r) => r.getAttribute("aria-selected") === "true")).toHaveLength(0);
  });

  it("presses Good partway on Tab, opening its confirm row while the session waits, and leaves the other words unsent", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const good = vi.spyOn(api, "good").mockResolvedValue(undefined as never);
    const send = vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
    render(<WithSendRow detail={waiting} />);
    await userEvent.type(reply(), "Looks good /go");
    await screen.findByRole("option", { name: /^\/hive:good/ });
    await userEvent.keyboard("{Tab}");
    expect(reply()).toHaveValue("Looks good");
    expect(screen.getByRole("group", { name: "Confirm Good · on to Mockup" })).toBeInTheDocument();
    expect(good).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("presses Good partway on Tab at once on a ready card", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const good = vi.spyOn(api, "good").mockResolvedValue(undefined as never);
    const send = vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
    render(<WithSendRow detail={base} />);
    await userEvent.type(reply(), "Looks good /go");
    await screen.findByRole("option", { name: /^\/hive:good/ });
    await userEvent.keyboard("{Tab}");
    await waitFor(() => expect(good).toHaveBeenCalledTimes(1));
    expect(reply()).toHaveValue("Looks good");
    expect(send).not.toHaveBeenCalled();
  });

  it("writes a Claude Code command picked partway as words, and Send sends it as a message", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({
      commands: [{ name: "context", description: "Show context usage", argumentHint: "", aliases: [], builtin: true }],
    });
    const send = vi.spyOn(api, "sendMessage").mockResolvedValue(undefined as never);
    render(<WithSendRow detail={base} />);
    await userEvent.type(reply(), "please run /cont");
    await screen.findByRole("option", { name: /^\/context/ });
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(reply()).toHaveValue("please run /context ");
    expect(send).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]).toEqual(["c1", expect.objectContaining({ text: "please run /context" })]);
  });

  const QUESTION = { id: "q1", kind: "question" as const, questions: [{ question: "Which?", header: "Pick", multiSelect: false, options: [{ label: "A", description: "" }] }] };

  it("lists /hive:list and /hive:read in the reply box, with the card list fetching the card's route", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const read = vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [{ id: "dddd4444-1", title: "Other card", lane: "plan", at: "2026-12-12T15:05:00.000Z" }] });
    render(<WithSendRow detail={base} />);
    await userEvent.type(reply(), "/hive:r");
    expect(await screen.findByRole("option", { name: /^\/hive:read/ })).toHaveTextContent("Read one of the project's cards");
    await userEvent.keyboard("{Enter}");
    expect(reply()).toHaveValue("/hive:read ");
    expect(await screen.findByRole("option", { name: /Other card/ })).toBeInTheDocument();
    expect(read).toHaveBeenCalledWith({ cardId: "c1" });
    await userEvent.clear(reply());
    await userEvent.type(reply(), "/hive:l");
    expect(await screen.findByRole("option", { name: /^\/hive:list/ })).toHaveTextContent("List the project's cards");
  });

});

describe("Chat about this closes the question (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md)", () => {
  const question = {
    id: "q1", kind: "question",
    questions: [{ question: "Which?", header: "Pick", options: [{ label: "A", description: "a" }], multiSelect: false }],
  } as CardDetail["pending"];
  const talking = { ...question, talking: true } as CardDetail["pending"];

  it("posts { talk: true } in Refine, and once the question is gone the reply box has the cursor", async () => {
    const answer = vi.spyOn(api, "answer").mockResolvedValue(undefined);
    const { rerender } = render(<Chat detail={{ ...withChat("a"), pending: question }} streaming="" activity={null} framed />);
    expect(screen.getByLabelText("Your reply")).not.toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    expect(answer).toHaveBeenCalledWith("q1", { talk: true });
    expect(screen.getByLabelText("Your reply")).toHaveFocus();
    rerender(<Chat detail={withChat("a")} streaming="" activity={null} framed />);
    expect(screen.queryByRole("button", { name: "Chat about this" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "A" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Your reply")).toHaveFocus();
  });

  it("keeps the talk-it-over placeholder while typing in the reply box under an unstamped question", async () => {
    render(<Chat detail={{ ...withChat("a"), pending: question }} streaming="" activity={null} framed />);
    await userEvent.type(screen.getByLabelText("Your reply"), "hm");
    expect(screen.getByLabelText("Your reply")).toHaveAttribute("placeholder", "Talk it over: the question stays unanswered");
  });

  it("in Build, shows a talk box for the developer instead of the question card, sends { chat }, and drops it when the question goes", async () => {
    const answer = vi.spyOn(api, "answer").mockResolvedValue(undefined);
    const build: CardDetail = { ...base, lane: "build", state: "needs-you", pending: talking };
    const { rerender } = render(<Chat detail={build} streaming="" activity={null} framed />);
    expect(screen.queryByRole("button", { name: "Chat about this" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "A" })).not.toBeInTheDocument();
    const box = screen.getByPlaceholderText("Your words for the developer: the question stays unanswered");
    expect(box).toHaveFocus();
    await userEvent.type(box, "use A{Enter}");
    expect(answer).toHaveBeenCalledWith("q1", { chat: "use A" });
    await waitFor(() => expect(box).toHaveValue(""));
    rerender(<Chat detail={{ ...build, pending: null }} streaming="" activity={null} framed />);
    expect(screen.queryByPlaceholderText(/Your words for the developer/)).not.toBeInTheDocument();
  });

  it.each([["plan", "planner"], ["check", "reviewer"]] as const)("names the %s lane's %s in the talk box", (lane, role) => {
    render(<Chat detail={{ ...base, lane, pending: talking }} streaming="" activity={null} framed />);
    expect(screen.getByPlaceholderText(`Your words for the ${role}: the question stays unanswered`)).toBeInTheDocument();
  });

  it("shows no talk box in Build for an unstamped question", () => {
    render(<Chat detail={{ ...base, lane: "build", pending: question }} streaming="" activity={null} framed />);
    expect(screen.queryByPlaceholderText(/Your words for/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Chat about this" })).toBeInTheDocument();
  });
});
