import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FILES_PER_REPLY, type ChatAuthor, type ChatItem, type LaneActionState, type PendingItem } from "@hive/shared";
import { ChatItems, ChatLog } from "./ChatLog";
import { imageUrl } from "../api/client";
import { planWaitLine } from "./cardFixtures";
import styles from "./ChatLog.module.css";
import css from "./ChatLog.module.css?raw";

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

describe("images in your messages", () => {
  const id = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
  it("shows a marker as a thumbnail for you, and leaves another author's text alone", () => {
    const container = items([message("1", "you", `Look\n\n[[image:${id}]]`), message("2", "product-owner", "ok")]);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(imageUrl(id));
    expect(container.textContent).not.toContain("[[image");
    expect(container.textContent).toContain("Look");
  });
  it("draws a bubble of only thumbnails for images alone", () => {
    const container = items([message("1", "you", `[[image:${id}]]`)]);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector("p")).toBeNull();
  });
});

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

  it("links only a note's first line, and shows the lines below it as plain text", () => {
    const container = items([
      message("n1", "hive", "Changed an idea: New title.\n\nWas:\nOld title\nOld text\n\nWaited for: nothing", "c9"),
    ]);
    const link = screen.getByRole("link", { name: "Changed an idea: New title." });
    expect(link).toHaveAttribute("href", "/cards/c9");
    expect(link).not.toHaveTextContent("Was:");
    const note = container.querySelector('p[data-from="hive"]')!;
    expect(note.textContent).toMatch(/Changed an idea: New title\.\n\nWas:\nOld title\nOld text\n\nWaited for: nothing$/);
    expect(within(note as HTMLElement).getAllByRole("link")).toHaveLength(1);
    // A note isn't a bubble, so the lines below keep their breaks in an element of their own.
    const lines = link.nextElementSibling!;
    expect(lines).toHaveClass(styles.noteLines!);
    expect(lines.textContent).toBe("\n\nWas:\nOld title\nOld text\n\nWaited for: nothing");
    expect(css).toMatch(/\.noteLines\s*\{[^}]*white-space:\s*pre-wrap/);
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

describe("a plan's wait line", () => {
  const act = (id: string, label: string, primary = false): LaneActionState => ({ id: id as LaneActionState["id"], label, primary, enabled: true, reason: null });
  const buttons = [act("park", "Park", true), act("retry", "Retry"), act("back-to-spec", "Back to Spec")];

  it("says the lead, what's missing, the card it comes with and the advice, as a status", () => {
    const container = items([planWaitLine()], buttons);
    const status = within(container).getByRole("status");
    expect(status).toHaveTextContent("The plan has to wait for code that isn't in this card's worktree.");
    expect(status).toHaveTextContent("Missing the printer table");
    expect(status).toHaveTextContent("It comes with “Phase 1” (Build).");
    expect(status).toHaveTextContent("Retry once “Phase 1” has landed: every planner turn first brings in the latest main.");
    expect(status).toHaveTextContent("Or Park the card: in Ideas it waits for that card");
    expect(within(status).getByRole("link", { name: "“Phase 1”" })).toHaveAttribute("href", "/cards/w1");
  });

  it("says a card that landed is on main now, with its lane, and advises Retry", () => {
    // docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md
    const status = within(items([planWaitLine({ id: "w1", title: "Phase 1", lane: "done" })], buttons)).getByRole("status");
    expect(status).toHaveTextContent("It comes with “Phase 1” (Done).");
    expect(status).toHaveTextContent("“Phase 1” is on main now, so Retry: every planner turn first brings in the latest main.");
    expect(status).not.toHaveTextContent("Park");
  });

  it("offers Park first, as the primary button", () => {
    const container = items([planWaitLine()], buttons);
    const all = within(container).getAllByRole("button");
    expect(all.map((b) => b.textContent)).toEqual(["Park", "Retry", "Back to Spec"]);
    expect(all[0]).toHaveAttribute("data-variant", "primary");
    expect(all[1]).not.toHaveAttribute("data-variant", "primary");
  });

  it("shows the message as written, with no link, when it names no card", () => {
    const container = items([planWaitLine(null)], buttons);
    expect(within(container).getByRole("status")).toHaveTextContent("Missing the printer table.");
    expect(within(container).queryByRole("link")).toBeNull();
  });

  it("shows no buttons without onAction", () => {
    const { container } = render(
      <MemoryRouter>
        <ChatItems items={[planWaitLine()]} lastActions={buttons} />
      </MemoryRouter>,
    );
    expect(within(container).queryByRole("button")).toBeNull();
    expect(within(container).getByRole("status")).toBeInTheDocument();
  });
});

describe("ChatItems: a project chat reply's files", () => {
  const reply = (files: string[], filesGone?: string[]): ChatItem => ({
    kind: "message", id: "m1", at: "2026-12-21T10:00:00Z", from: "project-chat", text: "Made them.", files,
    ...(filesGone ? { filesGone } : {}),
  });
  const withFiles = (list: ChatItem[]) =>
    render(
      <MemoryRouter>
        <ChatItems items={list} chatId="ch1" />
      </MemoryRouter>,
    ).container;

  it("shows pictures as thumbnails that open full size, and other files as links with their paths", async () => {
    withFiles([reply(["logo.svg", "sub dir/a b.png", "notes/plan.html"])]);
    const thumbs = screen.getAllByRole("button", { name: /^Open / });
    expect(thumbs).toHaveLength(2);
    expect(thumbs[0]!.querySelector("img")).toHaveAttribute("src", "/api/chats/ch1/files/logo.svg");
    expect(thumbs[1]!.querySelector("img")).toHaveAttribute("src", "/api/chats/ch1/files/sub%20dir/a%20b.png");
    const link = screen.getByRole("link", { name: "notes/plan.html" });
    expect(link).toHaveAttribute("href", "/api/chats/ch1/files/notes/plan.html");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener");
    await userEvent.click(thumbs[1]!);
    expect(await screen.findByRole("img", { name: "Image 2 of 2" })).toHaveAttribute("src", "/api/chats/ch1/files/sub%20dir/a%20b.png");
  });

  it("shows the first twenty and then 'and N more'", () => {
    withFiles([reply(Array.from({ length: 23 }, (_, i) => `f${i}.txt`))]);
    expect(screen.getAllByRole("link")).toHaveLength(FILES_PER_REPLY);
    expect(screen.getByText("and 3 more")).toBeInTheDocument();
  });

  it("strikes a file that's gone through, with 'deleted' and no link or thumbnail", () => {
    withFiles([reply(["old.txt", "new.txt", "old.png"], ["old.txt", "old.png"])]);
    expect(screen.queryByRole("link", { name: "old.txt" })).toBeNull();
    expect(screen.getByText("old.txt").tagName).toBe("S");
    expect(screen.getByText("old.png").tagName).toBe("S");
    expect(screen.getAllByText("deleted")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
    expect(screen.getByRole("link", { name: "new.txt" })).toBeInTheDocument();
  });

  it("shows nothing for files without a chat id, as on a card's copy", () => {
    items([reply(["a.txt"])]);
    expect(screen.queryByRole("link", { name: "a.txt" })).toBeNull();
  });
});
