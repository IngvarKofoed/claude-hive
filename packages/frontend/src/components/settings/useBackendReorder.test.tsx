import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockMedia } from "../../test-setup";
import { ORDER_KEY } from "../../api/backend";
import { api } from "../../api/client";
import { installBackends, LAPTOP, MAC, STUDIO } from "../backendFixtures";
import { BackendPanel } from "./BackendPanel";

// docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, Settings → Hives: Moving. The hook is driven through
// the panel it serves, as a person would. jsdom lays nothing out, so each row stands 40px below the one before it.
const NAMED = { protocol: "https:", hostname: "mac.tail4a2b.ts.net", port: "4327" };
const ROW = 40;

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(api, "backendInfo").mockResolvedValue({ name: null, label: "mac" });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const li = this.closest("li");
    const list = li?.parentElement;
    const index = li && list ? Array.from(list.children).indexOf(li) : -1;
    const top = index * ROW;
    const height = index === -1 ? 0 : ROW;
    return { top, bottom: top + height, left: 0, right: 200, width: 200, height, x: 0, y: top, toJSON: () => ({}) };
  });
});
afterEach(() => vi.restoreAllMocks());

const list = () => screen.getByRole("list");
const names = () =>
  within(list())
    .getAllByRole("listitem")
    .map((row) => within(row).getByRole("button", { name: /^Move / }).getAttribute("aria-label")!.slice(5));
const live = () => document.querySelector('[aria-live="polite"]')!.textContent;
const stored = () => JSON.parse(localStorage.getItem(ORDER_KEY) ?? "null") as string[] | null;

function setup() {
  const fx = installBackends([MAC, STUDIO, LAPTOP]);
  fx.setName(STUDIO, "Studio Mac");
  render(<BackendPanel page={NAMED} />);
  return fx;
}

describe("useBackendReorder", () => {
  it("labels each grip with the hive's shown name and describes the keys", () => {
    setup();
    const grip = screen.getByRole("button", { name: "Move Studio Mac" });
    expect(document.getElementById(grip.getAttribute("aria-describedby")!)).toHaveTextContent(
      "Press Space to pick the hive up, the up and down arrows to move it, Space to drop it, and Escape to put it back.",
    );
  });

  it("picks up with Space, moves with the arrows, and drops with Space, writing the order", async () => {
    setup();
    screen.getByRole("button", { name: "Move Studio Mac" }).focus();
    await userEvent.keyboard(" ");
    expect(live()).toBe("Picked up Studio Mac, 2 of 3.");
    expect(list()).toHaveAttribute("data-takes-escape");
    await userEvent.keyboard("{ArrowUp}");
    expect(names()).toEqual(["Studio Mac", "mac", "laptop"]);
    expect(live()).toBe("Studio Mac, 1 of 3.");
    expect(stored()).toBeNull();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}");
    expect(names()).toEqual(["mac", "Studio Mac", "laptop"]);
    await userEvent.keyboard("{ArrowUp} ");
    expect(live()).toBe("Dropped Studio Mac, 1 of 3.");
    expect(stored()).toEqual([STUDIO.name, MAC.name, LAPTOP.name]);
    expect(names()).toEqual(["Studio Mac", "mac", "laptop"]);
    expect(list()).not.toHaveAttribute("data-takes-escape");
    expect(screen.getByRole("button", { name: "Move Studio Mac" })).toHaveFocus();
  });

  it("puts the hive back on Esc, with nothing written", async () => {
    setup();
    screen.getByRole("button", { name: "Move laptop" }).focus();
    await userEvent.keyboard(" {ArrowUp}{ArrowUp}");
    expect(names()).toEqual(["laptop", "mac", "Studio Mac"]);
    await userEvent.keyboard("{Escape}");
    expect(names()).toEqual(["mac", "Studio Mac", "laptop"]);
    expect(live()).toBe("laptop is back, 3 of 3.");
    expect(stored()).toBeNull();
  });

  it("carries data-still under Reduce motion", () => {
    mockMedia({ "(prefers-reduced-motion: reduce)": true });
    setup();
    expect(list()).toHaveAttribute("data-still");
  });

  it("drags a row past another's middle and drops it there", () => {
    setup();
    const grip = screen.getByRole("button", { name: "Move laptop" });
    const at = (clientY: number) => ({ pointerId: 1, clientX: 10, clientY });
    const start = 2 * ROW + ROW / 2;
    fireEvent.pointerDown(grip, { ...at(start), button: 0 });
    fireEvent.pointerMove(grip, at(start - 5));
    expect(list()).toHaveAttribute("data-dragging");
    // laptop's middle goes above studio's (60) but not mac's (20).
    fireEvent.pointerMove(grip, at(start - 50));
    expect(names()).toEqual(["mac", "laptop", "Studio Mac"]);
    fireEvent.pointerUp(grip, at(start - 50));
    expect(stored()).toEqual([MAC.name, LAPTOP.name, STUDIO.name]);
    expect(list()).not.toHaveAttribute("data-dragging");
  });

  it("does nothing for a press that moves less than 4px", () => {
    setup();
    const grip = screen.getByRole("button", { name: "Move laptop" });
    fireEvent.pointerDown(grip, { pointerId: 1, clientX: 10, clientY: 100, button: 0 });
    fireEvent.pointerMove(grip, { pointerId: 1, clientX: 10, clientY: 98 });
    fireEvent.pointerUp(grip, { pointerId: 1, clientX: 10, clientY: 98 });
    expect(stored()).toBeNull();
    expect(list()).not.toHaveAttribute("data-dragging");
  });

  it("puts the hive back on Esc mid-drag", () => {
    setup();
    const grip = screen.getByRole("button", { name: "Move laptop" });
    fireEvent.pointerDown(grip, { pointerId: 1, clientX: 10, clientY: 100, button: 0 });
    fireEvent.pointerMove(grip, { pointerId: 1, clientX: 10, clientY: 95 });
    fireEvent.pointerMove(grip, { pointerId: 1, clientX: 10, clientY: 10 });
    expect(names()[0]).toBe("laptop");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(names()).toEqual(["mac", "Studio Mac", "laptop"]);
    fireEvent.pointerUp(grip, { pointerId: 1, clientX: 10, clientY: 10 });
    expect(stored()).toBeNull();
  });
});
