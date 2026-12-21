import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMAND_WITHOUT_IMAGES, IDEA_DRAFTING, PHASES_DRAFTING, type FileMatches, type HiveEvent, type ProjectChatDetail, type ProjectChatSummary } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
vi.mock("../api/events", () => ({
  subscribe: (l: (event: HiveEvent) => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  onStreamOpen: () => () => {},
  useHiveEvents: () => {},
  useStreamOpen: () => {},
}));

import { api, HttpError } from "../api/client";
import { paste, picture, stubImages } from "../components/imageTestUtils";
import { forgetSent, rememberSent } from "../components/escToStop";
import { LAST_CHAT_KEY, rememberChat } from "../components/lastChat";
import { PHONE_QUERY, VISIBLE_SCREEN_SETTLE_MS } from "../components/phone";
import { mockMedia } from "../test-setup";
import dockStyles from "../components/ui/Dock.module.css";
import { ProjectChat } from "./ProjectChat";

const summary = (id: string, title: string, state: ProjectChatSummary["state"] = "idle"): ProjectChatSummary => ({
  id,
  projectId: "p1",
  scratchFiles: 0,
  title,
  state,
  updatedAt: new Date().toISOString(),
});

const detail = (over: Partial<ProjectChatDetail> = {}): ProjectChatDetail => ({
  ...summary("c1", "How does the market work"),
  projectName: "flux",
  chat: [
    { kind: "message", id: "m1", at: "t", from: "you", text: "How does the market work?" },
    { kind: "message", id: "m2", at: "t", from: "project-chat", text: "It matches orders." },
  ],
  pending: null,
  turnRunning: false,
  draft: null,
  ...over,
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/projects/:projectId/chat" element={<ProjectChat />} />
        <Route path="/projects/:projectId/chat/:chatId" element={<ProjectChat />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

const open = (over?: Partial<ProjectChatDetail>) => {
  vi.spyOn(api, "projectChat").mockResolvedValue(detail(over));
  return renderAt("/projects/p1/chat/c1");
};

const remembered = () => JSON.parse(localStorage.getItem(LAST_CHAT_KEY) ?? "null");

beforeEach(() => {
  // Nothing remembered, and no map storage refused left over from another test.
  rememberChat("forget", "forget");
  localStorage.clear();
  listeners.clear();
  vi.spyOn(api, "chatFiles").mockResolvedValue({ files: [], more: 0, stopped: false });
  vi.spyOn(api, "board").mockResolvedValue({ projects: [], cards: [], chats: [] });
  vi.spyOn(api, "waitOptions").mockResolvedValue({
    options: [{ id: "k1", title: "Printer list", lane: "build", loop: false }],
  });
  vi.spyOn(api, "projectChats").mockResolvedValue({
    projectName: "flux",
    chats: [summary("c1", "How does the market work"), summary("c2", "Why is the sync slow", "asking")],
  });
});
afterEach(() => vi.restoreAllMocks());

describe("ProjectChat page", () => {
  it("lists the chats with the project's name, and ● on the one that asks", async () => {
    open();
    expect(await screen.findByRole("heading", { name: "flux" })).toBeInTheDocument();
    const asking = (await screen.findByText("Why is the sync slow")).closest("li")!;
    expect(within(asking).getByLabelText("A question waits")).toBeInTheDocument();
    const idle = screen.getByText("How does the market work", { selector: "li *" }).closest("li")!;
    expect(within(idle).queryByLabelText("A question waits")).toBeNull();
    // New chat sits on the "Chats" title line, after the title.
    const heading = screen.getByRole("heading", { name: "Chats" });
    const newChat = screen.getByRole("button", { name: "New chat" });
    expect(newChat.parentElement).toBe(heading.parentElement);
    expect([...heading.parentElement!.children]).toEqual([heading, newChat]);
    expect(heading.compareDocumentPosition(newChat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("makes a new chat from its first Send and goes to its URL", async () => {
    const make = vi.spyOn(api, "newProjectChat").mockResolvedValue(summary("c9", "Where is auth"));
    renderAt("/projects/p1/chat");
    expect(await screen.findByText("Ask about the project's code, docs or history.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Your message"), "Where is auth?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(make).toHaveBeenCalledWith("p1", { text: "Where is auth?" });
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/projects/p1/chat/c9"));
  });

  it("sends Enter in an open chat, and shows Stop while a turn runs", async () => {
    const sendMessage = vi.spyOn(api, "sendChatMessage").mockResolvedValue(undefined);
    const stop = vi.spyOn(api, "stopChat").mockResolvedValue(undefined);
    open({ turnRunning: true, state: "working" });
    await userEvent.type(await screen.findByLabelText("Your message"), "and prices?{Enter}");
    expect(sendMessage).toHaveBeenCalledWith("c1", { text: "and prices?" });
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stop).toHaveBeenCalledWith("c1");
  });

  it("greys Make it an idea with the reason for each state", async () => {
    const { unmount } = renderAt("/projects/p1/chat");
    expect(await screen.findByRole("button", { name: "Make it an idea" })).toHaveAttribute("title", "Say something first");
    unmount();

    const cases: [Partial<ProjectChatDetail>, string][] = [
      [{ chat: [{ kind: "message", id: "m1", at: "t", from: "you", text: "hi" }] }, "Say something first"],
      [{ turnRunning: true }, "Wait for Claude to finish"],
      [{ pending: { id: "q1", kind: "question", questions: [] } }, "Answer the question first"],
      [{ draft: { status: "ready", kind: "idea", phases: [], title: "T", text: "X", reason: "" } }, "Add or cancel the idea first"],
    ];
    for (const [over, reason] of cases) {
      vi.spyOn(api, "projectChat").mockResolvedValue(detail(over));
      const view = renderAt("/projects/p1/chat/c1");
      const button = await screen.findByRole("button", { name: "Make it an idea" });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute("title", reason);
      view.unmount();
    }
  });

  it("starts the draft turn when Make it an idea is on", async () => {
    const draft = vi.spyOn(api, "draftIdea").mockResolvedValue(undefined);
    open();
    const button = await screen.findByRole("button", { name: "Make it an idea" });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(draft).toHaveBeenCalledWith("c1");
  });

  it("starts the phases draft turn when Make it phases is on, and both buttons grey while it drafts", async () => {
    const draft = vi.spyOn(api, "draftIdea").mockResolvedValue(undefined);
    const { unmount } = open();
    const button = await screen.findByRole("button", { name: "Make it phases" });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(draft).toHaveBeenCalledWith("c1", "phases");
    unmount();

    open({ turnRunning: true, state: "working", draft: { status: "drafting", kind: "phases", phases: [], title: "", text: "", reason: "" } });
    expect(await screen.findByText(PHASES_DRAFTING)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Make it phases" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Make it an idea" })).toBeDisabled();
  });

  it("greys both buttons with the phases' words while a phases list is open, and shows the list, not the idea form", async () => {
    open({ draft: { status: "ready", kind: "phases", title: "", text: "", reason: "", phases: [{ title: "One", text: "First." }] } });
    expect(await screen.findByText("Phases · 1")).toBeInTheDocument();
    for (const name of ["Make it phases", "Make it an idea"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("title", "Add or cancel the phases first");
    }
  });

  it("keeps showing the idea form for a start-failed draft", async () => {
    open({
      draft: { status: "start-failed", kind: "idea", phases: [], title: "One", text: "First.", reason: "No main.", cardId: "k9" },
    });
    expect(await screen.findByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(screen.queryByText(/Phases ·/)).not.toBeInTheDocument();
  });

  it("sends the Waits for pick with Add, and greys Add & start while a card is picked", async () => {
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    open({ draft: { status: "ready", kind: "idea", phases: [], title: "Font", text: "Bigger.", reason: "" } });
    const addStart = await screen.findByRole("button", { name: "Add & start" });
    expect(addStart).toBeEnabled();
    expect(screen.queryByText("Add & start is greyed until then.")).not.toBeInTheDocument();
    await screen.findByRole("option", { name: "Printer list" });
    await userEvent.selectOptions(screen.getByLabelText("Waits for"), "k1");
    expect(addStart).toBeDisabled();
    expect(screen.getByText("Add & start is greyed until then.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger.", chatId: "c1", waitsFor: "k1" });
  });

  it("shows Thinking… in the log while a chat's turn runs and nothing else shows", async () => {
    open({ turnRunning: true, state: "working" });
    expect(await screen.findByText("Thinking…")).toBeInTheDocument();
  });

  it("closes the reply box while drafting, with the hint, and disables the fields", async () => {
    open({ draft: { status: "drafting", kind: "idea", phases: [], title: "", text: "", reason: "" }, turnRunning: true, state: "working" });
    expect(await screen.findByText(IDEA_DRAFTING)).toBeInTheDocument();
    // The draft turn is quiet: no thinking line in the log.
    expect(screen.queryByText(/thinking/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Your message")).toBeDisabled();
    expect(screen.getByText("Drafting…")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toBeDisabled();
    expect(screen.getByLabelText("Idea")).toBeDisabled();
  });

  it("fills the form from a ready draft, and Add sends the chat's id", async () => {
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    open({ draft: { status: "ready", kind: "idea", phases: [], title: "Per-printer font", text: "Make the font adjustable.", reason: "" } });
    const title = await screen.findByLabelText("Title");
    expect(title).toHaveValue("Per-printer font");
    expect(screen.getByLabelText("Idea")).toHaveValue("Make the font adjustable.");
    await userEvent.clear(title);
    await userEvent.type(title, "Font size per printer");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(add).toHaveBeenCalledWith({
      projectId: "p1",
      title: "Font size per printer",
      text: "Make the font adjustable.",
      chatId: "c1",
    });
  });

  it("lists /hive:list and /hive:read alone in the draft form's Idea, about the project's cards", async () => {
    const commands = vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const read = vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [{ id: "ffff6666-1", title: "Earlier card", lane: "done", at: "2026-12-12T15:05:00.000Z" }] });
    open({ draft: { status: "ready", kind: "idea", phases: [], title: "Per-printer font", text: "", reason: "" } });
    const idea = await screen.findByLabelText("Idea");
    commands.mockClear();
    await userEvent.type(idea, "/");
    const names = within(await screen.findByRole("listbox")).getAllByRole("option").map((o) => o.textContent ?? "");
    expect(names).toHaveLength(2);
    expect(names[0]).toMatch(/^\/hive:list/);
    expect(names[1]).toMatch(/^\/hive:read/);
    expect(commands).not.toHaveBeenCalled();
    await userEvent.type(idea, "hive:read ");
    await screen.findByRole("option", { name: /Earlier card/ });
    expect(read).toHaveBeenCalledWith({ projectId: "p1" });
  });

  it("adds the idea on Enter in the draft form's Idea, with the chat's id and the two-line text", async () => {
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    open({ draft: { status: "ready", kind: "idea", phases: [], title: "Per-printer font", text: "Make the font adjustable.", reason: "" } });
    const idea = await screen.findByLabelText("Idea");
    await userEvent.clear(idea);
    await userEvent.type(idea, "one{Shift>}{Enter}{/Shift}two{Enter}");
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Per-printer font", text: "one\ntwo", chatId: "c1" });
  });

  it("does nothing on Enter in the draft form's Idea with no title", async () => {
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    open({ draft: { status: "failed", kind: "idea", phases: [], title: "", text: "", reason: "The chat holds no idea yet." } });
    await userEvent.type(await screen.findByLabelText("Idea"), "Bigger font{Enter}");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(add).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Idea")).toHaveValue("Bigger font");
  });

  it("sends on Cmd+Enter in the reply box, and nothing on Enter while it's empty", async () => {
    const sendMessage = vi.spyOn(api, "sendChatMessage").mockResolvedValue(undefined);
    open();
    const reply = await screen.findByLabelText("Your message");
    await userEvent.type(reply, "{Enter}");
    expect(sendMessage).not.toHaveBeenCalled();
    expect(reply).toHaveValue("");
    await userEvent.type(reply, "one{Shift>}{Enter}{/Shift}two{Meta>}{Enter}{/Meta}");
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith("c1", { text: "one\ntwo" });
  });

  it("shows a failed draft's reason above empty fields, and Cancel closes the form", async () => {
    const close = vi.spyOn(api, "closeDraft").mockResolvedValue(undefined);
    open({ draft: { status: "failed", kind: "idea", phases: [], title: "", text: "", reason: "The chat holds no idea yet." } });
    expect(await screen.findByText("The chat holds no idea yet.")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(screen.getByLabelText("Idea")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(close).toHaveBeenCalledWith("c1");
  });

  it("shows the project's name as the page's title, with no breadcrumb band", async () => {
    open();
    const title = await screen.findByRole("heading", { level: 1, name: "flux" });
    const main = screen.getByRole("main");
    expect(main).toContainElement(title);
    expect(within(main).queryByText("Project chat")).toBeNull();
    expect(within(main).queryByRole("link", { name: "Board" })).toBeNull();
    expect(screen.queryByText("Ideas from this chat")).toBeNull();
  });

  it("links a note to its card, and a note without a card has no link", async () => {
    open({
      chat: [
        { kind: "message", id: "m1", at: "t", from: "hive", text: "Made an idea: Font size", cardId: "k1" },
        { kind: "message", id: "m2", at: "t", from: "hive", text: "Made an idea: Old one" },
      ],
    });
    const link = await screen.findByRole("link", { name: "Made an idea: Font size" });
    expect(link).toHaveAttribute("href", "/cards/k1");
    expect(screen.getByText("Made an idea: Old one", { selector: "p *, p" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Made an idea: Old one" })).toBeNull();
  });

  it("puts the draft form between the log and the reply box", async () => {
    open({ draft: { status: "ready", kind: "idea", phases: [], title: "T", text: "X", reason: "" } });
    const title = await screen.findByLabelText("Title");
    const log = screen.getByRole("log");
    const reply = screen.getByLabelText("Your message");
    expect(log.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title.compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("gives each chat's title its full text for hover, with Delete in the same row", async () => {
    open();
    const title = await screen.findByText("Why is the sync slow");
    expect(title).toHaveAttribute("title", "Why is the sync slow");
    const row = title.closest("li")!;
    expect(within(row).getByRole("button", { name: "Delete Why is the sync slow" })).toBeInTheDocument();
    expect(title.closest("a")).not.toBeNull();
    expect(within(row).getByRole("button", { name: "Delete Why is the sync slow" }).closest("a")).toBeNull();
  });

  it("asks inline before deleting, and deleting the open chat goes to a new chat", async () => {
    const remove = vi.spyOn(api, "deleteChat").mockResolvedValue(undefined);
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Delete How does the market work" }));
    expect(screen.getByText("Delete this chat? Ideas made from it keep their copy.")).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
    await userEvent.click(within(screen.getByRole("group", { name: "Delete this chat" })).getByRole("button", { name: "Delete" }));
    expect(remove).toHaveBeenCalledWith("c1");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/projects\/p1\/chat$/));
  });

  it("goes to a new chat when the open one is deleted elsewhere", async () => {
    open();
    await screen.findByLabelText("Your message");
    act(() => listeners.forEach((l) => l({ type: "projectChat.deleted", chatId: "c1" })));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/projects\/p1\/chat$/);
  });

  it("sends a question's answer to the chat's own endpoint", async () => {
    const answer = vi.spyOn(api, "answerChat").mockResolvedValue(undefined);
    open({
      pending: {
        id: "q1",
        kind: "question",
        questions: [{ question: "Which?", header: "H", multiSelect: false, options: [{ label: "A", description: "" }] }],
      },
    });
    await userEvent.click(await screen.findByRole("button", { name: "A" }));
    await userEvent.click(within(screen.getByRole("log")).getByRole("button", { name: "Send" }));
    expect(answer).toHaveBeenCalledWith("c1", { itemId: "q1", answers: { "Which?": "A" } });
  });

  it("chats about a question through the chat's endpoint, and the composer invites it", async () => {
    const answer = vi.spyOn(api, "answerChat").mockResolvedValue(undefined);
    open({
      pending: {
        id: "q1",
        kind: "question",
        questions: [{ question: "Which?", header: "H", multiSelect: false, options: [{ label: "A", description: "" }] }],
      },
    });
    const log = within(await screen.findByRole("log"));
    expect(screen.getByLabelText("Your message")).toHaveAttribute("placeholder", "Talk it over: the question stays unanswered");
    await userEvent.click(log.getByRole("button", { name: "Chat about this" }));
    await userEvent.type(log.getByLabelText("Your message"), "tell me more");
    await userEvent.click(log.getByRole("button", { name: "Send" }));
    expect(answer).toHaveBeenCalledWith("c1", { itemId: "q1", chat: "tell me more" });
  });

  it("shows Add, Add & start and Cancel; Add & start posts with start and refetches", async () => {
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    const fetch = vi.spyOn(api, "projectChat").mockResolvedValue(
      detail({ draft: { status: "ready", kind: "idea", phases: [], title: "Font", text: "Bigger.", reason: "" } }),
    );
    renderAt("/projects/p1/chat/c1");
    const addStart = await screen.findByRole("button", { name: "Add & start" });
    const names = [...addStart.parentElement!.querySelectorAll("button")].map((b) => b.textContent);
    expect(names).toEqual(["Add", "Add & start", "Cancel"]);
    const calls = fetch.mock.calls.length;
    await userEvent.click(addStart);
    expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger.", chatId: "c1", start: true });
    expect(fetch.mock.calls.length).toBeGreaterThan(calls);
  });

  it("refetches after a failed add, so a form that waits on a card already added shows Start and Close", async () => {
    const ready = detail({ draft: { status: "ready", kind: "idea", phases: [], title: "Font", text: "Bigger.", reason: "" } });
    const waiting = detail({
      draft: { status: "start-failed", kind: "idea", phases: [], title: "Font", text: "Bigger.", reason: "The hive stopped before it started.", cardId: "k1" },
    });
    for (const [button, error] of [
      ["Add & start", new TypeError("Failed to fetch")],
      ["Add", new HttpError("Start or close the idea first", 409)],
    ] as const) {
      let current = ready;
      const fetch = vi.spyOn(api, "projectChat").mockImplementation(() => Promise.resolve(current));
      const add = vi.spyOn(api, "newCard").mockRejectedValue(error);
      renderAt("/projects/p1/chat/c1");
      const press = await screen.findByRole("button", { name: button });
      const calls = fetch.mock.calls.length;
      current = waiting;
      await userEvent.click(press);
      expect(add).toHaveBeenCalledTimes(1);
      expect(fetch.mock.calls.length).toBeGreaterThan(calls);
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Added to Ideas, but it didn't start: The hive stopped before it started.");
      expect(screen.queryByText(error.message)).toBeNull();
      expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
      expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
      cleanup();
      vi.restoreAllMocks();
      vi.spyOn(api, "chatFiles").mockResolvedValue({ files: [], more: 0, stopped: false });
      vi.spyOn(api, "board").mockResolvedValue({ projects: [], cards: [], chats: [] });
      vi.spyOn(api, "projectChats").mockResolvedValue({ projectName: "flux", chats: [summary("c1", "How does the market work")] });
    }
  });

  describe("a start-failed draft", () => {
    const failed = (reason: string) => ({
      draft: { status: "start-failed" as const, kind: "idea" as const, phases: [], title: "Font", text: "Bigger.", reason, cardId: "k1" },
    });

    it("shows read-only fields, the alert, Start and Close; Start moves the card then refetches", async () => {
      const move = vi.spyOn(api, "moveCard").mockResolvedValue(undefined);
      const fetch = vi.spyOn(api, "projectChat").mockResolvedValue(detail(failed("Setup failed")));
      renderAt("/projects/p1/chat/c1");
      expect(await screen.findByRole("alert")).toHaveTextContent("Added to Ideas, but it didn't start: Setup failed");
      expect(screen.getByLabelText("Title")).toBeDisabled();
      expect(screen.getByLabelText("Title")).toHaveValue("Font");
      expect(screen.getByLabelText("Idea")).toBeDisabled();
      expect(screen.getByLabelText("Idea")).toHaveValue("Bigger.");
      expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
      const calls = fetch.mock.calls.length;
      await userEvent.click(screen.getByRole("button", { name: "Start" }));
      expect(move).toHaveBeenCalledWith("k1", { lane: "refine" });
      expect(fetch.mock.calls.length).toBeGreaterThan(calls);
    });

    it("shows a failed Start's own error", async () => {
      vi.spyOn(api, "moveCard").mockRejectedValue(new Error("Still broken"));
      open(failed("Setup failed"));
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Added to Ideas, but it didn't start: Still broken");
    });

    it("Close calls closeDraft", async () => {
      const close = vi.spyOn(api, "closeDraft").mockResolvedValue(undefined);
      open(failed("Setup failed"));
      await userEvent.click(await screen.findByRole("button", { name: "Close" }));
      expect(close).toHaveBeenCalledWith("c1");
    });

    it("with an empty reason greys the fields and buttons with Starting…, and Make it an idea says why", async () => {
      open(failed(""));
      const start = await screen.findByRole("button", { name: "Starting…" });
      expect(start).toBeDisabled();
      expect(screen.getByRole("button", { name: "Close" })).toBeDisabled();
      expect(screen.getByLabelText("Title")).toBeDisabled();
      expect(screen.getByLabelText("Idea")).toBeDisabled();
      expect(screen.queryByRole("alert")).toBeNull();
      const make = screen.getByRole("button", { name: "Make it an idea" });
      expect(make).toBeDisabled();
      expect(make).toHaveAttribute("title", "Start or close the idea first");
    });
  });
});

// docs/specs/2026-12-01-chat-opens-the-last-chat.md, Writing it.
describe("ProjectChat page remembers the chat Chat opens", () => {
  const emit = (event: HiveEvent) => act(() => listeners.forEach((l) => l(event)));

  it("remembers a chat once it has loaded, and not while its load is pending", async () => {
    let loaded!: (chat: ProjectChatDetail) => void;
    vi.spyOn(api, "projectChat").mockReturnValue(new Promise((resolve) => (loaded = resolve)));
    renderAt("/projects/p1/chat/c1");
    expect(await screen.findByText("Loading the chat…")).toBeInTheDocument();
    expect(localStorage.getItem(LAST_CHAT_KEY)).toBeNull();
    await act(async () => loaded(detail()));
    expect(await screen.findByText("It matches orders.")).toBeInTheDocument();
    expect(remembered()).toEqual({ p1: "c1" });
  });

  it("leaves the remembered chat alone on the empty new-chat page", async () => {
    localStorage.setItem(LAST_CHAT_KEY, JSON.stringify({ p1: "c1" }));
    const set = vi.spyOn(Storage.prototype, "setItem");
    renderAt("/projects/p1/chat");
    expect(await screen.findByText("Ask about the project's code, docs or history.")).toBeInTheDocument();
    expect(set.mock.calls.filter(([key]) => key === LAST_CHAT_KEY)).toEqual([]);
    expect(remembered()).toEqual({ p1: "c1" });
  });

  it("remembers nothing for a chat that fails to load", async () => {
    vi.spyOn(api, "projectChat").mockRejectedValue(new Error("The hive is unreachable."));
    renderAt("/projects/p1/chat/c1");
    expect(await screen.findByText("The hive is unreachable.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a new chat" })).toBeInTheDocument();
    expect(localStorage.getItem(LAST_CHAT_KEY)).toBeNull();
  });

  it("remembers a new chat once its first Send has made it and it has loaded", async () => {
    vi.spyOn(api, "newProjectChat").mockResolvedValue(summary("c9", "Where is auth"));
    vi.spyOn(api, "projectChat").mockResolvedValue(
      detail({ id: "c9", title: "Where is auth", chat: [{ kind: "message", id: "m1", at: "t", from: "you", text: "Where is auth?" }] }),
    );
    renderAt("/projects/p1/chat");
    await userEvent.type(await screen.findByLabelText("Your message"), "Where is auth?");
    expect(localStorage.getItem(LAST_CHAT_KEY)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/projects/p1/chat/c9"));
    await waitFor(() => expect(remembered()).toEqual({ p1: "c9" }));
  });

  it("doesn't write the chat back over another tab's pick on later live updates and refetches", async () => {
    const fetch = vi.spyOn(api, "projectChat").mockResolvedValue(detail());
    renderAt("/projects/p1/chat/c1");
    expect(await screen.findByText("It matches orders.")).toBeInTheDocument();
    expect(remembered()).toEqual({ p1: "c1" });

    // Another tab opens c2.
    localStorage.setItem(LAST_CHAT_KEY, JSON.stringify({ p1: "c2" }));
    const calls = fetch.mock.calls.length;
    emit({ type: "projectChat.updated", chat: summary("c1", "How does the market work", "working") });
    await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(calls));
    emit({ type: "projectChat.delta", chatId: "c1", text: "Still reading the order book" });
    expect(await screen.findByText(/Still reading the order book/)).toBeInTheDocument();
    expect(remembered()).toEqual({ p1: "c2" });
  });
});

describe("the reply box takes the cursor when you arrive (docs/specs/2026-12-01-cursor-in-the-reply-box-when-a-chat-open.md)", () => {
  const box = () => screen.getByLabelText("Your message");
  const emit = (event: HiveEvent) => act(() => listeners.forEach((l) => l(event)));
  const question: ProjectChatDetail["pending"] = {
    id: "q1",
    kind: "question",
    questions: [{ question: "Which?", header: "H", multiSelect: false, options: [{ label: "A", description: "" }] }],
  };
  /** Each chat by its id, as the server answers. */
  const chats = (byId: Record<string, ProjectChatDetail>) =>
    vi.spyOn(api, "projectChat").mockImplementation((id: string) => Promise.resolve(byId[id]!));
  const other = detail({
    ...summary("c2", "Why is the sync slow"),
    chat: [{ kind: "message", id: "n1", at: "t", from: "project-chat", text: "The sync waits on the lock." }],
  });

  it("puts the cursor in a new chat's box without a click", async () => {
    renderAt("/projects/p1/chat");
    expect(await screen.findByText("Ask about the project's code, docs or history.")).toBeInTheDocument();
    expect(box()).toHaveFocus();
  });

  it("puts the cursor in an open chat's box once it has loaded", async () => {
    open();
    expect(await screen.findByText("It matches orders.")).toBeInTheDocument();
    expect(box()).toHaveFocus();
  });

  it("puts the cursor in the box of a chat you pick in the list, once it loads", async () => {
    chats({ c1: detail(), c2: other });
    renderAt("/projects/p1/chat/c1");
    expect(await screen.findByText("It matches orders.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: /Why is the sync slow/ }));
    expect(await screen.findByText("The sync waits on the lock.")).toBeInTheDocument();
    expect(box()).toHaveFocus();
  });

  it("puts the cursor in the new chat's box when you press New chat from a chat whose question waits", async () => {
    open({ pending: question });
    expect(await screen.findByText("Which?")).toBeInTheDocument();
    expect(box()).not.toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/projects\/p1\/chat$/);
    expect(await screen.findByText("Ask about the project's code, docs or history.")).toBeInTheDocument();
    expect(box()).toHaveFocus();
  });

  it("puts the cursor in the made chat's box once its first Send has moved to its address and it loads", async () => {
    vi.spyOn(api, "newProjectChat").mockResolvedValue(summary("c9", "Where is auth"));
    chats({
      c9: detail({
        ...summary("c9", "Where is auth"),
        turnRunning: true,
        state: "working",
        chat: [{ kind: "message", id: "w1", at: "t", from: "you", text: "Where is auth?" }],
      }),
    });
    renderAt("/projects/p1/chat");
    await userEvent.type(await screen.findByLabelText("Your message"), "Where is auth?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/projects/p1/chat/c9"));
    expect(await screen.findByText("Where is auth?")).toBeInTheDocument();
    expect(box()).toHaveFocus();
  });

  it("leaves the box alone while a question waits, and when it's answered", async () => {
    open({ pending: question });
    expect(await screen.findByText("Which?")).toBeInTheDocument();
    expect(box()).not.toHaveFocus();
    emit({ type: "projectChat.pending", chatId: "c1", pending: null });
    expect(screen.queryByText("Which?")).toBeNull();
    expect(box()).not.toHaveFocus();
  });

  it("leaves the greyed box alone while Make it an idea drafts", async () => {
    open({ draft: { status: "drafting", kind: "idea", phases: [], title: "", text: "", reason: "" }, turnRunning: true, state: "working" });
    expect(await screen.findByText(IDEA_DRAFTING)).toBeInTheDocument();
    expect(box()).toBeDisabled();
    expect(box()).not.toHaveFocus();
  });

  it("leaves focus where you put it while the chat updates live", async () => {
    const fetch = vi.spyOn(api, "projectChat").mockResolvedValue(detail({ turnRunning: true, state: "working" }));
    renderAt("/projects/p1/chat/c1");
    expect(await screen.findByText("It matches orders.")).toBeInTheDocument();
    expect(box()).toHaveFocus();
    const elsewhere = screen.getByRole("button", { name: "New chat" });
    act(() => elsewhere.focus());
    emit({ type: "projectChat.delta", chatId: "c1", text: "Prices are " });
    emit({ type: "projectChat.message", chatId: "c1", item: { kind: "message", id: "m3", at: "t", from: "project-chat", text: "Prices are set daily." } });
    fetch.mockResolvedValue(detail({ chat: [...detail().chat, { kind: "message", id: "m3", at: "t", from: "project-chat", text: "Prices are set daily." }] }));
    emit({ type: "projectChat.updated", chat: summary("c1", "How does the market work") });
    await act(async () => {});
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Prices are set daily.")).toBeInTheDocument();
    expect(elsewhere).toHaveFocus();
  });
});

describe("Esc stops a project chat's reply (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md)", () => {
  beforeEach(() => forgetSent());
  const emit = (event: HiveEvent) => act(() => listeners.forEach((l) => l(event)));
  const box = () => screen.getByLabelText<HTMLTextAreaElement>("Your message");
  const working = { turnRunning: true, state: "working" } as const;

  it("stops a new chat's first reply, and your message comes back to send again (How to verify 1)", async () => {
    vi.spyOn(api, "newProjectChat").mockResolvedValue(summary("c9", "Where is auth"));
    vi.spyOn(api, "projectChat").mockResolvedValue(
      detail({
        id: "c9",
        title: "Where is auth",
        ...working,
        chat: [
          { kind: "message", id: "m1", at: "t", from: "you", text: "Where is auth?" },
          { kind: "message", id: "m2", at: "t", from: "project-chat", text: "Let me look in src." },
        ],
      }),
    );
    const stop = vi.spyOn(api, "stopChat").mockResolvedValue(undefined);
    const send = vi.spyOn(api, "sendChatMessage").mockResolvedValue(undefined);
    renderAt("/projects/p1/chat");
    await userEvent.type(await screen.findByLabelText("Your message"), "Where is auth?{Enter}");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/projects/p1/chat/c9"));
    expect(await screen.findByText("Let me look in src.")).toBeInTheDocument();
    emit({ type: "projectChat.delta", chatId: "c9", text: "Auth lives in" });
    act(() => box().blur());

    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledWith("c9");
    await waitFor(() => expect(box()).toHaveValue("Where is auth?"));
    expect(box()).toHaveFocus();
    expect(box().selectionStart).toBe("Where is auth?".length);
    expect(box().selectionEnd).toBe("Where is auth?".length);
    // The sent copy stays in the chat.
    expect(within(screen.getByRole("log")).getByText("Where is auth?")).toBeInTheDocument();

    await userEvent.keyboard("{Enter}");
    expect(send).toHaveBeenCalledWith("c9", { text: "Where is auth?" });
  });

  it("does nothing with no reply running", async () => {
    const stop = vi.spyOn(api, "stopChat").mockResolvedValue(undefined);
    open();
    await screen.findByText("It matches orders.");
    await userEvent.keyboard("{Escape}");
    expect(stop).not.toHaveBeenCalled();
  });

  it("lets the Delete question take Esc first, and stops the reply on the next", async () => {
    const stop = vi.spyOn(api, "stopChat").mockResolvedValue(undefined);
    open(working);
    await userEvent.click(await screen.findByRole("button", { name: "Delete How does the market work" }));
    expect(screen.getByRole("group", { name: "Delete this chat" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Delete this chat" })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete How does the market work" })).toBeInTheDocument();
    expect(stop).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("keeps the Delete question open on Esc while the delete runs, and stops nothing", async () => {
    vi.spyOn(api, "deleteChat").mockReturnValue(new Promise(() => {}));
    const stop = vi.spyOn(api, "stopChat").mockResolvedValue(undefined);
    open(working);
    await userEvent.click(await screen.findByRole("button", { name: "Delete How does the market work" }));
    const group = screen.getByRole("group", { name: "Delete this chat" });
    await userEvent.click(within(group).getByRole("button", { name: "Delete" }));
    expect(within(group).getByRole("button", { name: "Deleting…" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("group", { name: "Delete this chat" })).toBeInTheDocument();
    expect(stop).not.toHaveBeenCalled();
  });

  it("stops nothing on Esc in Make it an idea's Title", async () => {
    const stop = vi.spyOn(api, "stopChat").mockResolvedValue(undefined);
    open({ ...working, draft: { status: "ready", kind: "idea", phases: [], title: "Per-printer font", text: "Make the font adjustable.", reason: "" } });
    const title = await screen.findByLabelText("Title");
    await userEvent.click(title);
    await userEvent.keyboard("{Escape}");
    expect(stop).not.toHaveBeenCalled();
    expect(title).toHaveValue("Per-printer font");
  });

  it("stops the draft turn on Esc elsewhere, and puts nothing back", async () => {
    let finish = () => {};
    const stop = vi.spyOn(api, "stopChat").mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    // The box last sent the chat's question, which the draft turn doesn't answer.
    rememberSent("chat:c1", "How does the market work?");
    const fetch = vi.spyOn(api, "projectChat").mockResolvedValue(
      detail({ ...working, draft: { status: "drafting", kind: "idea", phases: [], title: "", text: "", reason: "" } }),
    );
    renderAt("/projects/p1/chat/c1");
    expect(await screen.findByText(IDEA_DRAFTING)).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledWith("c1");

    // The draft ends before the stop call answers, so the box is open again when it does.
    fetch.mockResolvedValue(detail({ draft: { status: "failed", kind: "idea", phases: [], title: "", text: "", reason: "Stopped." } }));
    emit({ type: "projectChat.updated", chat: summary("c1", "How does the market work") });
    await waitFor(() => expect(box()).toBeEnabled());
    await act(async () => finish());
    expect(box()).toHaveValue("");
  });
});

// The phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout: Project chat).
describe("ProjectChat page on a phone", () => {
  beforeEach(() => {
    mockMedia({ [PHONE_QUERY]: true });
  });

  it("folds the chat list into the title: a bar with the project, the chat's title and a + for a new chat", async () => {
    open();
    const picker = await screen.findByRole("button", { name: /flux · Chat/ });
    expect(picker).toHaveTextContent("How does the market work");
    // The wide window's list and title aren't drawn.
    expect(screen.queryByRole("heading", { name: "Chats" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "flux" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/projects/p1/chat");
    expect(screen.getByTestId("where")).not.toHaveTextContent("/c1");
  });

  it("opens the Chats sheet from the title, with the question that waits and New chat", async () => {
    open();
    await userEvent.click(await screen.findByRole("button", { name: /flux · Chat/ }));
    const sheet = screen.getByRole("dialog", { name: "flux · Chats" });
    expect(within(sheet).getByText("Why is the sync slow")).toBeInTheDocument();
    expect(within(sheet).getByText("A question waits")).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("link", { name: /Why is the sync slow/ }));
    expect(screen.getByTestId("where")).toHaveTextContent("/projects/p1/chat/c2");
    expect(screen.queryByRole("dialog", { name: "flux · Chats" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /flux · Chat/ }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "flux · Chats" })).getByRole("button", { name: "New chat" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/projects\/p1\/chat$/);
  });

  it("keeps Make it an idea and Make it phases under the log, and sends from the dock", async () => {
    const sendMessage = vi.spyOn(api, "sendChatMessage").mockResolvedValue(undefined);
    open();
    const idea = await screen.findByRole("button", { name: "Make it an idea" });
    expect(screen.getByRole("button", { name: "Make it phases" })).toBeInTheDocument();
    const box = screen.getByLabelText("Your message");
    // The reply box and Send sit together in one dock, after the buttons.
    const dock = box.closest("form")!.parentElement!;
    expect(dock.contains(idea)).toBe(false);
    expect(within(dock).getByRole("button", { name: "Send" })).toBeInTheDocument();
    await userEvent.type(box, "and prices?");
    await userEvent.click(within(dock).getByRole("button", { name: "Send" }));
    expect(sendMessage).toHaveBeenCalledWith("c1", { text: "and prices?" });
  });

  // Check round 1: a fixed cap on the log pushed the dock below the screen. The log fills what's left between the bar
  // and the dock instead, and scrolls inside it, so the dock always shows.
  it("lets the log fill the height between the bar and the dock, never a fixed cap", async () => {
    open();
    const box = await screen.findByLabelText("Your message");
    const log = screen.getByText("How does the market work?").closest("[data-fill]");
    expect(log).not.toBeNull();
    expect(log!.contains(box)).toBe(false);
  });

  it("opens the idea form as a full-height sheet, and Cancel closes it", async () => {
    const close = vi.spyOn(api, "closeDraft").mockResolvedValue(undefined);
    open({ draft: { status: "ready", kind: "idea", phases: [], title: "Font", text: "Bigger.", reason: "" } });
    const sheet = await screen.findByRole("dialog", { name: "Make it an idea" });
    expect(sheet).toHaveAttribute("data-full");
    expect(within(sheet).getByLabelText("Title")).toHaveValue("Font");
    expect(within(sheet).getByRole("button", { name: "Add & start" })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Cancel" }));
    expect(close).toHaveBeenCalledWith("c1");
  });

  it("opens the phases form as a full-height sheet", async () => {
    open({ draft: { status: "ready", kind: "phases", title: "", text: "", reason: "", phases: [{ title: "One", text: "First." }] } });
    const sheet = await screen.findByRole("dialog", { name: "Make it phases" });
    expect(sheet).toHaveAttribute("data-full");
    expect(within(sheet).getByLabelText("Title of phase 1")).toHaveValue("One");
  });

  // docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md, Pinned buttons (Verify 3).
  it("pins Make it an idea's Add, Add & start and Cancel in a row after the fields' box, and they still work", async () => {
    const add = vi.spyOn(api, "newCard").mockResolvedValue(undefined);
    open({ draft: { status: "ready", kind: "idea", phases: [], title: "Font", text: "Bigger.", reason: "" } });
    const sheet = await screen.findByRole("dialog", { name: "Make it an idea" });
    const row = within(sheet).getByRole("button", { name: "Add" }).parentElement!;
    const box = row.previousElementSibling as HTMLElement;
    const root = row.parentElement!;
    expect(box.parentElement).toBe(root);
    expect(box.className).toMatch(/fields/);
    expect([...root.children]).toEqual([box, row]);
    expect(within(row).getAllByRole("button").map((b) => b.textContent)).toEqual(["Add", "Add & start", "Cancel"]);
    expect(box).toContainElement(within(sheet).getByLabelText("Title"));
    expect(box).toContainElement(within(sheet).getByLabelText("Idea"));
    expect(box).toContainElement(within(sheet).getByLabelText("Waits for"));
    await userEvent.type(within(sheet).getByLabelText("Idea"), "{Enter}");
    expect(add).toHaveBeenCalledWith({ projectId: "p1", title: "Font", text: "Bigger.", chatId: "c1" });
  });

  it("pins Make it an idea's Add & start in the row too", async () => {
    const add = vi.spyOn(api, "newCard").mockResolvedValue({ id: "k1", lane: "refine" } as never);
    open({ draft: { status: "ready", kind: "idea", phases: [], title: "Font", text: "Bigger.", reason: "" } });
    const sheet = await screen.findByRole("dialog", { name: "Make it an idea" });
    await userEvent.click(within(sheet).getByRole("button", { name: "Add & start" }));
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1", title: "Font", start: true, chatId: "c1" }));
  });

  // docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md: a question that waits in the phone's chat.
  describe("a question that waits", () => {
    const question = {
      id: "q1",
      kind: "question",
      questions: [{ question: "Which market?", header: "Market", multiSelect: false, options: [{ label: "Spot", description: "" }] }],
    } as ProjectChatDetail["pending"];
    const reply = () => document.getElementById("chat-reply") as HTMLTextAreaElement;
    const original = Object.getOwnPropertyDescriptor(window, "visualViewport");
    let scrollIntoView: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      Object.defineProperty(window, "visualViewport", { configurable: true, value: new EventTarget() });
      scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView as unknown as Element["scrollIntoView"];
    });

    afterEach(() => {
      vi.useRealTimers();
      if (original) Object.defineProperty(window, "visualViewport", original);
      else delete (window as { visualViewport?: unknown }).visualViewport;
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });

    const revealsOf = (field: Element) => scrollIntoView.mock.contexts.filter((el) => el === field).length;

    it("Chat about this puts the cursor in the dock's reply box, opens no box of its own, and Send talks it over", async () => {
      const sendMessage = vi.spyOn(api, "sendChatMessage").mockResolvedValue(undefined);
      open({ pending: question });
      const talk = await screen.findByRole("button", { name: "Chat about this" });
      expect(reply()).toHaveAttribute("placeholder", "Talk it over: the question stays unanswered");
      await userEvent.type(reply(), "Spot");
      act(() => reply().blur());
      await userEvent.click(talk);
      expect(screen.getAllByLabelText("Your message")).toEqual([reply()]);
      expect(screen.queryByRole("button", { name: "Back to the question" })).toBeNull();
      expect(document.activeElement).toBe(reply());
      expect(reply().selectionStart).toBe("Spot".length);
      await userEvent.keyboard(" or futures?");
      await userEvent.click(within(reply().closest("form")!).getByRole("button", { name: "Send" }));
      expect(sendMessage).toHaveBeenCalledWith("c1", { text: "Spot or futures?" });
    });

    it("scrolls the question's own-words field into view at once, and again once the visible screen settles", async () => {
      open({ pending: question });
      const field = await screen.findByLabelText("Your own words for: Which market?");
      vi.useFakeTimers();
      act(() => field.focus());
      expect(revealsOf(field)).toBe(1);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
      act(() => {
        vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS);
      });
      expect(revealsOf(field)).toBe(2);
    });

    it("on a wide window, scrolls nothing and Chat about this opens its own box", async () => {
      mockMedia({ [PHONE_QUERY]: false });
      open({ pending: question });
      const field = await screen.findByLabelText("Your own words for: Which market?");
      vi.useFakeTimers();
      act(() => field.focus());
      act(() => {
        vi.advanceTimersByTime(VISIBLE_SCREEN_SETTLE_MS * 10);
      });
      expect(revealsOf(field)).toBe(0);
      vi.useRealTimers();
      await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
      expect(screen.getByRole("button", { name: "Back to the question" })).toBeInTheDocument();
      expect(screen.getAllByLabelText("Your message")).toHaveLength(2);
    });
  });
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: a project chat lists your checkout's files.
describe("ProjectChat's @ list", () => {
  const TOP: FileMatches = {
    entries: [
      { path: "docs/", folder: true, hit: null },
      { path: "packages/", folder: true, hit: null },
      { path: "README.md", folder: false, hit: null },
    ],
    more: 0,
    from: "checkout",
    projectName: "flux",
  };
  const box = () => screen.getByRole<HTMLTextAreaElement>("combobox", { name: "Your message" });

  it("lists the checkout's top folder for a lone @, and names it in the key line", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue(TOP);
    open();
    await screen.findByText("It matches orders.");
    await userEvent.type(box(), "@");
    expect(files).toHaveBeenLastCalledWith({ projectId: "p1", from: "checkout" }, "");
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["docs/", "packages/", "README.md"]);
    expect(screen.getByText(/Files in git · flux$/)).toBeInTheDocument();
  });

  it("closes the list on the first Esc and stops the running reply on the second", async () => {
    vi.spyOn(api, "files").mockResolvedValue(TOP);
    const stop = vi.spyOn(api, "stopChat").mockResolvedValue(undefined);
    open({ turnRunning: true, state: "working" });
    await screen.findByText("It matches orders.");
    await userEvent.type(box(), "@");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(stop).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("lists the checkout's files in Chat about this", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue(TOP);
    open({
      pending: {
        id: "q1", kind: "question",
        questions: [{ question: "Which?", header: "Pick", options: [{ label: "A", description: "a" }], multiSelect: false }],
      } as ProjectChatDetail["pending"],
    });
    await userEvent.click(await screen.findByRole("button", { name: "Chat about this" }));
    // The question card's own box, in the log; the reply box has the same label.
    await userEvent.type(within(screen.getByRole("log")).getByRole("combobox", { name: "Your message" }), "@d");
    expect(files).toHaveBeenLastCalledWith({ projectId: "p1", from: "checkout" }, "d");
    // In the chat's history the list opens below the box, so the log's top edge can't cut it off.
    const list = await within(screen.getByRole("log")).findByRole("listbox");
    expect(list.closest("[data-place]")).toHaveAttribute("data-place", "below");
  });

  it("opens the list over the phone's dock, inside the dock", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "files").mockResolvedValue(TOP);
    open();
    await screen.findByText("It matches orders.");
    await userEvent.type(box(), "@");
    const panel = (await screen.findByRole("listbox")).closest("[data-place]")!;
    expect(panel).toHaveAttribute("data-place", "dock");
    expect(panel.closest(`.${dockStyles.dock}`)).not.toBeNull();
  });

  it("lists the project's main in Make it an idea's Idea", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue({ ...TOP, from: "base" });
    open({ draft: { status: "ready", kind: "idea", phases: [], title: "Per-printer font", text: "Make it adjustable.", reason: "" } });
    await userEvent.type(await screen.findByRole("combobox", { name: "Idea" }), " @d");
    expect(files).toHaveBeenLastCalledWith({ projectId: "p1", from: "base" }, "d");
    const list = await screen.findByRole("listbox");
    expect(list.closest("[data-place]")).toHaveAttribute("data-place", "below");
  });

  it("goes into a folder on its pick", async () => {
    const files = vi
      .spyOn(api, "files")
      .mockImplementation(async (_s, q) => (q === "docs/" ? { ...TOP, entries: [{ path: "docs/CONCEPT.md", folder: false, hit: null }] } : TOP));
    open();
    await screen.findByText("It matches orders.");
    await userEvent.type(box(), "@");
    await screen.findAllByRole("option");
    await userEvent.keyboard("{Enter}");
    expect(box()).toHaveValue("@docs/");
    expect(files).toHaveBeenLastCalledWith({ projectId: "p1", from: "checkout" }, "docs/");
    expect(await screen.findByText("CONCEPT.md")).toBeInTheDocument();
  });
});

// docs/specs/2026-12-14-commands-in-all-chats.md: a project chat's / list.
describe("ProjectChat page's / list", () => {
  it("presses Make it an idea for /hive:idea, and takes the word out of the box", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const draft = vi.spyOn(api, "draftIdea").mockResolvedValue(undefined);
    open();
    const reply = await screen.findByLabelText("Your message");
    await userEvent.type(reply, "/hive:idea");
    expect(await screen.findByRole("option", { name: /^\/hive:idea/ })).toHaveTextContent("Make it an idea");
    await userEvent.keyboard("{Enter}");
    expect(draft).toHaveBeenCalledWith("c1");
    expect(reply).toHaveValue("");
  });

  it("lists /hive:list and /hive:read, and the card list asks for the project's cards", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const read = vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [{ id: "ffff6666-1", title: "Earlier card", lane: "done", at: "2026-12-12T15:05:00.000Z" }] });
    open();
    const reply = await screen.findByLabelText("Your message");
    await userEvent.type(reply, "/hive:list");
    expect(await screen.findByRole("option", { name: /^\/hive:list/ })).toHaveTextContent("List the project's cards");
    await userEvent.clear(reply);
    await userEvent.type(reply, "/hive:read ");
    expect(await screen.findByRole("option", { name: /Earlier card/ })).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith({ projectId: expect.any(String) });
  });

  it("presses Make it phases for /hive:phases", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const draft = vi.spyOn(api, "draftIdea").mockResolvedValue(undefined);
    open();
    await userEvent.type(await screen.findByLabelText("Your message"), "/hive:phases");
    await screen.findByRole("option", { name: /^\/hive:phases/ });
    await userEvent.keyboard("{Enter}");
    expect(draft).toHaveBeenCalledWith("c1", "phases");
  });

  it("greys both entries with the button's reason while a turn runs, and Enter does nothing", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const draft = vi.spyOn(api, "draftIdea").mockResolvedValue(undefined);
    const sendMessage = vi.spyOn(api, "sendChatMessage").mockResolvedValue(undefined);
    open({ turnRunning: true, state: "working" });
    const reply = await screen.findByLabelText("Your message");
    await userEvent.type(reply, "/hive:idea");
    const row = await screen.findByRole("option", { name: /^\/hive:idea/ });
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(row).toHaveTextContent("Wait for Claude to finish");
    await userEvent.keyboard("{Enter}");
    expect(draft).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("greys them in a new chat, and fetches the project's commands with its name in the key line", async () => {
    const commands = vi.spyOn(api, "commands").mockResolvedValue({
      commands: [{ name: "context", description: "Show context usage", argumentHint: "", aliases: [], builtin: true }],
    });
    renderAt("/projects/p1/chat");
    await userEvent.type(await screen.findByLabelText("Your message"), "/con");
    expect(await screen.findByRole("option", { name: /^\/context/ })).toBeInTheDocument();
    expect(commands).toHaveBeenCalledWith({ projectId: "p1" });
    expect(screen.getByText(/Commands for flux$/)).toBeInTheDocument();
  });

  it("greys Send with the hint when a command carries an image", async () => {
    stubImages();
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    renderAt("/projects/p1/chat");
    const reply = await screen.findByLabelText("Your message");
    await userEvent.type(reply, "/context ");
    paste(reply, [picture()]);
    expect(await screen.findByText(COMMAND_WITHOUT_IMAGES)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("sends a command as the first message as typed", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const make = vi.spyOn(api, "newProjectChat").mockResolvedValue(summary("c9", "Context"));
    renderAt("/projects/p1/chat");
    const reply = await screen.findByLabelText("Your message");
    await userEvent.type(reply, "/context ");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(make).toHaveBeenCalledWith("p1", { text: "/context" });
  });
});

