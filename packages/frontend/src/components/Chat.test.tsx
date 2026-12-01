import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardDetail } from "@hive/shared";
import { api } from "../api/client";
import { applyCardEvent, type CardLive } from "./cardState";
import { Chat, PastChat, isAtBottom } from "./Chat";
import { laneActionsFor } from "./laneActions";

const base: CardDetail = {
  id: "c1",
  projectId: "p1",
  projectName: "m",
  projectColor: "blue",
  title: "T",
  ideaTitle: "i",
  ideaText: "i",
  lane: "refine",
  state: "needs-you",
  moveError: null, queuePlace: null, waiting: null, turnStatus: null, waitsFor: null,
  branch: null,
  worktreePath: null,
  brief: null,
  mockup: null,
  spec: null,
  specPath: null,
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
