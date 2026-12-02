import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { LaneSteps } from "./LaneSteps";

const strip = (props: Partial<Parameters<typeof LaneSteps>[0]>) =>
  render(
    <MemoryRouter>
      <LaneSteps current="spec" navigable cardId="c1" {...props} />
    </MemoryRouter>,
  );

function State() {
  const location = useLocation();
  return <p data-testid="state">{`${location.pathname}${location.search} ${JSON.stringify(location.state)}`}</p>;
}

describe("LaneSteps", () => {
  it("draws a skipped lane as '– Mockup', plain text and never a link", () => {
    strip({ skipped: ["mockup"] });
    const list = screen.getByRole("list", { name: "Lanes" });
    expect(within(list).getByText("– Mockup")).not.toHaveAttribute("href");
    expect(within(list).queryByRole("link", { name: /Mockup/ })).toBeNull();
    expect(within(list).getByRole("link", { name: "✓ Refine" })).toBeInTheDocument();
  });

  it("links Mockup like any past lane when it wasn't skipped", () => {
    strip({});
    expect(screen.getByRole("link", { name: "✓ Mockup" })).toHaveAttribute("href", "/cards/c1?lane=mockup");
  });

  // docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md: the strip links to the card's own URL.
  it("links every past lane to the card's own URL, from any page", () => {
    strip({ onLaneView: false });
    for (const [name, lane] of [["✓ Ideas", "ideas"], ["✓ Refine", "refine"], ["✓ Mockup", "mockup"]] as const) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", `/cards/c1?lane=${lane}`);
    }
  });

  it("leaves the current lane unlinked on the lane view with no look-back", () => {
    strip({ onLaneView: true, viewing: null });
    expect(screen.queryByRole("link", { name: "● Spec" })).toBeNull();
    expect(screen.getByText("● Spec").closest("li")).toHaveAttribute("aria-current", "step");
  });

  it("links the current lane to the card from a look-back", () => {
    strip({ onLaneView: true, viewing: "refine" });
    expect(screen.getByRole("link", { name: "● Spec" })).toHaveAttribute("href", "/cards/c1");
  });

  it("links the current lane to the card from History, Sessions and Tokens", () => {
    strip({ onLaneView: false, viewing: null });
    expect(screen.getByRole("link", { name: "● Spec" })).toHaveAttribute("href", "/cards/c1");
  });

  it("draws the lane being looked back at as an unlinked span marked as the page", () => {
    strip({ onLaneView: true, viewing: "refine" });
    expect(screen.queryByRole("link", { name: "✓ Refine" })).toBeNull();
    const span = screen.getByText("✓ Refine");
    expect(span.tagName).toBe("SPAN");
    expect(span).toHaveAttribute("aria-current", "page");
    expect(span.closest("li")).toHaveAttribute("data-viewing");
  });

  it("links nothing when it isn't navigable, and never a future lane", () => {
    strip({ navigable: false, onLaneView: false });
    expect(screen.queryAllByRole("link")).toEqual([]);
    cleanup();
    strip({ onLaneView: false });
    for (const name of ["Plan", "Build", "Check", "Try it", "Ship", "Done"]) {
      expect(screen.queryByRole("link", { name })).toBeNull();
    }
  });

  it("passes the page's location state on with every link", async () => {
    render(
      <MemoryRouter initialEntries={["/cards/c1/tokens"]}>
        <LaneSteps current="spec" navigable cardId="c1" onLaneView={false} linkState={{ mark: 1 }} />
        <Routes>
          <Route path="*" element={<State />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("link", { name: "✓ Refine" }));
    expect(screen.getByTestId("state")).toHaveTextContent('/cards/c1?lane=refine {"mark":1}');
  });

  it("draws a skipped lane as past in the compact strip", () => {
    const { container } = strip({ compact: true, skipped: ["mockup"] });
    const segments = container.querySelectorAll("li");
    expect(Array.from(segments).map((s) => s.getAttribute("data-status")).slice(0, 4)).toEqual([
      "past",
      "past",
      "past",
      "current",
    ]);
  });
  describe("the compact strip's hands-off lanes", () => {
    // docs/specs/2026-12-01-hands-off-lanes-in-their-own-color-on-th.md. jsdom has no cascade: the colors are pinned in
    // styles/laneStrip.test.ts, which element carries data-hands-off is pinned here.
    const read = (container: HTMLElement) =>
      [...container.querySelectorAll("li")].map((li) => ({
        status: li.getAttribute("data-status"),
        handsOff: li.hasAttribute("data-hands-off"),
      }));
    const HANDS_OFF = [4, 5, 6, 8];

    it("marks exactly Plan, Build, Check and Ship, for a card in Build", () => {
      const { container } = strip({ compact: true, current: "build" });
      const segments = read(container);
      expect(segments.map((s) => s.status)).toEqual([
        "past", "past", "past", "past", "past", "current", "future", "future", "future", "future",
      ]);
      expect(segments.map((s, i) => (s.handsOff ? i : -1)).filter((i) => i >= 0)).toEqual(HANDS_OFF);
    });

    it("leaves a current Spec, Try it and Done segment unmarked while the hands-off ones stay marked", () => {
      for (const current of ["spec", "tryit"] as const) {
        const { container } = strip({ compact: true, current });
        const segments = read(container);
        expect(segments.find((s) => s.status === "current")!.handsOff).toBe(false);
        expect(segments.map((s, i) => (s.handsOff ? i : -1)).filter((i) => i >= 0)).toEqual(HANDS_OFF);
        cleanup();
      }
      const { container } = strip({ compact: true, current: "done" });
      const segments = read(container);
      expect(segments.at(-1)).toEqual({ status: "current", handsOff: false });
      expect(segments.map((s, i) => (s.handsOff ? i : -1)).filter((i) => i >= 0)).toEqual(HANDS_OFF);
    });

    it("leaves a skipped Mockup unmarked and drawn past", () => {
      const { container } = strip({ compact: true, skipped: ["mockup"] });
      const mockup = read(container)[2]!;
      expect(mockup).toEqual({ status: "past", handsOff: false });
    });

    it("puts nothing on the named strip", () => {
      const { container } = strip({ current: "build" });
      expect(container.querySelectorAll("li[data-hands-off]")).toHaveLength(0);
    });
  });
});
