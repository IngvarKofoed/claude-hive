// Project chats: a Claude session per chat, with no card behind it, run in the project's own folder
// (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md). Its own small turn loop on the session runner,
// mirroring Hive.startTurn and deliver: nothing here knows about lanes, cards' sessions or For you.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  filesMadeLine, isTalk, SCRATCH_LIST_MAX, type ScratchFilesResponse,
  IDEA_DRAFTING, PHASES_DRAFTING, commandWord, ideaDraftBlock, takeFollowUp, type ChatAuthor, type ChatItem, type IdeaDraft, type PendingItem, type ProjectChatDetail,
  type ProjectChatList, type ProjectChatSummary, type Rulebook,
} from "@hive/shared";
import type { ChatRow, HiveDb } from "../db";
import { titleFromIdea } from "../db/titleFromIdea";
import type { EventHub } from "../events";
import {
  answerAsMessage, answersWithImagesLater, chatAsMessage, chatNote, chatResult, commandHeldLine, commandRefusal,
  talkResult,
  heldMessageLine, HttpError, imagesFollowUp,
  imagesLater, liftWhy, ROLE_TURNS, summarizeAnswers,
  toQuestions, type ReplacedIdea,
} from "../hive";
import type { LimitHold } from "../usage/limitHold";
import type { HiveTools, Role, RunningTurn, SessionRunner, ToolDecision, TurnOutcome } from "../sessions/types";
import { riderRules, rulesBlock } from "../rulebook/format";
import { parseIdeaDraftReport, parsePhasesDraftReport } from "../spec/reports";
import { chatSummary } from "./summary";
import { changedPaths, listScratch, resolveScratch, sameListing, type ScratchListing } from "./scratch";
import { ImageStore } from "../images/store";

export interface ProjectChatsDeps {
  db: HiveDb;
  hub: EventHub;
  runner: SessionRunner;
  /** Loads a role by name: "project-chat" for every turn, "idea-draft" for the instructions of a draft message. */
  role: (name: string) => Role;
  /**
   * The project's rulebook as last read (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md): claude-hive.ts
   * passes the hive's Rulebooks; without it, a chat gets no project rules.
   */
  rulebook?: (projectId: string) => Rulebook | null;
  /**
   * The hive's one limit hold (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, Project chats): a chat
   * turn that hits the plan's limit sets it quietly and is sent again when it lifts. claude-hive.ts passes the hive's.
   */
  limit?: LimitHold;
  /**
   * Pasted images (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md): claude-hive.ts passes the hive's; without it,
   * a store in a temporary folder is made on first use.
   */
  images?: ImageStore;
  /**
   * The hive's idea tools bound to a chat, `Hive.chatTools` (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md):
   * claude-hive.ts passes them lazily, since the hive is made after the chats. A chat turn gets them, a draft turn never;
   * without it, a chat gets no tools.
   */
  tools?: (chatId: string) => HiveTools;
  /**
   * The hive's data folder, where each chat's scratch folder lives as `chats/<chatId>/`
   * (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md). claude-hive.ts passes the hive's; without it, a
   * temporary folder is made on first use.
   */
  dataDir?: string;
  log?: (message: string) => void;
  /** Now, in ms: Date.now unless a test says otherwise. Read by the cleanup's idle check. */
  now?: () => number;
}

/** A project keeps at most this many chats; the cleanup deletes the not-busy one idle longest past it. */
export const MAX_CHATS_PER_PROJECT = 10;
/** A chat with no activity for more than this many days is cleaned up. */
export const CHAT_IDLE_DAYS = 5;
const CLEANUP_EVERY_MS = 60 * 60 * 1000;

type DraftKind = "idea" | "phases";

const CHAT_ROLE = "project-chat";
const DRAFT_ROLE = "idea-draft";
const PHASES_ROLE = "phases-draft";

/**
 * A chat turn's view of its scratch folder: the listing from before the turn, the last listing sent to the page, the
 * turn's last reply, and the relist timer (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md).
 */
interface ScratchWatch {
  dir: string;
  before: ScratchListing;
  sent: ScratchListing;
  lastReplyId: string | null;
  timer: ReturnType<typeof setTimeout> | null;
  lastRelist: number;
  live: boolean;
}

/** A chat's running turn. A draft turn is quiet: nothing it writes goes into the chat, and it has no scratch folder. */
interface ChatTurn {
  turn: RunningTurn;
  draft: DraftKind | null;
}

/** While a turn runs, the folder is listed again at most this often (ms). */
export const SCRATCH_RELIST_MS = 1000;

/** The file tools a permission request may name: allowed when their path is inside the chat's scratch folder. */
const FILE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

/** The scratch folder's lines, sent on every chat turn before the rulebook block. */
export function scratchBlock(dir: string): string {
  return [
    "# Your scratch folder",
    `${dir}: this chat's own folder. Make, change and delete files here, and only here.`,
    "You can now make files here, whatever you said earlier.",
  ].join("\n");
}

/** What a waiting question gets: your answers, or your words to talk it over (Chat about this). */
type QuestionReply = { answers: Record<string, string> } | { chat: string } | { talk: true };

/** A live turn waiting on the chat's question. */
interface Waiter {
  itemId: string;
  resolve(reply: QuestionReply): void;
  /** Ends the wait with a denial: the turn ended, or the chat is being deleted. */
  cancel(): void;
}

const isAnswers = (v: unknown): v is Record<string, string> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((a) => typeof a === "string");

