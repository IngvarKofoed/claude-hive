import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { YourWords } from "../YourWords";

const A = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
const B = "1c7e8d5f-2a3b-4c4d-9eaf-1b2c3d4e5f60";

function setup() {
  render(
    <YourWords text={`Hi\n\n[[image:${A}]]\n[[image:${B}]]`} caption={{ who: "You", lane: "refine" }}>
      {(w) => <p>{w}</p>}
    </YourWords>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Open image 1 of 2" }));
}
const dialog = () => document.querySelector("dialog") as HTMLDialogElement;

describe("ImageViewer", () => {
  it("opens on the clicked image with its caption and takes Esc while open", () => {
    expect(document.querySelector("dialog[data-takes-escape]")).toBeNull();
    setup();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    expect(screen.getByText(/^You · Refine/)).toBeInTheDocument();
    expect(dialog().hasAttribute("data-takes-escape")).toBe(true);
  });

  it("steps with the arrow key and the buttons", () => {
    setup();
    fireEvent.keyDown(dialog(), { key: "ArrowRight" });
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous image" }));
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next image" }));
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
  });

  it("closes on Esc and on Close", () => {
    setup();
    fireEvent.keyDown(dialog(), { key: "Escape" });
    expect(dialog().hasAttribute("open")).toBe(false);
    expect(dialog().hasAttribute("data-takes-escape")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Open image 2 of 2" }));
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(dialog().hasAttribute("open")).toBe(false);
  });
});
