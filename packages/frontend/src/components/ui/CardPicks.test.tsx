import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReadableCards } from "@hive/shared";
import { api } from "../../api/client";
import { mockMedia } from "../../test-setup";
import { PHONE_QUERY, TOUCH_QUERY } from "../phone";
import { cardListPlace, cardListRoom } from "./CardPicks";
import { TextBox } from "./TextBox";

afterEach(() => vi.restoreAllMocks());

/** A local time `daysAgo` days back from today, at h:m, as the route sends it. */
function daysAgo(days: number, h: number, m: number): string {
  const t = new Date();
  t.setDate(t.getDate() - days);
  t.setHours(h, m, 0, 0);
  return t.toISOString();
}

/** In the route's order, newest first. */
const CARDS: ReadableCards = {
  cards: [
    { id: "aaaa1111-2222", title: "Fix the bin", lane: "build", at: daysAgo(0, 14, 32) },
    { id: "bbbb2222-3333", title: "Bin page", lane: "done", at: daysAgo(1, 9, 10) },
    { id: "cccc3333-4444", title: "Printer fonts", lane: "spec", at: daysAgo(3, 16, 5) },
  ],
};

function Box({ onSend = () => {}, initial = "" }: { onSend?: () => void; initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <TextBox
      aria-label="Box"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onSend={onSend}
      canSend
      commands={{ hive: [], claude: null, cards: { cardId: "c1" }, place: "above" }}
    />
  );
}
const box = () => screen.getByRole<HTMLTextAreaElement>("combobox");
const list = () => screen.findByRole("listbox", { name: "Cards" });

