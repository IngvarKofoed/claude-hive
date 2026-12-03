import { describe, expect, it } from "vitest";
import { LANES, type ChatItem, type WaitLink } from "./index";
import { canPark, parkQuestion, parkWaitCard } from "./park";

describe("canPark", () => {
  it("is true from Refine through Try it, and false for Ideas, Ship and Done", () => {
    for (const lane of ["refine", "mockup", "spec", "plan", "build", "check", "tryit"] as const) {
      expect(canPark(lane), lane).toBe(true);
    }
    for (const lane of ["ideas", "ship", "done"] as const) {
      expect(canPark(lane), lane).toBe(false);
    }
  });

  it("answers for every lane", () => {
    expect(LANES.map((l) => l.id).filter(canPark)).toEqual(["refine", "mockup", "spec", "plan", "build", "check", "tryit"]);
  });
});

describe("parkQuestion", () => {
  it("is today's line word for word, naming the branch", () => {
    expect(parkQuestion("hive/x")).toBe(
      "Park this card? It goes back to Ideas, and its work is kept on hive/x. Start begins again from the latest main.",
    );
  });

  it("says its branch when the card has none", () => {
    expect(parkQuestion(null)).toBe(
      "Park this card? It goes back to Ideas, and its work is kept on its branch. Start begins again from the latest main.",
    );
  });
});

// docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, Park: the ☰'s question and the wait line's say the same
describe("Park on a plan's wait", () => {
  const building = { id: "c2", title: "Editor: lanes and steps", lane: "build" as const };
  const wait = (card: WaitLink | null): ChatItem => ({
    kind: "error", id: "w1", at: "t", message: "The plan has to wait.", actions: ["park", "retry", "back-to-spec"],
    wait: { missing: "The editor.", card },
  });

  it("names the card a wait names, in Plan with no turn running", () => {
    expect(parkWaitCard({ lane: "plan", turnRunning: false, lastChat: wait(building) })).toEqual(building);
  });

  it("names none for a wait with no card or no title, a running turn, another lane, or a plain error line", () => {
    expect(parkWaitCard({ lane: "plan", turnRunning: false, lastChat: wait(null) })).toBeNull();
    expect(parkWaitCard({ lane: "plan", turnRunning: false, lastChat: wait({ id: "c2", title: null, lane: null }) })).toBeNull();
    expect(parkWaitCard({ lane: "plan", turnRunning: true, lastChat: wait(building) })).toBeNull();
    expect(parkWaitCard({ lane: "spec", turnRunning: false, lastChat: wait(building) })).toBeNull();
    const plain: ChatItem = { kind: "error", id: "e", at: "t", message: "Blocked.", actions: ["retry"] };
    expect(parkWaitCard({ lane: "plan", turnRunning: false, lastChat: plain })).toBeNull();
    expect(parkWaitCard({ lane: "plan", turnRunning: false, lastChat: null })).toBeNull();
  });

  it("asks that the idea waits for the card, or reads ready when it's on main", () => {
    expect(parkQuestion("hive/beer", building)).toBe(
      "Park this card? It goes back to Ideas and waits for “Editor: lanes and steps”. Its work is kept on hive/beer. Start begins again from the latest main.",
    );
    expect(parkQuestion(null, { ...building, lane: "done" })).toBe(
      "Park this card? It goes back to Ideas, ready to Start, since “Editor: lanes and steps” is on main. Its work is kept on its branch. Start begins again from the latest main.",
    );
  });
});
