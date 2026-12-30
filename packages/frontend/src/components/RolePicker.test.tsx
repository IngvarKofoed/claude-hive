import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { RoleInfo } from "@hive/shared";
import { mockMedia } from "../test-setup";
import { PHONE_QUERY } from "./phone";
import { RolePicker } from "./RolePicker";

const role = (name: string, lane: RoleInfo["lane"], description: string | null): RoleInfo => ({
  name,
  lane,
  model: "opus",
  effort: null,
  kind: "work",
  description,
  instructions: "",
  extras: [],
  report: null,
  tools: [],
  taskTools: false,
  browser: false,
});
const roles = [
  role("manager", null, "Answers questions."),
  role("seeder", "tryit", "Puts test data in the app."),
  role("designer", "mockup", "Makes a mockup."),
];

function show(onPick = vi.fn()) {
  render(
    <div>
      <button type="button">outside</button>
      <RolePicker roles={roles} everyRole projectName="flux" onPick={onPick} />
    </div>,
  );
  return onPick;
}
const choose = () => userEvent.click(screen.getByRole("button", { name: /Choose/ }));

describe("RolePicker", () => {
  it("opens Every role first, then lane headings in board order, then Across lanes", async () => {
    show();
    expect(screen.queryByRole("group", { name: "Add rules for" })).toBeNull();
    await choose();
    const list = screen.getByRole("group", { name: "Add rules for" });
    expect(list.closest("[data-takes-escape]")).toBeTruthy();
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Every roleEvery session in flux, whatever its role.",
      "DesignerMakes a mockup.",
      "SeederPuts test data in the app.",
      "ManagerAnswers questions.",
    ]);
    expect(within(list).getAllByRole("heading").map((h) => h.textContent)).toEqual(["Mockup", "Try it", "Across lanes"]);
    const tryIt = within(list).getByRole("region", { name: "Try it" });
    expect(within(tryIt).getByText("Puts test data in the app.")).toBeTruthy();
  });

  it("adds the pick and closes", async () => {
    const onPick = show();
    await choose();
    await userEvent.click(screen.getByRole("button", { name: /^Seeder/ }));
    expect(onPick).toHaveBeenCalledWith("seeder");
    expect(screen.queryByRole("group", { name: "Add rules for" })).toBeNull();
    await choose();
    await userEvent.click(screen.getByRole("button", { name: /^Every role/ }));
    expect(onPick).toHaveBeenLastCalledWith(null);
  });

  it("closes on Esc and on a click outside, picking nothing", async () => {
    const onPick = show();
    await choose();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Add rules for" })).toBeNull();
    await choose();
    await userEvent.click(screen.getByRole("button", { name: "outside" }));
    expect(screen.queryByRole("group", { name: "Add rules for" })).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
  });

  it("opens in a sheet on the phone", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    const onPick = show();
    await choose();
    const dialog = document.querySelector("dialog")!;
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(within(dialog).getByRole("heading", { name: "Add rules for" })).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: /^Designer/ }));
    expect(onPick).toHaveBeenCalledWith("designer");
    expect(dialog.hasAttribute("open")).toBe(false);
  });
});
