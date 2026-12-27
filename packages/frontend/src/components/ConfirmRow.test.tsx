import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmRow } from "./ConfirmRow";

describe("ConfirmRow", () => {
  it("without choices draws the action's label and Cancel, and confirms with no choice", async () => {
    const onConfirm = vi.fn();
    render(<ConfirmRow action={{ label: "Park", confirm: "Park it?" }} onConfirm={onConfirm} onCancel={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Park" }));
    expect(onConfirm).toHaveBeenCalledWith();
  });

  it("with choices draws one secondary button per choice, then Cancel, and passes the picked choice", async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmRow
        action={{
          label: "Accept & land on main",
          confirm: "Uncommitted files:",
          files: ["?? a.png"],
          choices: ["commit-and-land", "discard-and-land"],
        }}
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Commit them and land", "Discard them and land", "Cancel"]);
    expect(buttons[0]).toHaveAttribute("data-variant", "secondary");
    expect(buttons[1]).toHaveAttribute("data-variant", "secondary");
    expect(screen.getByText("?? a.png")).toBeInTheDocument();
    await userEvent.click(buttons[0]!);
    expect(onConfirm).toHaveBeenCalledWith("commit-and-land");
  });
});
