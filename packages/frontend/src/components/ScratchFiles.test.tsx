import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScratchFilesResponse } from "@hive/shared";
import { api } from "../api/client";
import { BackendScope } from "./backendScope";
import { installBackends, STUDIO } from "./backendFixtures";
import { ScratchFiles, fileSize, moreLine } from "./ScratchFiles";

afterEach(() => vi.restoreAllMocks());

const file = (path: string, bytes = 100) => ({ path, bytes, modifiedAt: "2026-12-21T10:00:00Z", image: /\.(svg|png)$/.test(path) });
const listing = (over: Partial<ScratchFilesResponse> = {}): ScratchFilesResponse => ({ files: [], more: 0, stopped: false, ...over });

describe("ScratchFiles", () => {
  it("says there are no files yet", async () => {
    vi.spyOn(api, "chatFiles").mockResolvedValue(listing());
    render(<ScratchFiles chatId="ch1" />);
    expect(screen.getByRole("heading", { name: "Files" })).toBeInTheDocument();
    expect(await screen.findByText("No files yet.")).toBeInTheDocument();
  });

  it("shows pictures as a grid and the other files as a list with sizes", async () => {
    vi.spyOn(api, "chatFiles").mockResolvedValue(
      listing({ files: [file("a.svg"), file("pics/b.png"), file("notes.md", 1234), file("x/y.html", 12)] }),
    );
    render(<ScratchFiles chatId="ch1" />);
    const grid = await screen.findByRole("list", { name: "Pictures" });
    const images = Array.from(grid.querySelectorAll("img"));
    expect(images.map((img) => img.getAttribute("src"))).toEqual(["/api/chats/ch1/files/a.svg", "/api/chats/ch1/files/pics/b.png"]);
    expect(within(grid).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["a.svg100 B", "pics/b.png100 B"]);
    const list = screen.getByRole("list", { name: "Other files" });
    const rows = within(list).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows).toEqual(["notes.md1.2 KB", "x/y.html12 B"]);
    const link = within(list).getByRole("link", { name: "x/y.html" });
    expect(link).toHaveAttribute("href", "/api/chats/ch1/files/x/y.html");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener");
    await userEvent.click(screen.getByRole("button", { name: "Open a.svg" }));
    expect(await screen.findByRole("img", { name: "Image 1 of 2" })).toHaveAttribute("src", "/api/chats/ch1/files/a.svg");
  });

  it("ends a cut-off list with 'and N more', with a + when the walk stopped", async () => {
    const spy = vi.spyOn(api, "chatFiles").mockResolvedValue(listing({ files: [file("a.txt")], more: 3 }));
    const { unmount } = render(<ScratchFiles chatId="ch1" />);
    expect(await screen.findByText("and 3 more")).toBeInTheDocument();
    unmount();
    spy.mockResolvedValue(listing({ files: [file("a.txt")], more: 4500, stopped: true }));
    render(<ScratchFiles chatId="ch1" />);
    expect(await screen.findByText("and 4,500+ more")).toBeInTheDocument();
  });

  it("fetches again on projectChat.files for its chat only", async () => {
    let handler: ((event: unknown) => void) | undefined;
    const events = await import("../api/events");
    vi.spyOn(events, "subscribe").mockImplementation((fn) => {
      handler = fn as (event: unknown) => void;
      return () => {};
    });
    const spy = vi.spyOn(api, "chatFiles").mockResolvedValue(listing());
    render(<ScratchFiles chatId="ch1" />);
    await screen.findByText("No files yet.");
    expect(spy).toHaveBeenCalledTimes(1);
    handler?.({ type: "projectChat.files", chatId: "other" });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockResolvedValue(listing({ files: [file("new.txt")] }));
    handler?.({ type: "projectChat.files", chatId: "ch1" });
    expect(await screen.findByRole("link", { name: "new.txt" })).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("builds its links on another backend's base, and asks that backend", async () => {
    const fx = installBackends();
    fx.api(STUDIO).chatFiles.mockResolvedValue(listing({ files: [file("a.png"), file("n.txt")] }));
    const own = vi.spyOn(api, "chatFiles");
    render(
      <BackendScope backend={STUDIO}>
        <ScratchFiles chatId="ch1" />
      </BackendScope>,
    );
    const link = await screen.findByRole("link", { name: "n.txt" });
    expect(link).toHaveAttribute("href", `${STUDIO.base}/chats/ch1/files/n.txt`);
    expect(screen.getByRole("button", { name: "Open a.png" }).querySelector("img")).toHaveAttribute("src", `${STUDIO.base}/chats/ch1/files/a.png`);
    expect(own).not.toHaveBeenCalled();
    await waitFor(() => expect(fx.api(STUDIO).chatFiles).toHaveBeenCalledWith("ch1"));
  });
});

describe("fileSize and moreLine", () => {
  it("reads sizes and the cut-off line", () => {
    expect([fileSize(0), fileSize(999), fileSize(1200), fileSize(25_000), fileSize(3_400_000)]).toEqual(["0 B", "999 B", "1.2 KB", "25 KB", "3.4 MB"]);
    expect(moreLine(1, false)).toBe("and 1 more");
    expect(moreLine(4500, true)).toBe("and 4,500+ more");
  });
});
