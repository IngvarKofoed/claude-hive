import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Switch } from "./Switch";

describe("Switch", () => {
  it("is a switch with its label and description, and reports the new value", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<Switch label="Sound" description="Plays a sound" checked={false} onChange={onChange} />);
    const sw = screen.getByRole("switch", { name: "Sound" });
    expect(sw).toHaveAccessibleDescription("Plays a sound");
    expect(sw).not.toBeChecked();
    expect(screen.getByText("Plays a sound")).toBeInTheDocument();
    await userEvent.click(sw);
    expect(onChange).toHaveBeenLastCalledWith(true);
    rerender(<Switch label="Sound" checked onChange={onChange} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it("does nothing while disabled", async () => {
    const onChange = vi.fn();
    render(<Switch label="Sound" checked={false} disabled onChange={onChange} />);
    expect(screen.getByRole("switch")).toBeDisabled();
    await userEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Switch compact and title", () => {
  it("puts the title on the row, and data-compact only with compact", () => {
    const { rerender } = render(<Switch label="Sound" title="Explains it" checked={false} onChange={() => {}} />);
    const row = screen.getByRole("switch").closest("label")!;
    expect(row).toHaveAttribute("title", "Explains it");
    expect(row).not.toHaveAttribute("data-compact");
    rerender(<Switch label="Sound" compact checked={false} onChange={() => {}} />);
    expect(screen.getByRole("switch").closest("label")).toHaveAttribute("data-compact");
  });
});

describe("Switch labelHidden", () => {
  it("keeps the label as the switch's name and hides it from sight", () => {
    render(<Switch label="Questions on your Mac" labelHidden checked={false} onChange={() => {}} />);
    const sw = screen.getByRole("switch", { name: "Questions on your Mac" });
    const label = screen.getByText("Questions on your Mac");
    expect(label.className).toMatch(/hidden/);
    expect(sw.closest("label")).toHaveAttribute("data-label-hidden");
  });

  it("shows the label without it", () => {
    render(<Switch label="Sound" checked={false} onChange={() => {}} />);
    expect(screen.getByText("Sound").className).not.toMatch(/hidden/);
    expect(screen.getByRole("switch").closest("label")).not.toHaveAttribute("data-label-hidden");
  });
});
