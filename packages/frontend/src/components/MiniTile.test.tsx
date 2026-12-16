import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import type { CardSummary, ProjectIcon } from "@hive/shared";
import { cameFromForYou } from "./fromForYou";
import { MiniTile } from "./MiniTile";

const card = (overrides: Partial<CardSummary> = {}): CardSummary => ({
  id: "c1",
  projectId: "p1",
  title: "Make the printer font adjustable",
  lane: "build",
  state: "needs-you",
  moveError: null,
  queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
  ...overrides,
});

function show(c: CardSummary = card()) {
  return render(
    <MemoryRouter>
      <MiniTile card={c} projectColor="green" projectIcon={null} />
    </MemoryRouter>,
  );
}

describe("MiniTile", () => {
  it("shows the title in full in its title attribute, the lane's name, the strip and the badge", () => {
    const { container } = show();
    const title = screen.getByText("Make the printer font adjustable");
    expect(title.getAttribute("title")).toBe("Make the printer font adjustable");
    expect(screen.getByText("Build")).toBeTruthy();
    const strip = container.querySelector("ol");
    expect(strip?.getAttribute("aria-hidden")).toBe("true");
    expect(strip?.querySelector('[data-status="current"]')).toBeTruthy();
    expect(screen.getByText("● needs you").getAttribute("data-tone")).toBe("needs-you");
    expect(screen.queryByText(/Queued/)).toBeNull();
  });

  it("shows ▶ working, and the queue place only when the card is queued", () => {
    show(card({ lane: "ship", state: "working", queuePlace: 2 }));
    expect(screen.getByText("▶ working").getAttribute("data-tone")).toBe("working");
    expect(screen.getByText("Queued · 2nd")).toBeTruthy();
  });

  it("is one link to the card, in the project's color, read as one sentence", () => {
    const { container } = show(card({ title: "Title" }));
    const link = screen.getByRole("link", { name: "Title, Build, needs you" });
    expect(link.getAttribute("href")).toBe("/cards/c1");
    expect(link.getAttribute("data-project-color")).toBe("green");
    expect(container.firstElementChild).toBe(link);
  });

  it("adds the queue place to its name", () => {
    show(card({ title: "Title", lane: "ship", state: "working", queuePlace: 2 }));
    expect(screen.getByRole("link", { name: "Title, Ship, working, queued 2nd" })).toBeTruthy();
  });

  it("has no buttons, and nothing else to tab to", () => {
    const { container } = show(card({ lane: "ship", state: "working", queuePlace: 1 }));
    expect(screen.queryAllByRole("button")).toEqual([]);
    const focusable = container.querySelectorAll("a, button, input, select, textarea, [tabindex]");
    expect(focusable).toHaveLength(1);
    expect(focusable[0]!.tagName).toBe("A");
  });

  describe("opening", () => {
    function CardProbe() {
      const location = useLocation();
      return (
        <p>
          at {location.pathname} from for you: {String(cameFromForYou(location.state))}
        </p>
      );
    }
    function Where() {
      return <p>now at {useLocation().pathname}</p>;
    }
    function page() {
      return render(
        <MemoryRouter initialEntries={["/for-you"]}>
          <Where />
          <Routes>
            <Route path="/for-you" element={<MiniTile card={card()} projectColor="green" projectIcon={null} />} />
            <Route path="/cards/:id" element={<CardProbe />} />
          </Routes>
        </MemoryRouter>,
      );
    }

    it("opens the card from away from its title, remembering For you", async () => {
      page();
      fireEvent.click(screen.getByText("Build"));
      expect(await screen.findByText("at /cards/c1 from for you: true")).toBeTruthy();
    });

    it("leaves a Cmd-click and a middle click to the browser", () => {
      page();
      const link = screen.getByRole("link");
      const prevented: boolean[] = [];
      // Bubbles up after React Router has seen the click; then stop jsdom's own navigation.
      const listener = (event: Event) => {
        prevented.push(event.defaultPrevented);
        event.preventDefault();
      };
      window.addEventListener("click", listener);
      try {
        fireEvent.click(link, { metaKey: true });
        fireEvent.click(link, { button: 1 });
      } finally {
        window.removeEventListener("click", listener);
      }
      expect(prevented).toEqual([false, false]);
      expect(screen.getByText("now at /for-you")).toBeTruthy();
    });
  });

  it("says it waits for the limit, in its name too, and nothing for an api wait", () => {
    const waiting = { kind: "limit", name: "5-hour limit", resetsAt: null } as const;
    const { unmount } = show(card({ state: "working", waiting }));
    expect(screen.getByText("Waiting for the limit")).toBeInTheDocument();
    expect(screen.getByRole("link").getAttribute("aria-label")).toContain("Waiting for the limit");
    unmount();
    show(card({ state: "working", waiting: { kind: "api", attempt: 1, of: 3, at: "2026-11-30T10:00:00Z" } }));
    expect(screen.queryByText(/Waiting for the limit/)).toBeNull();
  });

  // docs/specs/2026-12-01-hands-off-lanes-in-their-own-color-on-th.md: Home's mini tiles carry the hands-off marks.
  it("marks Plan, Build, Check and Ship on its strip, with Build current", () => {
    const { container } = show();
    const lis = [...container.querySelectorAll("ol li")];
    const marked = lis.filter((li) => li.hasAttribute("data-hands-off"));
    expect(marked.map((li) => lis.indexOf(li))).toEqual([4, 5, 6, 8]);
    expect(marked[1]!.getAttribute("data-status")).toBe("current");
  });
});
const printer: ProjectIcon = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] };

describe("MiniTile, project icon", () => {
  it("draws the icon in the title before its text", () => {
    render(
      <MemoryRouter>
        <MiniTile card={card()} projectColor="green" projectIcon={printer} />
      </MemoryRouter>,
    );
    const title = document.querySelector("[title]")!;
    expect(title.firstElementChild!.querySelector("svg")).not.toBeNull();
    expect(title).toHaveTextContent("Make the printer font adjustable");
  });

  it("without one has no icon element and no dot, and keeps the stripe", () => {
    const { container } = show();
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelectorAll("[data-project-color]")).toHaveLength(1);
    expect(screen.getByRole("link")).toHaveAttribute("data-project-color", "green");
  });
});
