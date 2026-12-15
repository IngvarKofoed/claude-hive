import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClaudeCommand } from "@hive/shared";
import { api } from "../../api/client";
import { mockMedia } from "../../test-setup";
import { TOUCH_QUERY } from "../phone";
import { TextBox } from "./TextBox";
import { ideaCommands } from "./CommandList";
import type { HiveCommand } from "./commandWord";

afterEach(() => vi.restoreAllMocks());

const cmd = (name: string, over: Partial<ClaudeCommand> = {}): ClaudeCommand => ({
  name,
  description: `${name} does things`,
  argumentHint: "",
  aliases: [],
  builtin: true,
  ...over,
});
const COMMANDS = [
  cmd("context", { description: "Show context usage" }),
  cmd("compact", { description: "Clear conversation history", argumentHint: "<instructions>" }),
  cmd("review-pr", { builtin: false, description: "Review a pull request" }),
];

function Box({
  hive = [],
  onSend = () => {},
  claude = { cardId: "c1" } as { cardId: string } | null,
  from,
  files = false,
  cards,
}: {
  cards?: { cardId: string };
  hive?: HiveCommand[];
  onSend?: () => void;
  claude?: { cardId: string } | null;
  from?: string;
  files?: boolean;
}) {
  const [value, setValue] = useState("");
  return (
    <TextBox
      aria-label="Box"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onSend={onSend}
      canSend
      files={files ? { source: { cardId: "c1" }, place: "above" } : undefined}
      commands={{ hive, claude, cards, place: "above", from }}
    />
  );
}
const hiveEntry = (name: string, over: Partial<HiveCommand> = {}): HiveCommand => ({
  name,
  label: "Good · on to Mockup",
  enabled: true,
  reason: null,
  press: () => {},
  ...over,
});
/** A row by its name; the matched letters are bold, so its text is broken up. */
const findRow = (name: string) => screen.findByRole("option", { name: new RegExp(`^/${name}`) });
const box = () => screen.getByRole<HTMLTextAreaElement>("combobox");

