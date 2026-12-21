import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectChatSummary, ProjectIcon, ProjectSummary } from "@hive/shared";
import { LAST_CHAT_KEY, rememberChat } from "./lastChat";
import { chatPath, ProjectHeading } from "./ProjectHeading";

const project: ProjectSummary = { id: "p1", name: "flux", path: "~/work/flux", trustWarning: false, notifyOff: [], icon: null, color: "teal" };
const chat = (id: string, state: ProjectChatSummary["state"], updatedAt = "2026-11-30T10:00:00.000Z"): ProjectChatSummary => ({
  scratchFiles: 0,
  id,
  projectId: "p1",
  title: id,
  state,
  updatedAt,
});

beforeEach(() => {
  rememberChat("forget", "forget");
  localStorage.clear();
});

function renderHeading(chats: ProjectChatSummary[]) {
  const onChat = vi.fn();
  render(<ProjectHeading project={project} onBoard={() => {}} chats={chats} onChat={onChat} />);
  return onChat;
}

const printer: ProjectIcon = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] };

describe("ProjectHeading", () => {
  it("draws the icon before its name when the project has one, and the dot when it has none", () => {
    const { rerender } = render(<ProjectHeading project={{ ...project, icon: printer }} onBoard={vi.fn()} />);
    const heading = screen.getByRole("heading", { name: "flux" });
    expect(heading.querySelector("svg")).toBeTruthy();
    expect(heading.querySelector("[data-project-color]")!.nextElementSibling).toHaveTextContent("flux");
    rerender(<ProjectHeading project={project} onBoard={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "flux" }).querySelector("svg")).toBeNull();
  });

  it("shows the project's dot before its name, and the path", () => {
    render(<ProjectHeading project={project} onBoard={vi.fn()} />);
    const heading = screen.getByRole("heading", { name: "flux" });
    const dot = heading.querySelector("[data-project-color]")!;
    expect(dot).toHaveAttribute("data-project-color", "teal");
    expect(dot.nextElementSibling).toHaveTextContent("flux");
    expect(screen.getByText("~/work/flux")).toBeInTheDocument();
  });

  it("shows the trust warning through TrustWarning", () => {
    render(<ProjectHeading project={{ ...project, trustWarning: true }} onBoard={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Check again" })).toBeInTheDocument();
  });
});

describe("ProjectHeading's Chat button", () => {
  it("opens a new chat when the project has no chats, with no ●", async () => {
    const onChat = renderHeading([]);
    const button = screen.getByRole("button", { name: "Chat" });
    expect(button).not.toHaveTextContent("●");
    await userEvent.click(button);
    expect(onChat).toHaveBeenCalledWith("/projects/p1/chat");
  });

  it("opens the most recently active chat when none asks and none is remembered", async () => {
    const onChat = renderHeading([
      chat("c1", "idle", "2026-11-30T09:00:00.000Z"),
      chat("c2", "working", "2026-11-30T11:00:00.000Z"),
    ]);
    const button = screen.getByRole("button", { name: "Chat" });
    expect(button).not.toHaveTextContent("●");
    await userEvent.click(button);
    expect(onChat).toHaveBeenCalledWith("/projects/p1/chat/c2");
  });

  it("opens the remembered chat even when another is newer", async () => {
    localStorage.setItem(LAST_CHAT_KEY, JSON.stringify({ p1: "A" }));
    const onChat = renderHeading([
      chat("B", "idle", "2026-11-30T11:00:00.000Z"),
      chat("A", "idle", "2026-11-30T09:00:00.000Z"),
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Chat" }));
    expect(onChat).toHaveBeenCalledWith("/projects/p1/chat/A");
  });

  it("opens the chat that asks, with ● and 'Chat, a question waits'", async () => {
    const onChat = renderHeading([chat("c1", "idle"), chat("c2", "asking")]);
    const button = screen.getByRole("button", { name: "Chat, a question waits" });
    expect(button).toHaveAttribute("title", "Chat, a question waits");
    expect(button).toHaveTextContent("●");
    await userEvent.click(button);
    expect(onChat).toHaveBeenCalledWith("/projects/p1/chat/c2");
  });
});

describe("chatPath", () => {
  const A = chat("A", "idle", "2026-11-30T09:00:00.000Z");
  const B = chat("B", "idle", "2026-11-30T11:00:00.000Z");
  const path = (id: string) => `/projects/p1/chat/${id}`;

  it("opens the remembered chat over a newer one", () => {
    expect(chatPath("p1", [A, B], "A")).toBe(path("A"));
  });

  it("opens an asking chat over the remembered one", () => {
    expect(chatPath("p1", [A, chat("B", "asking", B.updatedAt)], "A")).toBe(path("B"));
  });

  it("opens the remembered chat when it is one of several asking", () => {
    const a = chat("A", "asking", A.updatedAt);
    const c = chat("C", "asking", "2026-11-30T12:00:00.000Z");
    expect(chatPath("p1", [a, c], "A")).toBe(path("A"));
  });

  it("opens the asking chat with the larger updatedAt, wherever it is in the list", () => {
    const a = chat("A", "asking", A.updatedAt);
    const c = chat("C", "asking", "2026-11-30T12:00:00.000Z");
    expect(chatPath("p1", [c, a], null)).toBe(path("C"));
    expect(chatPath("p1", [a, c], null)).toBe(path("C"));
  });

  it("falls back to the latest chat for a remembered id that is gone, ignoring list order", () => {
    expect(chatPath("p1", [A, B], "gone")).toBe(path("B"));
    expect(chatPath("p1", [B, A], "gone")).toBe(path("B"));
  });

  it("opens a new chat when there are none", () => {
    expect(chatPath("p1", [], "A")).toBe("/projects/p1/chat");
  });

  it("keeps the earlier chat in the list on equal updatedAt", () => {
    const x = chat("X", "idle", "t");
    const y = chat("Y", "idle", "t");
    expect(chatPath("p1", [x, y], null)).toBe(path("X"));
  });
});