export class ProjectChats {
  // Everything below is keyed by chat id: a chat has one session, so one turn at a time.
  private turns = new Map<string, ChatTurn>();
  private waiters = new Map<string, Waiter>();
  private stopping = new Set<string>(); // chats whose turn you stopped, or Cancel stopped while drafting
  private followUps = new Map<string, string[]>(); // messages that missed a turn already ending
  private deleting = new Set<string>(); // chats being deleted: late callbacks for them stand down
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private deps: ProjectChatsDeps) {
    deps.limit?.onLift((reason, lifted) => this.retryOnLift(liftWhy(reason, lifted)));
    if (deps.dataDir) this.sweepScratch();
  }

  // ---------- the scratch folder (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md) ----------

  private tempDataDir: string | null = null;

  /** The folder every chat's scratch folder lives in: `<dataDir>/chats`. */
  private get scratchRoot(): string {
    if (this.deps.dataDir) return join(this.deps.dataDir, "chats");
    this.tempDataDir ??= mkdtempSync(join(tmpdir(), "hive-chats-"));
    return join(this.tempDataDir, "chats");
  }

  /** The chat's own folder, made at its first turn. */
  scratchDir(chatId: string): string {
    return join(this.scratchRoot, chatId);
  }

  /** How many files the chat's folder holds, as the walk counts them. */
  scratchCount(chatId: string): number {
    return listScratch(this.scratchDir(chatId)).files.length;
  }

  /** GET /api/chats/:id/files: the first SCRATCH_LIST_MAX by path, and how many more the walk found. */
  files(chatId: string): ScratchFilesResponse {
    this.requireChat(chatId);
    const { files, stopped } = listScratch(this.scratchDir(chatId));
    return { files: files.slice(0, SCRATCH_LIST_MAX), more: Math.max(0, files.length - SCRATCH_LIST_MAX), stopped };
  }

  /** A file of the chat's folder to serve or read: 404 for no chat, a dot segment, or a path outside the folder. */
  scratchFile(chatId: string, path: string): { root: string; file: string } {
    this.requireChat(chatId);
    const target = resolveScratch(this.scratchDir(chatId), path);
    if (!target) throw new HttpError(404, "No such file in the chat's folder.");
    return target;
  }

  /** Removes a chat's folder; a failure is logged and left for the startup sweep. */
  private removeScratch(chatId: string): void {
    try {
      rmSync(this.scratchDir(chatId), { recursive: true, force: true });
    } catch (error) {
      this.log(`Deleting chat ${chatId}'s scratch folder failed: ${String(error)}`);
    }
  }

  /** At startup: every folder under `chats/` whose chat is gone is removed, as ImageStore.sweep does for images. */
  private sweepScratch(): void {
    let names: string[];
    try {
      names = readdirSync(this.scratchRoot);
    } catch {
      return;
    }
    const kept = new Set(this.db.listChats().map((c) => c.id));
    for (const name of names) if (!kept.has(name)) this.removeScratch(name);
  }

  /** Whether a tool's path, absolute or relative to the checkout, lands inside the folder once its links are followed. */
  private insideScratch(dir: string, cwd: string, path: string): boolean {
    let root: string;
    try {
      root = realpathSync(dir);
    } catch {
      return false;
    }
    const target = isAbsolute(path) ? resolve(path) : resolve(cwd, path);
    // The file may not exist yet: follow the links of its nearest existing folder, then add the rest back on.
    let existing = target;
    const rest: string[] = [];
    while (!existsSync(existing)) {
      const parent = dirname(existing);
      if (parent === existing) return false;
      rest.unshift(relative(parent, existing));
      existing = parent;
    }
    let real: string;
    try {
      real = join(realpathSync(existing), ...rest);
    } catch {
      return false;
    }
    return real.startsWith(root + sep);
  }

  /** The chat's summary, with its folder's file count. */
  private summary(row: ChatRow) {
    return chatSummary(row, this.scratchCount(row.id));
  }

  /** While the turn runs: the folder is listed at most once a second, and the page told when it changed. */
  private relistSoon(chatId: string, watch: ScratchWatch): void {
    if (watch.timer || !watch.live) return;
    const wait = Math.max(0, watch.lastRelist + SCRATCH_RELIST_MS - Date.now());
    watch.timer = setTimeout(() => {
      watch.timer = null;
      watch.lastRelist = Date.now();
      if (!watch.live || this.deleting.has(chatId)) return;
      const now = listScratch(watch.dir);
      if (sameListing(now, watch.sent)) return;
      watch.sent = now;
      this.deps.hub.emit({ type: "projectChat.files", chatId });
    }, wait);
  }

  /**
   * The turn's end: every file that's new or changed since its start goes on its last reply, or on a hive message when
   * it wrote none. Then the page is told, always.
   */
  private attributeFiles(chatId: string, watch: ScratchWatch): void {
    const changed = changedPaths(watch.before.files, listScratch(watch.dir).files);
    if (changed.length) {
      if (!(watch.lastReplyId && this.db.setChatEventFiles(watch.lastReplyId, changed))) {
        this.addChat(chatId, "hive", filesMadeLine(changed.length), undefined, changed);
      }
    }
    this.deps.hub.emit({ type: "projectChat.files", chatId });
  }

  private get db() {
    return this.deps.db;
  }

  private ownImages: ImageStore | null = null;

  /** Claims the images your words name for the chat, before the words are written: a refusal stores nothing. */
  private claimImages(chatId: string, ...texts: string[]): void {
    for (const text of texts) this.images.claim(text, { kind: "chat", id: chatId });
  }

  /** The image store: `images`, or one in a temporary folder, made on first use. */
  private get images(): ImageStore {
    if (this.deps.images) return this.deps.images;
    this.ownImages ??= new ImageStore({
      db: this.db, dir: join(mkdtempSync(join(tmpdir(), "hive-chat-images-")), "images"), log: (m) => this.log(m),
    });
    return this.ownImages;
  }

  private log(message: string) {
    (this.deps.log ?? console.error)(message);
  }

  // ---------- reads ----------

  list(projectId: string): ProjectChatList {
    const project = this.db.getProject(projectId);
    if (!project) throw new HttpError(404, "No such project.");
    return {
      projectName: project.name,
      chats: this.db.listChats(projectId).filter((c) => !this.deleting.has(c.id)).map((c) => this.summary(c)),
    };
  }

  detail(chatId: string): ProjectChatDetail {
    const row = this.requireChat(chatId);
    const dir = this.scratchDir(chatId);
    return {
      ...this.summary(row),
      projectName: this.db.getProject(row.projectId)?.name ?? "",
      pending: row.pending,
      turnRunning: row.turnRunning,
      draft: row.draft,
      // A "Made an idea" note links to its card while the card exists; a deleted card's line comes back as plain text.
      // A reply's files that are gone from the folder now are named, for the page to strike through.
      chat: this.db.chatItems(chatId).map((item) => {
        const shown = item.kind === "message" && item.cardId && !this.db.getCard(item.cardId) ? withoutCard(item) : item;
        if (shown.kind !== "message" || !shown.files?.length) return shown;
        const gone = shown.files.filter((path) => resolveScratch(dir, path) === null);
        return gone.length ? { ...shown, filesGone: gone } : shown;
      }),
    };
  }

  isDeleting(chatId: string): boolean {
    return this.deleting.has(chatId);
  }

  // ---------- talking ----------

  /** A new chat with its first message: the row, your message, and the first turn. */
  create(projectId: string, text: unknown): ProjectChatSummary {
    const project = this.db.getProject(projectId);
    if (!project) throw new HttpError(404, "No such project.");
    const message = typeof text === "string" ? text.trim() : "";
    if (!message) throw new HttpError(400, "Type a message first.");
    const refusal = commandRefusal(message, "this chat", "");
    if (refusal) throw new HttpError(400, refusal);
    const id = randomUUID();
    this.db.transaction(() => {
      this.db.insertChat({ id, projectId, title: titleFromIdea(message), sessionId: randomUUID() });
      this.claimImages(id, message);
    });
    this.addChat(id, "you", message);
    this.emitUpdated(id);
    // A command goes as typed, so it runs as one: the session reads the project from its folder
    // (docs/specs/2026-12-14-commands-in-all-chats.md, Not wrapped).
    this.begin(id, commandWord(message) !== null ? message : `A chat about the project ${project.name}. The person's message: ${message}`);
    const summary = this.summary(this.db.getChat(id)!);
    // The 11th chat's arrival takes the oldest (docs/specs/2026-12-26-automatic-project-chat-cleanup.md).
    this.cleanUp(projectId);
    return summary;
  }

  /**
   * Your message: it talks a waiting question over (as Chat about this does), or joins the running turn, waits for a
   * turn that is ending, or starts a new one. Refused while the quiet draft turn runs, which must not get a chat message.
   */
  send(chatId: string, text: unknown): void {
    const message = typeof text === "string" ? text.trim() : "";
    if (!message) throw new HttpError(400, "Type a message first.");
    const row = this.requireChat(chatId);
    if (row.draft?.status === "drafting") throw new HttpError(409, row.draft.kind === "phases" ? PHASES_DRAFTING : IDEA_DRAFTING);
    this.refuseCommand(row, message);
    const command = commandWord(message) !== null;
    this.claimImages(chatId, message);
    // A message sent while a question waits closes it unanswered, as on a card (docs/specs/2026-11-29-chat-about-this.md).
    // A command leaves it open and waits behind it (docs/specs/2026-12-14-commands-in-all-chats.md).
    if (!command && row.pending?.kind === "question") {
      this.answerQuestion(row, row.pending.id, { chat: message });
      return;
    }
    this.addChat(chatId, "you", message);
    // A retry waits for the limit to lift: your message goes in with it. A stale mark (no hold) sends as usual.
    const hold = this.deps.limit?.standing() ?? null;
    if (row.retryOnLift && hold && !this.turns.has(chatId)) {
      this.db.updateChat(chatId, { lastMessage: row.lastMessage ? `${row.lastMessage}\n\n${message}` : message });
      this.addChat(chatId, "hive", heldMessageLine(hold));
      this.emitUpdated(chatId);
      return;
    }
    this.deliver(chatId, message);
    this.emitUpdated(chatId);
  }

  /**
   * Your answer to the chat's question, `{ itemId, answers }`, your words to talk it over, `{ itemId, chat }`, or Chat
   * about this's press, `{ itemId, talk: true }`. A turn that's gone (a restart) gets an answer or words as a message,
   * and nothing for a press.
   */
  answer(chatId: string, body: unknown): void {
    const row = this.requireChat(chatId);
    const { itemId, answers, chat } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
    if (!row.pending || row.pending.id !== itemId) throw new HttpError(404, "Nothing is waiting with that id.");
    if (isTalk(body)) return this.talkAbout(row, row.pending.id);
    if (body !== null && typeof body === "object" && "chat" in body) {
      const text = typeof chat === "string" ? chat.trim() : "";
      if (!text) throw new HttpError(400, "Write a message first.");
      // A command through Chat about this leaves the question open, with no note and no result for the turn that
      // asked: it waits behind the question, or starts a turn when that turn is gone.
      this.refuseCommand(row, text);
      if (commandWord(text) !== null) {
        this.addChat(chatId, "you", text);
        this.deliver(chatId, text);
        this.emitUpdated(chatId);
        return;
      }
      this.answerQuestion(row, row.pending.id, { chat: text });
      return;
    }
    if (!isAnswers(answers)) throw new HttpError(400, "Send answers.");
    this.answerQuestion(row, row.pending.id, { answers });
  }

  /**
   * A command's rules, before anything is written (docs/specs/2026-12-14-commands-in-all-chats.md): no `/hive:`, no
   * refused command, no images, and none while a retry waits for the plan's limit, since it can't join the held message.
   */
  private refuseCommand(row: ChatRow, text: string): void {
    const refusal = commandRefusal(text, "this chat", "");
    if (refusal) throw new HttpError(400, refusal);
    const word = commandWord(text);
    const hold = this.deps.limit?.standing() ?? null;
    if (word !== null && row.retryOnLift && hold && !this.turns.has(row.id)) {
      throw new HttpError(409, commandHeldLine(hold, "this chat", word));
    }
  }

  /**
   * Chat about this's press (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md): the question closes
   * unanswered with the chat's note, and the turn that asked is told to say it's listening and end. A chat always has
   * the talk wording, so nothing is stamped talking. With no turn waiting, nothing is delivered: your next message
   * starts one.
   */
  private talkAbout(row: ChatRow, itemId: string): void {
    const chatId = row.id;
    const pending = row.pending as Extract<PendingItem, { kind: "question" }>;
    this.db.updateChat(chatId, { pending: null });
    this.deps.hub.emit({ type: "projectChat.pending", chatId, pending: null });
    this.addChat(chatId, "hive", chatNote(pending.questions));
    const waiter = this.waiters.get(chatId);
    if (waiter && waiter.itemId === itemId) {
      this.waiters.delete(chatId);
      waiter.resolve({ talk: true });
    }
    this.emitUpdated(chatId);
  }

  /** Writes your answer, or the not-answered note and your words, into the chat and hands it to the session. */
  private answerQuestion(row: ChatRow, itemId: string, reply: Exclude<QuestionReply, { talk: true }>): void {
    const chatId = row.id;
    const pending = row.pending as Extract<PendingItem, { kind: "question" }>;
    this.claimImages(chatId, ...("chat" in reply ? [reply.chat] : Object.values(reply.answers)));
    this.db.updateChat(chatId, { pending: null });
    this.deps.hub.emit({ type: "projectChat.pending", chatId, pending: null });
    if ("chat" in reply) {
      this.addChat(chatId, "hive", chatNote(pending.questions));
      this.addChat(chatId, "you", reply.chat);
    } else {
      this.addChat(chatId, "you", summarizeAnswers(reply.answers));
    }
    const waiter = this.waiters.get(chatId);
    if (waiter && waiter.itemId === itemId) {
      this.waiters.delete(chatId);
      waiter.resolve(reply);
      // A tool result is only text: the images follow as a message that joins the running turn.
      const images = imagesFollowUp(pending.questions, reply);
      if (images) this.deliver(chatId, images);
    } else {
      this.deliver(chatId, "chat" in reply
        ? chatAsMessage(pending.questions, reply.chat, "talk")
        : answerAsMessage(pending.questions, reply.answers));
    }
    this.emitUpdated(chatId);
  }

  async stop(chatId: string): Promise<void> {
    this.requireChat(chatId);
    const running = this.turns.get(chatId);
    if (!running) return;
    this.stopping.add(chatId);
    await running.turn.interrupt();
  }

  // ---------- Make it an idea, Make it phases ----------

  /**
   * Starts the quiet draft turn of either kind, refused with the greyed button's reason (docs/specs/…, Make it an
   * idea). Phases: docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Make it phases.
   */
  draft(chatId: string, kind: DraftKind = "idea"): void {
    const row = this.requireChat(chatId);
    const reason = ideaDraftBlock({
      hasReply: this.db.chatItems(chatId).some((item) => item.kind === "message" && item.from === "project-chat"),
      turnRunning: row.turnRunning || this.turns.has(chatId),
      asking: row.pending !== null,
      draftOpen: row.draft !== null,
      startFailed: row.draft?.status === "start-failed",
      draftKind: row.draft?.kind,
    });
    if (reason) throw new HttpError(409, reason);
    // Loaded before the draft is marked, so a broken role file leaves no form stuck on Drafting….
    const draftRole = kind === "phases" ? PHASES_ROLE : DRAFT_ROLE;
    const instructions = this.deps.role(draftRole).instructions;
    const made = this.db.cardsFromChat(chatId).map((card) => `- ${card.ideaTitle}`);
    const rules = riderRules(this.deps.rulebook?.(row.projectId) ?? null, draftRole);
    const message = [
      instructions,
      "",
      ...(rules ? [rules, ""] : []),
      "Ideas already made from this chat:",
      made.length ? made.join("\n") : "- (none)",
      "",
      kind === "phases" ? "List the phases now, and end with your report." : "Draft the idea now, and end with your report.",
    ].join("\n");
    this.setDraft(chatId, { status: "drafting", kind, title: "", text: "", reason: "", phases: [] });
    try {
      this.startTurn(chatId, message, kind);
    } catch (error) {
      this.setDraft(chatId, failed(`The draft couldn't start: ${(error as Error).message}`, kind));
    }
  }

  /** Cancel: closes the form. While drafting, it stops the draft turn, whose end clears the draft. */
  async closeDraft(chatId: string): Promise<void> {
    const row = this.requireChat(chatId);
    const running = this.turns.get(chatId);
    if (row.draft?.status === "drafting" && running?.draft) {
      this.stopping.add(chatId);
      await running.turn.interrupt();
      return;
    }
    this.setDraft(chatId, null);
  }

  /**
   * Hive.createCard made a card from the chat: the chat gets a note, which links to the card. `started`: Add & start
   * moved it to Refine too (docs/specs/2026-11-30-add-start-in-new-idea.md).
   */
  ideaMade(chatId: string, title: string, cardId: string, started = false): void {
    if (!this.db.getChat(chatId) || this.deleting.has(chatId)) return;
    this.noteIdea(chatId, title, cardId, started);
    this.emitUpdated(chatId);
  }

  /** The chat's note that it made an idea, linking to the card. */
  private noteIdea(chatId: string, title: string, cardId: string, started: boolean): void {
    const said = started ? "Made an idea and started it" : "Made an idea";
    this.addChat(chatId, "hive", `${said}: ${sentence(title)}`, cardId);
  }

  /**
   * The chat's tool started or changed one of its ideas: "<said>: <title>.", linking to the card. A change's note goes
   * on below with what it replaced, only the fields that changed, so you can copy the old words back or ask the chat
   * to put them back (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md, Notes in the chat). Dropped
   * for a chat that's gone or being deleted, as ideaMade drops its note.
   */
  ideaNote(chatId: string, said: string, title: string, cardId: string, replaced?: ReplacedIdea): void {
    if (!this.db.getChat(chatId) || this.deleting.has(chatId)) return;
    const was = [replaced?.title, replaced?.text].filter((words): words is string => words !== undefined);
    const lines = [
      `${said}: ${sentence(title)}`,
      ...(was.length ? ["", "Was:", ...was] : []),
      ...(replaced?.waitedFor !== undefined ? ["", `Waited for: ${replaced.waitedFor ?? "nothing"}`] : []),
    ];
    this.addChat(chatId, "hive", lines.join("\n"), cardId);
    this.emitUpdated(chatId);
  }

  /** Make it phases added phase `n` of `of`: the chat gets a note, which links to the card. */
  phaseMade(chatId: string, n: number, of: number, title: string, cardId: string, started: boolean): void {
    if (!this.db.getChat(chatId) || this.deleting.has(chatId)) return;
    const said = started ? `Made phase ${n} of ${of} and started it` : `Made phase ${n} of ${of}`;
    this.addChat(chatId, "hive", `${said}: ${sentence(title)}`, cardId);
    this.emitUpdated(chatId);
  }

  /**
   * The card entered Refine, from anywhere: a form that waits to start it closes. Any other draft, such as a newer
   * one, is left alone.
   */
  ideaStarted(chatId: string, cardId: string): void {
    if (!this.waitsOn(chatId, cardId)) return;
    this.setDraft(chatId, null);
  }

  /**
   * Add & start's start failed: the form that waits on the card says why. Only while it still waits on that card, so
   * a Close in another tab during the start stays closed.
   */
  ideaStartFailed(chatId: string, cardId: string, reason: string): void {
    const draft = this.waitsOn(chatId, cardId);
    if (!draft) return;
    this.setDraft(chatId, { ...draft, reason });
  }

  /** The chat's start-failed draft when it waits on this card, or null. */
  private waitsOn(chatId: string, cardId: string): IdeaDraft | null {
    if (this.deleting.has(chatId)) return null;
    const draft = this.db.getChat(chatId)?.draft;
    return draft?.status === "start-failed" && draft.cardId === cardId ? draft : null;
  }

  // ---------- delete and restart ----------

  /**
   * Deletes the chat: its turn is interrupted without waiting, its waiter dropped, and its rows deleted, with cards
   * made from it unlinked. The late end of the turn finds no row and stands down.
   */
  delete(chatId: string): void {
    this.requireChat(chatId);
    this.deleting.add(chatId);
    const running = this.turns.get(chatId);
    if (running) {
      running.turn.interrupt().catch((error: unknown) => this.log(`Interrupting chat ${chatId} failed: ${String(error)}`));
    }
    this.waiters.get(chatId)?.cancel();
    this.waiters.delete(chatId);
    this.followUps.delete(chatId);
    // The chat's images go with its rows; their files once the rows are gone. A card's copy has its own.
    this.images.unlink(this.db.deleteChat(chatId));
    // The scratch folder goes once the rows have; a running turn's end removes it again, for a late write.
    this.removeScratch(chatId);
    this.deps.hub.emit({ type: "projectChat.deleted", chatId });
    if (!running) this.deleting.delete(chatId);
  }

  // ---------- cleanup (docs/specs/2026-12-26-automatic-project-chat-cleanup.md) ----------

  /** A chat a cleanup never touches: replying, asking, waiting to retry when the limit lifts, or being deleted. */
  private busy(row: ChatRow): boolean {
    return this.turns.has(row.id) || this.deleting.has(row.id) || row.turnRunning || row.pending !== null || row.retryOnLift !== null;
  }

  /**
   * Deletes the chats idle more than CHAT_IDLE_DAYS, then the oldest past MAX_CHATS_PER_PROJECT per project, each
   * through `delete`. Busy chats are skipped, and still count toward the maximum. No note, no notification.
   */
  cleanUp(projectId?: string): void {
    const cutoff = (this.deps.now?.() ?? Date.now()) - CHAT_IDLE_DAYS * 24 * 60 * 60 * 1000;
    const byProject = new Map<string, ChatRow[]>();
    for (const row of this.db.listChats(projectId)) {
      if (!byProject.has(row.projectId)) byProject.set(row.projectId, []);
      byProject.get(row.projectId)!.push(row);
    }
    const drop = (row: ChatRow, rest: ChatRow[]): void => {
      rest.splice(rest.indexOf(row), 1);
      try {
        this.delete(row.id);
      } catch (error) {
        this.log(`Cleaning up chat ${row.id} failed: ${String(error)}`);
        // `delete` marks the chat before it fails; with no turn to end it, nothing else would clear the mark, and the next run would skip it.
        if (!this.turns.has(row.id)) this.deleting.delete(row.id);
      }
    };
    for (const rows of byProject.values()) {
      for (const row of [...rows]) {
        if (!this.busy(row) && Date.parse(row.updatedAt) < cutoff) drop(row, rows);
      }
      // Newest first, so the not-busy chat idle longest is the last one that qualifies.
      while (rows.length > MAX_CHATS_PER_PROJECT) {
        const oldest = [...rows].reverse().find((row) => !this.busy(row));
        if (!oldest) break;
        drop(oldest, rows);
      }
    }
  }

  /** The cleanup at startup, then hourly until `close()`. */
  startCleanup(): void {
    if (this.cleanupTimer) return;
    this.cleanUp();
    this.cleanupTimer = setInterval(() => this.cleanUp(), CLEANUP_EVERY_MS);
    this.cleanupTimer.unref?.();
  }

  close(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    this.cleanupTimer = null;
  }

  /**
   * A chat left running when the hive stopped is cleared and told so; it isn't resumed, the same as a chat lane. A
   * draft left drafting fails. A waiting question stays: its answer goes to the session as a message. An Add & start
   * whose start the restart cut off gets its reason, so the form offers Start and Close on the card already added,
   * and the chat gets the note its move would have written, "Made an idea", linking to the card.
   */
  recoverAfterRestart(): void {
    for (const row of this.db.listChats()) {
      if (row.draft?.status === "start-failed" && !row.draft.reason) {
        this.db.updateChat(row.id, { draft: { ...row.draft, reason: "The hive stopped before it started." } });
        if (row.draft.cardId) this.noteIdea(row.id, row.draft.title, row.draft.cardId, false);
      }
      const drafting = row.draft?.status === "drafting";
      if (!row.turnRunning && !drafting) continue;
      this.db.updateChat(row.id, { turnRunning: false });
      if (drafting) {
        const kind = row.draft!.kind;
        this.db.updateChat(row.id, {
          draft: failed(`The hive stopped while drafting. Press ${kind === "phases" ? "Make it phases" : "Make it an idea"} again.`, kind),
        });
      } else {
        this.addError(row.id, "The last reply was cut off when the hive stopped. Send a message to carry on.");
      }
    }
  }

  // ---------- retry when the limit lifts ----------

  /** At startup, after the hive's own recovery: pending retries with no hold standing run now, as at a lift by timer. */
  retryPendingIfNoHold(): void {
    if (this.deps.limit?.standing()) return;
    this.retryOnLift(liftWhy("timer", null));
  }

  /** The limit lifted: every chat with a pending retry, oldest first, sends its last message again. */
  private retryOnLift(why: string): void {
    const pending = this.db.listChats()
      .filter((c) => c.retryOnLift)
      .sort((a, b) => a.retryOnLift!.localeCompare(b.retryOnLift!));
    for (const chat of pending) {
      try {
        this.db.updateChat(chat.id, { retryOnLift: null });
        if (this.deleting.has(chat.id) || this.turns.has(chat.id) || chat.turnRunning || chat.draft?.status === "drafting") continue;
        this.addChat(chat.id, "hive", `${why} The chat carries on.`);
        this.begin(chat.id, chat.lastMessage ?? "");
        this.emitUpdated(chat.id);
      } catch (error) {
        this.log(`Retrying chat ${chat.id} after the limit failed: ${String(error)}`);
      }
    }
  }

  // ---------- turns ----------

  /**
   * A message for the session: it joins the running turn, or waits for it to end, or starts a new turn. A command
   * always waits for the running turn to end.
   */
  private deliver(chatId: string, message: string): void {
    const running = this.turns.get(chatId);
    if (!running) return this.begin(chatId, message);
    // A command never joins a running turn, and whatever comes after it waits behind it
    // (docs/specs/2026-12-14-commands-in-all-chats.md, A turn of its own).
    const queued = this.followUps.get(chatId) ?? [];
    if (commandWord(message) === null && queued.length === 0 && running.turn.push(message)) return;
    this.followUps.set(chatId, [...queued, message]);
  }

  /** Starts a chat turn; one that can't start becomes an error line instead of a failed request. */
  private begin(chatId: string, message: string): void {
    try {
      this.startTurn(chatId, message, null);
    } catch (error) {
      this.addError(chatId, `Your message couldn't be sent: ${(error as Error).message}`);
      this.emitUpdated(chatId);
    }
  }

  private startTurn(chatId: string, message: string, draft: DraftKind | null): void {
    const row = this.db.getChat(chatId)!;
    const project = this.db.getProject(row.projectId)!;
    this.db.updateChat(chatId, { lastMessage: message });
    // Resolved before the turn is marked running, so a broken role file leaves no running turn behind.
    const role = this.deps.role(CHAT_ROLE);
    // A draft turn rides with its own role file's effort (docs/specs/2026-12-30-set-effort-per-role.md).
    const effort = draft ? this.deps.role(draft === "phases" ? PHASES_ROLE : DRAFT_ROLE).effort : undefined;
    const rules = rulesBlock(this.deps.rulebook?.(row.projectId) ?? null, CHAT_ROLE);
    // The idea tools go on a chat turn only: a draft turn's instructions say to change nothing.
    const hiveTools = draft === null && this.deps.tools ? this.deps.tools(chatId) : undefined;
    // A chat turn gets its scratch folder, named before the rulebook block, and the listing it's compared with at the
    // end (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md). A draft turn changes nothing and gets none.
    let watch: ScratchWatch | null = null;
    if (draft === null) {
      const dir = this.scratchDir(chatId);
      mkdirSync(dir, { recursive: true });
      const before = listScratch(dir);
      watch = { dir, before, sent: before, lastReplyId: null, timer: null, lastRelist: 0, live: true };
    }
    const extra = [watch ? scratchBlock(watch.dir) : "", rules].filter(Boolean).join("\n\n");
    this.db.updateChat(chatId, { turnRunning: true });
    this.emitUpdated(chatId);
    // A draft turn's output, a deleted chat's late output, and anything after the turn's end go nowhere.
    let live = true;
    const loud = () => live && draft === null && !this.deleting.has(chatId);

    let turn: RunningTurn;
    try {
      turn = this.deps.runner.start(
        {
          sessionId: row.sessionId,
          resume: row.existsYet,
          cwd: project.path,
          role,
          message,
          ...(draft ? { outputFormat: ROLE_TURNS[draft === "phases" ? PHASES_ROLE : DRAFT_ROLE]!.report! } : {}),
          ...(extra ? { extraInstructions: extra } : {}),
          ...(hiveTools ? { hiveTools } : {}),
          ...(watch ? { addDirs: [watch.dir] } : {}),
          ...(effort ? { effort } : {}),
        },
        {
          onTextDelta: (text) => {
            if (loud()) this.deps.hub.emit({ type: "projectChat.delta", chatId, text });
          },
          onTextBlock: (text) => {
            if (!loud()) return;
            const id = this.addChat(chatId, "project-chat", text);
            if (watch) watch.lastReplyId = id;
          },
          onActivity: (text) => {
            if (loud()) this.deps.hub.emit({ type: "projectChat.activity", chatId, text });
          },
          onChecklist: () => {},
          // A project chat has no feed page (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, Non-goals). Each
          // message lists the scratch folder again soon, so Files stays current while the turn works.
          onMessage: () => {
            if (watch && loud()) this.relistSoon(chatId, watch);
          },
          onSessionCreated: () => {
            if (live && !this.deleting.has(chatId)) this.db.updateChat(chatId, { existsYet: true });
          },
          canUseTool: (toolName, input, signal) =>
            this.canUseTool(chatId, draft !== null, toolName, input, signal, watch?.dir ?? null, project.path),
        },
      );
    } catch (error) {
      // The turn never started: take its mark back, the way a turn's normal end does. Callers report it.
      if (watch) watch.live = false;
      this.db.updateChat(chatId, { turnRunning: false });
      this.emitUpdated(chatId);
      throw error;
    }
    this.turns.set(chatId, { turn, draft });
    if (row.retryOnLift) this.db.updateChat(chatId, { retryOnLift: null });

    void turn.done
      .catch((error: unknown): TurnOutcome => ({
        kind: "error",
        message: error instanceof Error ? error.message : String(error),
      }))
      .then((outcome) => {
        live = false;
        if (watch) {
          watch.live = false;
          if (watch.timer) clearTimeout(watch.timer);
          watch.timer = null;
        }
        this.onTurnEnded(chatId, turn, draft, outcome, watch);
      })
      // Nothing thrown while handling a turn's end may become an unhandled rejection, which would stop the hive.
      .catch((error: unknown) => this.log(`Handling the end of a turn in chat ${chatId} failed: ${String(error)}`));
  }

  private onTurnEnded(
    chatId: string, turn: RunningTurn, draft: DraftKind | null, outcome: TurnOutcome, watch: ScratchWatch | null = null,
  ): void {
    if (this.turns.get(chatId)?.turn === turn) this.turns.delete(chatId);
    const stopped = this.stopping.delete(chatId);
    // A deleted chat: nothing is written back, and its folder goes again, since a late tool call may have written more.
    if (this.deleting.has(chatId) || !this.db.getChat(chatId)) {
      this.deleting.delete(chatId);
      this.followUps.delete(chatId);
      this.removeScratch(chatId);
      return;
    }
    this.db.updateChat(chatId, { turnRunning: false });
    // The plan's limit: the one hive hold is set quietly, and a chat turn is sent again when it lifts.
    if (outcome.kind === "error" && !stopped && outcome.apiError?.kind === "limit" && this.deps.limit) {
      this.deps.limit.hit({
        type: outcome.apiError.limit?.type ?? "unknown", resetsAt: outcome.apiError.limit?.resetsAt ?? null, cardId: null, quiet: true,
      });
      if (draft === null) this.db.updateChat(chatId, { retryOnLift: new Date().toISOString() });
    }
    // A question still waiting on this turn goes with it (it failed, or was stopped before it could ask).
    const waiter = this.waiters.get(chatId);
    if (waiter) {
      this.waiters.delete(chatId);
      waiter.cancel();
      this.db.updateChat(chatId, { pending: null });
      this.deps.hub.emit({ type: "projectChat.pending", chatId, pending: null });
    }

    // The files the turn made or changed, stopped and failed turns included, go on its last reply.
    if (watch) this.attributeFiles(chatId, watch);
    if (draft) this.onDraftEnded(chatId, draft, outcome, stopped);
    else if (outcome.kind === "error" && !stopped) this.addError(chatId, outcome.message);

    this.deps.hub.emit({ type: "projectChat.activity", chatId, text: null });
    this.emitUpdated(chatId);

    // A group at a time: the words up to a command joined, then the command alone.
    const queue = this.followUps.get(chatId);
    const next = queue ? takeFollowUp(queue) : null;
    if (next) {
      if (next.rest.length) this.followUps.set(chatId, next.rest);
      else this.followUps.delete(chatId);
      this.begin(chatId, next.message);
    }
  }

  /** ready with the drafted title and text, or phases; failed with the reason; nothing when it was stopped. */
  private onDraftEnded(chatId: string, kind: DraftKind, outcome: TurnOutcome, stopped: boolean): void {
    if (stopped || (outcome.kind === "ok" && outcome.interrupted)) {
      this.db.updateChat(chatId, { draft: null });
      return;
    }
    if (outcome.kind === "error") {
      this.db.updateChat(chatId, { draft: failed(`The draft failed: ${outcome.message}`, kind) });
      return;
    }
    if (kind === "phases") {
      const result = parsePhasesDraftReport(outcome.report);
      this.db.updateChat(chatId, {
        draft: "reason" in result
          ? failed(result.reason, kind)
          : { status: "ready", kind, title: "", text: "", reason: "", phases: result.phases },
      });
      return;
    }
    const result = parseIdeaDraftReport(outcome.report);
    this.db.updateChat(chatId, {
      draft: "reason" in result ? failed(result.reason) : { status: "ready", kind: "idea", title: result.title, text: result.text, reason: "", phases: [] },
    });
  }

  private async canUseTool(
    chatId: string, draft: boolean, toolName: string, input: Record<string, unknown>, signal: AbortSignal,
    scratch: string | null = null, cwd = "",
  ): Promise<ToolDecision> {
    if (this.deleting.has(chatId) || !this.db.getChat(chatId)) {
      return { behavior: "deny", message: "The chat is being deleted.", interrupt: true };
    }
    // Anything else that reaches here is a permission request auto mode passed on. A chat turn may write its scratch
    // folder with the file tools, and nothing else (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md).
    if (toolName !== "AskUserQuestion") {
      if (!scratch) return { behavior: "deny", message: "A project chat doesn't change anything." };
      const path = input.file_path ?? input.notebook_path;
      if (FILE_TOOLS.has(toolName) && typeof path === "string" && this.insideScratch(scratch, cwd, path)) {
        return { behavior: "allow", updatedInput: input };
      }
      return {
        behavior: "deny", message: `A project chat writes only in its scratch folder, ${scratch}. Run that there, or ask the person.`,
      };
    }
    if (draft) return { behavior: "deny", message: "Draft from what you have; leave open points in the text." };

    const item: PendingItem = { id: randomUUID(), kind: "question", questions: toQuestions(input.questions) };
    this.db.updateChat(chatId, { pending: item });
    this.deps.hub.emit({ type: "projectChat.pending", chatId, pending: item });
    this.emitUpdated(chatId);

    let reply: QuestionReply;
    try {
      reply = await new Promise<QuestionReply>((resolve, reject) => {
        this.waiters.set(chatId, { itemId: item.id, resolve, cancel: () => reject(new Error("cancelled")) });
        if (signal.aborted) reject(new Error("aborted"));
        else signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    } catch {
      if (this.waiters.get(chatId)?.itemId === item.id) this.waiters.delete(chatId);
      return { behavior: "deny", message: "The question was withdrawn.", interrupt: true };
    }
    // Chat about this: no interrupt, so the turn carries on and replies to your words. Images in them follow in a
    // message of their own (answerQuestion), and the result says so.
    if ("talk" in reply) return { behavior: "deny", message: talkResult() };
    if ("chat" in reply) return { behavior: "deny", message: chatResult(imagesLater(reply.chat), "talk") };
    return { behavior: "allow", updatedInput: { ...input, answers: answersWithImagesLater(reply.answers) } };
  }

  // ---------- helpers ----------

  /**
   * A message row, and its id. `cardId` is set only on a "Made an idea" note, and stays in the row for good. `files`
   * only on the hive's "Made or changed N files." message.
   */
  private addChat(chatId: string, from: ChatAuthor, text: string, cardId?: string, files?: string[]): string {
    const extra = { ...(cardId ? { cardId } : {}), ...(files?.length ? { files } : {}) };
    const item: ChatItem = { kind: "message", id: randomUUID(), at: new Date().toISOString(), from, text, ...extra };
    this.db.addChatEvent(chatId, "chat", { from, text, ...extra }, item.id, item.at);
    this.deps.hub.emit({ type: "projectChat.message", chatId, item });
    return item.id;
  }

  /** An error line. A chat has no lane actions: you carry on by sending a message. */
  private addError(chatId: string, message: string): void {
    const item: ChatItem = { kind: "error", id: randomUUID(), at: new Date().toISOString(), message, actions: [] };
    this.db.addChatEvent(chatId, "error", { message }, item.id, item.at);
    this.deps.hub.emit({ type: "projectChat.message", chatId, item });
  }

  private setDraft(chatId: string, draft: IdeaDraft | null): void {
    this.db.updateChat(chatId, { draft });
    this.emitUpdated(chatId);
  }

  private emitUpdated(chatId: string): void {
    const row = this.db.getChat(chatId);
    if (row) this.deps.hub.emit({ type: "projectChat.updated", chat: this.summary(row) });
  }

  private requireChat(chatId: string): ChatRow {
    const row = this.deleting.has(chatId) ? undefined : this.db.getChat(chatId);
    if (!row) throw new HttpError(404, "No such chat.");
    return row;
  }
}

/** A title as a note's end: a full stop added unless it already ends a sentence. */
const sentence = (title: string) => (/[.!?]$/.test(title) ? title : `${title}.`);

const failed = (reason: string, kind: DraftKind = "idea"): IdeaDraft => ({ status: "failed", kind, title: "", text: "", reason, phases: [] });

/** A note without its card link, for a card that no longer exists. */
function withoutCard(item: Extract<ChatItem, { kind: "message" }>): ChatItem {
  const { cardId: _gone, ...rest } = item;
  return rest;
}
