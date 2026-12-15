import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReadableCards } from "@hive/shared";
import { api } from "../../api/client";
import { mockMedia } from "../../test-setup";
import { TOUCH_QUERY } from "../phone";
import { TextBox } from "./TextBox";

afterEach(() => vi.restoreAllMocks());

const CARDS: ReadableCards = {
  cards: [
    { id: "aaaa1111-2222", title: "Fix the bin", lane: "build" },
    { id: "bbbb2222-3333", title: "Bin page", lane: "done" },
    { id: "cccc3333-4444", title: "Printer fonts", lane: "spec" },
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

  it("shows the title, the lane's name and the first 8 characters of the id", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue(CARDS);
    render(<Box />);
    await userEvent.type(box(), "/hive:read ");
    const rows = await screen.findAllByRole("option");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Fix the bin");
    expect(rows[0]).toHaveTextContent("Build");
    expect(rows[0]).toHaveTextContent("aaaa1111");
    expect(rows[0]).not.toHaveTextContent("aaaa1111-");
    expect(rows[1]).toHaveTextContent("Done");
    expect(screen.getByText("↑ ↓ to move · Enter or Tab to pick · Esc to name it in your words")).toBeInTheDocument();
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
    resolvers[0]!({ cards: [{ id: "old00000-0", title: "Old one", lane: "plan" }] });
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