describe("the card list", () => {
  it("fetches once for an opening, shows Looking… with Enter and Tab inert, then narrows locally", async () => {
    let resolve!: (answer: ReadableCards) => void;
    const read = vi.spyOn(api, "readableCards").mockImplementation(() => new Promise((r) => (resolve = r)));
    const onSend = vi.fn();
    render(<Box onSend={onSend} />);
    await userEvent.type(box(), "/hive:read ");
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith({ cardId: "c1" });
    expect(await list()).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Looking…")).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{Tab}");
    expect(box()).toHaveValue("/hive:read ");
    expect(onSend).not.toHaveBeenCalled();
    resolve(CARDS);
    expect(await screen.findByText("Printer fonts")).toBeInTheDocument();
    await userEvent.type(box(), "bin");
    expect(read).toHaveBeenCalledTimes(1);
    const rows = screen.getAllByRole("option");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Bin page");
    expect(rows[0]!.querySelector("strong")).toHaveTextContent("Bin");
  });

  it("shows the title, the lane's name and a short time, and no part of the id", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    render(<Box />);
    await userEvent.type(box(), "/hive:read ");
    const rows = await screen.findAllByRole("option");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Fix the bin");
    expect(rows[0]).toHaveTextContent("Build");
    const time = rows[0]!.querySelector("time")!;
    expect(time).toHaveTextContent(/^14:32$/);
    expect(time).toHaveAttribute("datetime", CARDS.cards[0]!.at);
    expect(rows[1]).toHaveTextContent("Done");
    expect(rows[1]!.querySelector("time")).toHaveTextContent(/^Yesterday 09:10$/);
    for (const [i, row] of rows.entries()) {
      expect(row).not.toHaveTextContent(CARDS.cards[i]!.id.slice(0, 4));
      expect(row).toHaveAttribute("title", CARDS.cards[i]!.title);
    }
    expect(screen.getByText("↑ ↓ to move · Enter or Tab to pick · Esc to name it in your words")).toBeInTheDocument();
  });

  it("gives the time the full date as its tooltip: landed on main for a Done card, made for any other", async () => {
    const at = new Date(2026, 11, 12, 16, 5).toISOString();
    vi.spyOn(api, "readableCards").mockResolvedValue({
      cards: [
        { id: "dddd4444-5555", title: "Landed one", lane: "done", at },
        { id: "eeee5555-6666", title: "Made one", lane: "ideas", at },
      ],
    });
    render(<Box />);
    await userEvent.type(box(), "/hive:read ");
    const rows = await screen.findAllByRole("option");
    expect(rows[0]!.querySelector("time")).toHaveAttribute("title", "Landed on main 12 Dec 2026, 16:05");
    expect(rows[1]!.querySelector("time")).toHaveAttribute("title", "Made 12 Dec 2026, 16:05");
  });

  it("keeps the route's order, and among the titles a word starts, still newest first; an id's start finds its card", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue({
      cards: [
        { id: "aaaa1111-2222", title: "Fix the bin", lane: "build", at: daysAgo(0, 14, 32) },
        { id: "ffff6666-7777", title: "Bin sweep", lane: "ideas", at: daysAgo(0, 9, 0) },
        { id: "cccc3333-4444", title: "Printer fonts", lane: "spec", at: daysAgo(3, 16, 5) },
        { id: "bbbb2222-3333", title: "Bin page", lane: "done", at: daysAgo(40, 9, 10) },
      ],
    });
    render(<Box />);
    await userEvent.type(box(), "/hive:read ");
    await screen.findByText("Printer fonts");
    expect(screen.getAllByRole("option").map((row) => row.getAttribute("title"))).toEqual([
      "Fix the bin", "Bin sweep", "Printer fonts", "Bin page",
    ]);
    await userEvent.type(box(), "bin");
    expect(screen.getAllByRole("option").map((row) => row.getAttribute("title"))).toEqual(["Bin sweep", "Bin page", "Fix the bin"]);
    await userEvent.clear(box());
    await userEvent.type(box(), "/hive:read cccc");
    const rows = await screen.findAllByRole("option");
    expect(rows.map((row) => row.getAttribute("title"))).toEqual(["Printer fonts"]);
    await userEvent.keyboard("{Enter}");
    expect(box()).toHaveValue("/hive:read cccc3333-4444 ");
  });

  it("picks with Enter, Tab and a click, writing the id and a space, and doesn't send", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    const onSend = vi.fn();
    const { unmount } = render(<Box onSend={onSend} />);
    await userEvent.type(box(), "/hive:read ");
    await screen.findByText("Bin page");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(box()).toHaveValue("/hive:read bbbb2222-3333 ");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
    unmount();

    const again = render(<Box onSend={onSend} />);
    await userEvent.type(box(), "/hive:read prin");
    await screen.findByRole("option", { name: /Printer fonts/ });
    await userEvent.keyboard("{Tab}");
    expect(box()).toHaveValue("/hive:read cccc3333-4444 ");
    again.unmount();

    render(<Box onSend={onSend} />);
    await userEvent.type(box(), "/hive:read ");
    const row = await screen.findByText("Fix the bin");
    fireEvent.mouseDown(row);
    expect(box()).toHaveValue("/hive:read aaaa1111-2222 ");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("closes on Esc for that word, taking Esc first", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    const escapes = vi.fn();
    const onWindowKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") escapes();
    };
    window.addEventListener("keydown", onWindowKey);
    render(<Box />);
    await userEvent.type(box(), "/hive:read ");
    await screen.findByText("Bin page");
    expect(box().parentElement).toHaveAttribute("data-takes-escape");
    await userEvent.keyboard("{Escape}");
    window.removeEventListener("keydown", onWindowKey);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(escapes).not.toHaveBeenCalled();
    await userEvent.type(box(), "the bin");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(box()).toHaveValue("/hive:read the bin");
  });

  it("closes on a failed read, and on a query nothing matches", async () => {
    vi.spyOn(api, "readableCards").mockRejectedValue(new Error("no"));
    const { unmount } = render(<Box />);
    await userEvent.type(box(), "/hive:read ");
    await vi.waitFor(() => expect(screen.queryByText("Looking…")).toBeNull());
    expect(screen.queryByRole("listbox")).toBeNull();
    unmount();

    vi.restoreAllMocks();
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    render(<Box />);
    await userEvent.type(box(), "/hive:read ");
    await screen.findByText("Bin page");
    await userEvent.type(box(), "zzz");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("drops a late answer for an earlier opening", async () => {
    const resolvers: ((a: ReadableCards) => void)[] = [];
    vi.spyOn(api, "readableCards").mockImplementation(() => new Promise((r) => resolvers.push(r)));
    render(<Box />);
    await userEvent.type(box(), "/hive:read ");
    await list();
    await userEvent.type(box(), "{Escape}");
    await userEvent.clear(box());
    await userEvent.type(box(), "/hive:read ");
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[0]!({ cards: [{ id: "old00000-0", title: "Old one", lane: "plan", at: daysAgo(2, 8, 0) }] });
    resolvers[1]!(CARDS);
    expect(await screen.findByText("Bin page")).toBeInTheDocument();
    expect(screen.queryByText("Old one")).toBeNull();
  });

  it("doesn't open for a third word or an @ word", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    render(<Box />);
    await userEvent.type(box(), "/hive:read @sr");
    expect(screen.queryByRole("listbox", { name: "Cards" })).toBeNull();
  });

  it("opens after a partway /hive:read and after a second one, and Enter and Tab pick there", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    const onSend = vi.fn();
    render(<Box onSend={onSend} />);
    await userEvent.type(box(), "Compare /hive:read ");
    await screen.findByText("Bin page");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(box()).toHaveValue("Compare /hive:read bbbb2222-3333 ");
    // The pick wrote the box behind user-event's back: tell it what the box holds now.
    fireEvent.change(box(), { target: { value: `${box().value}and /hive:read prin` } });
    await screen.findByRole("option", { name: /Printer fonts/ });
    await userEvent.keyboard("{Tab}");
    expect(box()).toHaveValue("Compare /hive:read bbbb2222-3333 and /hive:read cccc3333-4444 ");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("leaves a / word right after /hive:read to the Commands list", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    render(<Box />);
    await userEvent.type(box(), "see /hive:read /rea");
    expect(await screen.findByRole("listbox", { name: "Commands" })).toBeInTheDocument();
    expect(screen.queryByRole("listbox", { name: "Cards" })).toBeNull();
  });

  it("picks with a tap on touch, and leaves Return as a new line", async () => {
    mockMedia({ [TOUCH_QUERY]: true });
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    render(<Box />);
    await userEvent.type(box(), "/hive:read ");
    const row = await screen.findByText("Bin page");
    await userEvent.keyboard("{Enter}");
    expect(box()).toHaveValue("/hive:read \n");
    await userEvent.clear(box());
    await userEvent.type(box(), "/hive:read ");
    fireEvent.mouseDown(await screen.findByText("Bin page"));
    expect(box()).toHaveValue("/hive:read bbbb2222-3333 ");
    void row;
  });
});

