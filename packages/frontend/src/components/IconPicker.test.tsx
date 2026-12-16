import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectIconCatalog, ProjectSummary } from "@hive/shared";
import { mockMedia } from "../test-setup";
import { api } from "../api/client";
import { resetIconCatalog } from "./iconCatalog";
import { IconPicker } from "./IconPicker";
import { PHONE_QUERY, TOUCH_QUERY } from "./phone";

const project: ProjectSummary = { id: "p1", name: "flux", path: "~/flux", trustWarning: false, notify: true, notifyPhone: true, icon: null, color: "blue" };
const node: ProjectIconCatalog["icons"][number]["node"] = [["circle", { cx: "12", cy: "12", r: "4" }]];
const catalog: ProjectIconCatalog = {
  version: "1",
  icons: [
    { name: "cloud", node, tags: [] },
    { name: "cloud-sun", node, tags: ["weather"] },
    { name: "printer", node, tags: ["paper"] },
    { name: "zap", node, tags: [] },
  ],
};

beforeEach(() => resetIconCatalog());
afterEach(() => vi.restoreAllMocks());

function setup(current: string | null = null) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  const tile = document.createElement("button");
  document.body.appendChild(tile);
  const anchor = { current: tile } as RefObject<HTMLElement>;
  render(<IconPicker project={project} current={current} onPick={onPick} onClose={onClose} anchor={anchor} />);
  return { onPick, onClose, tile };
}

const search = () => screen.getByRole("textbox", { name: "Search Lucide's icons" });

describe("IconPicker on the Mac", () => {
  it("counts from the data, and takes the cursor", async () => {
    vi.spyOn(api, "projectIcons").mockResolvedValue(catalog);
    setup();
    expect(await screen.findByText("All 4 icons, A to Z")).toBeInTheDocument();
    expect(search()).toHaveFocus();
    await userEvent.type(search(), "cloud");
    expect(screen.getByText("2 icons match “cloud”")).toBeInTheDocument();
    await userEvent.clear(search());
    await userEvent.type(search(), "printer");
    expect(screen.getByText("1 icon matches “printer”")).toBeInTheDocument();
  });

  it("Enter picks the first match only while the search has words and matches", async () => {
    vi.spyOn(api, "projectIcons").mockResolvedValue(catalog);
    const { onPick } = setup();
    await screen.findByText("All 4 icons, A to Z");
    await userEvent.type(search(), "{Enter}");
    expect(onPick).not.toHaveBeenCalled();
    await userEvent.type(search(), "zzz{Enter}");
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByText("No icon matches “zzz”. Try a shorter word.")).toBeInTheDocument();
    await userEvent.clear(search());
    await userEvent.type(search(), "printer{Enter}");
    expect(onPick).toHaveBeenCalledWith("printer");
  });

  it("picks nothing while loading", async () => {
    vi.spyOn(api, "projectIcons").mockReturnValue(new Promise(() => {}));
    const { onPick } = setup();
    expect(screen.getByText("Loading the icons…")).toBeInTheDocument();
    await userEvent.type(search(), "printer{Enter}");
    expect(onPick).not.toHaveBeenCalled();
  });

  it("shows a failure with Try again, which fetches anew", async () => {
    const spy = vi.spyOn(api, "projectIcons").mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(catalog);
    setup();
    expect(await screen.findByText("Couldn't load the icons: offline")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("All 4 icons, A to Z")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("marks the current icon pressed and makes the grid one Tab stop", async () => {
    vi.spyOn(api, "projectIcons").mockResolvedValue(catalog);
    setup("printer");
    const cell = await screen.findByRole("button", { name: "printer" });
    expect(cell).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "cloud sun" })).toHaveAttribute("aria-pressed", "false");
    await waitFor(() => expect(cell).toHaveAttribute("tabindex", "0"));
    expect(screen.getByRole("button", { name: "zap" })).toHaveAttribute("tabindex", "-1");
  });

  it("moves with the arrows, goes back to the search from the top row, and Esc closes and returns focus", async () => {
    vi.spyOn(api, "projectIcons").mockResolvedValue(catalog);
    const { onClose, tile } = setup();
    await screen.findByText("All 4 icons, A to Z");
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: "cloud" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "cloud sun" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "cloud sun" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByText("Click or press Enter to use it")).toBeInTheDocument();
    await userEvent.keyboard("{ArrowLeft}{ArrowUp}");
    expect(search()).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
    expect(tile).toHaveFocus();
  });

  it("a click on a cell picks it", async () => {
    vi.spyOn(api, "projectIcons").mockResolvedValue(catalog);
    const { onPick } = setup();
    await userEvent.click(await screen.findByRole("button", { name: "zap" }));
    expect(onPick).toHaveBeenCalledWith("zap");
  });

  it("a mousedown outside closes it", async () => {
    vi.spyOn(api, "projectIcons").mockResolvedValue(catalog);
    const { onClose } = setup();
    await screen.findByText("All 4 icons, A to Z");
    await userEvent.click(document.body);
    expect(onClose).toHaveBeenCalled();
  });
});

describe("IconPicker on the phone", () => {
  it("is a full sheet titled for the project, and a tap picks", async () => {
    mockMedia({ [PHONE_QUERY]: true, [TOUCH_QUERY]: true });
    vi.spyOn(api, "projectIcons").mockResolvedValue(catalog);
    const { onPick } = setup();
    expect(await screen.findByRole("heading", { name: "Icon for flux" })).toBeInTheDocument();
    expect(search()).not.toHaveFocus();
    expect(screen.queryByText("Lucide · ISC license")).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "cloud sun" }));
    expect(onPick).toHaveBeenCalledWith("cloud-sun");
  });
});

