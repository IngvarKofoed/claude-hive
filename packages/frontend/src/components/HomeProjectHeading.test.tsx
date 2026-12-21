import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectChatSummary, ProjectIcon, ProjectSummary } from "@hive/shared";
import { HomeProjectHeading, type HeadingGrip } from "./HomeProjectHeading";
import { LAST_CHAT_KEY, rememberChat } from "./lastChat";

// docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md, The heading.

const flux: ProjectSummary = { id: "p1", name: "flux", path: "/r/flux", trustWarning: false, notifyOff: [], icon: null, color: "teal" };
const chat = (id: string, state: ProjectChatSummary["state"], updatedAt = "2026-11-30T10:00:00.000Z"): ProjectChatSummary => ({
  scratchFiles: 0,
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

function show(chats: ProjectChatSummary[] = [], ideas = 0, grip?: HeadingGrip) {
  return render(
    <MemoryRouter>
      <HomeProjectHeading project={flux} chats={chats} ideas={ideas} grip={grip} />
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

const printer: ProjectIcon = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] };

describe("HomeProjectHeading", () => {
  it("draws the project's icon in its color in place of the dot", () => {
    render(
      <MemoryRouter>
        <HomeProjectHeading project={{ ...flux, icon: printer }} chats={[]} ideas={0} />
      </MemoryRouter>,
    );
    const heading = screen.getByRole("heading", { level: 3, name: "flux" });
    const mark = heading.querySelector('[data-project-color="teal"]')!;
    expect(mark.querySelector("svg")).toBeTruthy();
  });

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

  describe("the grip", () => {
    it("is a button named for the project, with the title and the keys line, before the name", () => {
      const onPointerDown = vi.fn();
      const onKeyDown = vi.fn();
      show([], 0, { describedBy: "help", onPointerDown, onKeyDown, lifted: false });
      const grip = screen.getByRole("button", { name: "Move flux" });
      expect(grip.getAttribute("type")).toBe("button");
      expect(grip.getAttribute("title")).toBe("Drag to change the order of projects");
      expect(grip.getAttribute("aria-describedby")).toBe("help");
      expect(grip.hasAttribute("data-lifted")).toBe(false);
      expect(grip.querySelectorAll("svg circle")).toHaveLength(6);
      expect(grip.compareDocumentPosition(screen.getByRole("heading", { level: 3 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      fireEvent.pointerDown(grip);
      fireEvent.keyDown(grip, { key: " " });
      expect(onPointerDown).toHaveBeenCalledTimes(1);
      expect(onKeyDown).toHaveBeenCalledTimes(1);
      // Chat and Ideas stay as they were.
      expect(screen.getByRole("link", { name: "Chat" }).getAttribute("href")).toBe("/projects/p1/chat");
      expect(screen.getByRole("link", { name: "Ideas" }).getAttribute("href")).toBe("/projects/p1/ideas");
    });

    it("stays shown while its project is lifted", () => {
      show([], 0, { describedBy: "help", lifted: true });
      expect(screen.getByRole("button", { name: "Move flux" }).hasAttribute("data-lifted")).toBe(true);
    });

    it("isn't there without a grip", () => {
      show();
      expect(screen.queryByRole("button")).toBeNull();
    });

    it("sits in the gutter, transparent until hovered, focused or lifted", () => {
      const source = css("/HomeProjectHeading.module.css");
      const grip = rule(source, ".grip");
      expect(grip).toContain("position: absolute");
      expect(grip).toContain("right: 100%");
      expect(grip).toContain("width: var(--reorder-grip-width)");
      expect(grip).toContain("opacity: 0");
      expect(source).toContain(".heading:hover .grip,\n.grip:focus-visible,\n.grip[data-lifted] {\n  opacity: 1;");
      expect(rule(source, ".heading")).toContain("position: relative");
    });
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
