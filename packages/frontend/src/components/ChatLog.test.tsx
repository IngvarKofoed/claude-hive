import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatAuthor, ChatItem, LaneActionState, PendingItem } from "@hive/shared";
import { ChatItems, ChatLog } from "./ChatLog";

afterEach(() => vi.restoreAllMocks());

const message = (id: string, from: ChatAuthor, text: string, cardId?: string): ChatItem => ({
  kind: "message",
  id,
  at: "t",
  from,
  text,
  ...(cardId ? { cardId } : {}),
});

function items(list: ChatItem[], lastActions: LaneActionState[] = [], onAction = vi.fn()) {
  return render(
    <MemoryRouter>
      <ChatItems items={list} lastActions={lastActions} onAction={onAction} />
    </MemoryRouter>,
  ).container;
}

function log(streaming: string, streamingFrom: ChatAuthor = "project-chat") {
  return render(
    <MemoryRouter>
      <ChatLog
        items={[]}
        streaming={streaming}
        streamingFrom={streamingFrom}
        activity={null}
        turnRunning
        pending={null}
        onError={() => {}}
      />
    </MemoryRouter>,
  ).container;
}

const RICH = "Some **bold** and `code`:\n\n- one\n- two\n\nSee [the docs](https://docs.example/x).";

describe("ChatItems", () => {
  it.each(["spec-writer", "you"] as const)("renders a message from %s as Markdown", (from) => {
    const container = items([message("m1", from, RICH)]);
    expect(container.querySelector('[data-variant="chat"]')).not.toBeNull();
    expect(container.querySelector("strong")).toHaveTextContent("bold");
    expect(container.querySelector("code")).toHaveTextContent("code");
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["one", "two"]);
    const link = screen.getByRole("link", { name: "the docs" });
    expect(link).toHaveAttribute("href", "https://docs.example/x");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows two lines split by one line break on separate lines in your bubble", () => {
    const container = items([message("m1", "you", "first line\nsecond line")]);
    const paragraph = container.querySelector('[data-from="you"] p')!;
    expect(paragraph.querySelector("br")).not.toBeNull();
    expect(paragraph.firstChild?.textContent).toBe("first line");
    expect(paragraph.lastChild?.textContent).toMatch(/second line$/);
  });

  it("keeps a hive note plain, and a message with a cardId the link to its card", () => {
    const container = items([
      message("n1", "hive", "A **plain** note"),
      message("n2", "project-chat", "Made an idea: **T**", "c9"),
    ]);
    const note = container.querySelector('p[data-from="hive"]')!;
    expect(note).toHaveTextContent("A **plain** note");
    expect(note.querySelector("strong")).toBeNull();
    const link = screen.getByRole("link", { name: "Made an idea: **T**" });
    expect(link).toHaveAttribute("href", "/cards/c9");
    expect(link).not.toHaveAttribute("target");
    expect(container.querySelector('[data-variant="chat"]')).toBeNull();
  });

  it("keeps an error line plain text with its action buttons", () => {
    const retry: LaneActionState = { id: "retry", label: "Retry", primary: false, enabled: true, reason: null };
    const container = items([{ kind: "error", id: "e1", at: "t", message: "Failed: **x**", actions: ["retry"] }], [retry]);
    const bubble = container.querySelector('[data-from="error"]')! as HTMLElement;
    expect(bubble.querySelector("p")).toHaveTextContent("Failed: **x**");
    expect(bubble.querySelector('[data-variant="chat"]')).toBeNull();
    expect(within(bubble).getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});

describe("ChatLog's streaming bubble", () => {
  it("renders the reply being written as Markdown", () => {
    const container = log("# Draft brief\n\nThe problem is");
    expect(container.querySelector("[data-streaming]")).not.toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Draft brief" })).toBeInTheDocument();
  });

  it("renders an unclosed code fence as a code block to the end", () => {
    const container = log("Here:\n\n```ts\nconst a = 1;\nconst b");
    const code = container.querySelector("[data-streaming] pre > code");
    expect(code).not.toBeNull();
    expect(code).toHaveTextContent("const a = 1; const b");
  });
});

describe("ChatLog's activity line", () => {
  const renderLog = (over: Partial<Parameters<typeof ChatLog>[0]> = {}) =>
    render(
      <MemoryRouter>
        <ChatLog
          items={[]}
          streaming=""
          streamingFrom="product-owner"
          activity={null}
          turnRunning
          pending={null}
          onError={() => {}}
          {...over}
        />
      </MemoryRouter>,
    );
  const line = (container: HTMLElement) => container.querySelector("p[data-working], p:has(> span)")!;

  it("moves on Thinking…, keeps the same element for a tool line, and goes when text streams in", () => {
    const { container, rerender } = renderLog();
    const p = screen.getByText("Thinking…").closest("p")!;
    expect(p).toHaveAttribute("data-working");
    expect(p.querySelector("svg")).not.toBeNull();
    const span = screen.getByText("Thinking…");
    const again = (props: Partial<Parameters<typeof ChatLog>[0]>) =>
      rerender(
        <MemoryRouter>
          <ChatLog items={[]} streaming="" streamingFrom="product-owner" activity={null} turnRunning pending={null} onError={() => {}} {...props} />
        </MemoryRouter>,
      );
    again({ activity: "reading src/x.ts…" });
    expect(screen.getByText("reading src/x.ts…")).toBe(span);
    expect(screen.getByText("reading src/x.ts…").closest("p")).toBe(p);
    again({ streaming: "Some text" });
    expect(container.querySelector("p[data-working]")).toBeNull();
    expect(screen.queryByText("Thinking…")).toBeNull();
  });

  it("shows a limit wait and an api wait still, with no logo", () => {
    const limit = renderLog({ waiting: { kind: "limit", name: "5-hour limit", resetsAt: "2026-11-30T15:50:00Z" } });
    const p = line(limit.container);
    expect(p).not.toHaveAttribute("data-working");
    expect(p.querySelector("svg")).toBeNull();
    limit.unmount();
    const api = renderLog({ waiting: { kind: "api", attempt: 1, of: 3, at: new Date(Date.now() + 24_000).toISOString() } });
    expect(api.container.querySelector("p[data-working]")).toBeNull();
    expect(api.container.querySelector("svg")).toBeNull();
    expect(api.container.textContent).toMatch(/again in/);
  });

  it("shows an activity flagged as a wait still, and the same activity without the flag moving", () => {
    const wait = renderLog({ activity: "Trying the committer again in 30 s", activityWait: true });
    expect(screen.getByText("Trying the committer again in 30 s").closest("p")).not.toHaveAttribute("data-working");
    expect(wait.container.querySelector("svg")).toBeNull();
    wait.unmount();
    renderLog({ activity: "Trying the committer again in 30 s" });
    expect(screen.getByText("Trying the committer again in 30 s").closest("p")).toHaveAttribute("data-working");
  });

  it("stills a tool's line left above a permission or question that waits for you, and moves it again once answered", () => {
    const permission: PendingItem = { id: "p1", kind: "permission", toolName: "Bash", detail: "npm test" };
    const { rerender } = renderLog({ activity: "running npm test…", pending: permission });
    const p = screen.getByText("running npm test…").closest("p")!;
    expect(p).not.toHaveAttribute("data-working");
    expect(p.querySelector("svg")).toBeNull();
    const question: PendingItem = {
      id: "q1",
      kind: "question",
      questions: [{ question: "Round up or down?", header: "Rounding", options: [{ label: "Up", description: "" }], multiSelect: false }],
    };
    const again = (pending: PendingItem | null) =>
      rerender(
        <MemoryRouter>
          <ChatLog items={[]} streaming="" streamingFrom="product-owner" activity="running npm test…" turnRunning pending={pending} onError={() => {}} />
        </MemoryRouter>,
      );
    again(question);
    expect(screen.getByText("running npm test…").closest("p")).not.toHaveAttribute("data-working");
    again(null);
    expect(screen.getByText("running npm test…").closest("p")).toHaveAttribute("data-working");
  });

  it("moves in a project chat, which has no activityWait", () => {
    renderLog({ streamingFrom: "project-chat" });
    expect(screen.getByText("Thinking…").closest("p")).toHaveAttribute("data-working");
  });
});
