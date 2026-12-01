import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import type { ProjectChatSummary, ProjectSummary } from "@hive/shared";
import { HomeProjectHeading } from "./HomeProjectHeading";
import { LAST_CHAT_KEY, rememberChat } from "./lastChat";

// docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md, The heading.

const flux: ProjectSummary = { id: "p1", name: "flux", path: "/r/flux", trustWarning: false, notify: true, color: "teal" };
const chat = (id: string, state: ProjectChatSummary["state"], updatedAt = "2026-11-30T10:00:00.000Z"): ProjectChatSummary => ({
  id,
  projectId: "p1",
  title: `Chat ${id}`,
  state,
  updatedAt,
});

beforeEach(() => {
  rememberChat("forget", "forget");
  localStorage.clear();
});

function show(chats: ProjectChatSummary[] = [], ideas = 0) {
  return render(
    <MemoryRouter>
      <HomeProjectHeading project={flux} chats={chats} ideas={ideas} />
    </MemoryRouter>,
  );
}

/** A CSS module's text, read as the styling rules test reads it. */
const css = (name: string) =>
  Object.entries(import.meta.glob<string>("./*.module.css", { query: "?raw", import: "default", eager: true })).find(
    ([path]) => path.endsWith(name),
  )![1];

const rule = (source: string, selector: string) => {
  const start = source.indexOf(`${selector} {`);
  return start === -1 ? "" : source.slice(start, source.indexOf("}", start));
};

describe("HomeProjectHeading", () => {
  it("names the project in an h3 with its dot", () => {
    show();
    const heading = screen.getByRole("heading", { level: 3, name: "flux" });
    expect(heading.querySelector('[aria-hidden="true"][data-project-color="teal"]')).toBeTruthy();
  });

  it("links Chat to a new chat, with no ●, while the project has no chats", () => {
    show([]);
    const link = screen.getByRole("link", { name: "Chat" });
    expect(link.getAttribute("href")).toBe("/projects/p1/chat");
    expect(link.textContent).toBe("Chat");
    expect(link.hasAttribute("data-asks")).toBe(false);
    expect(link.getAttribute("title")).toBeNull();
  });

  it("links Chat to the most recently active chat, with no ●, while none asks and none is remembered", () => {
    show([chat("c1", "idle", "2026-11-30T09:00:00.000Z"), chat("c2", "working", "2026-11-30T11:00:00.000Z")]);
    const link = screen.getByRole("link", { name: "Chat" });
    expect(link.getAttribute("href")).toBe("/projects/p1/chat/c2");
    expect(link.textContent).toBe("Chat");
    expect(link.hasAttribute("data-asks")).toBe(false);
  });

  it("links Chat to the remembered chat, and follows another tab's pick without remounting", () => {
    localStorage.setItem(LAST_CHAT_KEY, JSON.stringify({ p1: "A" }));
    show([chat("B", "idle", "2026-11-30T11:00:00.000Z"), chat("A", "idle", "2026-11-30T09:00:00.000Z")]);
    expect(screen.getByRole("link", { name: "Chat" }).getAttribute("href")).toBe("/projects/p1/chat/A");
    localStorage.setItem(LAST_CHAT_KEY, JSON.stringify({ p1: "B" }));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: LAST_CHAT_KEY }));
    });
    expect(screen.getByRole("link", { name: "Chat" }).getAttribute("href")).toBe("/projects/p1/chat/B");
  });

  it("links Chat to the chat that asks, with an aria-hidden ● and the Board's label", () => {
    show([chat("c1", "idle"), chat("c2", "asking")]);
    const link = screen.getByRole("link", { name: "Chat, a question waits" });
    expect(link.getAttribute("href")).toBe("/projects/p1/chat/c2");
    expect(link.getAttribute("title")).toBe("Chat, a question waits");
    expect(link.hasAttribute("data-asks")).toBe(true);
    expect(link.textContent).toBe("Chat ●");
    expect(within(link).getByText("●").getAttribute("aria-hidden")).toBe("true");
  });

  it("links Ideas to the project's Ideas page, with the count in a pill when there are any", () => {
    show([], 2);
    const link = screen.getByRole("link", { name: "Ideas, 2" });
    expect(link.getAttribute("href")).toBe("/projects/p1/ideas");
    expect(link.textContent).toBe("Ideas2");
    expect(within(link).getByText("2").className).toMatch(/count/);
  });

  it("reads just Ideas with none", () => {
    show([], 0);
    const link = screen.getByRole("link", { name: "Ideas" });
    expect(link.getAttribute("href")).toBe("/projects/p1/ideas");
    expect(link.textContent).toBe("Ideas");
    expect(link.getAttribute("aria-label")).toBeNull();
  });

  describe("CSS", () => {
    const source = css("/HomeProjectHeading.module.css");

    it("sets the name at the base size, semibold, in the text color, taking the free width", () => {
      const name = rule(source, ".name");
      expect(name).toContain("font-size: var(--text-base)");
      expect(name).toContain("font-weight: var(--weight-semibold)");
      expect(name).toContain("color: var(--color-text)");
      expect(name).toContain("flex: 1");
      expect(name).toContain("min-width: 0");
      expect(rule(source, ".name .dot")).toContain("width: var(--project-dot-size)");
    });

    it("draws Chat and Ideas as small bordered links, and Chat in the needs-you colors while it asks", () => {
      const link = rule(source, ".link");
      expect(link).toContain("border: var(--border-width) solid var(--color-border-strong)");
      expect(link).toContain("background: var(--color-surface)");
      expect(link).toContain("text-decoration: none");
      const asks = rule(source, ".link[data-asks]:hover");
      expect(asks).toContain("background: var(--color-needs-you-bg)");
      expect(asks).toContain("color: var(--color-needs-you-text)");
      const count = rule(source, ".count");
      expect(count).toContain("font-size: var(--text-xs)");
      expect(count).toContain("font-variant-numeric: tabular-nums");
    });
  });
});
