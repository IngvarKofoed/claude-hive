import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAST_IDEA_PROJECT_KEY, readLastIdeaProject, rememberIdeaProject } from "./lastIdeaProject";

/** Forget a value storage refused in an earlier test: a write storage takes clears it. */
function forgetRefused() {
  rememberIdeaProject("forget", "forget");
  localStorage.clear();
}

const stored = () => JSON.parse(localStorage.getItem(LAST_IDEA_PROJECT_KEY) ?? "null");

beforeEach(() => {
  forgetRefused();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("readLastIdeaProject", () => {
  it("reads nothing for a missing key", () => {
    expect(readLastIdeaProject()).toBeNull();
  });

  it("reads nothing for bad JSON or the wrong shape", () => {
    for (const raw of ["{nope", "null", '["a","b"]', '"p1"', '{"backend":"/api"}', '{"backend":"/api","projectId":3}', '{"projectId":"p1"}']) {
      localStorage.setItem(LAST_IDEA_PROJECT_KEY, raw);
      expect(readLastIdeaProject()).toBeNull();
    }
  });

  it("reads nothing from a storage that throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readLastIdeaProject()).toBeNull();
  });
});

describe("rememberIdeaProject", () => {
  it("round-trips through storage", () => {
    rememberIdeaProject("/api", "p2");
    expect(stored()).toEqual({ backend: "/api", projectId: "p2" });
    expect(readLastIdeaProject()).toEqual({ backend: "/api", projectId: "p2" });
    rememberIdeaProject("https://studio:4317/api", "s1");
    expect(readLastIdeaProject()).toEqual({ backend: "https://studio:4317/api", projectId: "s1" });
  });

  it("writes nothing when the value is unchanged", () => {
    rememberIdeaProject("/api", "p1");
    const set = vi.spyOn(Storage.prototype, "setItem");
    rememberIdeaProject("/api", "p1");
    expect(set).not.toHaveBeenCalled();
  });

  it("keeps a refused write for the visit, until a later write is taken", () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    rememberIdeaProject("/api", "p3");
    expect(readLastIdeaProject()).toEqual({ backend: "/api", projectId: "p3" });
    set.mockRestore();
    rememberIdeaProject("/api", "p4");
    expect(stored()).toEqual({ backend: "/api", projectId: "p4" });
    localStorage.setItem(LAST_IDEA_PROJECT_KEY, JSON.stringify({ backend: "/api", projectId: "p5" }));
    expect(readLastIdeaProject()).toEqual({ backend: "/api", projectId: "p5" });
  });
});
