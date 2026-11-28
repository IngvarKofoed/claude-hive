import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProjectDot } from "./ProjectDot";

describe("ProjectDot", () => {
  it("is a decorative span carrying its color's key", () => {
    const { container } = render(<ProjectDot color="purple" />);
    const dot = container.querySelector("span")!;
    expect(dot).toHaveAttribute("data-project-color", "purple");
    expect(dot).toHaveAttribute("aria-hidden", "true");
  });
});
