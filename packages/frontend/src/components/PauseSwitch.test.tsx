import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { PauseSwitch, PAUSE_TITLE } from "./PauseSwitch";

afterEach(() => vi.restoreAllMocks());

describe("PauseSwitch", () => {
  it("has its label and title, and is never greyed", () => {
    render(<PauseSwitch cardId="c1" on={false} />);
    const sw = screen.getByRole("switch", { name: "Pause before the planner" });
    expect(sw).toBeEnabled();
    expect(sw.closest("label")).toHaveAttribute("title", PAUSE_TITLE);
    expect(PAUSE_TITLE).toBe(
      "When it's on, the next sign-off leaves the card in Plan, paused, until you press Resume. It turns off once it has paused the card.",
    );
  });

  it("flips at once, calls the api, and greys during the call", async () => {
    let done!: () => void;
    const spy = vi.spyOn(api, "pauseBeforePlanner").mockImplementation(() => new Promise((r) => { done = () => r({} as never); }));
    render(<PauseSwitch cardId="c1" on={false} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(spy).toHaveBeenCalledWith("c1", true);
    expect(screen.getByRole("switch")).toBeChecked();
    expect(screen.getByRole("switch")).toBeDisabled();
    done();
    await waitFor(() => expect(screen.getByRole("switch")).toBeEnabled());
    expect(screen.getByRole("switch")).toBeChecked();
  });

  it("puts the old value back and shows the server's words when refused", async () => {
    vi.spyOn(api, "pauseBeforePlanner").mockRejectedValue(new Error("Pause before the planner is set in Spec."));
    render(<PauseSwitch cardId="c1" on={false} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Pause before the planner is set in Spec.");
    expect(screen.getByRole("switch")).not.toBeChecked();
  });

  it("shows a new on prop", () => {
    const { rerender } = render(<PauseSwitch cardId="c1" on={false} />);
    rerender(<PauseSwitch cardId="c1" on />);
    expect(screen.getByRole("switch")).toBeChecked();
  });
});
