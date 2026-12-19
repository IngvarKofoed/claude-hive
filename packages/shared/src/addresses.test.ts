import { describe, expect, it } from "vitest";
import { namedPath } from "./addresses";

describe("namedPath", () => {
  it("puts the backend's label before the path", () => {
    expect(namedPath("studio", "/cards/c1")).toBe("/on/studio/cards/c1");
  });
  it("encodes a label that needs it", () => {
    expect(namedPath("my lab/1", "/settings")).toBe("/on/my%20lab%2F1/settings");
  });
});
