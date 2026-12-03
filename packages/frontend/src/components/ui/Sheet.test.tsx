// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout: bottom sheets on <dialog>.
import { useRef, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockMedia } from "../../test-setup";
import { useEscToStop } from "../escToStop";
import { Sheet } from "./Sheet";

function Harness({ onStop = () => {} }: { onStop?: () => void }) {
  const [open, setOpen] = useState(false);
  // A chat's Esc beside the sheet: it must not stop while the sheet is open.
  const reply = useRef<HTMLTextAreaElement>(null);
  useEscToStop(reply, true, onStop);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Menu">
        <a href="/board">Board</a>
      </Sheet>
    </div>
  );
}

describe("Sheet", () => {
  it("opens with showModal, carries data-takes-escape, and draws its content only while open", async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    render(<Harness />);
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(showModal).toHaveBeenCalledTimes(1);
    const dialog = screen.getByRole("dialog", { name: "Menu" });
    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveAttribute("data-takes-escape");
    expect(screen.getByRole("link", { name: "Board" })).toBeInTheDocument();
  });

  it("closes on Esc, on Close and on the scrim", async () => {
    render(<Harness />);
    const open = () => userEvent.click(screen.getByRole("button", { name: "Open", hidden: true }));
    await open();
    fireEvent.keyDown(screen.getByRole("link", { name: "Board" }), { key: "Escape" });
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
    expect(document.querySelector("dialog")).not.toHaveAttribute("open");
    expect(document.querySelector("dialog")).not.toHaveAttribute("data-takes-escape");

    await open();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();

    await open();
    fireEvent.click(document.querySelector("dialog")!);
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
  });

  it("doesn't let Esc stop a chat while it's open, and the chat's Esc works again once it's closed", async () => {
    const onStop = vi.fn();
    render(<Harness onStop={onStop} />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    fireEvent.keyDown(screen.getByRole("link", { name: "Board" }), { key: "Escape" });
    expect(onStop).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("slides without Reduce motion", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog")).not.toHaveAttribute("data-still");
  });

  it("marks itself still under Reduce motion", async () => {
    mockMedia({ "(prefers-reduced-motion: reduce)": true });
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog")).toHaveAttribute("data-still");
  });
});
