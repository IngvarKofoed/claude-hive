import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { ForYouItem } from "@hive/shared";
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
    expect(screen.getByText("flux · Seed it")).toBeInTheDocument();
  });
});
