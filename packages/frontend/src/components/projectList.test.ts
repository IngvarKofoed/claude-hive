import { describe, expect, it } from "vitest";
import type { HiveEvent, ProjectSummary } from "@hive/shared";
import { applyProjectEvent } from "./projectList";

const project = (id: string, over: Partial<ProjectSummary> = {}): ProjectSummary => ({
  id,
  name: id,
  path: `/r/${id}`,
  trustWarning: false,
  notify: true, notifyPhone: true, icon: null,
  color: "blue",
  ...over,
});
const A = project("A");
const B = project("B");
const C = project("C");
const ids = (list: ProjectSummary[]) => list.map((p) => p.id);

describe("applyProjectEvent", () => {
  it("replaces a project in place on project.updated", () => {
    const renamed = project("B", { name: "Bee" });
    const next = applyProjectEvent([A, B, C], { type: "project.updated", project: renamed });
    expect(ids(next)).toEqual(["A", "B", "C"]);
    expect(next[1]).toBe(renamed);
  });

  it("appends a project it doesn't know last", () => {
    const next = applyProjectEvent([A, B], { type: "project.updated", project: C });
    expect(ids(next)).toEqual(["A", "B", "C"]);
  });

  it("removes a project on project.deleted", () => {
    expect(ids(applyProjectEvent([A, B, C], { type: "project.deleted", projectId: "B" }))).toEqual(["A", "C"]);
  });

  it("gives back the same array for a deleted id it doesn't hold", () => {
    const list = [A, B];
    expect(applyProjectEvent(list, { type: "project.deleted", projectId: "Z" })).toBe(list);
  });

  it("sorts by projects.reordered", () => {
    const next = applyProjectEvent([A, B, C], { type: "projects.reordered", projectIds: ["C", "A", "B"] });
    expect(ids(next)).toEqual(["C", "A", "B"]);
  });

  it("keeps a project missing from the ids at the end, in its relative order", () => {
    const next = applyProjectEvent([A, B, C], { type: "projects.reordered", projectIds: ["C"] });
    expect(ids(next)).toEqual(["C", "A", "B"]);
    const two = applyProjectEvent([A, B, C], { type: "projects.reordered", projectIds: ["B", "Z"] });
    expect(ids(two)).toEqual(["B", "A", "C"]);
  });

  it("gives back the same array when the order doesn't change", () => {
    const list = [A, B, C];
    expect(applyProjectEvent(list, { type: "projects.reordered", projectIds: ["A", "B", "C"] })).toBe(list);
    expect(applyProjectEvent(list, { type: "projects.reordered", projectIds: ["A", "B"] })).toBe(list);
  });

  it("gives back the same array for an unrelated event", () => {
    const list = [A, B];
    const event: HiveEvent = { type: "card.deleted", cardId: "x" };
    expect(applyProjectEvent(list, event)).toBe(list);
  });
});
