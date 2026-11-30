import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatAuthor, ChatItem, LaneActionState } from "@hive/shared";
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