describe("the / list", () => {
  it("asks once for each opening, lists the hive entries with Looking… until the answer, then matches locally", async () => {
    let resolve!: (answer: { commands: ClaudeCommand[] }) => void;
    const commands = vi.spyOn(api, "commands").mockImplementation(() => new Promise((r) => (resolve = r)));
    render(<Box hive={[hiveEntry("hive:good")]} />);
    await userEvent.type(box(), "/");
    expect(commands).toHaveBeenCalledTimes(1);
    expect(commands).toHaveBeenCalledWith({ cardId: "c1" });
    expect(screen.getByRole("listbox", { name: "Commands" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("/hive:good")).toBeInTheDocument();
    expect(screen.getByText("Looking…")).toBeInTheDocument();
    resolve({ commands: COMMANDS });
    expect(await findRow("context")).toBeInTheDocument();
    expect(screen.queryByText("Looking…")).toBeNull();
    await userEvent.type(box(), "con");
    expect(commands).toHaveBeenCalledTimes(1);
    const rows = screen.getAllByRole("option");
    expect(rows[0]).toHaveTextContent("/context");
    expect(rows[0]!.querySelector("strong")).toHaveTextContent("con");
  });

  it("shows each row's kind, argument hint and description, with the description as its title", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    render(<Box hive={[hiveEntry("hive:good")]} />);
    await userEvent.type(box(), "/");
    const rows = await screen.findAllByRole("option");
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent("/hive:goodHiveGood · on to Mockup");
    const compact = rows.find((r) => r.textContent?.startsWith("/compact"))!;
    expect(compact).toHaveTextContent("<instructions>");
    expect(compact).toHaveTextContent("Claude Code");
    expect(within(compact).getByText("Clear conversation history")).toHaveAttribute("title", "Clear conversation history");
    expect(rows.find((r) => r.textContent?.startsWith("/review-pr"))).toHaveTextContent("Yours");
  });

  it("names the card's worktree or the project in the key line, and ends at Esc with no Claude source", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    const { unmount } = render(<Box />);
    await userEvent.type(box(), "/c");
    expect(
      await screen.findByText("↑ ↓ to move · Enter or Tab to pick · Esc to close · Commands for this card's worktree"),
    ).toBeInTheDocument();
    unmount();
    const again = render(<Box from="flux" claude={{ cardId: "c1" }} />);
    await userEvent.type(box(), "/c");
    expect(await screen.findByText(/Commands for flux$/)).toBeInTheDocument();
    again.unmount();
    render(<Box hive={[hiveEntry("hive:good")]} claude={null} />);
    await userEvent.type(box(), "/g");
    expect(screen.getByText("↑ ↓ to move · Enter or Tab to pick · Esc to close")).toBeInTheDocument();
  });

  it("writes /context and a space on Enter, and doesn't send", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    const onSend = vi.fn();
    render(<Box onSend={onSend} />);
    await userEvent.type(box(), "/con");
    await findRow("context");
    await userEvent.keyboard("{Enter}");
    expect(box()).toHaveValue("/context ");
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
    await userEvent.keyboard("{Enter}");
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("picks the highlighted entry with the arrows and Tab, and with a click", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    render(<Box />);
    await userEvent.type(box(), "/con");
    await findRow("context");
    await userEvent.keyboard("{ArrowDown}{Tab}");
    expect(box()).toHaveValue("/compact ");
    await userEvent.clear(box());
    await userEvent.type(box(), "/rev");
    fireEvent.mouseDown(await screen.findByRole("option", { name: /review-pr/ }));
    expect(box()).toHaveValue("/review-pr ");
  });

  it("removes the word, keeps the rest of the box and presses a hive entry", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    const press = vi.fn();
    const onSend = vi.fn();
    render(<Box hive={[hiveEntry("hive:good", { press })]} onSend={onSend} />);
    await userEvent.type(box(), "/good thanks");
    // The cursor goes back into the word.
    await userEvent.type(box(), "{Home}{ArrowRight}{ArrowRight}");
    await screen.findByRole("option", { name: /hive:good/ });
    await userEvent.keyboard("{Enter}");
    expect(press).toHaveBeenCalledTimes(1);
    expect(box()).toHaveValue("thanks");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("does nothing on Enter for a greyed entry, which shows its reason, and never sends", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const press = vi.fn();
    const onSend = vi.fn();
    render(<Box hive={[hiveEntry("hive:sign-off", { enabled: false, reason: "Review the spec first", press })]} onSend={onSend} />);
    await userEvent.type(box(), "/sign");
    const row = await screen.findByRole("option", { name: /hive:sign-off/ });
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(row).toHaveTextContent("Review the spec first");
    await userEvent.keyboard("{Enter}");
    expect(press).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
    expect(box()).toHaveValue("/sign");
    fireEvent.mouseDown(row);
    expect(press).not.toHaveBeenCalled();
  });

  it("lets Enter pick a hive entry while it's still looking, and do nothing otherwise", async () => {
    vi.spyOn(api, "commands").mockImplementation(() => new Promise(() => {}));
    const press = vi.fn();
    const onSend = vi.fn();
    render(<Box hive={[hiveEntry("hive:good", { press })]} onSend={onSend} />);
    await userEvent.type(box(), "/zzz");
    expect(screen.getByText("Looking…")).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    expect(press).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.clear(box());
    await userEvent.type(box(), "/good");
    await userEvent.keyboard("{Enter}");
    expect(press).toHaveBeenCalledTimes(1);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("closes on Esc, taking Esc first, and opens again for a new word", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    const escapes = vi.fn();
    const onWindowKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") escapes();
    };
    window.addEventListener("keydown", onWindowKey);
    render(<Box />);
    await userEvent.type(box(), "/con");
    await findRow("context");
    expect(box().parentElement).toHaveAttribute("data-takes-escape");
    await userEvent.keyboard("{Escape}");
    window.removeEventListener("keydown", onWindowKey);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(box().parentElement).not.toHaveAttribute("data-takes-escape");
    expect(escapes).not.toHaveBeenCalled();
    expect(box()).toHaveValue("/con");
    // Moving to a new word opens the list again.
    await userEvent.clear(box());
    await userEvent.type(box(), "/c");
    expect(await findRow("context")).toBeInTheDocument();
  });

  it("lists only the hive entries when the read fails, with no error", async () => {
    vi.spyOn(api, "commands").mockRejectedValue(new Error("down"));
    render(<Box hive={[hiveEntry("hive:good")]} />);
    await userEvent.type(box(), "/");
    await waitFor(() => expect(screen.queryByText("Looking…")).toBeNull());
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("closes a list with no matches, and the word is plain text", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    const onSend = vi.fn();
    render(<Box onSend={onSend} />);
    await userEvent.type(box(), "/Users/me");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await userEvent.keyboard("{Enter}");
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("closes for a word that names a hidden command, so Enter sends /clear instead of picking a description match", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    const onSend = vi.fn();
    render(<Box onSend={onSend} />);
    await userEvent.type(box(), "/clea");
    expect(await findRow("compact")).toBeTruthy(); // "Clear conversation history"
    await userEvent.type(box(), "r");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await userEvent.keyboard("{Enter}");
    expect(box().value).toBe("/clear");
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("fetches again each time it opens", async () => {
    const commands = vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    render(<Box />);
    await userEvent.type(box(), "/con");
    await findRow("context");
    await userEvent.keyboard("{Escape}");
    await userEvent.clear(box());
    await userEvent.type(box(), "/c");
    await findRow("context");
    expect(commands).toHaveBeenCalledTimes(2);
  });

  it("drops a stale answer", async () => {
    const resolvers: ((answer: { commands: ClaudeCommand[] }) => void)[] = [];
    vi.spyOn(api, "commands").mockImplementation(() => new Promise((r) => resolvers.push(r)));
    render(<Box />);
    await userEvent.type(box(), "/c");
    await userEvent.keyboard("{Escape}");
    await userEvent.clear(box());
    await userEvent.type(box(), "/");
    resolvers[0]!({ commands: [cmd("stale")] });
    resolvers[1]!({ commands: COMMANDS });
    expect(await findRow("context")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /stale/ })).toBeNull();
  });

  it("doesn't open the @ list for the / word, and an @ word later in the box still opens it", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    const files = vi.spyOn(api, "files").mockResolvedValue({ entries: [{ path: "a.md", folder: false, hit: null }], more: 0, from: "worktree", projectName: "m" });
    render(<Box files />);
    await userEvent.type(box(), "/con@x");
    expect(files).not.toHaveBeenCalled();
    await userEvent.clear(box());
    await userEvent.type(box(), "/context @a");
    expect(await screen.findByRole("listbox", { name: "Files" })).toBeInTheDocument();
    expect(screen.queryByRole("listbox", { name: "Commands" })).toBeNull();
    expect(files).toHaveBeenCalled();
  });

  it("fetches nothing without a Claude source", async () => {
    const commands = vi.spyOn(api, "commands");
    render(<Box hive={[hiveEntry("hive:good")]} claude={null} />);
    await userEvent.type(box(), "/g");
    expect(screen.getByRole("option", { name: /^\/hive:good/ })).toBeInTheDocument();
    expect(commands).not.toHaveBeenCalled();
  });

  it("leaves Return as a new line on touch", async () => {
    mockMedia({ [TOUCH_QUERY]: true });
    vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
    render(<Box />);
    await userEvent.type(box(), "/con");
    await findRow("context");
    await userEvent.keyboard("{Enter}");
    expect(box()).toHaveValue("/con\n");
  });

  describe("partway through the text", () => {
    const selected = () => screen.queryAllByRole("option").filter((r) => r.getAttribute("aria-selected") === "true");

    it("removes a hive word and the whitespace before it when nothing follows, and keeps the box unsent", async () => {
      vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
      const press = vi.fn();
      const onSend = vi.fn();
      render(<Box hive={[hiveEntry("hive:good", { press })]} onSend={onSend} />);
      await userEvent.type(box(), "Looks good /go");
      await screen.findByRole("option", { name: /hive:good/ });
      await userEvent.keyboard("{Tab}");
      expect(press).toHaveBeenCalledTimes(1);
      expect(box()).toHaveValue("Looks good");
      expect(box().selectionStart).toBe(10);
      expect(onSend).not.toHaveBeenCalled();
    });

    it("leaves one space when words follow the pressed word", async () => {
      vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
      const press = vi.fn();
      render(<Box hive={[hiveEntry("hive:good", { press })]} />);
      await userEvent.type(box(), "a /go b");
      await userEvent.type(box(), "{ArrowLeft}{ArrowLeft}");
      await screen.findByRole("option", { name: /hive:good/ });
      await userEvent.keyboard("{Tab}");
      expect(press).toHaveBeenCalledTimes(1);
      expect(box()).toHaveValue("a b");
    });

    it("opens for none of a path, a route's slash or a URL, and never asks Claude Code", async () => {
      const commands = vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
      render(<Box />);
      await userEvent.type(box(), "see src/foo, and/or https://x.dk");
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(commands).not.toHaveBeenCalled();
    });

    it("opens for a word whose query is a name and closes at a second slash", async () => {
      vi.spyOn(api, "commands").mockResolvedValue({ commands: [cmd("Users-guide")] });
      render(<Box />);
      await userEvent.type(box(), "see /U");
      expect(await findRow("Users-guide")).toBeInTheDocument();
      await userEvent.type(box(), "sers/");
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("sends a message that ends in a route on Enter, unchanged", async () => {
      vi.spyOn(api, "commands").mockResolvedValue({ commands: [cmd("docs-helper")] });
      const onSend = vi.fn();
      render(<Box onSend={onSend} />);
      await userEvent.type(box(), "the route is /docs");
      await findRow("docs-helper");
      await userEvent.keyboard("{Enter}");
      expect(onSend).toHaveBeenCalledTimes(1);
      expect(box()).toHaveValue("the route is /docs");
    });

    it("highlights nothing, Tab picks the best match, and ↓ then Enter picks the first entry, ↑ the last", async () => {
      vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
      render(<Box />);
      await userEvent.type(box(), "run /");
      await findRow("context");
      expect(selected()).toHaveLength(0);
      expect(box()).not.toHaveAttribute("aria-activedescendant");
      await userEvent.keyboard("{Tab}");
      expect(box()).toHaveValue("run /compact ");
      await userEvent.clear(box());
      await userEvent.type(box(), "run /");
      await findRow("context");
      await userEvent.keyboard("{ArrowDown}");
      expect(selected()).toHaveLength(1);
      await userEvent.keyboard("{Enter}");
      expect(box()).toHaveValue("run /compact ");
      await userEvent.clear(box());
      await userEvent.type(box(), "run /");
      await findRow("context");
      await userEvent.keyboard("{ArrowUp}{Enter}");
      expect(box()).toHaveValue("run /review-pr ");
    });

    it("lets hover move a highlight that exists, never make one, and goes back to none for a new query", async () => {
      vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
      render(<Box />);
      await userEvent.type(box(), "run /");
      const review = await findRow("review-pr");
      fireEvent.mouseMove(review);
      expect(selected()).toHaveLength(0);
      await userEvent.keyboard("{ArrowDown}");
      fireEvent.mouseMove(review);
      expect(selected()).toEqual([review]);
      await userEvent.type(box(), "c");
      expect(selected()).toHaveLength(0);
    });

    it("goes back to none when Claude Code's list arrives, and Tab then picks only a hive entry while looking", async () => {
      let resolve!: (answer: { commands: ClaudeCommand[] }) => void;
      vi.spyOn(api, "commands").mockImplementation(() => new Promise((r) => (resolve = r)));
      const press = vi.fn();
      render(<Box hive={[hiveEntry("hive:good", { press })]} />);
      await userEvent.type(box(), "run /con");
      expect(screen.getByText("Looking…")).toBeInTheDocument();
      await userEvent.keyboard("{Tab}");
      expect(box()).toHaveValue("run /con");
      await userEvent.keyboard("{ArrowDown}");
      resolve({ commands: COMMANDS });
      await findRow("context");
      expect(selected()).toHaveLength(0);
    });

    it("opens again for a later / word after Esc closed it for an earlier one", async () => {
      vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
      render(<Box />);
      await userEvent.type(box(), "a /con");
      await findRow("context");
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("listbox")).toBeNull();
      await userEvent.type(box(), " b /con");
      expect(await findRow("context")).toBeInTheDocument();
    });
  });

  describe("with cards", () => {
    it("lists /hive:read first for /read, marked Hive with its description and hint; Enter writes it and sends nothing", async () => {
      vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
      vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [] });
      const onSend = vi.fn();
      const press = vi.fn();
      render(<Box cards={{ cardId: "c1" }} hive={[hiveEntry("hive:good", { press })]} onSend={onSend} />);
      await userEvent.type(box(), "/read");
      const row = await findRow("hive:read");
      expect(screen.getAllByRole("option")[0]).toBe(row);
      expect(row).toHaveTextContent("Hive");
      expect(row).toHaveTextContent("Read one of the project's cards");
      expect(row).toHaveTextContent("<card>");
      await userEvent.keyboard("{Enter}");
      expect(box()).toHaveValue("/hive:read ");
      expect(onSend).not.toHaveBeenCalled();
      expect(press).not.toHaveBeenCalled();
    });

    it("lets Enter pick it while Claude Code's list is still looking", async () => {
      vi.spyOn(api, "commands").mockImplementation(() => new Promise(() => {}));
      vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [] });
      render(<Box cards={{ projectId: "p1" } as never} />);
      await userEvent.type(box(), "/list");
      await findRow("hive:list");
      await userEvent.keyboard("{Enter}");
      expect(box()).toHaveValue("/hive:list ");
    });

    it("lists the place's actions, then the two, then Claude Code's commands, for a bare /", async () => {
      vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
      render(<Box cards={{ cardId: "c1" }} hive={[hiveEntry("hive:good")]} />);
      await userEvent.type(box(), "/");
      await findRow("context");
      const names = screen.getAllByRole("option").map((r) => r.textContent!.match(/^\/\S+?(?=Hive|Yours|Claude|<)/)?.[0]);
      expect(names.slice(0, 3)).toEqual(["/hive:good", "/hive:list", "/hive:read"]);
      expect(names.slice(3)).toEqual(["/compact", "/context", "/review-pr"]);
    });

    it("shows neither without cards", async () => {
      vi.spyOn(api, "commands").mockResolvedValue({ commands: COMMANDS });
      render(<Box />);
      await userEvent.type(box(), "/hive");
      await screen.findByRole("listbox", { name: "Commands" }).catch(() => null);
      expect(screen.queryByText("/hive:read")).toBeNull();
      expect(screen.queryByText("/hive:list")).toBeNull();
    });
  });
});

describe("ideaCommands", () => {
  it("is undefined without a source", () => {
    expect(ideaCommands(null)).toBeUndefined();
  });

  it("lists the two card entries alone, below the box, with one shared empty list", () => {
    expect(ideaCommands({ projectId: "p1" })).toEqual({ hive: [], claude: null, cards: { projectId: "p1" }, place: "below" });
    expect(ideaCommands({ projectId: "p1" })!.hive).toBe(ideaCommands({ cardId: "c1" })!.hive);
  });
});
