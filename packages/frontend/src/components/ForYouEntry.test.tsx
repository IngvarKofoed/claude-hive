import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { ForYouItem } from "@hive/shared";
import { api } from "../api/client";
import { ForYouEntry } from "./ForYouEntry";

const item: ForYouItem = {
  card: { id: "c1", projectId: "p", title: "Seed it", lane: "tryit", state: "needs-you", moveError: null, queuePlace: null },
  projectName: "flux",
  projectColor: "amber",
  since: "2026-11-27T10:00:00Z",
  kind: "try-it",
  text: "Try it out",
  pending: null,
  actions: [],
};

describe("ForYouEntry", () => {
  it("carries its project's color as the stripe down its left edge, as a board tile does, with no dot", () => {
    const { container } = render(
      <MemoryRouter>
        <ForYouEntry item={item} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    const entry = screen.getByRole("article");
    expect(entry).toHaveAttribute("data-project-color", "amber");
    expect(container.querySelectorAll("[data-project-color]")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Seed it" }).parentElement).toHaveTextContent("flux · Seed it");
  });

  it("links the card's title to the card, and not the project's name", () => {
    render(
      <MemoryRouter>
        <ForYouEntry item={item} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Seed it" });
    expect(link).toHaveAttribute("href", "/cards/c1");
    expect(link).not.toHaveTextContent("flux");
  });

  it("offers Chat about this on a question, and sends it through api.answer", async () => {
    const answer = vi.spyOn(api, "answer").mockResolvedValue(undefined);
    const asking: ForYouItem = {
      ...item,
      lane: undefined,
      kind: "question",
      pending: {
        id: "q1",
        kind: "question",
        questions: [{ question: "Which?", header: "H", multiSelect: false, options: [{ label: "A", description: "" }] }],
      },
    } as ForYouItem;
    render(
      <MemoryRouter>
        <ForYouEntry item={asking} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    expect(screen.getByText("Which?")).toBeInTheDocument(); // the entry's question stays in view
    await userEvent.type(screen.getByLabelText("Your message"), "wait{Enter}");
    expect(answer).toHaveBeenCalledWith("q1", { chat: "wait" });
    answer.mockRestore();
  });

  it("offers Send & sign off on a Spec question that offers it, and posts signoff through api.answer", async () => {
    const answer = vi.spyOn(api, "answer").mockResolvedValue(undefined);
    const asking = {
      ...item,
      kind: "question",
      pending: {
        id: "q1",
        kind: "question",
        offersSignoff: true,
        questions: [{ question: "Which?", header: "H", multiSelect: false, options: [{ label: "A", description: "" }] }],
      },
    } as ForYouItem;
    render(
      <MemoryRouter>
        <ForYouEntry item={asking} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "A" }));
    await userEvent.click(screen.getByRole("button", { name: "Send & sign off" }));
    expect(answer).toHaveBeenCalledWith("q1", { answers: { "Which?": "A" }, signoff: true });
    answer.mockRestore();
  });
});
