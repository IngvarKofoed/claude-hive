import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import type { ForYouChat } from "@hive/shared";
import { BackendScope } from "./backendScope";
import { installBackends, restoreBackends, MAC, STUDIO } from "./backendFixtures";
import { ForYouChatEntry } from "./ForYouChatEntry";

const chat: ForYouChat = {
  chat: { id: "ch1", projectId: "p1", title: "Printer fonts" },
  projectName: "flux",
  projectColor: "amber",
  projectIcon: null,
  since: "2026-12-23T10:00:00Z",
  text: "Per printer or all printers?",
  pending: {
    id: "q1",
    kind: "question",
    questions: [
      {
        header: "Scope",
        question: "Per printer or all printers?",
        multiSelect: false,
        options: [
          { label: "Per printer", description: "" },
          { label: "All printers", description: "" },
        ],
      },
      { header: "Limit", question: "What is the maximum?", multiSelect: false, options: [] },
    ],
  } as ForYouChat["pending"],
};
const NOW = Date.parse("2026-12-23T11:00:00Z");

const show = (backend?: typeof STUDIO) =>
  render(
    <MemoryRouter>
      {backend ? (
        <BackendScope backend={backend} rows>
          <ForYouChatEntry chat={chat} nowMs={NOW} />
        </BackendScope>
      ) : (
        <ForYouChatEntry chat={chat} nowMs={NOW} />
      )}
    </MemoryRouter>,
  );

afterEach(() => restoreBackends());

describe("ForYouChatEntry", () => {
  it("shows the tag, project, chat title link and how long ago", () => {
    show();
    expect(screen.getByText("Chat · question")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Printer fonts" }).parentElement).toHaveTextContent("flux · Printer fonts");
    expect(screen.getByText("1 h ago")).toBeInTheDocument();
    expect(screen.getByRole("article")).toHaveAttribute("data-project-color", "amber");
  });

  it("shows every question read only, with its options ending in your own words", () => {
    show();
    expect(screen.getByText("Scope")).toBeInTheDocument();
    expect(screen.getByText("Per printer or all printers?")).toBeInTheDocument();
    expect(screen.getByText("Per printer · All printers · or your own words")).toBeInTheDocument();
    expect(screen.getByText("Limit")).toBeInTheDocument();
    expect(screen.getByText("What is the maximum?")).toBeInTheDocument();
    expect(screen.getByText("or your own words")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("links the title and Open the chat to the chat", () => {
    show();
    expect(screen.getByRole("link", { name: "Printer fonts" })).toHaveAttribute("href", "/projects/p1/chat/ch1");
    expect(screen.getByRole("link", { name: "Open the chat" })).toHaveAttribute("href", "/projects/p1/chat/ch1");
  });

  it("scopes both links to another machine, naming it after the project", () => {
    installBackends([MAC, STUDIO]);
    show(STUDIO);
    expect(screen.getByRole("link", { name: "Printer fonts" })).toHaveAttribute("href", "/on/studio/projects/p1/chat/ch1");
    expect(screen.getByRole("link", { name: "Open the chat" })).toHaveAttribute("href", "/on/studio/projects/p1/chat/ch1");
    expect(screen.getByRole("link", { name: "Printer fonts" }).parentElement).toHaveTextContent("flux studio · Printer fonts");
  });

  it("greys its links while the machine can't be reached", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    const { container } = show(STUDIO);
    const row = container.querySelector("[inert]");
    expect(row).not.toBeNull();
    expect(row).toHaveAttribute("data-unreachable");
    expect(row!.querySelector("article")).not.toBeNull();
  });
});