describe("the card list's width", () => {
  /** Stubs the layout jsdom lacks: the window's width, and the rects of the box's wrapper, the panel and `clip`. */
  function layout(rects: { window: number; clip: { left: number; width: number }; wrapLeft: number; panelWidth: number }) {
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, get: () => rects.window });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const at = (left: number, width: number) => ({ left, right: left + width, width, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON() {} });
      if (this.getAttribute("data-testid") === "clip") return at(rects.clip.left, rects.clip.width) as DOMRect;
      if (this.querySelector(":scope > textarea")) return at(rects.wrapLeft, 360) as DOMRect;
      if (this.querySelector(":scope > [role=listbox]")) return at(rects.wrapLeft, rects.panelWidth) as DOMRect;
      return at(0, 0) as DOMRect;
    });
    const clip = screen.getByTestId("clip");
    Object.defineProperty(clip, "clientLeft", { configurable: true, get: () => 0 });
    Object.defineProperty(clip, "clientWidth", { configurable: true, get: () => rects.clip.width });
  }

  function Clipped() {
    return (
      <div data-testid="clip" ref={(el) => el?.style.setProperty("overflow", "auto")}>
        <div>
          <Box />
        </div>
      </div>
    );
  }

  afterEach(() => {
    delete (document.documentElement as { clientWidth?: number }).clientWidth;
  });

  it("is wide above 40rem: its room and shift are set from the layout, and again on a window resize", async () => {
    mockMedia({ [PHONE_QUERY]: false });
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    render(<Clipped />);
    const rects = { window: 1200, clip: { left: 300, width: 800 }, wrapLeft: 700, panelWidth: 640 };
    layout(rects);
    await userEvent.type(box(), "/hive:read ");
    const panel = (await list()).parentElement!;
    expect(panel).toHaveAttribute("data-wide");
    // The room is the clipping ancestor's inside, 300 to 1100; the panel, 700 + 640, ends 240 past it.
    expect(panel.style.getPropertyValue("--card-list-room")).toBe("800px");
    expect(panel.style.getPropertyValue("--card-list-shift")).toBe("240px");

    rects.window = 1000;
    rects.clip.width = 600;
    rects.panelWidth = 600;
    fireEvent(window, new Event("resize"));
    // The room is now 300 to 900; the panel would end 400 past it, which is as far as it may move.
    expect(panel.style.getPropertyValue("--card-list-room")).toBe("600px");
    expect(panel.style.getPropertyValue("--card-list-shift")).toBe("400px");
  });

  it("keeps the box's width on the phone: no data-wide, no room, no shift", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    render(<Clipped />);
    layout({ window: 360, clip: { left: 0, width: 360 }, wrapLeft: 16, panelWidth: 328 });
    await userEvent.type(box(), "/hive:read ");
    const panel = (await list()).parentElement!;
    expect(panel).not.toHaveAttribute("data-wide");
    expect(panel.style.getPropertyValue("--card-list-room")).toBe("");
    expect(panel.style.getPropertyValue("--card-list-shift")).toBe("");
  });
});

describe("cardListRoom", () => {
  it("is the window less the gutter on each side", () => {
    expect(cardListRoom(1200, 24, null)).toEqual({ left: 24, right: 1176 });
  });

  it("narrows to an ancestor whose overflow isn't visible", () => {
    expect(cardListRoom(1200, 24, { left: 300, right: 1100 })).toEqual({ left: 300, right: 1100 });
    expect(cardListRoom(1200, 24, { left: 0, right: 1200 })).toEqual({ left: 24, right: 1176 });
  });
});

describe("cardListPlace", () => {
  it("doesn't move a box wider than the list's cap, which keeps its own width", () => {
    expect(cardListPlace({ roomLeft: 24, roomRight: 1176, wrapLeft: 100, panelWidth: 800 })).toEqual({ room: 1152, shift: 0 });
  });

  it("moves a panel that would run past the room's right edge left by exactly the overflow", () => {
    expect(cardListPlace({ roomLeft: 24, roomRight: 1176, wrapLeft: 800, panelWidth: 640 })).toEqual({ room: 1152, shift: 264 });
  });

  it("never moves it so far that it starts before the room's left edge", () => {
    expect(cardListPlace({ roomLeft: 24, roomRight: 500, wrapLeft: 100, panelWidth: 640 })).toEqual({ room: 476, shift: 76 });
    expect(cardListPlace({ roomLeft: 24, roomRight: 500, wrapLeft: 10, panelWidth: 640 }).shift).toBe(0);
  });
});
