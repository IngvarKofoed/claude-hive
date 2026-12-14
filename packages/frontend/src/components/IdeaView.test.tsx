import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IdeaView } from "./IdeaView";
import { imageUrl } from "../api/client";

describe("IdeaView", () => {
  it("shows the title as a heading and the text with its line breaks", () => {
    render(<IdeaView title="Bigger font" text={"Line one.\nLine two."} />);
    expect(screen.getByRole("heading", { name: "Bigger font" })).toBeInTheDocument();
    expect(screen.getByText(/Line one\./).textContent).toBe("Line one.\nLine two.");
  });
});

describe("IdeaView images", () => {
  it("shows a marker as a thumbnail, not as text", () => {
    const id = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
    const { container } = render(<IdeaView title="T" text={`Words\n\n[[image:${id}]]`} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(imageUrl(id));
    expect(screen.queryByText(/\[\[image/)).toBeNull();
    expect(screen.getByText("Words")).toBeInTheDocument();
  });
});
