import { act, fireEvent, render, screen } from "@testing-library/react";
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
  moveError: null, queuePlace: null,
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
  const activityLine = (container: HTMLElement) => container.querySelector('[class*="activity"]');

  it("shows thinking… in the activity line while a turn runs and nothing else shows, before a pending card", () => {
    const { container, rerender } = render(<Chat detail={running} streaming="" activity={null} framed />);
    expect(activityLine(container)).toHaveTextContent("thinking…");
    expect(screen.getByRole("log")).toHaveTextContent("thinking…");
    // The line's place is under the streaming bubble and above a pending card: a tool's line shows beside a question.
    rerender(<Chat detail={{ ...running, pending: question }} streaming="" activity="reading src/app.ts…" framed />);
    const line = activityLine(container)!;
    expect(line.compareDocumentPosition(screen.getByText("Which?")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("puts a tool's line in its place, and hides both while text streams or a question waits", () => {
    const { container, rerender } = render(<Chat detail={running} streaming="" activity="reading src/app.ts…" framed />);
    expect(activityLine(container)).toHaveTextContent("reading src/app.ts…");
    expect(screen.queryByText("thinking…")).toBeNull();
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
    let state: CardLive = { detail: { ...base, lane: "refine" }, streaming: "", activity: null };
    const step = (event: Parameters<typeof applyCardEvent>[1]) => (state = applyCardEvent(state, event));
    const you = { kind: "message", id: "m1", at: "t", from: "you", text: "Per printer" } as const;
    const reply = { kind: "message", id: "m2", at: "t", from: "product-owner", text: "Ok" } as const;

    step({ type: "chat.message", cardId: "c1", item: you });
    step({ type: "turn.started", cardId: "c1" });
    expect(shown(state)).toBe("thinking…");
    step({ type: "chat.activity", cardId: "c1", text: "reading src/app.ts…" });
    expect(shown(state)).toBe("reading src/app.ts…");
    step({ type: "chat.activity", cardId: "c1", text: null });
    expect(shown(state)).toBe("thinking…");
    step({ type: "chat.delta", cardId: "c1", text: "Ok" });
    expect(shown(state)).toBeNull();
    step({ type: "chat.message", cardId: "c1", item: reply });
    expect(shown(state)).toBe("thinking…");
    step({ type: "pending.updated", cardId: "c1", pending: question });
    expect(shown(state)).toBeNull();
    step({ type: "pending.updated", cardId: "c1", pending: null });
    expect(shown(state)).toBe("thinking…");
    step({ type: "turn.ended", cardId: "c1" });
    expect(shown(state)).toBeNull();
  });

  it("shows thinking… for a card fetched mid-turn, with no event applied", () => {
    const { container } = render(<Chat detail={running} streaming="" activity={null} framed />);
    expect(activityLine(container)).toHaveTextContent("thinking…");
  });

  it("shows the error and no thinking… when the send is rejected", async () => {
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
