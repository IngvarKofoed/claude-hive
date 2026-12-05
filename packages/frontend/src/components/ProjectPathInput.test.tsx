import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FolderCompletions } from "@hive/shared";
import { api } from "../api/client";
import { mockMedia } from "../test-setup";
import { PHONE_QUERY, VISIBLE_SCREEN_SETTLE_MS } from "./phone";
import { ProjectPathInput } from "./ProjectPathInput";

afterEach(() => vi.restoreAllMocks());

const answer = (names: string[], more = 0): FolderCompletions => ({
  folders: names.map((n) => ({ name: n, value: `/r/${n}` })),
  more,
});

function Wrapper({
  onSubmit = () => {},
  initial = "",
  disabled,
}: {
  onSubmit?: () => void;
  initial?: string;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <ProjectPathInput id="pp" value={value} onChange={setValue} disabled={disabled} />
    </form>
  );
}

const field = () => screen.getByRole("combobox");

describe("ProjectPathInput", () => {
  it("asks for what's typed and lists the folders with combobox ARIA", async () => {
    const folders = vi.spyOn(api, "folders").mockResolvedValue(answer(["a/", "b/"]));
    render(<Wrapper />);
    expect(folders).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
    await userEvent.type(field(), "/r/");
    expect(folders).toHaveBeenLastCalledWith("/r/");
    const list = await screen.findByRole("listbox");
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(field()).toHaveAttribute("aria-expanded", "true");
    expect(field()).toHaveAttribute("aria-controls", list.id);
    expect(field()).not.toHaveAttribute("aria-activedescendant");
  });

  it("ignores an answer that arrives after a newer one", async () => {
    const resolvers: ((a: FolderCompletions) => void)[] = [];
    vi.spyOn(api, "folders").mockImplementation(() => new Promise((r) => resolvers.push(r)));
    render(<Wrapper />);
    await userEvent.type(field(), "ab");
    expect(resolvers).toHaveLength(2);
    resolvers[1]?.(answer(["new/"]));
    await screen.findByText("new/");
    resolvers[0]?.(answer(["stale/"]));
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByText("stale/")).toBeNull();
    expect(screen.getByText("new/")).toBeInTheDocument();
  });

  it("shows no list when the request fails", async () => {
    vi.spyOn(api, "folders").mockRejectedValue(new Error("down"));
    render(<Wrapper />);
    await userEvent.type(field(), "x");
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("moves the highlight with the arrows, from nothing, and wraps", async () => {
    vi.spyOn(api, "folders").mockResolvedValue(answer(["a/", "b/"]));
    render(<Wrapper />);
    await userEvent.type(field(), "/");
    await screen.findByRole("listbox");
    const [a, b] = screen.getAllByRole("option") as [HTMLElement, HTMLElement];
    await userEvent.keyboard("{ArrowDown}");
    expect(a).toHaveAttribute("aria-selected", "true");
    expect(field()).toHaveAttribute("aria-activedescendant", a.id);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(a).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowUp}");
    expect(b).toHaveAttribute("aria-selected", "true");
  });

  it("ArrowUp from nothing goes to the last", async () => {
    vi.spyOn(api, "folders").mockResolvedValue(answer(["a/", "b/"]));
    render(<Wrapper />);
    await userEvent.type(field(), "/");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{ArrowUp}");
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
  });

  it.each(["{Tab}", "{Enter}"])("%s completes a highlighted folder without submitting, and asks again", async (key) => {
    const folders = vi.spyOn(api, "folders").mockResolvedValue(answer(["a/", "b/"]));
    const submit = vi.fn();
    render(<Wrapper onSubmit={submit} />);
    await userEvent.type(field(), "/");
    await screen.findByRole("listbox");
    await userEvent.keyboard(`{ArrowDown}${key}`);
    expect(field()).toHaveValue("/r/a/");
    expect(submit).not.toHaveBeenCalled();
    await waitFor(() => expect(folders).toHaveBeenLastCalledWith("/r/a/"));
    expect(field()).toHaveFocus();
  });

  it("Escape closes the list and is defaultPrevented; with it shut, Escape is left alone", async () => {
    vi.spyOn(api, "folders").mockResolvedValue(answer(["a/"]));
    render(<Wrapper />);
    await userEvent.type(field(), "/");
    await screen.findByRole("listbox");
    expect(fireEvent.keyDown(field(), { key: "Escape" })).toBe(false);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(fireEvent.keyDown(field(), { key: "Escape" })).toBe(true);
  });

  it("Enter with nothing highlighted submits the form", async () => {
    vi.spyOn(api, "folders").mockResolvedValue(answer(["a/"]));
    const submit = vi.fn();
    render(<Wrapper onSubmit={submit} />);
    await userEvent.type(field(), "/");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{Enter}");
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("Tab with nothing highlighted completes a lone folder, and leaves two alone", async () => {
    const folders = vi.spyOn(api, "folders").mockResolvedValue(answer(["only/"]));
    const { unmount } = render(<Wrapper />);
    await userEvent.type(field(), "/");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{Tab}");
    expect(field()).toHaveValue("/r/only/");
    unmount();

    folders.mockResolvedValue(answer(["a/", "b/"]));
    render(<Wrapper />);
    await userEvent.type(field(), "/");
    await screen.findByRole("listbox");
    expect(fireEvent.keyDown(field(), { key: "Tab" })).toBe(true);
    expect(field()).toHaveValue("/");
  });

  it("a click on an option completes it and focus stays in the field", async () => {
    vi.spyOn(api, "folders").mockResolvedValue(answer(["a/"]));
    render(<Wrapper />);
    await userEvent.type(field(), "/");
    await userEvent.click(await screen.findByRole("option", { name: "a/" }));
    expect(field()).toHaveValue("/r/a/");
    expect(field()).toHaveFocus();
  });

  it("can't be typed into while disabled, and its folder list stays shut", async () => {
    vi.spyOn(api, "folders").mockResolvedValue(answer(["a/"]));
    const { rerender } = render(<Wrapper />);
    await userEvent.type(field(), "/");
    await screen.findByRole("listbox");
    rerender(<Wrapper disabled />);
    expect(field()).toBeDisabled();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field()).toHaveAttribute("aria-expanded", "false");
    await userEvent.type(field(), "x");
    expect(field()).toHaveValue("/");
    rerender(<Wrapper />);
    expect(field()).toBeEnabled();
  });

  it("says how many more there are, on a line that isn't an option", async () => {
    vi.spyOn(api, "folders").mockResolvedValue(answer(["a/"], 3));
    render(<Wrapper />);
    await userEvent.type(field(), "/");
    expect(await screen.findByText("and 3 more — keep typing")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });
});

// docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md, The focused field (Verify 3): on the phone, Add
// project's field and its open folder list stay above the keyboard together. jsdom has no scrollIntoView and no visual
// viewport: both are stubbed.
describe("ProjectPathInput on the phone", () => {
  const original = Object.getOwnPropertyDescriptor(window, "visualViewport");
  let viewport: EventTarget;
  let scrollIntoView: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    viewport = new EventTarget();
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView as unknown as Element["scrollIntoView"];
  });

  afterEach(() => {
    vi.useRealTimers();
    if (original) Object.defineProperty(window, "visualViewport", original);
    else delete (window as { visualViewport?: unknown }).visualViewport;
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  /** What was scrolled into view, in order: "list" or "field". */
  const scrolled = () =>
    scrollIntoView.mock.contexts.map((element) => ((element as Element).getAttribute("role") === "listbox" ? "list" : "field"));

  it("scrolls the list and then the field into view, nearest, when the list opens and when its folders change", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "folders").mockImplementation(async (path) =>
      answer(path === "/r/a" ? ["alpha/"] : path === "/r/" ? ["a/", "b/"] : []),
    );
    render(<Wrapper />);
    await userEvent.type(field(), "/r/");
    await screen.findByRole("listbox");
    expect(scrolled()).toEqual(["list", "field"]);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(scrollIntoView.mock.calls.every(([options]) => (options as ScrollIntoViewOptions).block === "nearest")).toBe(true);
    scrollIntoView.mockClear();
    await userEvent.type(field(), "a");
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    expect(scrolled()).toEqual(["list", "field"]);
  });

  it("scrolls them again a frame after the visible screen settles from a resize", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "folders").mockResolvedValue(answer(["a/", "b/"]));
    render(<Wrapper />);
    await userEvent.type(field(), "/r/");
    await screen.findByRole("listbox");
    scrollIntoView.mockClear();
    vi.useFakeTimers();
    act(() => {
      viewport.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS);
    });
    expect(scrollIntoView).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(scrolled()).toEqual(["list", "field"]);
  });

  it("scrolls nothing while the list is shut", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "folders").mockResolvedValue(answer([]));
    render(<Wrapper />);
    await userEvent.type(field(), "/nothing/");
    await waitFor(() => expect(api.folders).toHaveBeenLastCalledWith("/nothing/"));
    vi.useFakeTimers();
    act(() => {
      viewport.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS * 10);
    });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("scrolls nothing after Escape shuts the list", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "folders").mockResolvedValue(answer(["a/", "b/"]));
    render(<Wrapper />);
    await userEvent.type(field(), "/r/");
    await screen.findByRole("listbox");
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    scrollIntoView.mockClear();
    vi.useFakeTimers();
    act(() => {
      viewport.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS * 10);
    });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("scrolls nothing above 40rem", async () => {
    vi.spyOn(api, "folders").mockResolvedValue(answer(["a/", "b/"]));
    render(<Wrapper />);
    await userEvent.type(field(), "/r/");
    await screen.findByRole("listbox");
    vi.useFakeTimers();
    act(() => {
      viewport.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS * 10);
    });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
