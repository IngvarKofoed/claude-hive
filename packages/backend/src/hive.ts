// The hive's orchestration: projects, cards and their moves, and every session's turns, from Ideas through Refine,
// Spec, Plan, Build, Check and Try it, with each card's worktree setup (docs/specs/2026-11-26-board-refine-chat.md,
// docs/specs/2026-11-26-spec-lane-review-gate.md, docs/specs/2026-11-26-build-lane-developer.md,
// docs/specs/2026-11-27-check-lane-reviewer.md, docs/specs/2026-11-27-worktree-setup-and-try-it.md,
// docs/specs/2026-11-28-try-it-send-back.md).
// Plain code decides; Claude sessions only do the work (packages/backend/CLAUDE.md, Rules).
import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type {
  SessionFeed, SessionSummary, RideRole, TranscriptState, CardTokens, CardVisits,
  AcceptBody, AmendmentInfo, AnswerBody, BoardResponse, Brief, Bug, CardDetail, CardHistory, CardSummary, CardWaiting, ChatAuthor, ChatItem, CheckRound, ErrorAction,
  ReportedIssue, TesterRound,
  ExplainedIssue, FeedbackBody, FileChange, FileMatches, FileSource, ClaudeCommand, CommandList, CommandSource, ReadableCards, ForYouChat, ForYouItem, ForYouResponse, GoodBody, IdeaDraft, IssueAnswer, IssueJudgment, IssueStatus, Landed, LandBody, Lane,
  LaneActionInput, LaneErrorAction, MockupInfo, MockupRef, PendingItem, Plan, ProjectColor, ProjectIcon, ProjectIdeas, ProjectRemoval, ProjectsResponse,
  ProjectSummary, Question, ReviewBody, RoleInfo, RolesResponse, SeedRun, SendBackPoint, SetupReport, ShipPlan, SpecInfo, SpecIssue, TryItRound,
  NewPhasesBody, PhasesResponse, TurnStatus, UpdateIdeaBody, UpdateProjectBody, WaitLink, WaitOptions,
  BinEntry, DeleteCardResult, DeleteResult, RestoreResult, StatsView,
} from "@hive/shared";
import {
  BIN_HOUR_MS, CARD_PORTS, LANE_ACTION_LABEL, FILE_MATCH_LIMIT, LANES, fillSlots, START_OR_CLOSE, canChatAbout, isTalk, howToVerify, lanesBefore, limitWords,
  nothingToTry, ordinal,
  resetWords, startWaitReason, planWaitMessage, planWaitWords, stillWaits, waitingChain, whatYouGet,
  imageMarker, fileMarker, imagesAsWords, splitImages, joinImages, IMAGES_PER_BOX, hasImages, COMMAND_WITHOUT_IMAGES, commandWord, readWord, refusedCommand, takeFollowUp,
} from "@hive/shared";
import {
  CHECK_ROUNDS, afterBlocking, canMove, fateOf, laneAfter, laneAfterBuild, laneAfterCheck, laneAfterJudging, laneAfterAnswers,
  laneAfterEmptyPlan, laneAfterLanding, laneAfterPlan, laneAfterSendBack, pastCheck, roundBugs, seederPlan, testerPlan, type IssueFate,
} from "./board/moves";
import {
  entryApp, entryWhatYouGet, forYouActions, openStart, questionLine, waitsForYou, whatItWants,
} from "./board/forYou";
import { LOOP, parkWaitTarget, waitPickRefusal } from "./board/waits";
import { chatSummary } from "./chats/summary";
import {
  HiveDb, projectSummary, SETUP_RETRY_LANES, SETUP_ROLE, type AmendmentRow, type CardRow, type CardWait, type KeeperJudging, type MockupState, type PendingRow, type ProjectRow,
  type SessionRow, type TurnOrigin, type TurnRow, testerOf,
} from "./db";
import { isProjectColor, nextProjectColor } from "./db/projectColor";
import type { EventHub } from "./events";
import { classifyFolder, type FolderClass } from "./projects/folders";
import { prepareFiles, ProjectFiles, searchFiles } from "./projects/files";
import { lucideCatalog, type IconCatalog } from "./projects/icons";
import { applyChecklistChange } from "./sessions/checklist";
import { describeHiveTool, type HiveToolName } from "./sessions/hiveTools";
import { buildFeed, newestModel } from "./sessions/feed";
import { SessionPulse } from "./sessions/pulse";
import { tokensView } from "./sessions/tokensView";
import { statsView } from "./stats/statsView";
import { HISTORY_EVENTS, specReadsNeeded, visitHistory, type ParkEvent } from "./history/visits";
import { PLANNED_ROLES, type RoleEntry } from "./sessions/roles";
import type {
  ApiError, ChecklistChange, EditIdeaInput, Effort, HiveTools, MakeCardIdeaInput, MakeCardPhasesInput, MakeIdeaInput, MakePhasesInput, Role, RunningTurn, SessionRunner,
  SpecSummary, StdioServer, ToolDecision, TranscriptReader, TrustProbe, TurnOutcome, TurnUsage,
} from "./sessions/types";
import { readSpec, reviewState, SpecWatch, specPathFor } from "./spec";
import { reviewNote } from "./spec/reviewNote";
import {
  AMENDMENT_SCHEMA, CHECK_SCHEMA, COMMIT_SCHEMA, DEVELOPER_SCHEMA, findingsMessage, IDEA_DRAFT_SCHEMA, KEEPER_SCHEMA, PHASES_DRAFT_SCHEMA,
  parseSeederReport, SEEDER_SCHEMA, withoutSignoffLine,
  parseAmendmentReport, parseCheckReport, parseCommitReport, parseDeveloperReport, parseKeeperReport, parsePlanReport,
  parseReviewReport, parseSendBackReport, parseSetupReport, PLAN_SCHEMA, REVIEW_SCHEMA, SEND_BACK_SCHEMA, SETUP_SCHEMA,
  joinBullets, parseTesterReport, TESTER_SCHEMA, unverified, type SendBackReading,
} from "./spec/reports";
import type { CopyOutcome, LocalFileList, MainBase, MergeResult, PushResult, RepoAt, SquashResult } from "./git";
import { fakeApps, openableUrl, portFromUrl, runToEnd, type AppEntry, type AppRunner } from "./preview/apps";
import { cutShort, failureExcerpt } from "./preview/failureExcerpt";
import { cardPorts, fakePorts, type PortService } from "./preview/ports";
import { putBack, setAside } from "./preview/localData";
import { APP_HOLD_MS, type LandedNotice, type LimitNotice } from "./notifications";
import { LimitHold, realSchedule, type Hold, type LiftReason, type Schedule } from "./usage/limitHold";
import { ownRules, riderRules, rulesBlock } from "./rulebook/format";
import type { Rulebooks } from "./rulebook";
import { ImageStore } from "./images/store";
import { svgToPng } from "./images/svgToPng";

/** The git service's API (packages/backend/src/git). */
export interface GitService {
  repoAt(dir: string): Promise<RepoAt | null>;
  initEmptyRepo(dir: string): Promise<void>;
  hasBranch(root: string, branch: string): Promise<boolean>;
  ensureWorktreesExcluded(root: string): Promise<void>;
  createCardWorktree(root: string, slug: string, base?: string): Promise<{ worktreePath: string; branch: string }>;
  commitFile(worktree: string, path: string, message: string): Promise<boolean>;
  /** Takes a path's staged changes out of the index; the files stay as they are. */
  unstage(worktree: string, path: string): Promise<void>;
  /** Undoes Keep's commit of a mockup folder, leaving its files on disk; "none" when git tracks nothing there. */
  takeBackMockup(worktree: string, folder: string, title: string): Promise<"none" | "reset" | "removed">;
  /** Deletes a draft spec, committing its removal when the branch holds it; a missing file isn't an error. */
  dropSpecFile(worktree: string, path: string, title: string): Promise<void>;
  mergeMain(worktree: string, base?: string): Promise<MergeResult>;
  mergeInProgress(worktree: string): Promise<boolean>;
  abortMerge(worktree: string): Promise<void>;
  commitAll(worktree: string, message: string): Promise<boolean>;
  changedFiles(worktree: string): Promise<FileChange[]>;
  listLocalFiles(root: string): Promise<LocalFileList>;
  /** Makes the worktree's `.hive-data/`, git-ignored by its own `.gitignore`; keeps what's there. Its absolute path. */
  ensureDataFolder(worktree: string): Promise<string>;
  /** A fingerprint of every tracked CLAUDE.md in the worktree; null when git can't list them. */
  instructionsHash(worktree: string): Promise<string | null>;
  copyLocalFiles(root: string, worktree: string, paths: string[]): Promise<CopyOutcome[]>;
  mainBase(root: string): Promise<MainBase>;
  /** The base as last fetched, never fetching: for the removal preview's count. */
  knownBase(root: string): Promise<"origin/main" | "main">;
  /** The files git doesn't ignore in a folder; a folder's path ends in "/". Never throws. */
  listFiles(dir: string): Promise<{ path: string; folder: boolean }[]>;
  /** The files committed at a ref of the repo at `root`. Never throws. */
  listTreeFiles(root: string, ref: string): Promise<{ path: string; folder: boolean }[]>;
  hasOrigin(root: string): Promise<boolean>;
  squashTree(root: string, baseRef: string, branch: string): Promise<SquashResult>;
  commitTree(root: string, tree: string, parent: string, message: string): Promise<string>;
  diffStat(root: string, base: string, tree: string): Promise<string>;
  recentMessages(root: string, baseRef: string, count?: number): Promise<string[]>;
  pushMain(root: string, commit: string): Promise<PushResult>;
  unpushedCount(root: string): Promise<number>;
  mainCheckout(root: string): Promise<{ path: string; dirty: boolean } | null>;
  isOn(root: string, commit: string, ref: string): Promise<boolean>;
  moveLocalMain(root: string, commit: string): Promise<string>;
  worktreeStatus(worktree: string): Promise<string[]>;
  discardChanges(worktree: string): Promise<void>;
  switchWorktree(worktree: string, target: { commit: string } | { branch: string }): Promise<void>;
  fileAt(root: string, commit: string, path: string): Promise<string>;
  fileBefore(root: string, branch: string, path: string, before: string): Promise<{ commit: string; at: string; text: string } | null>;
  headCommit(worktree: string): Promise<string>;
  diffFile(worktree: string, commit: string, path: string): Promise<string>;
  changedSince(worktree: string, commit: string, except: string): Promise<string[]>;
  removeCardWorktree(root: string, worktree: string, branch: string): Promise<void>;
  removeWorktree(root: string, worktree: string): Promise<void>;
  pruneWorktrees(root: string): Promise<void>;
  deleteBranch(root: string, branch: string): Promise<void>;
  cardSlug(title: string, id: string): string;
}

/** A card id the page chose (`NewCardBody.id`): a UUID, as the hive's own are. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Who adds an idea: a form's button (Add, Add & start, Make it phases), or a project chat's tool, which leaves the
 * chat's form alone (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md, Where the work happens).
 */
export type AddOrigin = "form" | "tool";

/** An idea's edit, checked and ready to write: the card as it was, the new title and text, and the link before and after. */
interface IdeaEdit {
  card: CardRow;
  title: string;
  text: string;
  before: string | null;
  after: string | null;
}

/**
 * The most characters a project chat's read_card sends (docs/specs/2026-12-14-project-chat-reads-a-card.md, A read too
 * long to send whole). Past it, the spec's text is swapped for a summary. About 15,000 tokens, under Claude Code's cap.
 */
export const READ_LIMIT = 60_000;

/** A lane's name as the board shows it. */
const laneName = (lane: Lane): string => LANES.find((l) => l.id === lane)?.name ?? lane;

/**
 * The paragraph a session's next turn opens with once the card came back to its lane
 * (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md, The earlier session is resumed, and told once).
 */
export function backNote(from: Lane, to: Lane, keepUndone: boolean): string {
  const opening = `Before this message, the hive sent the card back here from ${laneName(from)}, as the person asked.`;
  if (from === "mockup") {
    return `${opening} The designer's mockup stays in its folder, for when the card goes on to Mockup again. The brief ` +
      "and this chat are as you left them.";
  }
  const kept = keepUndone ? " The mockup's Keep is undone: its pages are in its folder, uncommitted." : "";
  return to === "mockup"
    ? `${opening} The spec writer's draft is dropped.${kept} Your mockup is as you left it.`
    : `${opening} The spec writer's draft is dropped.${kept} The brief and this chat are as you left them.`;
}

/** What a chat's edit_idea replaced: only the fields that changed. `waitedFor` is the old card's title, or null. */
export interface ReplacedIdea {
  title?: string;
  text?: string;
  waitedFor?: string | null;
}

/** An error whose message is meant for the page, with the HTTP status to send it with. */
export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const RELATIVE_PATH = "Give a full path, starting with / or ~.";

/** `addable` is false for a bare repo or a common git dir named in place of a checkout: adding it would be refused. */
const insideRepo = (path: string, repo: string, addable = true) =>
  addable
    ? `${path} is inside the git repo ${repo}. Add ${repo} itself, or pick a folder outside it.`
    : `${path} is inside the git repo ${repo}. Pick a folder outside it.`;

/** What the page is told for a folder that can't be a project (docs/specs/2026-11-28-folder-autocomplete-and-git-init-when-ad.md). */
function refusal(where: Extract<FolderClass, { kind: "file" | "worktree" | "inside-repo" | "git-data" | "has-files" }>): string {
  switch (where.kind) {
    case "file":
      return `${where.path} is a file, not a folder.`;
    case "worktree":
      return where.addable
        ? `${where.path} is a worktree of the git repo ${where.repo}. Add ${where.repo} itself.`
        : `${where.path} is a worktree of the git repo ${where.repo}.`;
    case "inside-repo":
      return insideRepo(where.path, where.repo);
    case "git-data":
      return `${where.path} is inside git's own data, not a work tree.`;
    case "has-files":
      return `${where.path} isn't a git repo and has files in it. The hive runs git init only in an empty folder: commit it as a repo yourself, or pick an empty folder.`;
  }
}

/** Runs a step that only touches the disk and git, and sends its failure to the page as a 400 with the OS's or git's reason. */
async function failingAs400<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, (error as Error).message);
  }
}

export interface HiveDeps {
  db: HiveDb;
  hub: EventHub;
  git: GitService;
  runner: SessionRunner;
  probe: TrustProbe;
  /**
   * Summarizes a spec too long for a project chat's read_card. claude-hive.ts passes the real one; without it, a read over
   * READ_LIMIT gives the spec's path and why there is no summary.
   */
  summary?: SpecSummary;
  /** Loads a role by name, e.g. "product-owner". */
  role: (name: string) => Role;
  /** Every file in roles/, read now, for the Role prompts page. claude-hive.ts passes the real one; without it, there are none. */
  listRoles?: () => RoleEntry[];
  /** The folder with the spec format's `format.md` and `review.md` (~/.claude/skills/spec-format). */
  specFormatDir: string;
  /** Today's date as YYYY-MM-DD, for spec file names. */
  today?: () => string;
  /** Each card's ports. claude-hive.ts passes the real one; without it, blocks are handed out without checking the machine. */
  ports?: PortService;
  /** How long a setup turn may run before it's stopped. Ten minutes unless a test says otherwise. */
  setupLimitMs?: number;
  /** Runs the card's app in Try it. claude-hive.ts passes the real one; without it, every app runs at once on paper. */
  apps?: AppRunner;
  /**
   * The project chats (chats/index.ts): told when a card is made from one so the chat gets its note, told how its
   * Add & start went so the chat's form follows, and asked to delete a removed project's chats, which stops their turns
   * and tells the page.
   */
  chats?: {
    ideaMade(chatId: string, title: string, cardId: string, started?: boolean): void;
    /** The card entered Refine: a chat form waiting to start it closes (docs/specs/2026-11-30-add-start-in-new-idea.md). */
    ideaStarted(chatId: string, cardId: string): void;
    /** Add & start's start failed: the chat form waiting on the card says why. */
    ideaStartFailed(chatId: string, cardId: string, reason: string): void;
    /** Make it phases added phase `n` of `of`: the chat gets a note, which links to the card. */
    phaseMade(chatId: string, n: number, of: number, title: string, cardId: string, started: boolean): void;
    /**
     * A chat's tool started or changed one of its ideas: the chat gets "<said>: <title>.", which links to the card, and
     * for a change the lines of what it replaced (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md,
     * Notes in the chat).
     */
    ideaNote(chatId: string, said: string, title: string, cardId: string, replaced?: ReplacedIdea): void;
    /** The chat is being deleted: its tools stand down, and the card's copy no longer catches up. */
    isDeleting(chatId: string): boolean;
    delete(chatId: string): void;
    /**
     * The files in the chat's scratch folder, for its summary and Remove project's question; a scratch file's real
     * place, for the chat's make_idea and make_phases images (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md).
     * Without them, a chat counts no files and its tools take no images.
     */
    scratchCount?(chatId: string): number;
    scratchFile?(chatId: string, path: string): { root: string; file: string };
  };
  log?: (message: string) => void;
  /** The folder `~` means when adding a project. The user's home unless a test says otherwise. */
  home?: string;
  /** Reads the card's Claude Code transcripts for its Sessions page. claude-hive.ts passes the real one; without it, none is found. */
  transcripts?: TranscriptReader;
  /** The shortest gap between two `session.updated` events for one session while it works. A second unless a test says otherwise. */
  sessionUpdateMs?: number;
  /**
   * How long `session.updated` waits after a message, so Claude Code has written it to the transcript file before the
   * page reads it. Half a second unless a test says otherwise.
   */
  sessionSettleMs?: number;
  /**
   * The limit hold (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md): claude-hive.ts passes the one the usage
   * service shares; without it, the hive keeps its own on the same database.
   */
  limit?: LimitHold;
  /** Runs `fn` after `ms`, for an API failure's retries; returns its cancel. setTimeout unless a test says otherwise. */
  timer?: Schedule;
  /**
   * Each project's rulebook, as last read from its base (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md):
   * claude-hive.ts passes the real one; without it, no project has a rulebook and every session gets what it got before.
   */
  rulebooks?: Pick<Rulebooks, "get" | "refresh" | "forget">;
  /**
   * The hive's data folder, beside hive.db: the tester's set-aside copies of a card's local data live in its
   * `set-aside/<card>/` (docs/specs/2026-12-02-tester-in-check-for-web-apps.md). claude-hive.ts passes it; without it, a
   * temporary folder is made on first use, so tests never touch ~/.claude-hive.
   */
  dataDir?: string;
  /** The hive's own address, for the mockup links in the tester's message. claude-hive.ts passes it. */
  hiveUrl?: string;
  /**
   * Pasted images (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md): claude-hive.ts passes the one the runner and
   * the chats share; without it, a store in the hive's data folder is made on first use.
   */
  images?: ImageStore;
  /**
   * Claude Code's command list for a folder, read without a turn (docs/specs/2026-12-14-commands-in-all-chats.md):
   * claude-hive.ts passes `SdkCommandLists`; without it, every folder has none.
   */
  commands?: { list(dir: string): Promise<ClaudeCommand[]> };
  /**
   * How long Park waits for the turns it stopped to end before it commits the checkpoint anyway. Thirty seconds unless a
   * test says otherwise (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, Open questions).
   */
  parkWaitMs?: number;
  /**
   * How long a deleted card stays in the bin before the hive deletes it for good: an hour (`BIN_HOUR_MS`) unless a test
   * says otherwise (docs/specs/2026-12-14-bin-for-deleted-cards.md, The hour).
   */
  binHourMs?: number;
  /**
   * Lucide's icons, for the picker's catalog and the icon a PATCH stores (docs/specs/2026-12-15-icons-for-projects.md):
   * `lucide-static`'s, read on first use, unless a test passes its own.
   */
  icons?: IconCatalog;
}

/** The role whose session a lane talks to. */
const LANE_ROLE: Partial<Record<Lane, string>> = {
  refine: "product-owner",
  mockup: "designer",
  spec: "spec-writer",
  plan: "planner",
  build: "developer",
  check: "reviewer",
};
/** The blind spec reviewer of the review gate; Check's reviewer is LANE_ROLE.check. */
const SPEC_REVIEWER = "spec-reviewer";
/** The worktree's setup session: in the background, its sessions are filed under Refine, where the worktree is made. */
const SETUP = SETUP_ROLE;
/** The one-off session that writes a landing's commit message, in Ship. */
const COMMITTER = "committer";
/**
 * Check's tester: a new session each round, after the reviewer, that checks the spec's How-to-verify bullets in a
 * headless browser on the card's app (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
 */
const TESTER = "tester";
/**
 * The spec keeper: not a session of its own, but turns in the spec writer's session after sign-off. Its role file only
 * holds the instructions sent at the top of each keeper message (docs/specs/2026-11-28-spec-keeper.md, Key decisions).
 */
const SPEC_KEEPER = "spec-keeper";
/**
 * Two more sets of instructions that ride in the spec writer's session, as the keeper's do
 * (docs/specs/2026-11-28-try-it-send-back.md): the feedback reader reads your Send back and says where each point goes;
 * the spec amender makes an amendment and says whether it needs the blind review.
 */
const FEEDBACK_READER = "feedback-reader";
const SPEC_AMENDER = "spec-amender";
/**
 * Try it's seeder: a session filed under Try it, labelled "Test data", that puts the app's data in the state the
 * How-to-verify bullets start from, the first time a card enters Try it and again on request
 * (docs/specs/2026-12-03-test-data-for-try-it.md). It's hands-off, but never waits for Claude's API.
 */
const SEEDER = "seeder";
const CHAT_LANES: Lane[] = ["refine", "mockup", "spec"];

/**
 * What Back to Spec from a plan's wait asks of the spec writer, with or without an amendment open
 * (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, Back to Spec and Retry).
 */
const WAIT_ASK =
  "The person sent the card back to Spec instead of parking it. Change the spec so this card no longer needs that code, " +
  "and say briefly what you changed. Don't only restate that it has to wait.";

/** The options of a spec keeper question in Try it, and on a blocked build; the keeper's choice goes first. */
const KEEP_AS_BUILT = "Keep it as built";
const CHANGE_THE_CODE = "Change the code";
const CHANGE_THE_SPEC = "Change the spec";
const KEEP_THE_SPEC = "Keep the spec";

/** What a role's sessions get beyond its file. */
export interface RoleTurn {
  /** Files from the spec format's folder, appended after the role's instructions. */
  specFormat?: string[];
  /** The fixed-format report each turn must end with (`outputFormat`). */
  report?: Record<string, unknown>;
  /** The hive's own tools its sessions are offered. */
  tools?: HiveToolName[];
  /**
   * Claude Code's own task-list tools (`TaskCreate`, `TaskUpdate`, …), which an SDK session doesn't get unless they're
   * switched on (docs/specs/2026-11-28-build-lane-checklist.md).
   */
  taskTools?: boolean;
  /**
   * A headless browser of its own, the `browser` MCP server (Playwright), and none of your MCP servers
   * (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, The browser).
   */
  browser?: boolean;
}

/**
 * Whether a card's turn is offered make_idea and make_phases: a talk lane's own session, in that lane, and neither the
 * spec keeper's turn nor an amendment's (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md).
 */
export const ideasOffered = (card: CardRow, session: Pick<SessionRow, "lane">): boolean =>
  (card.lane === "refine" || card.lane === "mockup" || card.lane === "spec") && session.lane === card.lane &&
  !card.judging && !card.amendment;

/** The last line the hive puts on an idea a card's session made, so the new idea's product owner reads that card. */
export const originLine = (card: Pick<CardRow, "id" | "title">): string =>
  `Came up while shaping “${card.title}”: /hive:read ${card.id}.`;
const ORIGIN_LINE = /\n*Came up while shaping “[^\n]*”: \/hive:read \S+\.$/;

/** An idea's text with the origin line after it; an empty text stays empty, so the add refuses it as it would. */
const withOriginLine = (text: unknown, card: Pick<CardRow, "id" | "title">): string => {
  const words = typeof text === "string" ? text.trim() : "";
  return words ? `${words}\n\n${originLine(card)}` : "";
};

/** An idea's stored text without the origin line, to compare with what a session asks for. */
export const withoutOriginLine = (text: string): string => text.trim().replace(ORIGIN_LINE, "").trim();

/**
 * The one table of what each role gets beyond its file. turnOptions(), startTurn(), the committer's turn and the Role
 * prompts page all read it, so the page can't drift from what sessions get
 * (docs/specs/2026-11-27-role-prompts-page.md, Key decisions).
 */
export const ROLE_TURNS: Record<string, RoleTurn> = {
  // The six roles your words reach list and read the project's cards; the keeper, feedback reader and amender get them
  // through the spec writer's session (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md).
  // The three talk roles also make ideas, in a card's variant of the tools, offered only on the turns you take part in
  // (ideasOffered; docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md).
  "product-owner": { tools: ["write_brief", "set_status", "list_cards", "read_card", "make_idea", "make_phases"] },
  designer: { tools: ["set_mockup", "set_status", "list_cards", "read_card", "make_idea", "make_phases"] },
  setup: { report: SETUP_SCHEMA, tools: ["copy_local_files"] },
  "spec-writer": {
    specFormat: ["format.md"], tools: ["set_status", "list_cards", "read_card", "make_idea", "make_phases"],
  },
  "spec-keeper": { report: KEEPER_SCHEMA },
  "feedback-reader": { report: SEND_BACK_SCHEMA },
  "spec-amender": { report: AMENDMENT_SCHEMA },
  "spec-reviewer": { report: REVIEW_SCHEMA },
  planner: { specFormat: ["format.md"], report: PLAN_SCHEMA, tools: ["list_cards", "read_card"] },
  developer: { report: DEVELOPER_SCHEMA, taskTools: true, tools: ["list_cards", "read_card"] },
  reviewer: { report: CHECK_SCHEMA, tools: ["list_cards", "read_card"] },
  tester: { report: TESTER_SCHEMA, browser: true },
  seeder: { report: SEEDER_SCHEMA },
  committer: { report: COMMIT_SCHEMA },
  // A project chat's turns: the idea tools, bound to the chat by Hive.chatTools; a draft turn gets none
  // (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md).
  "project-chat": { tools: ["list_cards", "read_card", "make_idea", "make_phases", "start_idea", "edit_idea"] },
  // Rides in a project chat's session, at the top of each draft message (chats/index.ts).
  "idea-draft": { report: IDEA_DRAFT_SCHEMA },
  "phases-draft": { report: PHASES_DRAFT_SCHEMA },
};

const AUTHOR: Record<string, ChatAuthor> = {
  "product-owner": "product-owner",
  designer: "designer",
  "spec-writer": "spec-writer",
  planner: "planner",
  developer: "developer",
  reviewer: "reviewer",
  tester: "tester",
  [SEEDER]: "seeder",
};

/**
 * Which of `/hive:list` and `/hive:read` a text holds as words, anywhere: each at the start of the text or after
 * whitespace, then whitespace or the end, in any case.
 */
export function readWordsIn(text: string): { list: boolean; read: boolean } {
  const found = { list: false, read: false };
  for (const m of text.matchAll(/(?:^|\s)\/(hive:list|hive:read)(?=\s|$)/gi)) {
    if (m[1]!.toLowerCase() === "hive:list") found.list = true;
    else found.read = true;
  }
  return found;
}

/**
 * The product owner's first message. A card made from a project chat carries its copy of that chat in Ideas, and the
 * product owner reads it first (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md, Into Refine).
 */
function refineFirstMessage(
  projectName: string, title: string, idea: string, chat: ChatItem[] = [], earlier?: EarlierCard,
): string {
  const lines = chat
    .filter((c): c is Extract<ChatItem, { kind: "message" }> => c.kind === "message" && c.from !== "hive")
    .map((c) => `${c.from === "you" ? "you" : "claude"}: ${c.text}`);
  const fromChat = lines.length
    ? [
        "Before it was a card, this idea came out of a chat with the project. Read it first, and don't ask again what it " +
          "already settles. The chat may cover other ideas too: this card is only the title and idea above, and the " +
          "rest is background.",
        "",
        lines.join("\n\n"),
        "",
      ]
    : [];
  const words = readWordsIn(idea);
  const readsFirst = [
    ...(words.list
      ? [
          "The idea's text has /hive:list in it: the person asks you to list the project's cards with list_cards. Do " +
            "that before you write the brief.",
          "",
        ]
      : []),
    ...(words.read
      ? [
          "The idea's text has /hive:read in it: the person asks you to read each card named after a /hive:read with " +
            "read_card, by its id or, when it's named in words, after finding it with list_cards. Do that before you " +
            "write the brief.",
          "",
        ]
      : []),
  ];
  return [
    `A new idea for the project ${projectName}:`,
    "",
    `Title: ${title}`,
    "",
    `The idea: ${idea}`,
    "",
    ...readsFirst,
    ...fromChat,
    ...(earlier ? earlierParagraph(earlier) : []),
    "Read the repo, then open with a draft brief through write_brief, and ask what you need to know with AskUserQuestion.",
  ].join("\n");
}

/** The card an idea waited for, as the product owner reads it: its title, its spec's path and your Try it feedback. */
export interface EarlierCard {
  title: string;
  specPath: string | null;
  /** Your Try it feedback on it, oldest first; empty when you accepted it without any. */
  feedback: string[];
}

/**
 * What the product owner reads of the card the idea waited for, now on main
 * (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, The product owner reads the earlier card).
 */
function earlierParagraph(earlier: EarlierCard): string[] {
  const spec = earlier.specPath
    ? ` Its spec is at ${earlier.specPath} in your worktree, which was branched from that main.`
    : "";
  return [
    `This idea waited for “${earlier.title}”, which is now on main.${spec} What the person said trying it in Try it, ` +
      "oldest first:",
    earlier.feedback.length ? list(earlier.feedback) : "(You accepted it without feedback.)",
    "Read them before you write the brief: what the person learned trying it may change this idea.",
    "",
  ];
}

const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "- (none)");

/** How long a set_status `waitingFor` may be: it's one line on Home and in the lane bar. */
export const STATUS_WORDS_MAX = 120;

/** Text on one line, cut to `max` characters with an ellipsis; empty when there's nothing but space. */
export function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  // By code point, so an emoji at the cut isn't split into half a surrogate pair.
  const chars = Array.from(flat);
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : flat;
}

function briefText(brief: Brief | null): string {
  if (!brief) return "(The product owner wrote no brief.)";
  return [
    `Title: ${brief.title}`,
    `Problem: ${brief.problem}`,
    `Who it's for: ${brief.whoItsFor}`,
    "What done looks like:",
    list(brief.whatDoneLooksLike),
    "Out of scope:",
    list(brief.outOfScope),
    "Open points:",
    list(brief.openPoints),
  ].join("\n");
}

/** The plan as text, for the developer's message. */
function planText(plan: Plan | null): string {
  if (!plan) return "(The card has no plan.)";
  const steps = plan.steps.length === 0
    // An amendment's empty plan, which reaches the developer only for your feedback or held fixes.
    ? ["(None: nothing in the amended spec is left to build.)"]
    : plan.steps.map((s, i) =>
      [`${i + 1}. ${s.title} [chunk: ${s.chunk}]`, s.detail ? `   ${s.detail}` : "", `   Checked by: ${s.check}`]
        .filter(Boolean)
        .join("\n"));
  const chunks = plan.chunks.map((c) => `- ${c.name} (${c.model}): ${c.owns.join(", ") || "(no files listed)"}`);
  return ["Steps:", ...steps, "", "Chunks:", ...chunks, "", "Tests:", list(plan.tests)].join("\n");
}

/** Bugs as a list, for the developer's and the next reviewer's messages. */
const bugList = (bugs: Bug[]) => list(bugs.map((b) => `${b.where}: ${b.problem}`));

/**
 * Check's small bugs riding along on a trip back to Build, for the developer's message
 * (docs/changelog/2026-12-03-small-bugs-in-check.md); nothing when there are none.
 */
function smallBugsLines(round: number, small: Bug[]): string[] {
  if (small.length === 0) return [];
  return [
    "",
    `Check round ${round}'s reviewer also noted these small bugs. They didn't send the card back on their own; ` +
      "fix them on this trip too:",
    bugList(small),
  ];
}
const issueList = (issues: SpecIssue[]) => list(issues.map((i) => `${i.where}: ${i.problem}`));

/** Said wherever `keeperFixList` reaches the developer, so a keeper's fix or the option you picked is followed. */
const FOLLOW_THE_FIX = "Where an issue gives the keeper's fix or the option the person picked, make that change and no other.";

/**
 * Spec issues going to the developer as code changes, and to Check's next reviewer to verify: what's wrong, what was
 * built, why, and what to change. That's your own words; otherwise a `code-wrong` verdict's recommendation, and for
 * a Change the code answer, the option's text as you read it. Without them, an issue where the spec contradicts itself
 * could be fixed the other way round from what you picked (docs/changelog/2026-12-01-change-the-code-says-which-change.md).
 */
function keeperFixList(issues: SpecIssue[]): string {
  return issues.map((i) => {
    const j = i.judgment;
    const picked = i.answer?.choice === "change" && !i.answer.words ? j?.plain?.codeChanges.trim() : undefined;
    return [
      `- ${i.where}: ${i.problem}`,
      `  Built: ${i.guess}`,
      ...(j ? [`  The spec keeper: ${j.reason}`] : []),
      // A spec-wrong verdict's recommendation keeps the code, so only a code-wrong one is a fix; your words win over it.
      // A severe one's is a way out (redesign, rethink, narrow, drop), not a change to make in the code.
      ...(j?.verdict === "code-wrong" && j.level !== "severe" && j.recommendation.trim() && !i.answer?.words
        ? [`  The spec keeper's fix: ${j.recommendation}`] : []),
      ...(i.answer?.words ? [`  The person said: ${i.answer.words}`]
        : i.answer?.choice === "change"
          ? [`  The person chose to change the code.${picked ? ` The option they picked said: "${picked}"` : ""}`]
          : []),
    ].join("\n");
  }).join("\n");
}

const portRange = (first: number) => `${first}–${first + CARD_PORTS - 1}`;

/**
 * The card's ports and how to run things in its worktree, for the developer's and the reviewer's messages: the ports
 * always, so nothing runs on the project's defaults beside the person's own copy, and the setup's commands once done.
 */
function runningText(card: CardRow): string | null {
  if (card.port === null) return null;
  const lines = [
    `Running things in this worktree: use only the card's ports, ${portRange(card.port)}, so nothing clashes with the ` +
      "person's own copy of the app.",
  ];
  const s = card.setup;
  if (s?.status === "done") {
    for (const c of s.start) lines.push(`- Start ${c.what}: \`${c.command}\`${c.url ? ` (${openableUrl(c.url)})` : ""}`);
    if (s.test) lines.push(`- Tests: ${s.test}`);
    if (s.shared.length) lines.push(`- Still shared with the person's checkout: ${s.shared.join("; ")}`);
  }
  return lines.join("\n");
}

const withRunning = (card: CardRow, parts: string[]) => {
  const running = runningText(card);
  return running ? [...parts, "", running] : parts;
};

/** How long Ship lets the tests run on the squash: past it they count as hung, and the project's queue moves on. */
const LANDING_TESTS_LIMIT_MS = 20 * 60_000;

/** The error actions of Ship's last line that Home's confirm row offers too, through the ship plan. */
const SHIP_OFFERS = ["prepare-and-land", "commit-and-land"] as const;

const noSetup = (): SetupReport => ({
  status: "running", reason: null, copied: [], leftOut: [], installed: "", start: [], test: "", shared: [], notes: "",
  data: null,
});

/**
 * The setup's start entries as the hive will run them, each checked: its port is one of the card's, its folder is
 * inside the worktree, and no two share a port. A setup made before entries had a port gives it through its URL
 * (docs/specs/2026-11-27-try-it-runs-the-app.md, The setup's report).
 */
function appEntries(card: CardRow): AppEntry[] {
  const worktree = card.worktreePath!;
  const seen = new Set<number>();
  return (card.setup?.start ?? []).map((s): AppEntry => {
    const dir = s.dir ?? ".";
    const port = s.port ?? portFromUrl(s.url);
    const entry: AppEntry = { what: s.what, command: s.command, dir, port, url: openableUrl(s.url) };
    const folder = resolve(worktree, dir);
    if (port === null) return { ...entry, refused: "It has no port. Prepare it again." };
    if (card.port === null || port < card.port || port >= card.port + CARD_PORTS) {
      return { ...entry, refused: `Its port ${port} is outside the card's ports. Prepare it again.` };
    }
    if (folder !== worktree && !folder.startsWith(worktree + sep)) {
      return { ...entry, refused: "Its folder is outside the worktree. Prepare it again." };
    }
    if (seen.has(port)) return { ...entry, refused: `Another process already uses port ${port}. Prepare it again.` };
    seen.add(port);
    return entry;
  });
}

/** A path as the listing and the copy tool give it, without a folder's trailing slash, for comparing. */
const bare = (path: string) => path.replace(/\/+$/, "");

const human = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(1)} KB` : bytes < 1024 ** 3
    ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(1)} GB`;

/** Up to three names, then "and N more". */
function some(names: string[]): string {
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

/** What bringing in the base (`main`, or a fetched `origin/main`) did, as the hive's note in Build's chat. */
export function mergeNote(merge: MergeResult, base = "main"): string {
  const name = base === "main" ? "Main" : base;
  switch (merge.kind) {
    case "clean":
      return merge.commits === 0 ? `${name} was already in.` : `Brought in ${base}: ${count(merge.commits, "new commit", "new commits")}.`;
    case "conflict":
      return `Bringing in ${base} stopped on conflicts in ${merge.files.join(", ") || "some files"}. The developer resolves them first.`;
    case "failed":
      return `Bringing in ${base} failed: ${sentence(merge.reason)} The developer was told to bring it in itself.`;
  }
}

/** Why Park or Stop waits while the planner or the developer is being started: main comes in first. */
function bringingInMain(lane: Lane, what: "Park" | "Stop" | "Delete"): string {
  return lane === "plan"
    ? `The planner is bringing in main first. ${what} once it runs.`
    : `Build is bringing in main. ${what} once the developer runs.`;
}

/** The opening of the planner's paragraph on bringing in main, which Retry replaces (`withoutMainLine`). */
const MAIN_LINE = "Before this turn, the hive";
const MAY_LACK = "Read the worktree as it is: it may lack code that's on main, and Build brings that in.";

/**
 * What bringing in the base before a planner turn did, for Plan's chat
 * (docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md). A conflict was aborted, so the branch is as it was.
 */
export function planMergeNote(merge: MergeResult, base = "main"): string {
  switch (merge.kind) {
    case "clean":
      return mergeNote(merge, base);
    case "conflict":
      return `Bringing in ${base} stopped on conflicts in ${merge.files.join(", ") || "some files"}, so the branch stays as ` +
        `it was. The planner reads it so, and Build brings in ${base}.`;
    case "failed":
      return `Bringing in ${base} failed: ${sentence(merge.reason)} The planner reads the branch as it was, and Build brings in ${base}.`;
  }
}

/** The same, for the planner: the paragraph its message opens with. */
function planMainLine(merge: MergeResult, base = "main"): string {
  switch (merge.kind) {
    case "clean":
      return merge.commits === 0
        ? `${MAIN_LINE} brought in ${base}: it was already in this branch, so this worktree holds the latest main.`
        : `${MAIN_LINE} merged ${count(merge.commits, "new commit", "new commits")} from ${base} into this branch, so ` +
          "this worktree holds the latest main. Code read before this turn may have changed.";
    case "conflict":
      return `${MAIN_LINE} couldn't bring in ${base}: the merge stopped on conflicts in ${merge.files.join(", ") || "some files"}, ` +
        `so it left the branch as it was. ${MAY_LACK}`;
    case "failed":
      // One paragraph: git's reason can hold blank lines, and Retry's `withoutMainLine` cuts at the first one.
      return `${MAIN_LINE} couldn't bring in ${base}: ${sentence(merge.reason.replace(/\s*\n\s*/g, " "))} ${MAY_LACK}`;
  }
}

/** A planner message without the paragraph on bringing in main it opened with, for Retry to put this time's in. */
export function withoutMainLine(message: string): string {
  if (!message.startsWith(MAIN_LINE)) return message;
  const end = message.indexOf("\n\n");
  return end === -1 ? message : message.slice(end + 2);
}

/** The heading of the planner's list of the project's cards that aren't on main, and its words when there's none. */
const CARD_LIST_HEAD = "The project's cards that aren't on main yet:";
const NO_CARD_LIST = "No other card of this project is under way.";

/**
 * A planner message with the card list it ended with swapped for `list`, read afresh, so a Retry after the card a plan
 * waited for has landed doesn't still list it as under way. A message with no list is left as it is.
 */
export function withFreshCardList(message: string, list: string): string {
  if (message.endsWith(`\n\n${NO_CARD_LIST}`)) return `${message.slice(0, -NO_CARD_LIST.length)}${list}`;
  const at = message.lastIndexOf(`\n\n${CARD_LIST_HEAD}\n`);
  return at === -1 ? message : `${message.slice(0, at + 2)}${list}`;
}

/** What bringing in the base did, and what to do about it, for the developer. */
function mergeInstruction(merge: MergeResult, base = "main"): string {
  switch (merge.kind) {
    case "clean":
      return merge.commits === 0
        ? `${base} was already in this branch.`
        : `the hive merged ${count(merge.commits, "new commit", "new commits")} from ${base} into this branch.`;
    case "conflict":
      return `the merge of ${base} stopped on conflicts in ${merge.files.join(", ") || "some files"}. Resolve them and ` +
        "commit the merge first.";
    case "failed":
      return `git merge ${base} failed: ${sentence(merge.reason)} Merge ${base} into this branch yourself first.`;
  }
}

/** A one-off turn's `extraInstructions` for the project's rules, or nothing when no rule applies. */
const rulesOption = (rules: string | null): { extraInstructions?: string } => (rules ? { extraInstructions: rules } : {});

/** What a role's turns need beyond the basics. A background turn leaves the card's state and the chat alone. */
interface TurnOptions {
  extraInstructions?: string;
  outputFormat?: Record<string, unknown>;
  persist?: boolean;
  background?: boolean;
  taskTools?: boolean;
  /** Who started the turn, for its turn row: `you` for your message or answer, else the hive (the default). */
  origin?: TurnOrigin;
  /** A cut-off turn the hive resumes at startup: its turn row's label says so. */
  resumedAfterRestart?: boolean;
  /** A riding turn's own role's effort, over the session's role's (docs/specs/2026-12-30-set-effort-per-role.md). */
  effort?: Effort;
}

/** The turn label of each spec keeper turn kind (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md). */
const KEEPER_TURN_LABEL: Record<Exclude<KeeperJudging["kind"], "send-back">, string> = {
  batch: "Spec keeper · batch",
  "as-built": "Spec keeper · as built",
  blocking: "Spec keeper · blocked build",
  answers: "Spec keeper · your answers",
};

/** The roles whose turns ride in another role's session, by the start of their turn label. */
const RIDES: { who: RideRole; label: string }[] = [
  { who: "spec keeper", label: "Spec keeper" },
  { who: "spec amender", label: "Spec amender" },
  { who: "feedback reader", label: "Feedback reader" },
];

/** A hive without a transcript reader finds none: every written session reads as gone. */
const NO_TRANSCRIPTS: TranscriptReader = { info: async () => null, messages: async () => [] };

/** What a turn whose runner never started used. */
const NO_USAGE: TurnUsage = { own: {}, subagents: [] };

/**
 * The test command a card turn's runner times, as the card's setup has it when the turn starts: null when the setup
 * isn't done or found none (docs/specs/2026-12-25-measure-how-much-time-tests-take.md).
 */
function turnTestCommand(card: CardRow): string | null {
  return card.setup?.status === "done" ? card.setup.test.trim() || null : null;
}

/** How a turn ended, as its turn row keeps it. */
function turnOutcomeLine(outcome: TurnOutcome, stopped: boolean, reports: boolean): string {
  if (stopped || (outcome.kind === "ok" && outcome.interrupted)) return "stopped";
  if (outcome.kind === "error") return `failed: ${outcome.message}`;
  if (!reports) return "ended";
  if (outcome.report === undefined || outcome.report === null) return "no report";
  const status = (outcome.report as { status?: unknown }).status;
  return typeof status === "string" ? `report: ${status}` : "report";
}

/** The installed `@playwright/mcp`'s command-line entry, found once. */
let playwrightCli: string | null = null;

/**
 * The installed `@playwright/mcp` package's `cli.js`, run with the hive's own Node, so nothing is fetched at run time
 * (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, The browser). The package exports no `cli.js`, so it's
 * found from its `package.json`'s `bin`.
 */
export function playwrightMcpCli(): string {
  if (!playwrightCli) {
    const pkg = createRequire(import.meta.url).resolve("@playwright/mcp/package.json");
    const bin = (JSON.parse(readFileSync(pkg, "utf8")) as { bin?: Record<string, string> }).bin?.["playwright-mcp"];
    playwrightCli = join(dirname(pkg), bin ?? "cli.js");
  }
  return playwrightCli;
}

/**
 * The tester's own browser: Playwright's MCP server over stdio, headless, its profile in memory, and its screenshots in
 * a folder outside the worktree that the run removes.
 */
export function browserServer(outputDir: string): StdioServer {
  return {
    type: "stdio",
    command: process.execPath,
    args: [playwrightMcpCli(), "--headless", "--isolated", "--output-dir", outputDir],
  };
}

/**
 * What the tester is told about the test data, worded by case so a later round never trusts a state it may not be in
 * (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md, What the tester is told): made for this round,
 * didn't finish, prepared earlier, none, or nothing for a card with no seed.
 */
export function testDataBlock(seed: SeedRun | null, seeded: boolean): string[] {
  if (!seed || seed.state === "running") return [];
  const made = seed.made.length ? [list(seed.made)] : [];
  const summary = seed.summary?.trim() ? [seed.summary.trim()] : [];
  if (seed.state === "ready" && seeded) {
    return [
      "",
      "The test data: before your round, the seeder put the app's data in the state the bullets start from. Start from " +
        "it, and use the logins it lists.",
      ...made,
      ...summary,
    ];
  }
  if (seed.state === "ready") {
    return [
      "",
      "Test data was prepared earlier. It may have changed since, in Try it or by the developer, and the bullets may " +
        "have too, so check the state before you rely on it.",
      ...made,
      ...summary,
    ];
  }
  if (seed.state === "didnt-finish") {
    return ["", "The seeder didn't finish the test data. What it made:", list(seed.made), ...(seed.reason ? [seed.reason] : [])];
  }
  return ["", `No test data was prepared: ${seed.reason ?? "no reason was given."}`];
}

/** What the tester is told when its app was started again and its data put back, after a wait or a restart. */
const RESTARTED_APP =
  "The hive started the app again and put the worktree's local data back as the build left it, so anything you saved " +
  "in the app before is gone: check from the start of each bullet you hadn't finished.";

/** Hands-off roles whose turn cut off by a restart is resumed once, and what they're told. */
const RESUMED: Record<string, { who: string; message: string }> = {
  planner: { who: "planner", message: "Finish the build plan and report it." },
  // Not "build to the plan": a developer may have been fixing the bugs Check found.
  developer: { who: "developer", message: "Carry on with what you were doing, then end with your report." },
  reviewer: { who: "reviewer", message: "Finish the review and report." },
  // Resumed through beginTesterRun, outside recoverAfterRestart's loop, since the app starts first.
  tester: { who: "tester", message: "Finish checking the bullets, then report." },
  setup: { who: "setup", message: "Finish setting up the worktree and report." },
  // Check's seeder only: Try it's never waits and isn't resumed (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md).
  [SEEDER]: {
    who: "seeder", message: "Finish putting the app's data in the state the bullets start from, then end with your report.",
  },
};

/**
 * A passing API failure is tried again three times, after these waits, on top of Claude Code's own retries
 * (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, The wait).
 */
export const API_RETRY_MS = [30_000, 120_000, 300_000] as const;

/** Each role in a chat line: "The reviewer hit the 5-hour limit." */
const ROLE_WORDS: Record<string, string> = {
  "product-owner": "product owner", designer: "designer", "spec-writer": "spec writer", planner: "planner",
  developer: "developer", reviewer: "reviewer", [TESTER]: "tester", [SPEC_REVIEWER]: "spec reviewer", [SETUP]: "setup",
  [COMMITTER]: "committer", [SEEDER]: "seeder",
};

/**
 * A message a UserPromptSubmit hook blocked, in a chat line: "A UserPromptSubmit hook blocked the message to the
 * tester, so the tester never started: Sonar detected secrets in prompt." (docs/changelog/2026-12-10-prompt-blocked-by-a-hook.md)
 */
function hookBlockedLine(who: string, reason: string): string {
  return `A UserPromptSubmit hook blocked the message to the ${who}, so the ${who} never started: ${sentence(reason)}`;
}

/** A passing failure in words: what happened, and how it reads when it happens again. */
function passingWords(error: string): { cause: string; still: string } {
  if (error === "overloaded") return { cause: "Claude's API is overloaded", still: "Still overloaded" };
  if (error === "rate_limit") return { cause: "Claude's API is rate limiting", still: "Still rate limited" };
  return { cause: "Claude's API can't be reached", still: "Still unreachable" };
}

/** A wait in words: "30 s", "2 min". */
const delayWords = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);

/** When a limit resets, in a sentence: "at 15:50" today, "on Sat 6 Dec at 03:00" on another day. */
export function resetWhen(resetsAt: string): string {
  const words = resetWords(resetsAt);
  const day = words.match(/^(.*) (\d\d:\d\d)$/);
  return day ? `on ${day[1]} at ${day[2]}` : `at ${words}`;
}

/** The limit's reset in a sentence's tail: "at 15:50, or as soon as the limit lifts". */
export function whenItLifts(hold: Hold | null): string {
  return `${hold?.resetsAt ? `${resetWhen(hold.resetsAt)}, or ` : ""}as soon as the limit lifts`;
}

/** Why the limit hold lifted, as the carry-on line opens: "The 5-hour limit has reset." */
export function liftWhy(reason: LiftReason, lifted: Hold | null): string {
  const name = lifted ? limitWords(lifted.type) : "usage limit";
  return reason === "retry-all" ? "You pressed Retry all."
    : reason === "read" ? `Usage shows the ${name} has lifted.`
    : `The ${name} has reset.`;
}

/**
 * The line after a message kept for a pending retry: it goes in with the retry once the limit lifts
 * (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, A message meanwhile).
 */
export function heldMessageLine(hold: Hold | null): string {
  return `The ${limitWords(hold?.type)} holds, so this is sent ${whenItLifts(hold)}. Retry all sends it now.`;
}

/**
 * A message that starts with `/hive:` is one of the hive's actions, which the page presses itself; none reaches a
 * session (docs/specs/2026-12-14-commands-in-all-chats.md, A command as a message). Null for any other message, and
 * for `/hive:list` and `/hive:read` (`readWord`), which are words that ask the session to list or read the project's
 * cards, not actions (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md).
 */
export function hiveWordRefusal(text: string): string | null {
  if (readWord(text) !== null) return null;
  const m = /^\s*(\/hive:\S*)/.exec(text);
  return m ? `${m[1]} is one of the hive's actions: pick it from the list / opens.` : null;
}

/**
 * Why a command typed out can't reach the session, before anything is written: `/hive:`, a refused command, or a
 * command with images. `who` is the session in words ("the product owner", "this chat"); `keeps` what keeps it. Null
 * when the message may go on to the place's own checks.
 */
export function commandRefusal(text: string, who: string, keeps: string): string | null {
  const hiveWord = hiveWordRefusal(text);
  if (hiveWord) return hiveWord;
  const word = commandWord(text);
  if (word === null) return null;
  const refused = refusedCommand(word);
  if (refused) return `/${word} ${refused.why.replaceAll("{who}", who).replaceAll("{keeps}", keeps)}`;
  if (hasImages(text)) return COMMAND_WITHOUT_IMAGES;
  return null;
}

/** A command while a retry waits for the plan's limit: it can't be appended to the held message. */
export function commandHeldLine(hold: Hold, who: string, word: string): string {
  return `The ${limitWords(hold.type)} holds, and ${who} carries on when it lifts. Run /${word} after that.`;
}

/** A question waiting for an answer that a live turn is blocked on. */
interface Waiter {
  resolve(answer: AnswerBody): void;
}

/**
 * A turn Park stopped that ended while Park still ran: kept, so a Park whose git step fails can end it as Stop would
 * (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, Park, step by step).
 */
interface ParkedEnd {
  session: SessionRow;
  keeper: boolean;
  outcome: TurnOutcome;
  withdrew: boolean;
}

/** Accept and Send back while the seeder prepares the test data: the same words as their greyed buttons. */
const SEEDER_WORKS = "The seeder is preparing the test data. Wait for it, or Stop it to try the app as it is.";
/** The app's Start and Restart while the seeder works. */
const APP_AFTER_SEEDER = "The app starts once the seeder is done.";

/** How long Park waits for the turns it stopped to end before it goes on without them. */
const PARK_WAIT_MS = 30_000;

/** The lane statuses of an issue nobody has settled yet: Back to Spec settles them, and Park parks them. */
const UNSETTLED: IssueStatus[] = ["open", "judged", "severe", "waiting", "held"];

const localDate = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD in local time

/** An amendment as the page shows it. */
function amendmentInfo(a: AmendmentRow): AmendmentInfo {
  return {
    n: a.n, words: a.words, points: a.points, summary: a.summary, signedOff: a.signedOff, reviewed: a.reviewed,
    takenOver: a.takenOver,
  };
}

/** The spec keeper's reading of your Send back, as a one-paragraph chat note: its reason, then each point with its kind. */
function readingNote(reason: string, points: SendBackPoint[]): string {
  const point = (p: SendBackPoint) =>
    `${p.kind === "spec" ? "Spec change" : "Bug"}: ${p.what.trim().replace(/[.!?]$/, "")} (${p.why.trim().replace(/[.!?]$/, "")}).`;
  return [`The spec keeper read your feedback: ${sentence(reason)}`, ...points.map(point)].join(" ");
}

/**
 * The tester's run: from the first line of beginTesterRun to the last of endTesterRun, turn or no turn, the card's app
 * runs for the tester and its local data is set aside (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
 */
interface TesterRun {
  /** Stop, a deletion or the run's end: a set-aside under way stops between entries, and the app's wait ends. */
  abort: AbortController;
  /** The browser's output folder, outside the worktree, removed when the run ends. */
  output: string;
  /** The set-aside has started, so the run's end puts the data back. */
  setAside: boolean;
}

/** Ends a run's begin once it's stopped. */
function stopIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new Error("The tester was stopped.");
}

/** `promise`, or nothing as soon as `signal` aborts. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T | void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve();
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => (signal.removeEventListener("abort", onAbort), resolve(value)),
      (error: unknown) => (signal.removeEventListener("abort", onAbort), reject(error)),
    );
  });
}

/** A round's bugs from the tester, after the reviewer's count: ", 1 from the tester". */
function fromTesterWords(fromTester: number, all: number): string {
  if (fromTester === 0) return "";
  if (fromTester === all) return all === 1 ? ", from the tester" : ", all from the tester";
  return `, ${fromTester} from the tester`;
}

/** What a round's tester passed, as the round's note ends: " The tester passed 4 bullets and couldn't verify 1." */
function testerPassedWords(tester: TesterRound | null): string {
  if (tester?.outcome !== "checked") return "";
  const passed = tester.bullets.filter((b) => b.result === "pass").length;
  const unsure = tester.bullets.filter((b) => b.result === "cant-verify").length;
  if (tester.bullets.length === 0) return tester.mockup ? " The tester compared the kept mockup." : "";
  if (unsure === 0) return ` The tester passed ${count(passed, "bullet", "bullets")}.`;
  if (passed === 0) return ` The tester couldn't verify ${count(unsure, "bullet", "bullets")}.`;
  return ` The tester passed ${count(passed, "bullet", "bullets")} and couldn't verify ${unsure}.`;
}

/**
 * A PATCH's `notifyDevice`: `{ device, on }`, a device id of 1 to 100 characters and a boolean
 * (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md). Anything else is a 400 that names it.
 */
function deviceSwitchOf(value: unknown): { device: string; on: boolean } {
  const v = value as { device?: unknown; on?: unknown } | null;
  if (typeof v !== "object" || v === null || typeof v.device !== "string" || v.device.length === 0 ||
    v.device.length > 100 || typeof v.on !== "boolean") {
    throw new HttpError(400, "notifyDevice must be { device, on }: a device's id and true or false.");
  }
  return { device: v.device, on: v.on };
}

export class Hive {
  private turns = new Map<string, RunningTurn>(); // session id → running turn
  private waiters = new Map<string, Waiter>(); // pending item id → live turn waiting on it
  private stopping = new Set<string>(); // session ids being stopped by you
  private withdrawn = new Set<string>(); // session ids whose turn had a question withdrawn
  private followUps = new Map<string, string[]>(); // session id → messages that missed a turn already ending
  private moving = new Set<string>(); // card ids with a move in flight
  private starting = new Set<string>(); // card ids whose developer is being started (bringing in main)
  private handingOff = new Set<string>(); // card ids the hive is moving on by itself (an auto sign-off): not idle
  private reviews = new Map<string, { sessionId: string; hash: string }>(); // card id → running review and H0
  private setupTimers = new Map<string, ReturnType<typeof setTimeout>>(); // setup session id → its time limit
  private timedOut = new Set<string>(); // setup session ids stopped by their time limit
  private appTimers = new Map<string, ReturnType<typeof setTimeout>>(); // card id → a pending app.updated for output
  private landingProjects = new Map<string, string>(); // project id → the card landing on its main, one at a time
  /** card id → what its landing waits on: the end of the setup it ran again before the tests, with why it didn't finish */
  private landingSetups = new Map<string, (failed: string | null) => void>();
  private pressing = new Set<string>(); // card ids whose Land on main press is still running its checks
  private portQueue: Promise<unknown> = Promise.resolve(); // port blocks are handed out one card at a time
  private setupStopped = new Set<string>(); // card ids whose setup you stopped in Build before its turn started
  private deleting = new Set<string>(); // card ids being deleted: late callbacks for them stand down
  private deletingTurns = new Map<string, Set<string>>(); // card id → its interrupted turns that haven't ended yet
  // The bin (docs/specs/2026-12-14-bin-for-deleted-cards.md)
  private binning = new Set<string>(); // card ids Delete is stopping for the bin: hidden, and nothing new starts for them
  private turnEnds = new Map<string, Promise<void>>(); // session id → its running turn's whole end handling
  private binTimers = new Map<string, ReturnType<typeof setTimeout>>(); // card id → its hour in the bin
  private binGoing = new Set<string>(); // card ids whose hour or Delete for good has started: no Restore any more
  // Park (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md)
  private parking = new Set<string>(); // card ids being parked: the hive's own starters stand down for them
  private parkedSessions = new Set<string>(); // session ids Park stopped: their late writes and their end stand down
  private parkEnds = new Map<string, ParkedEnd>(); // session id → how its stopped turn ended, while Park still runs
  private parkWaiters = new Map<string, () => void>(); // session id → Park's wait for its stopped turn, while Park runs
  private setupStoodDown = new Set<string>(); // card ids whose setup, still listing files, stood down for a Park
  private testerBegins = new Map<string, Promise<boolean>>(); // card id → its tester's run beginning
  private removingProjects = new Set<string>(); // project ids being removed: gone to every request about them
  private readonly ports: PortService;
  private readonly apps: AppRunner;
  private lastSpec = new Map<string, string>(); // card id → the spec.updated last sent, to send only changes
  /** read_card's summaries of a spec too long to read whole, by card and the spec's hash; kept until a restart. */
  private readSummaries = new Map<string, { hash: string; summary: string }>();
  private landedSpecs = new Map<string, string>(); // card id → its spec at the landed commit, which never changes
  // card id → History's Spec entries read from git, by entry id: a branch's past doesn't change.
  private historySpecs = new Map<string, Map<string, { commit: string; at: string; text: string }>>();
  private watch = new SpecWatch();
  /** `session.updated`, at most once a second per working session (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md). */
  private readonly pulse: SessionPulse;
  /** The plan's usage limit, while it holds (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md). */
  private readonly hold: LimitHold;
  private readonly schedule: Schedule;
  private apiTimers = new Map<string, () => void>(); // card id → the cancel of its API wait's timer
  // Landings that waited for the limit press Land on main one after another, so they queue in the order they waited.
  private landingCarryOn: Promise<void> = Promise.resolve();
  // Check's tester (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
  private testerRuns = new Map<string, TesterRun>(); // card id → the tester's run under way
  private putBacks = new Map<string, Promise<void>>(); // card id → its local data being put back
  private testerWaitsForSetup = new Set<string>(); // card ids whose tester waits for a setup that's still running
  private seederWaitsForSetup = new Set<string>(); // card ids that entered Try it while their setup still ran
  private seederStopped = new Set<string>(); // card ids whose seeder you stopped before its turn started
  private seederStoodDown = new Set<string>(); // card ids whose seeder, before its turn, stood down for a Park
  private seederSwept = new Map<string, Promise<void>>(); // card id → the sweep its seeder's start waits for
  private testerStopWaits = new Set<string>(); // card ids whose waiting tester you stopped: the setup's end stops it
  private waitsForPutBack = new Map<string, number>(); // card id → how much work waits for its local data's put back
  private resumeStopped = new Set<string>(); // card ids you stopped while their work waited for the put back
  private appFailures = new Map<string, TesterRound["app"]>(); // card id → the processes that didn't come up for the tester
  private projectFiles: ProjectFiles;
  private icons: IconCatalog;
  private tempDataDir: string | null = null; // the data folder a hive without `dataDir` made
  private ownImages: ImageStore | null = null; // the image store a hive without `images` made

  constructor(private deps: HiveDeps) {
    this.projectFiles = new ProjectFiles(deps.git);
    this.icons = deps.icons ?? lucideCatalog();
    this.ports = deps.ports ?? fakePorts();
    this.apps = deps.apps ?? fakeApps();
    this.pulse = new SessionPulse(
      (cardId, sessionId) => deps.hub.emit({ type: "session.updated", cardId, sessionId }),
      deps.sessionUpdateMs ?? 1000,
      deps.sessionSettleMs ?? 500,
    );
    this.schedule = deps.timer ?? realSchedule;
    this.hold = deps.limit ?? new LimitHold({ db: deps.db, timer: this.schedule });
    this.hold.onLift((reason, lifted) => this.carryOnAll(reason, lifted));
    // A hold that names a later limit, or fills in its reset, changes what every waiting card's tile says. A lift
    // doesn't: the cards carry on at once, and each says so itself.
    let shown = "";
    this.hold.onChange(() => {
      const hold = this.hold.standing();
      const now = hold ? `${hold.type}@${hold.resetsAt}` : "";
      if (now === shown) return;
      shown = now;
      if (!hold) return;
      for (const card of this.db.listCards()) {
        if (card.waiting?.kind === "limit" && !this.hidden(card.id)) this.emitCard(card.id);
      }
    });
  }

  private get db() {
    return this.deps.db;
  }

  private get home(): string {
    return this.deps.home ?? homedir();
  }

  private log(message: string) {
    (this.deps.log ?? console.error)(message);
  }

  /** Stops watching spec folders. */
  close(): void {
    this.watch.closeAll();
    for (const timer of [...this.appTimers.values(), ...this.setupTimers.values(), ...this.binTimers.values()]) clearTimeout(timer);
    this.binTimers.clear();
    for (const cancel of this.apiTimers.values()) cancel();
    this.apiTimers.clear();
    this.hold.stop();
    this.pulse.close();
    for (const run of this.testerRuns.values()) {
      run.abort.abort();
      rmSync(run.output, { recursive: true, force: true });
    }
    if (this.tempDataDir) rmSync(this.tempDataDir, { recursive: true, force: true });
  }

  // ---------- reads ----------

  board(): BoardResponse {
    return {
      projects: this.db.listProjects().map(projectSummary),
      cards: (() => {
        const cards = this.db.listCards().filter((card) => !this.hidden(card.id));
        const places = queuePlaces(cards);
        const byId = new Map(cards.map((card) => [card.id, card]));
        const parks = this.db.parkCounts();
        return cards.map((card) =>
          cardSummary(card, places.get(card.id) ?? null, this.hold.standing(), waitLink(card, (id) => byId.get(id)),
            parks.get(card.id) ?? 0));
      })(),
      chats: this.db.listChats().map((row) => chatSummary(row, this.deps.chats?.scratchCount?.(row.id) ?? 0)),
    };
  }

  /** The card has a sign-off in its current start: the `spec` event `signoff` writes. */
  private signedOff(cardId: string): boolean {
    return this.db.eventsOf(cardId, ["spec"]).length > 0;
  }

  card(id: string): CardDetail {
    const card = this.requireCard(id);
    const project = this.db.getProject(card.projectId)!;
    return {
      ...this.summaryOf(card),
      projectName: project.name,
      projectColor: project.color,
      projectIcon: project.icon,
      ideaTitle: card.ideaTitle,
      ideaText: card.ideaText,
      branch: card.branch,
      worktreePath: card.worktreePath,
      brief: card.brief,
      mockup: this.mockupInfo(card),
      signedOff: this.signedOff(card.id),
      spec: card.specPath ? (this.landedSpec(card) ?? this.refreshSpec(card.id)) : null,
      specPath: card.specPath,
      plan: card.plan,
      build: card.build,
      check: card.check,
      checkRun: card.checkRun,
      smallBugsSent: card.smallBugsSent,
      setup: card.setup,
      seed: this.seedDetail(card),
      port: card.port,
      feedback: card.feedback,
      shipAfterCheck: card.shipAfterCheck,
      sendBack: card.sendBack,
      amendment: this.openAmendment(card) ? amendmentInfo(this.openAmendment(card)!) : null,
      checklist: card.checklist,
      apps: card.lane === "tryit" ? this.apps.status(card.id) : [],
      appStopped: card.appStopped,
      landed: card.landed,
      landing: this.landingProjects.get(card.projectId) === card.id,
      issues: this.db.issuesFor(card.id),
      decisions: this.db.decisionsFor(card.id),
      chat: this.resolveWaits(card, this.db.chatFor(card.id, card.lane)),
      pastChats: this.resolveChats(card, this.pastChats(card.id, card.lane)),
      history: this.history(card.id),
      pending: this.db.openPendingFor(card.id)?.item ?? null,
      turnRunning: this.anyTurnRunning(card.id),
      fromChat: this.fromChat(card),
      sessionCount: this.db.sessionsFor(id).length,
      waitedBy: waitingChain(card.id, this.db.listCards().filter((c) => !this.hidden(c.id))),
      // Every Park, for the Ideas view's line and Delete's question (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md).
      parks: this.db.eventsOf(card.id, ["park"], { all: true }).map((e) => ({
        lane: e.data.lane, branch: String(e.data.branch ?? ""), at: e.at,
      })),
    };
  }

  // ---------- sessions (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md) ----------

  /** Every session the card ran, oldest first, as its Sessions page lists them. Reads only each transcript's title. */
  async sessionList(cardId: string): Promise<SessionSummary[]> {
    this.requireCard(cardId);
    const open = this.db.openPendingFor(cardId);
    return Promise.all(this.db.sessionsFor(cardId).map(async (session) => {
      const reader = this.deps.transcripts ?? NO_TRANSCRIPTS;
      const info = session.cwd ? await reader.info(session.id, session.cwd) : null;
      // Claude Code gives no title for a file it can't summarise: the file may still be there.
      const found = info !== null || (!!session.cwd && (await reader.messages(session.id, session.cwd)).length > 0);
      return this.sessionSummary(session, this.db.turnsFor(session.id), info?.title ?? null, found, open);
    }));
  }

  /**
   * What the card's sessions and subagents used, by lane and round
   * (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md, The Tokens view).
   */
  cardTokens(cardId: string): CardTokens {
    this.requireCard(cardId);
    return tokensView({
      visits: this.db.visitsFor(cardId),
      sessions: this.db.sessionsFor(cardId),
      turns: this.db.turnsForCard(cardId),
      // Every start's, as History and Sessions read them (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md).
      amendments: this.db.amendmentsFor(cardId, { all: true }),
    });
  }

  /**
   * What the check roles cost against what they caught, one cell per project and week, across every card outside the
   * bin and every start of it (docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md). Worked out on every
   * call: no table, no cache, no event.
   */
  stats(): StatsView {
    return statsView({
      projects: this.db.listProjects(),
      sessions: this.db.statsSessions(),
      turns: this.db.statsTurns(),
      events: this.db.statsEvents(["check", "feedback", "ship-tests"]),
      issues: this.db.statsIssues(),
      amendments: this.db.statsAmendments(),
      notes: this.db.statsReviewNotes(),
      now: new Date(),
    });
  }

  /**
   * The card's lane history: every visit with its times, what sent it back and what it produced
   * (docs/specs/2026-12-01-a-card-s-lane-history-with-times.md). A Spec entry with no copy is read from the card's
   * branch while it's there; a read that found the spec is kept, and one that failed is tried again next time.
   */
  async cardVisits(cardId: string): Promise<CardVisits> {
    const card = this.requireCard(cardId);
    // Every start's rows: History lists a parked card's earlier start too (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md).
    const all = { all: true };
    const input = {
      card: {
        lane: card.lane, ideaTitle: card.ideaTitle, ideaText: card.ideaText, brief: card.brief, specPath: card.specPath,
        branch: card.branch, landed: card.landed, buildFiles: card.build?.files ?? null,
      },
      mockup: this.mockupInfo(card),
      hasWorktree: card.worktreePath !== null,
      visits: this.db.visitsFor(cardId),
      sessions: this.db.sessionsFor(cardId),
      turns: this.db.turnsForCard(cardId),
      amendments: this.db.amendmentsFor(cardId, all).map((a) => ({ id: a.id, ...amendmentInfo(a) })),
      issues: this.db.issuesFor(cardId, all),
      chats: this.resolveChats(card, this.db.chatsByLane(cardId, LANES.map((l) => l.id), all)),
      events: this.db.eventsOf(cardId, HISTORY_EVENTS, all),
      parks: this.db.eventsOf(cardId, ["park"], all) as ParkEvent[],
    };
    // A landed card's branches went when it landed, its Parks' too, so a Spec it kept no copy of is gone, even one git
    // read before it landed. Before that, an earlier start's spec is read from the branch its Park kept, and the current
    // start's from the card's own; a card with no branch has no past of its own to read.
    const root = this.db.getProject(card.projectId)?.path;
    if (card.landed || !root) {
      this.historySpecs.delete(cardId);
      return visitHistory(input);
    }
    const kept = this.historySpecs.get(cardId) ?? new Map<string, { commit: string; at: string; text: string }>();
    const needed = specReadsNeeded(input).filter((r) => !kept.has(r.entryId) && r.branch !== null);
    const found = new Map<string, boolean>();
    for (const { entryId, before, branch, path } of needed) {
      if (!found.has(branch!)) found.set(branch!, await this.deps.git.hasBranch(root, branch!).catch(() => false));
      if (!found.get(branch!)) continue;
      try {
        const read = await this.deps.git.fileBefore(root, branch!, path, before);
        if (read) kept.set(entryId, read);
      } catch (error) {
        this.log(`Can't read the spec of card ${cardId} before ${before}: ${(error as Error).message}`);
      }
    }
    // The card may have been deleted while git ran: keep nothing for it then.
    if (kept.size > 0 && this.db.getCard(cardId)) this.historySpecs.set(cardId, kept);
    else this.historySpecs.delete(cardId);
    return visitHistory(input, kept);
  }

  /** One session's whole feed, read from its transcript now. A session of another card is no session of this one. */
  async sessionFeed(cardId: string, sessionId: string): Promise<SessionFeed> {
    this.requireCard(cardId);
    const session = this.db.getSession(sessionId);
    if (!session || session.cardId !== cardId) throw new HttpError(404, "No such session on this card.");
    const reader = this.deps.transcripts ?? NO_TRANSCRIPTS;
    const [info, messages] = session.cwd
      ? await Promise.all([reader.info(session.id, session.cwd), reader.messages(session.id, session.cwd)])
      : [null, []];
    const turns = this.db.turnsFor(session.id);
    const summary = this.sessionSummary(
      session, turns, info?.title ?? null, info !== null || messages.length > 0, this.db.openPendingFor(cardId),
    );
    const notResumable = summary.transcript === "gone" ? "The transcript is gone."
      : summary.transcript === "never-written" ? "The transcript was never written."
        : !session.cwd || !existsSync(session.cwd)
          ? "The worktree is gone, and Claude Code files a session under the folder it ran in."
          : null;
    return {
      session: summary,
      cwd: session.cwd,
      model: newestModel(messages.filter((m) => !m.parent_tool_use_id)),
      resumable: notResumable === null,
      notResumable,
      entries: summary.transcript === "there"
        ? buildFeed(messages, turns, { running: session.turnRunning, cwd: session.cwd, yours: this.yourChatTexts(cardId) })
        : [],
    };
  }

  /** Everything you wrote in the card's chat, in any lane: the feed credits you only with these (buildFeed's `yours`). */
  private yourChatTexts(cardId: string): string[] {
    return this.db.eventsOf(cardId, ["chat"], { all: true }).filter((e) => e.data?.from === "you").map((e) => String(e.data.text ?? ""));
  }

  /**
   * A session as the list shows it. Its transcript is there when the reader finds it; a running session whose first
   * turn hasn't written anything yet is there too, with nothing in it so far. Otherwise it was never written, when its
   * first turn never created it, or else it's gone.
   */
  private sessionSummary(
    session: SessionRow, turns: TurnRow[], title: string | null, found: boolean, open: PendingRow | undefined,
  ): SessionSummary {
    const transcript: TranscriptState = found || session.turnRunning ? "there" : session.existsYet ? "gone" : "never-written";
    const asking = open?.sessionId === session.id && (open.item.kind === "question" || open.item.kind === "permission");
    return {
      id: session.id, asking, role: session.role, lane: session.lane, label: session.label, kind: session.kind,
      startedAt: session.startedAt, running: session.turnRunning, title, transcript,
      turns: turns.length ? turns.length : null,
      rides: RIDES
        .map(({ who, label }) => ({ who, count: turns.filter((t) => t.label?.startsWith(label)).length }))
        .filter((r) => r.count > 0),
    };
  }

  /** The project chat the card was made from, while it exists. */
  private fromChat(card: CardRow): CardDetail["fromChat"] {
    const chat = card.chatId ? this.db.getChat(card.chatId) : undefined;
    return chat ? { id: chat.id, title: chat.title } : null;
  }

  /**
   * Every role, as the Role prompts page shows it: each file in roles/ read now, with what ROLE_TURNS adds, and the
   * roles still to be written (docs/specs/2026-11-27-role-prompts-page.md, Backend).
   */
  roles(): RolesResponse {
    const knownLane = (lane: string | undefined): Lane | null =>
      LANES.some((l) => l.id === lane) ? (lane as Lane) : null;
    const empty = {
      model: null, effort: null, kind: null, instructions: "", extras: [], report: null, tools: [], taskTools: false, browser: false,
    };
    const entries = this.deps.listRoles?.() ?? [];
    const roles: RoleInfo[] = entries.map((entry): RoleInfo => {
      if ("error" in entry) return { name: entry.name, lane: null, ...empty, description: null, error: entry.error };
      const { role } = entry;
      const turn = ROLE_TURNS[entry.name] ?? {};
      return {
        name: entry.name,
        lane: knownLane(role.lane),
        model: role.model,
        effort: role.effort ?? null,
        kind: role.kind,
        description: role.description ?? null,
        instructions: role.instructions,
        extras: (turn.specFormat ?? []).map((file) => join(this.deps.specFormatDir, file)),
        report: turn.report ?? null,
        // Every role but a project chat gets a card's variant of the idea tools.
        tools: (turn.tools ?? []).map((name) => describeHiveTool(name, entry.name === "project-chat" ? undefined : "card")),
        taskTools: turn.taskTools ?? false,
        browser: turn.browser ?? false,
      };
    });
    for (const planned of PLANNED_ROLES) {
      if (!entries.some((entry) => entry.name === planned.name)) {
        roles.push({ name: planned.name, lane: planned.lane, ...empty, description: planned.description, planned: true });
      }
    }
    // Lanes in board order; within a lane its own role first, then by name; roles with no lane last, by name.
    const laneIndex = (lane: Lane | null) => (lane ? LANES.findIndex((l) => l.id === lane) : LANES.length);
    const ownFirst = (role: RoleInfo) => (role.lane && LANE_ROLE[role.lane] === role.name ? 0 : 1);
    roles.sort((a, b) =>
      laneIndex(a.lane) - laneIndex(b.lane) || ownFirst(a) - ownFirst(b) || a.name.localeCompare(b.name));
    return { roles };
  }

  /**
   * The card for its page. A landed card's worktree is gone, so its spec is first read from the commit it landed as
   * (docs/specs/2026-11-27-later-lane-artifacts.md, A landed card's spec).
   */
  async cardForPage(id: string): Promise<CardDetail> {
    await this.readLandedSpec(id);
    return this.card(id);
  }

  /**
   * Reads a landed card's spec from its landed commit, once. A failed read isn't kept, so the next fetch tries again;
   * it answers the failure's message (read_card says it), or null.
   */
  private async readLandedSpec(cardId: string): Promise<string | null> {
    const card = this.requireCard(cardId);
    if (!card.landed || card.worktreePath || !card.specPath || this.landedSpecs.has(cardId)) return null;
    const root = this.db.getProject(card.projectId)?.path;
    if (!root) return null;
    try {
      this.landedSpecs.set(cardId, await this.deps.git.fileAt(root, card.landed.commit, card.specPath));
      return null;
    } catch (error) {
      this.log(`Can't read the landed spec of card ${cardId}: ${(error as Error).message}`);
      return (error as Error).message || String(error);
    }
  }

  /** A landed card's spec as read from its landed commit: reviewed and signed off before it landed. */
  private landedSpec(card: CardRow): SpecInfo | null {
    const text = card.landed && !card.worktreePath && card.specPath ? this.landedSpecs.get(card.id) : undefined;
    return text === undefined
      ? null
      : { path: card.specPath!, text, review: "fresh", signoffAfterReview: false, signoffAfterAnswers: false };
  }

  /**
   * What the later lanes produced, newest round first, from the event rows written as each round finished
   * (docs/specs/2026-11-27-later-lane-artifacts.md, Where it comes from).
   */
  private history(cardId: string): CardHistory {
    const rows = this.db.eventsOf(cardId, ["plan", "build", "check", "feedback", "accept"]);
    const newestFirst = (type: string) => rows.filter((r) => r.type === type).map((r) => r.data).reverse();
    // Feedback that started an amendment shows as that amendment's round (docs/specs/2026-11-28-try-it-send-back.md).
    const amendments = new Map(this.db.amendmentsFor(cardId).map((a) => [a.id, a]));
    const feedback: TryItRound[] = newestFirst("feedback").map((d): TryItRound => {
      const amendment = typeof d.amendment === "string" ? amendments.get(d.amendment) : undefined;
      return amendment ? { kind: "amendment", amendment: amendmentInfo(amendment) } : { kind: "feedback", text: String(d.text) };
    });
    // One acceptance, on top, and only while it's the last word: one that Back to Try it undid isn't shown.
    const lastTryIt = rows.filter((r) => r.type === "feedback" || r.type === "accept").at(-1);
    return {
      plans: newestFirst("plan"),
      builds: newestFirst("build").map((d) => ({
        summary: d.summary, departures: d.departures ?? [], issues: d.issues ?? [], decisions: d.decisions ?? [],
      })),
      checks: newestFirst("check").map((d) => ({
        round: d.round, summary: d.summary, bugs: d.bugs ?? [], smallBugs: d.smallBugs ?? [], issues: d.issues ?? [],
        tester: testerOf(d.tester),
      })),
      tryit: lastTryIt?.type === "accept" ? [{ kind: "accepted" }, ...feedback] : feedback,
    };
  }

  /** The chat of every lane before the current one that has any (docs/specs/2026-11-27-card-lane-artifacts.md). */
  private pastChats(cardId: string, current: Lane): Partial<Record<Lane, ChatItem[]>> {
    return this.db.chatsByLane(cardId, lanesBefore(current));
  }

  // ---------- projects ----------

  /**
   * Add the folder at `path` as a project, or say why not (docs/specs/2026-11-28-folder-autocomplete-and-git-init-when-ad.md,
   * revising docs/changelog/2026-11-26-projects-always-git.md): a repo's top folder is added as it is; an empty folder, or
   * a top with no commits and no files, gets an empty first commit on main. A missing folder answers `{ missing }`
   * until `create` says to make it. Anything inside a repo, and a non-repo folder with files, is refused.
   */
  async addProject(path: unknown, create = false): Promise<{ missing: string } | null> {
    if (typeof path !== "string") throw new HttpError(400, RELATIVE_PATH);
    const where = await failingAs400(() => classifyFolder(path, this.home, this.deps.git));
    switch (where.kind) {
      case "relative":
        throw new HttpError(400, RELATIVE_PATH);
      case "file":
      case "worktree":
      case "inside-repo":
      case "git-data":
      case "has-files":
        throw new HttpError(400, refusal(where));
      case "repo-top":
        this.refuseKnown(where.path);
        if (where.empty) await failingAs400(() => this.deps.git.initEmptyRepo(where.path));
        else if (!(await this.deps.git.hasBranch(where.path, "main"))) {
          throw new HttpError(400, `${where.path} has no main branch. Cards start from main.`);
        }
        this.insertProject(where.path);
        return null;
      case "empty":
        this.refuseKnown(where.path);
        await failingAs400(() => this.deps.git.initEmptyRepo(where.path));
        this.insertProject(where.path);
        return null;
      case "missing": {
        const { parent, missing } = where;
        if (parent.kind === "worktree") throw new HttpError(400, insideRepo(missing, parent.repo, parent.addable));
        if (parent.kind === "inside-repo") throw new HttpError(400, insideRepo(missing, parent.repo));
        if (parent.kind === "repo-top") throw new HttpError(400, insideRepo(missing, parent.path));
        if (parent.kind === "git-data") throw new HttpError(400, refusal({ kind: "git-data", path: missing }));
        if (parent.kind === "file") throw new HttpError(400, refusal(parent));
        // A project whose folder was removed: the missing path is in the stored form (real parent plus the tail).
        this.refuseKnown(missing);
        if (!create) return { missing };
        const real = await failingAs400(async () => {
          mkdirSync(missing, { recursive: true });
          await this.deps.git.initEmptyRepo(missing);
          return realpathSync(missing);
        });
        this.refuseKnown(real);
        this.insertProject(real);
        return null;
      }
    }
  }

  private refuseKnown(root: string): void {
    if (this.db.getProjectByPath(root)) throw new HttpError(409, `${root} is already a project.`);
  }

  private insertProject(root: string): void {
    // Picked after the git awaits, just before the insert, so two adds in a row see each other's colors.
    const color = nextProjectColor(this.db.listProjects().map((p) => p.color));
    const project: ProjectRow = {
      id: randomUUID(), name: basename(root), path: root, trustWarning: false, color, notifyOff: [],
      icon: null,
    };
    this.db.insertProject(project);
    this.deps.hub.emit({ type: "project.updated", project: projectSummary(project) });
    void this.checkTrust(project.id); // the row warns once the probe is back; adding doesn't wait for it
    void this.deps.rulebooks?.refresh(project.id);
  }

  /** The project's rulebook as last read, or null: what its sessions' rules come from. */
  private rulebookOf(projectId: string) {
    return this.deps.rulebooks?.get(projectId) ?? null;
  }

  /** A rider role's own rules, then a blank line, to follow its instructions at the top of a message; nothing without. */
  private riderLines(projectId: string, role: string): string[] {
    const rules = riderRules(this.rulebookOf(projectId), role);
    return rules ? [rules, ""] : [];
  }

  /** Run the trust probe and set the project's warning (spec: the trust probe). */
  async checkTrust(projectId: string): Promise<void> {
    const project = this.db.getProject(projectId);
    if (!project || this.removingProjects.has(projectId)) throw new HttpError(404, "No such project.");
    const hasClaudeMd = ["CLAUDE.md", join(".claude", "CLAUDE.md")].some((f) => existsSync(join(project.path, f)));
    let warning = false;
    if (hasClaudeMd) {
      try {
        warning = !(await this.deps.probe.loadsProjectClaudeMd(project.path));
      } catch (error) {
        this.log(`Trust probe failed for ${project.path}: ${(error as Error).message}`);
        return; // can't tell; leave the warning as it was
      }
    }
    // The probe takes a while: a project removed meanwhile stays gone, and one recolored keeps its new color.
    const now = this.db.getProject(projectId);
    if (!now || this.removingProjects.has(projectId)) return;
    this.db.setTrustWarning(project.id, warning);
    this.deps.hub.emit({ type: "project.updated", project: projectSummary({ ...now, trustWarning: warning }) });
  }

  /** Every project, in board order (GET /api/projects). */
  projects(): ProjectsResponse {
    return { projects: this.db.listProjects().map(projectSummary) };
  }

  /**
   * Reorders the projects (PUT /api/projects/order, docs/specs/2026-12-02-project-sorting-order.md): `shown` is the
   * order of the ones the page shows, fitted into the places they hold so a hidden project keeps its own.
   */
  reorderProjects(shown: unknown): ProjectsResponse {
    if (!Array.isArray(shown) || shown.some((id) => typeof id !== "string") || new Set(shown).size !== shown.length) {
      throw new HttpError(400, "projectIds must be a list of distinct project ids.");
    }
    const stored = this.db.listProjects().map((p) => p.id);
    const next = fillSlots(stored, shown as string[]);
    if (next.some((id, i) => id !== stored[i])) {
      this.db.setProjectOrder(next);
      this.deps.hub.emit({ type: "projects.reordered", projectIds: next });
    }
    return this.projects();
  }

  /** A project being removed counts as gone at the public entry points (the routes ask before calling in). */
  isRemoving(projectId: string): boolean {
    return this.removingProjects.has(projectId);
  }

  /**
   * Changes a project (PATCH /api/projects/:id): its color, to any palette key, one another project uses included, its
   * icon (docs/specs/2026-12-15-icons-for-projects.md), one device's notification switch for its cards
   * (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md), or any of them. Everything is checked before
   * anything is saved, and one `project.updated` follows. An icon is stored as the catalog draws it, never as sent.
   */
  updateProject(projectId: string, body: UpdateProjectBody): ProjectSummary {
    const project = this.db.getProject(projectId);
    if (!project || this.removingProjects.has(projectId)) throw new HttpError(404, "No such project.");
    const patch = (body ?? {}) as Record<string, unknown>;
    const hasColor = patch.color !== undefined;
    const hasIcon = patch.icon !== undefined;
    const hasNotifyDevice = patch.notifyDevice !== undefined;
    if (!hasColor && !hasIcon && !hasNotifyDevice) {
      throw new HttpError(400, "Send a color, an icon or a device's notify switch (notifyDevice).");
    }
    if (hasColor && !isProjectColor(patch.color)) throw new HttpError(400, "Pick one of the palette's colors.");
    const notifyDevice = hasNotifyDevice ? deviceSwitchOf(patch.notifyDevice) : null;
    const icon = hasIcon ? this.iconFor(patch.icon) : null;
    let next = project;
    if (hasColor) {
      const color = patch.color as ProjectColor;
      this.db.setProjectColor(projectId, color);
      next = { ...next, color };
    }
    if (notifyDevice) {
      const others = next.notifyOff.filter((id) => id !== notifyDevice.device);
      const notifyOff = notifyDevice.on ? others : [...others, notifyDevice.device];
      this.db.setProjectNotifyOff(projectId, notifyOff);
      next = { ...next, notifyOff };
    }
    if (hasIcon) {
      this.db.setProjectIcon(projectId, icon);
      next = { ...next, icon };
    }
    const summary = projectSummary(next);
    this.deps.hub.emit({ type: "project.updated", project: summary });
    return summary;
  }

  /** The icon a PATCH's `icon` names, from the catalog, or null for none; refused when it names nothing Lucide has. */
  private iconFor(value: unknown): ProjectIcon | null {
    if (value === null) return null;
    if (typeof value !== "string") throw new HttpError(400, "icon must be an icon's name or null.");
    const node = this.catalog(() => this.icons.node(value));
    if (!node) throw new HttpError(400, `Lucide has no icon called “${value}”.`);
    return { name: value, node };
  }

  /** GET /api/project-icons's body, as serialized once (docs/specs/2026-12-15-icons-for-projects.md). */
  projectIcons(): string {
    return this.catalog(() => this.icons.body());
  }

  /** Runs a catalog read, and sends a catalog that can't be read to the page as a 500 that says why. */
  private catalog<T>(read: () => T): T {
    try {
      return read();
    } catch (error) {
      throw new HttpError(500, `Couldn't load Lucide's icons: ${(error as Error).message}`);
    }
  }

  /**
   * The files an @ list searches (docs/specs/2026-12-14-reference-files-with-and-autocomplete.md): a card's worktree
   * while it has one, else its project's main (an idea, a parked or a landed card); a project's checkout or its main.
   * A git that can't answer gives an empty list, never an error.
   */
  async filesFor(source: FileSource, query: string): Promise<FileMatches> {
    let projectId: string;
    let from: FileMatches["from"];
    let worktree: string | null = null;
    if ("cardId" in source) {
      const card = this.db.getCard(source.cardId);
      if (!card || this.hidden(card.id)) throw new HttpError(404, "No such card.");
      projectId = card.projectId;
      worktree = card.worktreePath || null;
      from = worktree ? "worktree" : "base";
    } else {
      projectId = source.projectId;
      from = source.from;
    }
    const project = this.db.getProject(projectId);
    if (!project || this.removingProjects.has(projectId)) throw new HttpError(404, "No such project.");
    const dir = worktree ?? (from === "checkout" ? project.path : null);
    const list = await (dir ? this.projectFiles.worktree(dir) : this.projectFiles.base(project.path)).catch(() => prepareFiles([]));
    return { ...searchFiles(list, query, FILE_MATCH_LIMIT), from, projectName: project.name };
  }

  /**
   * The commands a `/` list offers (docs/specs/2026-12-14-commands-in-all-chats.md): Claude Code's own for a card's
   * worktree, none while it has no worktree, or for a project's checkout, where its chats run.
   */
  async commandsFor(source: CommandSource): Promise<CommandList> {
    let dir: string;
    if ("cardId" in source) {
      const card = this.db.getCard(source.cardId);
      if (!card || this.hidden(card.id)) throw new HttpError(404, "No such card.");
      // A project being removed is gone to its cards' lists too, as to `filesFor`: no read starts in a worktree about to go.
      if (!this.db.getProject(card.projectId) || this.removingProjects.has(card.projectId)) {
        throw new HttpError(404, "No such project.");
      }
      if (!card.worktreePath) return { commands: [] };
      dir = card.worktreePath;
    } else {
      const project = this.db.getProject(source.projectId);
      if (!project || this.removingProjects.has(source.projectId)) throw new HttpError(404, "No such project.");
      dir = project.path;
    }
    return { commands: this.deps.commands ? await this.deps.commands.list(dir) : [] };
  }

  /**
   * The cards a box's `/hive:read` list offers (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, The
   * route) and docs/specs/2026-12-15-hive-read-card-list-newest-first-with-da.md: list_cards' cards, Done included and
   * the bin left out, without the card that asks, newest first by `at` (a Done card's last landing, else when the card
   * was made). A stable sort keeps equal times in board order. list_cards itself stays in board order.
   */
  readableCards(source: CommandSource): ReadableCards {
    let projectId: string;
    let asking: string | null = null;
    if ("cardId" in source) {
      const card = this.db.getCard(source.cardId);
      if (!card || this.hidden(card.id)) throw new HttpError(404, "No such card.");
      projectId = card.projectId;
      asking = card.id;
    } else {
      projectId = source.projectId;
    }
    if (!this.db.getProject(projectId) || this.removingProjects.has(projectId)) throw new HttpError(404, "No such project.");
    return {
      cards: this.projectCards(projectId)
        .filter((card) => card.id !== asking)
        .map((card) => ({
          id: card.id, title: card.title, lane: card.lane,
          at: card.lane === "done" ? this.db.eventsOf(card.id, ["landed"]).at(-1)?.at ?? card.createdAt : card.createdAt,
        }))
        .sort((a, b) => b.at.localeCompare(a.at)),
    };
  }

  /**
   * What removing the project would delete (GET /api/projects/:id/removal): its cards, and how many of them have work
   * that isn't on main. Nothing fetches, so the confirm opens at once; the count is a warning, not a promise.
   */
  async projectRemoval(projectId: string): Promise<ProjectRemoval> {
    const project = this.db.getProject(projectId);
    if (!project || this.removingProjects.has(projectId)) throw new HttpError(404, "No such project.");
    // Cards in the bin count: the removal deletes them for good (docs/specs/2026-12-14-bin-for-deleted-cards.md).
    const cards = this.db.listCards({ binned: true }).filter((card) => card.projectId === projectId);
    let base: string | null;
    try {
      base = await this.deps.git.knownBase(project.path);
    } catch {
      base = null; // every card with a branch then counts: git can't answer for it
    }
    let unlanded = 0;
    for (const card of cards) if (await this.hasUnlandedWork(project.path, card, base)) unlanded++;
    const chats = this.db.listChats(projectId);
    const chatsWithFiles = chats.filter((chat) => (this.deps.chats?.scratchCount?.(chat.id) ?? 0) > 0).length;
    return { cards: cards.length, unlanded, chats: chats.length, chatsWithFiles };
  }

  /**
   * The project's Ideas page (GET /api/projects/:id/ideas): its cards in Ideas in the Board's order, oldest first, each
   * with its whole text and the chat it came from while that chat exists. A card being deleted is left out, as Home
   * leaves it out (docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md, The route).
   */
  projectIdeas(projectId: string): ProjectIdeas {
    const project = this.db.getProject(projectId);
    if (!project || this.removingProjects.has(projectId)) throw new HttpError(404, "No such project.");
    const ideas = this.db.listCards()
      .filter((card) => card.projectId === projectId && card.lane === "ideas" && !this.hidden(card.id))
      .map((card) => ({ card: this.summaryOf(card), text: card.ideaText, fromChat: this.fromChat(card) }));
    return { project: projectSummary(project), ideas };
  }

  /**
   * A card's branch tip isn't on the base, or its worktree has uncommitted changes, or a branch an earlier start was
   * parked on holds commits that aren't on the base. Done cards never count, decided by lane: a landed card's row still
   * names the branch it had. An idea counts only for its parked branches, which git still finds. A card git can't
   * answer for counts.
   */
  private async hasUnlandedWork(root: string, card: CardRow, base: string | null): Promise<boolean> {
    if (card.lane === "done") return false;
    const old = this.parkedBranches(card.id).filter((b) => b !== card.branch);
    const current = card.lane !== "ideas" && card.branch ? card.branch : null;
    if (!current && old.length === 0) return false;
    if (!base) return true;
    try {
      for (const branch of old) {
        if ((await this.deps.git.hasBranch(root, branch)) && !(await this.deps.git.isOn(root, branch, base))) return true;
      }
      if (!current) return false;
      if (!(await this.deps.git.isOn(root, current, base))) return true;
      if (!card.worktreePath || !existsSync(card.worktreePath)) return false;
      return (await this.deps.git.worktreeStatus(card.worktreePath)).length > 0;
    } catch {
      return true;
    }
  }

  /**
   * Removes the project from the hive: each of its cards is deleted as Delete card does, one after another, then its
   * project chats, then the project row. The repo's folder, its main and your checkout stay as they are. Refused while a
   * card of the project lands, moves or is being deleted
   * (docs/specs/2026-11-28-project-colors-on-a-new-projects-page.md, Removing).
   */
  async removeProject(projectId: string): Promise<{ left: string[] }> {
    const project = this.db.getProject(projectId);
    if (!project || this.removingProjects.has(projectId)) throw new HttpError(404, "No such project.");
    // Its cards in the bin go for good with it (docs/specs/2026-12-14-bin-for-deleted-cards.md, Non-goals).
    const cards = this.db.listCards({ binned: true }).filter((card) => card.projectId === projectId);
    const hadBinned = cards.some((card) => card.binned);
    // Every refusal is checked before anything changes, and the marks below are set in the same tick.
    if (this.landingProjects.has(projectId)) {
      throw new HttpError(409, "A card of this project is landing on main. Wait for it to finish.");
    }
    if (cards.some((card) => this.moving.has(card.id))) {
      throw new HttpError(409, "A card of this project is moving. Try again in a moment.");
    }
    if (cards.some((card) => this.pressing.has(card.id))) {
      throw new HttpError(409, "Land on main is still checking a card of this project. Try again in a moment.");
    }
    if (cards.some((card) => this.hidden(card.id))) {
      throw new HttpError(409, "A card of this project is being deleted. Try again in a moment.");
    }
    this.removingProjects.add(projectId);
    // Every card is marked as going, and every running turn of every card is interrupted now, not when the loop below
    // reaches its card: a later card's sessions would otherwise keep writing in a worktree that's about to go.
    for (const card of cards) this.markDeleting(card.id);

    const left: string[] = [];
    let deleted = 0;
    try {
      for (const { id } of cards) {
        const card = this.db.getCard(id, { binned: true });
        if (card) {
          const result = await this.deleteCardNow(card);
          left.push(...result.left.map((line) => `${card.title}: ${line}`));
        }
        deleted++;
      }
      // The project's chats go too, once its cards have: their rows reference the project.
      for (const chat of this.db.listChats(projectId)) {
        if (this.deps.chats) this.deps.chats.delete(chat.id);
        else this.images.unlink(this.db.deleteChat(chat.id));
      }
      this.db.deleteProject(projectId);
    } catch (error) {
      this.restoreAfterFailedRemoval(projectId, cards.slice(deleted).map((card) => card.id));
      throw error;
    }
    this.deps.rulebooks?.forget(projectId);
    this.removingProjects.delete(projectId);
    this.deps.hub.emit({ type: "project.deleted", projectId });
    if (hadBinned) this.emitBinCount();
    return { left };
  }

  /**
   * A removal stopped by an unexpected error: the cards already deleted stay deleted, and the project and the rest are
   * unmarked. A remaining card whose turn was interrupted, or whose background start stood down, stored no report and
   * no chat: it's put back the way a cut-off turn is, with its session not running and a line with Retry. A turn still
   * running keeps its `stopping` entry, so its end reads as a Stop.
   */
  private restoreAfterFailedRemoval(projectId: string, remaining: string[]): void {
    this.removingProjects.delete(projectId);
    for (const cardId of remaining) {
      this.deleting.delete(cardId);
      this.deletingTurns.delete(cardId);
      const card = this.db.getCard(cardId);
      if (!card) continue;
      let cutOff = false;
      for (const session of this.db.sessionsFor(cardId)) {
        if (!session.turnRunning || this.turns.has(session.id)) continue;
        this.db.updateSession(session.id, { turnRunning: false });
        cutOff = true;
      }
      if (this.anyTurnRunning(cardId) || (!cutOff && card.state !== "working")) continue;
      this.addError(cardId, card.lane, "The last turn was cut off when removing the project failed. Retry carries on.",
        ["retry"]);
      this.setState(cardId, "needs-you");
      this.deps.hub.emit({ type: "turn.ended", cardId });
    }
  }

  // ---------- cards and moves ----------

  /**
   * A new idea. Made from a project chat (`chatId`), the card gets a copy of the chat's messages so far, from you and
   * from Claude, as its Ideas chat, and the chat's draft form closes
   * (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md, Into the card). A chat's tool add (`origin`
   * "tool") leaves the form as it is (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md, Where the work
   * happens).
   */
  createCard(
    projectId: string, title: string, text: string, chatId?: string | null, cardId?: string, waitsFor?: string,
    origin: AddOrigin = "form",
  ): CardSummary {
    const { id, fromChat } = this.insertIdea(projectId, title, text, chatId, cardId, () => null, waitsFor, origin);
    this.emitCard(id);
    // The card it waits for gets the idea in its waitedBy.
    if (waitsFor !== undefined) this.emitCard(waitsFor);
    if (fromChat !== null) this.deps.chats?.ideaMade(fromChat, title.trim(), id);
    return this.summary(id);
  }

  /**
   * Add & start: adds the idea as createCard does, then makes Start's move to Refine
   * (docs/specs/2026-11-30-add-start-in-new-idea.md). The add is quiet: no `card.updated` and no chat note until the
   * move has ended, so the idea doesn't flash into Ideas while its worktree is made. A chat's draft waits on the card
   * from the insert on, as `start-failed` with no reason yet. A failed start still answers with the card, in Ideas
   * with its `moveError`, so the page keeps its id for Start. A chat's tool add leaves the chat's form alone.
   */
  async createAndStart(
    projectId: string, title: string, text: string, chatId?: string | null, cardId?: string, waitsFor?: string,
    origin: AddOrigin = "form",
  ): Promise<CardSummary> {
    // An idea that waits can't start, so nothing is added (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md).
    if (waitsFor !== undefined) this.refuseStartWithWait(projectId, waitsFor);
    const { id, fromChat } = this.insertIdea(projectId, title, text, chatId, cardId, (cardId) => ({
      status: "start-failed", kind: "idea", title: title.trim(), text: text.trim(), reason: "", cardId, phases: [],
    }), undefined, origin);
    // In the same tick as the insert, so nothing can move or delete the card in between: moveCard marks it moving
    // before its first await.
    const move = this.moveCard(id, "refine");
    try {
      await move;
    } catch (error) {
      // enterRefine stores git's and the role file's reasons itself; anything else still shows on the idea.
      const card = this.db.getCard(id);
      if (card && card.lane === "ideas" && !card.moveError) {
        this.db.updateCard(id, { moveError: (error as Error)?.message || String(error) });
        this.emitCard(id);
      }
    }
    const card = this.requireCard(id);
    const started = card.lane !== "ideas";
    if (fromChat !== null) {
      if (!started && origin === "form") this.deps.chats?.ideaStartFailed(fromChat, id, card.moveError ?? "");
      this.deps.chats?.ideaMade(fromChat, title.trim(), id, started);
    }
    return this.summary(id);
  }

  /**
   * createCard's checks and insert, for both kinds of add. A card made from a chat copies the chat's messages, and
   * the chat's draft becomes what `draft` returns for the new card's id (null closes the form), without telling the
   * page: the caller does that. `cardId` is an id the page chose, so it can look the card up after a lost answer; a
   * card that already has it was added by an earlier request, and nothing is added again. A tool's add writes no
   * draft.
   */
  private insertIdea(
    projectId: string, title: string, text: string, chatId: string | null | undefined, cardId: string | undefined,
    draft: (cardId: string) => IdeaDraft | null, waitsFor?: string, origin: AddOrigin = "form",
  ): { id: string; fromChat: string | null } {
    const fromChat = this.checkIdeaAdd(projectId, title, text, chatId, cardId, waitsFor, origin);
    const id = cardId ?? randomUUID();
    this.db.transaction(() => {
      this.writeIdea(id, projectId, title, text, fromChat, waitsFor ?? null);
      if (fromChat !== null && origin === "form") this.db.updateChat(fromChat, { draft: draft(id) });
    });
    return { id, fromChat };
  }

  /** The checks of an add, in their order. Returns the chat the idea comes from, or null. Nothing is written. */
  private checkIdeaAdd(
    projectId: string, title: string, text: string, chatId: string | null | undefined, cardId: string | undefined,
    waitsFor: string | undefined, origin: AddOrigin = "form",
  ): string | null {
    if (!this.db.getProject(projectId) || this.removingProjects.has(projectId)) throw new HttpError(404, "No such project.");
    if (typeof title !== "string" || !title.trim()) throw new HttpError(400, "Give the idea a title first.");
    if (typeof text !== "string" || !text.trim()) throw new HttpError(400, "Type an idea first.");
    if (waitsFor !== undefined) this.checkWaitPick(waitsFor, null, projectId);
    if (cardId !== undefined && cardId !== null) {
      if (typeof cardId !== "string" || !UUID.test(cardId)) throw new HttpError(400, "id must be a UUID.");
      if (this.db.getCard(cardId)) throw new HttpError(409, "That idea was already added.");
    }
    const fromChat = chatId === undefined || chatId === null ? null : typeof chatId === "string" ? chatId : "";
    if (fromChat !== null) {
      const chat = this.db.getChat(fromChat);
      if (!chat) throw new HttpError(404, "No such chat.");
      if (chat.projectId !== projectId) throw new HttpError(409, "That chat is about another project.");
      // The chat's form waits on a card Add & start added: a second add would add the idea twice and orphan it. A
      // tool's add touches no form, so it orphans nothing.
      if (origin === "form" && chat.draft?.status === "start-failed") throw new HttpError(409, START_OR_CLOSE);
    }
    return fromChat;
  }

  /** One idea's rows, inside the caller's transaction: the card, and for one from a chat, the copy of its messages. */
  private writeIdea(
    id: string, projectId: string, title: string, text: string, fromChat: string | null, waitsFor: string | null,
  ): void {
    // The idea's own images are the new card's; a refusal rolls the add back (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md).
    this.claimImages(id, text);
    this.db.insertCard({
      id, projectId, title: title.trim(), ideaTitle: title.trim(), ideaText: text.trim(), lane: "ideas",
      state: "needs-you", branch: null, worktreePath: null, brief: null, moveError: null,
      specPath: null, reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null,
      setup: null, port: null, feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false,
      chatId: fromChat, waitsFor,
    });
    if (fromChat === null) return;
    this.copyChat(id, fromChat);
  }

  /**
   * Copies a chat's messages into the card's Ideas chat, inside the caller's transaction, and returns the copies.
   * Messages only, never the hive's notes or error lines; each copy keeps its time and gets an id of its own. Its
   * images are cloned for the card, so deleting the chat leaves the card's copy whole. `after` copies only what came
   * after the copy's newest message: later than its time, or at that same time past the `skip` already copied.
   */
  private copyChat(cardId: string, chatId: string, after?: { at: string; skip: number }): ChatItem[] {
    const copies: ChatItem[] = [];
    let skip = after?.skip ?? 0;
    for (const item of this.db.chatItems(chatId)) {
      if (item.kind !== "message" || (item.from !== "you" && item.from !== "project-chat")) continue;
      if (after && item.at < after.at) continue;
      if (after && item.at === after.at && skip > 0) {
        skip--;
        continue;
      }
      const text = this.images.cloneInto(item.text, { kind: "card", id: cardId });
      const copy: ChatItem = { kind: "message", id: randomUUID(), at: item.at, from: item.from, text };
      this.db.addEvent(cardId, "chat", { from: item.from, text, lane: "ideas" }, copy.id, copy.at);
      copies.push(copy);
    }
    return copies;
  }

  /**
   * The card's copy of its chat catches up: the chat's messages since the copy's newest one are added to its Ideas
   * chat, as `copyChat` copies them at the add (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md, The
   * card's copy catching up). A card from no chat, or whose chat is gone or being deleted, is left as it is. Runs
   * inside the caller's transaction when there is one; the caller sends the returned copies with `emitCopies` once it
   * has committed.
   */
  private catchUpChatCopy(cardId: string): ChatItem[] {
    // Read again: a move's row is stale after its awaits.
    const card = this.db.getCard(cardId);
    const chatId = card?.chatId;
    if (!chatId || !this.db.getChat(chatId) || this.deps.chats?.isDeleting(chatId)) return [];
    const copied = this.db.chatFor(cardId, "ideas")
      .filter((item) => item.kind === "message" && (item.from === "you" || item.from === "project-chat"));
    const newest = copied.at(-1)?.at;
    if (newest === undefined) return this.copyChat(cardId, chatId);
    return this.copyChat(cardId, chatId, { at: newest, skip: copied.filter((item) => item.at === newest).length });
  }

  /** The copied lines of a catch-up, each as the card's `chat.message`, while the card is in Ideas. */
  private emitCopies(cardId: string, copies: ChatItem[]): void {
    if (this.db.getCard(cardId)?.lane !== "ideas") return;
    for (const item of copies) this.deps.hub.emit({ type: "chat.message", cardId, item });
  }

  /**
   * Make it phases: every phase of the chat's list added as an idea in one transaction, phase n + 1 waiting for phase
   * n and phase 1 for `waitsFor`, and the chat's draft closed in the same transaction. With `start`, the draft becomes
   * the idea form's `start-failed` on phase 1 instead, and Start's move on phase 1 runs quietly, as createAndStart
   * runs it (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Make it phases, Adding).
   */
  async createPhases(chatId: string, body: NewPhasesBody, origin: AddOrigin = "form"): Promise<PhasesResponse> {
    const phases = body?.phases;
    if (!Array.isArray(phases) || phases.length === 0) throw new HttpError(400, "Add at least one phase first.");
    const chat = this.db.getChat(chatId);
    if (!chat) throw new HttpError(404, "No such chat.");
    return this.addPhases(chat.projectId, chatId, body, origin);
  }

  /**
   * createPhases' work, from a project: with a chat, as Make it phases adds them; with none, as a card session's
   * make_phases does, which touches no chat (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md).
   */
  private async addPhases(
    projectId: string, chatId: string | null, body: NewPhasesBody, origin: AddOrigin,
  ): Promise<PhasesResponse> {
    const phases = body?.phases;
    if (!Array.isArray(phases) || phases.length === 0) throw new HttpError(400, "Add at least one phase first.");
    const waitsFor = body.waitsFor;
    const start = body.start === true;
    // A phase that waits can't start, so nothing is added.
    if (start && waitsFor !== undefined) this.refuseStartWithWait(projectId, waitsFor);
    phases.forEach((phase, i) => {
      this.checkIdeaAdd(projectId, phase?.title, phase?.text, chatId, undefined, i === 0 ? waitsFor : undefined, origin);
    });
    const ids = phases.map(() => randomUUID());
    this.db.transaction(() => {
      phases.forEach((phase, i) => {
        this.writeIdea(ids[i]!, projectId, phase.title, phase.text, chatId, i === 0 ? waitsFor ?? null : ids[i - 1]!);
      });
      if (origin === "tool" || chatId === null) return;
      const first = phases[0]!;
      this.db.updateChat(chatId, {
        draft: start
          ? { status: "start-failed", kind: "idea", title: first.title.trim(), text: first.text.trim(), reason: "", cardId: ids[0]!, phases: [] }
          : null,
      });
    });
    // Phase 1's add is quiet when it starts: moveCard emits it. The others, and the card phase 1 waits for, are told now.
    for (let i = start ? 1 : 0; i < ids.length; i++) this.emitCard(ids[i]!);
    if (waitsFor !== undefined) this.emitCard(waitsFor);
    let started = false;
    if (start) {
      // In the same tick as the insert, as createAndStart does it: moveCard marks the card moving before its first await.
      const move = this.moveCard(ids[0]!, "refine");
      try {
        await move;
      } catch (error) {
        const card = this.db.getCard(ids[0]!);
        if (card && card.lane === "ideas" && !card.moveError) {
          this.db.updateCard(ids[0]!, { moveError: (error as Error)?.message || String(error) });
          this.emitCard(ids[0]!);
        }
      }
      started = this.requireCard(ids[0]!).lane !== "ideas";
      if (!started && origin === "form" && chatId !== null) {
        this.deps.chats?.ideaStartFailed(chatId, ids[0]!, this.requireCard(ids[0]!).moveError ?? "");
      }
    }
    if (chatId !== null) {
      phases.forEach((phase, i) => {
        this.deps.chats?.phaseMade(chatId, i + 1, phases.length, phase.title.trim(), ids[i]!, i === 0 && started);
      });
    }
    return { cards: ids.map((id) => this.summary(id)) };
  }

  /**
   * Edits an idea's title, text and what it waits for, until Start. `waitsFor` left out keeps the link, null clears it,
   * and an id sets it, checked as an add checks it; the current one is never refused, so a ready idea saves as it is
   * (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Choosing what an idea waits for).
   */
  updateIdea(id: string, body: UpdateIdeaBody): CardSummary {
    const edit = this.checkIdeaEdit(id, body);
    this.db.transaction(() => this.writeIdeaEdit(edit));
    this.emitIdeaEdit(edit);
    return this.summary(id);
  }

  /** updateIdea's checks, in their order: the edit to write, or a refusal. Nothing is written. */
  private checkIdeaEdit(id: string, body: UpdateIdeaBody): IdeaEdit {
    const card = this.db.getCard(id);
    if (!card) throw new HttpError(404, "No such card.");
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!title) throw new HttpError(400, "Give the idea a title first.");
    if (!text) throw new HttpError(400, "Type an idea first.");
    const waitsFor = body?.waitsFor;
    if (waitsFor !== undefined && waitsFor !== null && typeof waitsFor !== "string") {
      throw new HttpError(400, "waitsFor must be a card's id, or null.");
    }
    if (card.lane !== "ideas") throw new HttpError(409, "The idea can only be edited while the card is in Ideas.");
    if (this.moving.has(id)) throw new HttpError(409, "This card is moving. Try again in a moment.");
    const before = card.waitsFor;
    const after = waitsFor === undefined ? before : waitsFor;
    if (after !== null && after !== before) this.checkWaitPick(after, id, card.projectId);
    return { card, title, text, before, after };
  }

  /** updateIdea's writes, inside the caller's transaction. An image the edit drops stays with the card until it's deleted. */
  private writeIdeaEdit({ card, title, text, after }: IdeaEdit): void {
    this.claimImages(card.id, text);
    this.db.updateCard(card.id, { ideaTitle: title, ideaText: text, title, waitsFor: after });
  }

  /** After an edit has committed: the card, and both ends of a changed link. */
  private emitIdeaEdit({ card, before, after }: IdeaEdit): void {
    this.emitCard(card.id);
    // Both ends of a changed link: the old card loses the idea from its waitedBy, the new one gains it.
    if (after !== before) {
      for (const end of [before, after]) if (end !== null && this.db.getCard(end) && !this.hidden(end)) this.emitCard(end);
    }
  }

  // ---------- a project chat's idea tools ----------

  /**
   * The idea tools a project chat's turns are offered (ROLE_TURNS["project-chat"]), bound to the chat, as hiveToolsFor
   * binds a card's (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md). They go the buttons' own ways,
   * so every check and refusal is the page's, and answer in text, never by failing: a refusal is "Not done: <reason>".
   */
  chatTools(chatId: string): HiveTools {
    const names = ROLE_TURNS["project-chat"]?.tools ?? [];
    const answer = async (work: () => string | Promise<string>): Promise<string> => {
      // A late call from a turn that outlived its chat's delete: nothing is made from a chat that's going.
      if (!this.db.getChat(chatId) || this.deps.chats?.isDeleting(chatId)) return "Not done: the chat is being deleted.";
      try {
        return await work();
      } catch (error) {
        return `Not done: ${(error as Error)?.message || String(error)}`;
      }
    };
    return {
      ...(names.includes("list_cards")
        ? { listCards: () => answer(() => this.cardList(this.db.getChat(chatId)!.projectId, { chatId })) }
        : {}),
      ...(names.includes("read_card")
        ? { readCard: (input: { card: string }) => answer(() => this.readCardText(this.db.getChat(chatId)!.projectId, input?.card)) }
        : {}),
      ...(names.includes("make_idea")
        ? { makeIdea: (input: MakeIdeaInput) => answer(() => this.chatMakeIdea(chatId, input)) }
        : {}),
      ...(names.includes("make_phases")
        ? { makePhases: (input: MakePhasesInput) => answer(() => this.chatMakePhases(chatId, input)) }
        : {}),
      ...(names.includes("start_idea")
        ? { startIdea: (input: { card: string }) => answer(() => this.chatStartIdea(chatId, input?.card)) }
        : {}),
      ...(names.includes("edit_idea")
        ? { editIdea: (input: EditIdeaInput) => answer(() => this.chatEditIdea(chatId, input)) }
        : {}),
    };
  }

  /**
   * The project's cards, the bin left out, in board lane order and oldest first within a lane, so Done comes last:
   * what list_cards lists and a box's card list offers (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md).
   */
  private projectCards(projectId: string): CardRow[] {
    const order = new Map(LANES.map((lane, i) => [lane.id, i]));
    return this.db.listCards()
      .filter((card) => card.projectId === projectId && !this.hidden(card.id))
      // Stable, so oldest first within a lane, as listCards returns them.
      .sort((a, b) => order.get(a.lane)! - order.get(b.lane)!);
  }

  /**
   * list_cards: the project's cards (`projectCards`), each with what it waits for, and a Done card with the day it
   * landed (docs/specs/2026-12-14-project-chat-reads-a-card.md, list_cards). For a chat, each card from it is marked
   * "from this chat", and an idea from it still in Ideas comes with its text as it is now, so an edit starts from your
   * own changes on the Ideas page. For a card's session, its own card is marked "this card", and no idea's text comes
   * (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, The tools for card roles).
   */
  private cardList(projectId: string, from: { chatId: string } | { cardId: string }): string {
    const cards = this.projectCards(projectId);
    if (cards.length === 0) return "The project has no cards.";
    const chatId = "chatId" in from ? from.chatId : null;
    const marker = chatId !== null ? "from this chat" : "this card";
    const marked = (card: CardRow) => ("chatId" in from ? card.chatId === from.chatId : card.id === from.cardId);
    const lines = cards.map((card) => {
      const parts = [`- ${card.id}`, `“${card.title}”`, laneName(card.lane)];
      if (marked(card)) parts.push(marker);
      const waited = card.waitsFor ? this.db.getCard(card.waitsFor) : undefined;
      if (waited) parts.push(`waits for ${waited.id} “${waited.title}” (${laneName(waited.lane)})`);
      if (card.lane === "done") {
        const day = this.db.eventsOf(card.id, ["landed"]).at(-1)?.at.slice(0, 10);
        if (day) parts.push(`landed ${day}`);
      }
      const line = parts.join(" · ");
      if (chatId === null || card.chatId !== chatId || card.lane !== "ideas") return line;
      return `${line}\n  Text: ${card.ideaText.replace(/\n/g, "\n  ")}`;
    });
    return [
      "The project's cards, in board order (lane, then oldest first; Done last, on main, so they can't be waited for): " +
        `id · title · lane · ${marker} · what it waits for · the day a Done card landed. read_card reads any card ` +
        "on the list.",
      ...lines,
    ].join("\n");
  }

  /**
   * read_card: one card of the project as text, in a fixed section order with the spec last
   * (docs/specs/2026-12-14-project-chat-reads-a-card.md, What a read returns). It reads the rows the card page reads
   * and writes nothing: no chat item, note or event. A card that's missing, of another project or in the bin is "there's
   * no card <id> in this project."
   */
  private async readCardText(projectId: string, cardId: unknown): Promise<string> {
    const card = typeof cardId === "string" ? this.db.getCard(cardId) : undefined;
    if (!card || card.projectId !== projectId || this.hidden(card.id)) {
      throw new Error(`there's no card ${String(cardId)} in this project.`);
    }
    const cards = this.db.listCards().filter((c) => !this.hidden(c.id));
    const out: string[] = [];
    const section = (title: string, lines: string[]) => out.push(`## ${title}\n${lines.join("\n")}`);
    const list = (items: string[]) => (items.length === 0 ? "(none)" : items.map((i) => `  - ${i}`).join("\n"));

    // Head.
    const head = [`Id: ${card.id}`, `Title: ${card.title}`, `Lane: ${laneName(card.lane)}`];
    if (card.lane !== "ideas" && card.lane !== "done") {
      const stopped = card.state === "needs-you" && this.db.lastChatItem(card.id, card.lane)?.kind === "error";
      head.push(`State: ${card.state === "working" ? "working" : stopped ? "stopped" : "needs you"}`);
    } else {
      head.push("State: none");
    }
    if (card.branch) head.push(`Branch: ${card.branch}`);
    if (card.worktreePath) head.push(`Worktree: ${card.worktreePath}`);
    const waited = card.waitsFor ? this.db.getCard(card.waitsFor) : undefined;
    if (card.waitsFor) {
      head.push(waited
        ? `Waits for: ${waited.id} “${waited.title}” (${laneName(waited.lane)})`
        : `Waits for: ${card.waitsFor} (on main)`);
    }
    const waiting = waitingChain(card.id, cards);
    if (waiting.length > 0) head.push(`Waited for by: ${waiting.map((w) => `${w.id} “${w.title}”`).join(", ")}`);
    section("Card", head);

    // Landed.
    if (card.landed) {
      const day = this.db.eventsOf(card.id, ["landed"]).at(-1)?.at.slice(0, 10);
      section("Landed", [
        `Commit: ${card.landed.commit.slice(0, 7)} ${card.landed.subject}`,
        `Landed on: ${card.landed.base}`,
        ...(day ? [`Landed: ${day}`] : []),
      ]);
    }

    // Parked: the idea, and one line on where the last start is kept. An earlier start's rows aren't read.
    if (card.lane === "ideas" && card.parkedAt) {
      const park = this.db.eventsOf(card.id, ["park"], { all: true }).at(-1);
      if (park) {
        out.push(`## Parked\nParked from ${laneName(park.data.lane)}; that start is kept on branch ` +
          `${park.data.branch ?? "(none)"}, its spec at ${park.data.specPath ?? "(none)"}.`);
      } else {
        out.push("## Parked\nParked; the earlier start isn't read.");
      }
      section("Idea", [`Title: ${card.ideaTitle}`, imagesAsWords(card.ideaText)]);
      return out.join("\n\n");
    }

    section("Idea", [`Title: ${card.ideaTitle}`, imagesAsWords(card.ideaText)]);

    const brief = card.brief;
    section("Brief", brief
      ? [
        `Title: ${brief.title}`, `Problem: ${brief.problem}`, `Who it's for: ${brief.whoItsFor}`,
        `What done looks like:\n${list(brief.whatDoneLooksLike)}`, `Out of scope:\n${list(brief.outOfScope)}`,
        `Open points:\n${list(brief.openPoints)}`,
      ]
      : ["No brief yet."]);

    const plan = card.plan;
    section("Plan", plan
      ? [
        `Steps:\n${list(plan.steps.map((st, i) => `${i + 1}. ${st.title} (chunk: ${st.chunk}): ${st.detail} Check: ${st.check}`))}`,
        `Chunks:\n${list(plan.chunks.map((c) => `${c.name} (${c.model}) owns ${c.owns.join(", ") || "nothing"}`))}`,
        `Tests:\n${list(plan.tests)}`,
      ]
      : ["No plan yet."]);

    // Check's newest round of the current start, never card.check, which a trip back to Build clears.
    const checks = this.db.eventsOf(card.id, ["check"]);
    const round = checks.at(-1)?.data;
    if (!round) {
      section("Check", ["No Check round yet."]);
    } else {
      const bug = (b: { where: string; problem: string }) => `${b.where}: ${b.problem}`;
      const lines = [
        `Summary: ${round.summary}`,
        `Bugs:\n${list((round.bugs ?? []).map(bug))}`,
        `Small bugs:\n${list((round.smallBugs ?? []).map(bug))}`,
        `Reviewer issues:\n${list((round.issues ?? []).map((i: { where: string; problem: string; guess: string }) =>
          `${i.where}: ${i.problem} (built: ${i.guess})`))}`,
      ];
      const tester = testerOf(round.tester);
      if (tester) {
        lines.push(`Tester: ${tester.outcome}${tester.reason ? ` (${tester.reason})` : ""}`);
        if (tester.summary) lines.push(`Tester's summary: ${tester.summary}`);
        for (const b of tester.bullets) lines.push(`  - Bullet ${b.n}, ${b.result}: ${b.text}\n    Evidence: ${b.evidence}`);
        if (tester.mockup) lines.push(`Mockup comparison: ${tester.mockup}`);
      }
      section(`Check round ${round.round ?? checks.length}`, lines);
    }

    const issues = this.db.issuesFor(card.id);
    section("Spec issues", issues.length === 0 ? ["No spec issues yet."] : issues.map((i) => {
      const parts = [
        `- ${i.id} (found in ${laneName(i.foundIn)}, spec section: ${i.where})`, `  Problem: ${i.problem}`,
        `  Built: ${i.guess}`, `  Status: ${i.status}`,
      ];
      if (i.judgment) {
        parts.push(`  Keeper's verdict: ${i.judgment.verdict}, level ${i.judgment.level}. ${i.judgment.reason}`);
      }
      if (i.answer) parts.push(`  Your answer: ${i.answer.choice}${i.answer.words ? `, in your words: ${i.answer.words}` : ""}`);
      return parts.join("\n");
    }));

    const decisions = this.db.decisionsFor(card.id);
    section("Decisions made for you", decisions.length === 0 ? ["No decisions made for you yet."] : decisions.map((d) =>
      `- ${laneName(d.lane)}, ${d.source}: ${d.what}\n  Alternative: ${d.alternative}`));

    // The spec, last.
    const rest = out.join("\n\n");
    return `${rest}\n\n${await this.readCardSpec(card, rest.length)}`;
  }

  /** The Spec section of read_card: where the spec stands, where to read the file, then its text or a summary of it. */
  private async readCardSpec(card: CardRow, otherLength: number): Promise<string> {
    if (!card.specPath) return "## Spec\nNo spec yet.";
    const open = this.openAmendment(card);
    const signedBefore = this.db.eventsOf(card.id, ["spec"]).length > 0;
    let stands: string;
    if (card.lane === "done") stands = "Landed, as it is at the landed commit.";
    else if (card.lane === "spec" && open) {
      stands = `Signed off, now being amended (Amendment ${open.n}): this text may hold changes not signed off yet.`;
    } else if (card.lane === "spec" && signedBefore) {
      stands = "Signed off before, now back in Spec: this text may hold changes not signed off yet.";
    } else if (card.lane === "spec") stands = "A draft: not signed off yet.";
    else stands = "Signed off.";

    let where: string;
    let text: string | null;
    let failure: string | null = null;
    if (card.worktreePath) {
      where = join(card.worktreePath, card.specPath);
      text = readSpec(card.worktreePath, card.specPath).text;
    } else if (card.landed) {
      where = `\`git show ${card.landed.commit}:${card.specPath}\``;
      failure = await this.readLandedSpec(card.id);
      text = this.landedSpec(card)?.text ?? null;
    } else {
      where = card.specPath;
      text = null;
    }
    const path = card.specPath;
    const named = `Path: ${path}\nRead the file: ${where}`;
    if (text === null) {
      const why = failure !== null ? `Git couldn't read it: ${failure}` : "Not written yet.";
      return `## Spec\n${stands}\n${named}\n${why}`;
    }
    if (otherLength + text.length <= READ_LIMIT) return `## Spec\n${stands}\n${named}\n\n${text}`;

    const tooLong = `Too long to read here in full: this is a summary made for this read. The full text is at ${where}`;
    const hash = createHash("sha256").update(text).digest("hex");
    const kept = this.readSummaries.get(card.id);
    let summary = kept?.hash === hash ? kept.summary : null;
    let why: string | null = null;
    if (summary === null) {
      if (!this.deps.summary) why = "There is no summary: this hive can't make one.";
      else if (this.hold.standing()) why = "There is no summary: the plan's usage limit holds.";
      else {
        try {
          summary = await this.deps.summary.summarize(text);
          this.readSummaries.set(card.id, { hash, summary });
        } catch (error) {
          why = `There is no summary: the call failed (${(error as Error)?.message || String(error)}).`;
        }
      }
    }
    if (summary === null) {
      return `## Spec\n${stands}\n${named}\nToo long to read here in full. ${why} The full text is at ${where}`;
    }
    return `## Spec\n${stands}\n${tooLong}\n${named}\n\n${summary}`;
  }

  /**
   * A tool's add refuses an idea this chat already made, whatever lane its card is in, unless it's in the bin: a
   * message that reaches the chat twice must not add its ideas twice. `phases` names the phase that repeats.
   */
  private refuseRepeat(chatId: string, ideas: { title?: unknown; text?: unknown }[], phases: boolean): void {
    const made = this.db.cardsFromChat(chatId).filter((card) => !this.hidden(card.id));
    const trimmed = (words: unknown) => (typeof words === "string" ? words.trim() : "");
    // Compared without image markers on either side, so a repeat with images is still a repeat.
    const words = (text: string) => splitImages(text).words;
    ideas.forEach((idea, i) => {
      const title = trimmed(idea?.title);
      const text = words(trimmed(idea?.text));
      if (!made.some((card) => card.ideaTitle === title && words(card.ideaText) === text)) return;
      throw new HttpError(409, phases
        ? `that idea was already added (phase ${i + 1}, “${title}”). Nothing was added.`
        : "that idea was already added.");
    });
  }

  /**
   * The images a chat's tool names from its scratch folder, as pasted images waiting to be claimed: an SVG is drawn as
   * PNG first (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Into an idea). Any failure refuses the
   * whole call, with the images already added taken back, so nothing is made.
   */
  private async scratchImages(chatId: string, paths: unknown): Promise<string[]> {
    if (paths === undefined || paths === null) return [];
    if (!Array.isArray(paths) || paths.some((p) => typeof p !== "string")) throw new HttpError(400, "images must be a list of paths.");
    if (paths.length > IMAGES_PER_BOX) throw new HttpError(400, `an idea takes at most ${IMAGES_PER_BOX} images.`);
    const ids: string[] = [];
    try {
      for (const path of paths as string[]) {
        const clean = path.trim().replace(/^\.\//, "");
        let target: { root: string; file: string } | undefined;
        try {
          target = this.deps.chats?.scratchFile?.(chatId, clean);
        } catch {
          target = undefined;
        }
        if (!target) throw new HttpError(404, `${path} isn't in your scratch folder.`);
        let bytes: Buffer = readFileSync(join(target.root, target.file));
        if (clean.toLowerCase().endsWith(".svg")) {
          try {
            bytes = await svgToPng(bytes);
          } catch (error) {
            throw new HttpError(400, `${path}: ${(error as Error).message}.`);
          }
        }
        try {
          ids.push(this.images.add(bytes).id);
        } catch (error) {
          throw new HttpError(400, `${path}: ${(error as Error).message}`);
        }
      }
      return ids;
    } catch (error) {
      this.images.discard(ids);
      throw error;
    }
  }

  /** make_idea: Make it an idea's Add, or Add & start with `start`, leaving the chat's form alone. */
  private async chatMakeIdea(chatId: string, input: MakeIdeaInput): Promise<string> {
    this.refuseRepeat(chatId, [input], false);
    const projectId = this.db.getChat(chatId)!.projectId;
    const waitsFor = typeof input?.waitsFor === "string" && input.waitsFor !== "" ? input.waitsFor : undefined;
    const waits = waitsFor ? ` It waits for “${this.db.getCard(waitsFor)?.title ?? waitsFor}”.` : "";
    const ids = await this.scratchImages(chatId, input?.images);
    const text = ids.length && typeof input?.text === "string" ? joinImages(input.text, ids) : input?.text;
    if (input?.start !== true) {
      const card = this.unlinkOnFailure(ids, () => this.createCard(projectId, input?.title, text, chatId, undefined, waitsFor, "tool"));
      return `Made the idea “${card.title}”, id ${card.id}, in Ideas.${waits}`;
    }
    const card = await this.unlinkOnFailure(ids, () => this.createAndStart(projectId, input.title, text, chatId, undefined, waitsFor, "tool"));
    const row = this.db.getCard(card.id);
    if (row && row.lane !== "ideas") return `Made the idea “${row.title}”, id ${row.id}, and started it: it's in ${laneName(row.lane)}.`;
    return `Made the idea “${card.title}”, id ${card.id}, but it didn't start: ${row?.moveError || "the start failed."} ` +
      "It's in Ideas.";
  }

  /** make_phases: Make it phases' Add, phase 1 started with `start`, leaving the chat's form alone. */
  private async chatMakePhases(chatId: string, input: MakePhasesInput): Promise<string> {
    const asked = Array.isArray(input?.phases) ? input.phases : [];
    this.refuseRepeat(chatId, asked, true);
    const waitsFor = typeof input?.waitsFor === "string" && input.waitsFor !== "" ? input.waitsFor : undefined;
    // Every phase's images are read before anything is made: one that fails refuses the whole call.
    const added: string[] = [];
    const phases: { title: string; text: string }[] = [];
    try {
      for (const phase of asked) {
        const ids = await this.scratchImages(chatId, phase?.images);
        added.push(...ids);
        phases.push({ title: phase?.title, text: ids.length && typeof phase?.text === "string" ? joinImages(phase.text, ids) : phase?.text });
      }
    } catch (error) {
      this.images.discard(added);
      throw error;
    }
    const { cards } = await this.unlinkOnFailure(added, () => this.createPhases(chatId, { phases, waitsFor, start: input?.start === true }, "tool"));
    const first = this.db.getCard(cards[0]!.id);
    const started = first !== undefined && first.lane !== "ideas";
    const lines = cards.map((card, i) => `${i + 1}. “${card.title}”, id ${card.id}`);
    const start = input?.start !== true
      ? []
      : started
        ? [`Phase 1 started: it's in ${laneName(first!.lane)}.`]
        : [`Phase 1 didn't start: ${first?.moveError || "the start failed."} It's in Ideas.`];
    return [
      `Made ${cards.length === 1 ? "1 phase" : `${cards.length} phases`} in Ideas, in this order, each waiting for the ` +
        "one before:",
      ...lines,
      ...start,
    ].join("\n");
  }

  /** Runs `work`; when it throws, the images added for it are taken back, since nothing claimed them. */
  private unlinkOnFailure<T>(ids: string[], work: () => T): T {
    const undo = () => this.images.discard(ids);
    let result: T;
    try {
      result = work();
    } catch (error) {
      undo();
      throw error;
    }
    if (result instanceof Promise) return result.catch((error: unknown) => { undo(); throw error; }) as T;
    return result;
  }

  /** The idea a chat's start or change names: it exists, isn't in the bin, and came from this chat. */
  private chatIdea(chatId: string, cardId: unknown): CardRow {
    const card = typeof cardId === "string" ? this.db.getCard(cardId) : undefined;
    if (!card || this.hidden(card.id)) throw new HttpError(404, "No such card.");
    if (card.chatId !== chatId) throw new HttpError(409, "that idea didn't come from this chat.");
    return card;
  }

  /** start_idea: Start, on an idea from this chat that's still in Ideas. Start's own guards answer the rest. */
  private async chatStartIdea(chatId: string, cardId: unknown): Promise<string> {
    const card = this.chatIdea(chatId, cardId);
    if (card.lane !== "ideas") throw new HttpError(409, `“${card.title}” has already started; it's in ${laneName(card.lane)}.`);
    // A failed start answers with what it threw: enterRefine throws the reason it stores, and the card's stored
    // moveError may be an earlier start's.
    await this.moveCard(card.id, "refine");
    const row = this.requireCard(card.id);
    this.deps.chats?.ideaNote(chatId, "Started an idea", row.title, row.id);
    return `Started “${row.title}”, id ${row.id}: it's in ${laneName(row.lane)}.`;
  }

  /**
   * edit_idea: an idea's Edit, on one from this chat while it's in Ideas. A field left out keeps its value. The edit
   * and the catch-up of the card's copy of the chat are one transaction; the chat's note keeps what it replaced.
   */
  private chatEditIdea(chatId: string, input: EditIdeaInput): string {
    const card = this.chatIdea(chatId, input?.card);
    const waitsFor = input?.waitsFor === "" ? null : input?.waitsFor;
    const edit = this.checkIdeaEdit(card.id, {
      title: input?.title ?? card.ideaTitle, text: input?.text ?? card.ideaText, ...(waitsFor !== undefined ? { waitsFor } : {}),
    });
    const titleChanged = edit.title !== card.ideaTitle;
    const textChanged = edit.text !== card.ideaText;
    const linkChanged = edit.after !== edit.before;
    if (!titleChanged && !textChanged && !linkChanged) throw new HttpError(409, "nothing to change.");
    const copies = this.db.transaction(() => {
      this.writeIdeaEdit(edit);
      return this.catchUpChatCopy(card.id);
    });
    this.emitIdeaEdit(edit);
    this.emitCopies(card.id, copies);
    const old = edit.before === null ? null : this.db.getCard(edit.before, { binned: true });
    const waitedFor = edit.before === null ? null : old?.title ?? "a card that's gone";
    this.deps.chats?.ideaNote(chatId, "Changed an idea", edit.title, card.id, {
      ...(titleChanged ? { title: card.ideaTitle } : {}),
      ...(textChanged ? { text: card.ideaText } : {}),
      ...(linkChanged ? { waitedFor } : {}),
    });
    const now = edit.after === null ? null : this.db.getCard(edit.after);
    return [
      `Changed the idea “${edit.title}”, id ${card.id}. What the change replaced, to put back if the person asks:`,
      ...(titleChanged ? [`- title: ${card.ideaTitle}`] : []),
      ...(textChanged ? [`- text: ${card.ideaText}`] : []),
      ...(linkChanged
        ? [`- waits for: ${edit.before === null ? "nothing" : `${edit.before} “${waitedFor}”`} (now: ${
          now ? `${now.id} “${now.title}”` : "nothing"})`]
        : []),
    ].join("\n");
  }

  /** Refuses a pick with 409 and its words (board/waits.ts), or returns. `ideaId` is null for a new idea. */
  private checkWaitPick(pickId: string, ideaId: string | null, projectId: string): void {
    if (typeof pickId !== "string") throw new HttpError(400, "waitsFor must be a card's id.");
    const refusal = waitPickRefusal(pickId, { ideaId, projectId, cards: this.db.listCards(), deleting: this.hiddenIds() });
    if (refusal) throw new HttpError(409, refusal);
  }

  /**
   * Add & start with a Waits for: the pick's own refusal, or Start's, since an idea that waits can't start. Thrown
   * before anything is added.
   */
  private refuseStartWithWait(projectId: string, waitsFor: string): never {
    this.checkWaitPick(waitsFor, null, projectId);
    throw new HttpError(409, startWaitReason(this.db.getCard(waitsFor)!.title));
  }

  /**
   * The cards an idea may wait for (GET /api/projects/:id/wait-options?for=): the project's cards not in Done and not
   * being deleted, in board lane order and oldest first within a lane, without the idea itself. Each is flagged `loop`
   * when picking it would make the ideas wait for each other, by the same check the add and the edit refuse with. The
   * idea's current card stays in the list even once it's in Done, so its picker can show it.
   */
  waitOptions(projectId: string, forId?: string): WaitOptions {
    if (!this.db.getProject(projectId) || this.removingProjects.has(projectId)) throw new HttpError(404, "No such project.");
    const cards = this.db.listCards();
    const idea = forId ? cards.find((card) => card.id === forId && card.projectId === projectId) : undefined;
    if (forId && (!idea || this.hidden(forId))) throw new HttpError(404, "No such card.");
    const current = idea?.waitsFor ?? null;
    const order = new Map(LANES.map((lane, i) => [lane.id, i]));
    const hidden = this.hiddenIds();
    const options = cards
      .filter((card) => card.projectId === projectId && card.id !== forId && !this.hidden(card.id))
      .filter((card) => card.lane !== "done" || card.id === current)
      // Stable, so oldest first within a lane, as listCards returns them.
      .sort((a, b) => order.get(a.lane)! - order.get(b.lane)!)
      .map((card) => ({
        id: card.id, title: card.title, lane: card.lane,
        loop: idea !== undefined
          && waitPickRefusal(card.id, { ideaId: idea.id, projectId, cards, deleting: hidden }) === LOOP,
      }));
    return { options };
  }

  /** Cards landing on main right now, one per project at most: what Update would undo (update.ts). */
  landingCount(): number {
    return this.landingProjects.size;
  }

  /**
   * Every card waiting for you, the one waiting longest first, each with what it wants
   * (docs/specs/2026-11-27-for-you.md). A card being deleted is already gone.
   */
  forYou(): ForYouResponse {
    const projects = new Map(this.db.listProjects().map((p) => [p.id, p]));
    const items = this.db
      .listCards()
      .map((card) => ({ card, link: waitLink(card, (id) => this.db.getCard(id)) }))
      .filter(({ card, link }) => waitsForYou(card, link) && !this.hidden(card.id))
      .map(({ card, link }): ForYouItem => {
        const pending = this.db.openPendingFor(card.id)?.item ?? null;
        const lastChat = this.resolveWait(card, this.db.lastChatItem(card.id, card.lane) ?? null);
        const spec = card.lane === "spec" ? this.refreshSpec(card.id) : null;
        const { kind, text } = whatItWants({
          lane: card.lane, pending, lastChat: lastChat ?? undefined, review: spec?.review ?? null,
          turnStatus: card.turnStatus, waitsFor: link, paused: card.paused, skippedTryIt: card.skippedTryIt,
        });
        // The Ship plan is never read here: it needs git on every reload, and the confirm row reads it instead.
        const input: LaneActionInput = {
          lane: card.lane,
          turnRunning: this.anyTurnRunning(card.id),
          pending: pending !== null,
          lastChat,
          spec: spec ? { review: spec.review, hasText: spec.text !== null } : null,
          landing: this.landingProjects.get(card.projectId) === card.id,
          shipPlan: null,
          queuePlace: this.summaryOf(card).queuePlace,
          hasFeedback: false,
          sendBack: card.sendBack !== null,
          mockup: this.mockupInfo(card),
          waiting: this.isWaiting(card),
          turnStatus: card.turnStatus,
          waitsFor: link,
          branch: card.branch,
          paused: card.paused,
          signedOff: this.signedOff(card.id),
        };
        return {
          card: this.summaryOf(card),
          projectName: projects.get(card.projectId)?.name ?? "",
          projectColor: projects.get(card.projectId)?.color ?? "blue",
          projectIcon: projects.get(card.projectId)?.icon ?? null,
          since: card.waitingSince,
          kind,
          text,
          pending: kind === "question" || kind === "permission" ? pending : null,
          actions: forYouActions(kind, input),
          app: card.lane === "tryit" ? entryApp(card, this.apps.status(card.id)) : null,
          mockup: card.lane === "mockup" ? input.mockup ?? null : null,
          whatYouGet: entryWhatYouGet(card.lane, card.brief, spec),
          idea: card.lane === "ideas" ? card.ideaText : null,
        };
      });
    // listCards is oldest card first, and the sort is stable, so equal times keep that order.
    items.sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : 0));
    // A project chat whose question waits, the notifier's rule too: Home lists it and its count counts it
    // (docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md, The backend).
    const chats: ForYouChat[] = [];
    for (const row of this.db.listChats()) {
      if (row.pending?.kind !== "question" || this.deps.chats?.isDeleting(row.id)) continue;
      const project = projects.get(row.projectId);
      if (!project) continue;
      chats.push({
        chat: { id: row.id, projectId: row.projectId, title: row.title },
        projectName: project.name,
        projectColor: project.color,
        projectIcon: project.icon ?? null,
        since: row.pendingSince ?? row.updatedAt,
        text: questionLine(row.pending.questions),
        pending: row.pending,
      });
    }
    chats.sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : 0));
    return { items, chats };
  }

  async moveCard(id: string, lane: Lane): Promise<CardSummary> {
    const card = this.requireCard(id);
    if (!canMove(card.lane, lane)) throw new HttpError(409, `A card can't move from ${card.lane} to ${lane} yet.`);
    // Start, the drag and Add & start all come here: an idea that waits stays in Ideas, with no moveError and no
    // worktree (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Key decisions).
    const link = waitLink(card, (named) => this.db.getCard(named));
    if (card.lane === "ideas" && stillWaits(link)) throw new HttpError(409, startWaitReason(link!.title!));
    return this.oneMoveAtATime(id, () => this.enterRefine(card, lane));
  }

  /** A second move while the first is still running would trip over what the first just made. */
  private async oneMoveAtATime<T>(id: string, move: () => Promise<T>): Promise<T> {
    if (this.moving.has(id)) throw new HttpError(409, "This card is already moving.");
    this.moving.add(id);
    try {
      return await move();
    } finally {
      this.moving.delete(id);
    }
  }

  private async enterRefine(card: CardRow, lane: Lane): Promise<CardSummary> {
    const id = card.id;
    const project = this.db.getProject(card.projectId)!;

    // The lane changes only once the worktree exists; a git failure leaves the card in Ideas.
    let worktree: { worktreePath: string; branch: string };
    try {
      await this.deps.git.ensureWorktreesExcluded(project.path);
      // The hive's one base: a fetched origin/main, or main without a remote (docs/specs/2026-11-27-ship-lane.md).
      const base = await this.deps.git.mainBase(project.path);
      worktree = await this.deps.git.createCardWorktree(project.path, await this.startSlug(project.path, card), base.ref);
    } catch (error) {
      this.db.updateCard(id, { moveError: (error as Error).message });
      this.emitCard(id);
      throw new HttpError(409, (error as Error).message);
    }
    // Load the role before the lane changes, so a broken role file leaves the card in Ideas instead of in Refine
    // with no session to talk to.
    let role: Role;
    try {
      role = this.deps.role(LANE_ROLE.refine!);
    } catch (error) {
      this.db.updateCard(id, { moveError: (error as Error).message });
      this.emitCard(id);
      throw new HttpError(500, (error as Error).message);
    }
    // The card's copy of its chat catches up on every start, whoever started it, so the product owner's first message
    // reads the whole talk (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md, The card's copy catching up).
    this.emitCopies(id, this.catchUpChatCopy(id));
    this.db.updateCard(id, { lane, branch: worktree.branch, worktreePath: worktree.worktreePath, moveError: null });
    // A chat form waiting to start this card closes, whoever started it (docs/specs/2026-11-30-add-start-in-new-idea.md).
    if (card.chatId) this.deps.chats?.ideaStarted(card.chatId, id);

    const sessionId = randomUUID();
    this.db.insertSession({ id: sessionId, cardId: id, lane, role: LANE_ROLE.refine!, kind: role.kind });
    this.startTurn(id, sessionId,
      refineFirstMessage(project.name, card.ideaTitle, card.ideaText, this.db.chatFor(id, "ideas"), this.earlierCard(card)));
    // The worktree is set up in the background while you chat (docs/specs/2026-11-27-worktree-setup-and-try-it.md).
    void this.startSetup(id).catch((error: unknown) => this.log(`Setting up card ${id} failed: ${String(error)}`));
    return this.summary(id);
  }

  /**
   * The slug a start's worktree and branch take: the card's own for a first start, and for a card parked n times that
   * slug plus `-<n+1>`, or the next number whose branch and folder are both free, so an old branch is never reused or
   * overwritten. The title is the idea's, reset at Park and editable since
   * (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, Starting again).
   */
  private async startSlug(root: string, card: CardRow): Promise<string> {
    const slug = this.deps.git.cardSlug(card.title, card.id);
    const parks = this.db.eventsOf(card.id, ["park"], { all: true }).length;
    if (parks === 0) return slug;
    for (let n = parks + 1; ; n++) {
      const next = `${slug}-${n}`;
      const taken = existsSync(join(root, ".claude", "worktrees", next)) || (await this.deps.git.hasBranch(root, `hive/${next}`));
      if (!taken) return next;
    }
  }

  /** Every branch a card's Parks kept, oldest first and each once: Delete removes them too. */
  private parkedBranches(cardId: string): string[] {
    const branches = this.db.eventsOf(cardId, ["park"], { all: true })
      .map((e) => e.data?.branch)
      .filter((b): b is string => typeof b === "string" && b.length > 0);
    return [...new Set(branches)];
  }

  /**
   * Good: Refine → Mockup, or straight to Spec with `skipMockup`; Mockup → Spec, keeping the mockup or not
   * (docs/specs/2026-11-28-mockup-lane-and-designer-role.md, Into Mockup and Out of Mockup).
   */
  async good(cardId: string, body: GoodBody = {}): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    if (card.lane === "mockup") return this.leaveMockup(cardId, body ?? {});
    if (body?.skipMockup !== undefined && typeof body.skipMockup !== "boolean") {
      throw new HttpError(400, "skipMockup must be true or false.");
    }
    const to = laneAfter(card.lane, body?.skipMockup ? "skip-mockup" : "good");
    if (!to) throw new HttpError(409, "Good moves a card on from Refine or Mockup.");
    if (this.anyTurnRunning(cardId) || this.db.openPendingFor(cardId)) {
      throw new HttpError(409, "Wait for the product owner to finish.");
    }
    if (to === "spec") {
      const spec = this.prepareSpec();
      return this.oneMoveAtATime(cardId, async () => {
        // A card that had a mockup keeps it as Don't keep would: the folder stays for the spec writer
        // (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md, Coming back into a lane).
        const mockup = this.requireCard(cardId).mockup;
        if (mockup) this.db.updateCard(cardId, { mockup: { ...mockup, kept: false } });
        this.enterSpec(cardId, spec);
        if (mockup) this.emitMockup(cardId);
        return this.summary(cardId);
      });
    }
    // Load the designer's role before anything changes, so a missing or broken file leaves the card in Refine.
    let role: Role;
    try {
      role = this.deps.role(LANE_ROLE.mockup!);
    } catch (error) {
      throw new HttpError(500, `The designer's role can't be loaded: ${(error as Error).message}`);
    }
    return this.oneMoveAtATime(cardId, async () => {
      const worktree = card.worktreePath!;
      // The folder is named after the worktree, the same slug as the branch hive/<card>. Git can't see it while it's
      // empty, so making it early leaves nothing on the branch.
      // A card that went back to Refine after its mockup resumes the same designer, with the mockup it has
      // (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md, Coming back into a lane).
      const now = this.requireCard(cardId);
      const designer = this.db.getSessionFor(cardId, "mockup", LANE_ROLE.mockup!);
      const folder = designer && now.mockup ? now.mockup.folder : `docs/mockups/${basename(worktree)}`;
      try {
        if (!existsSync(join(worktree, folder))) mkdirSync(join(worktree, folder), { recursive: true });
      } catch (error) {
        throw new HttpError(409, `The mockup folder couldn't be made: ${(error as Error).message}`);
      }
      if (designer && now.mockup) {
        this.db.updateCard(cardId, { lane: to, mockup: { ...now.mockup, kept: null } });
        this.db.updateSession(designer.id, { backNote: null });
        this.emitMockup(cardId);
        this.startTurn(cardId, designer.id, this.designerResumeMessage(cardId));
        return this.summary(cardId);
      }
      this.db.updateCard(cardId, { lane: to, mockup: { folder, current: null, kept: null } });
      const sessionId = randomUUID();
      this.db.insertSession({ id: sessionId, cardId, lane: to, role: LANE_ROLE.mockup!, kind: role.kind });
      this.emitMockup(cardId);
      this.startTurn(cardId, sessionId, this.designerFirstMessage(cardId));
      return this.summary(cardId);
    });
  }

  /** Mockup → Spec: Keep commits the mockup's folder on the card's branch; Don't keep leaves it until sign-off. */
  private async leaveMockup(cardId: string, body: GoodBody): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    if (laneAfter(card.lane, "good") !== "spec") throw new HttpError(409, "Good moves a card on from Mockup to Spec.");
    if (typeof body.keep !== "boolean") throw new HttpError(400, "Say whether to keep the mockup: keep must be true or false.");
    if (this.anyTurnRunning(cardId) || this.db.openPendingFor(cardId)) {
      throw new HttpError(409, "Wait for the designer to finish.");
    }
    const keep = body.keep;
    if (keep) this.refuseUnkeepable(card);
    const spec = this.prepareSpec();
    return this.oneMoveAtATime(cardId, async () => {
      const now = this.requireCard(cardId);
      if (keep) await this.commitMockup(now);
      this.db.updateCard(cardId, { mockup: { ...now.mockup!, kept: keep } });
      this.enterSpec(cardId, spec);
      this.emitMockup(cardId);
      return this.summary(cardId);
    });
  }

  /**
   * Keep, at Good or after all in Spec, needs a named mockup, and an HTML one needs pages in its folder. A link needs
   * no files: Keep writes its README.
   */
  private refuseUnkeepable(card: CardRow): void {
    const mockup = card.mockup;
    if (!mockup?.current) throw new HttpError(409, "There's no mockup to keep: the designer hasn't named one.");
    if (mockup.current.kind === "pages" && this.mockupFiles(card).length === 0) {
      throw new HttpError(409, `There's nothing to keep: ${mockup.folder}/ is empty.`);
    }
  }

  /**
   * Keep it after all: Keep, done later. It commits a mockup you didn't keep while the card is in Spec, and refuses
   * what Keep refuses. It touches only the mockup's folder, so it neither waits for the spec writer nor starts a turn.
   */
  async keepMockup(cardId: string): Promise<void> {
    const check = (card: CardRow) => {
      if (card.lane !== "spec") throw new HttpError(409, "Keep it after all works while the card is in Spec.");
      if (!card.mockup || card.mockup.kept === null) throw new HttpError(409, "This card has no mockup to keep.");
      if (card.mockup.kept) throw new HttpError(409, "The mockup is already kept.");
      this.refuseUnkeepable(card);
    };
    check(this.requireCard(cardId));
    await this.oneMoveAtATime(cardId, async () => {
      const card = this.requireCard(cardId);
      check(card);
      await this.commitMockup(card);
      this.db.updateCard(cardId, { mockup: { ...card.mockup!, kept: true } });
      this.emitMockup(cardId);
      this.addNote(cardId, "spec", `The mockup is kept after all, at ${card.mockup!.folder}/.`);
    });
  }

  /**
   * Commits the mockup's folder alone as `Mockup: <title>`. A Claude Design link gets a README.md with its link
   * first, in a folder made again if it's gone. What an earlier sign-off put in the folder's `.gitignore` goes
   * first, or git would refuse to add it. A git error refuses the move.
   */
  private async commitMockup(card: CardRow): Promise<void> {
    const { folder, current } = card.mockup!;
    const worktree = card.worktreePath!;
    try {
      unignoreMockup(join(worktree, folder));
      if (current?.kind === "link") writeMockupReadme(join(worktree, folder), card.title, current.url);
      await this.deps.git.commitFile(worktree, folder, `Mockup: ${card.title}`);
    } catch (error) {
      throw new HttpError(409, `The mockup couldn't be committed: ${(error as Error).message}`);
    }
  }

  /**
   * What entering Spec needs, checked before anything moves: the spec format (format.md for the writer, review.md for
   * the review gate later) and the spec writer's role.
   */
  private prepareSpec(): { options: TurnOptions; role: Role } {
    const options = this.turnOptions(LANE_ROLE.spec!); // reads format.md: a missing one refuses here, before the move
    this.formatFile("review.md"); // the review gate needs it later; refuse now rather than in the middle of Spec
    return { options, role: this.deps.role(LANE_ROLE.spec!) };
  }

  /** Into Spec: the spec writer's session and its first turn, and the watch on the spec. Run inside oneMoveAtATime. */
  private enterSpec(cardId: string, { options, role }: { options: TurnOptions; role: Role }): void {
    const card = this.requireCard(cardId);
    const specPath = specPathFor(card.worktreePath!, card.brief?.title || card.title, (this.deps.today ?? localDate)());
    this.db.updateCard(cardId, { lane: "spec", specPath, reviewedSpecHash: null, reviewApplying: false, signoffAfterReview: false });
    const sessionId = randomUUID();
    this.db.insertSession({ id: sessionId, cardId, lane: "spec", role: LANE_ROLE.spec!, kind: role.kind });
    this.watchSpec(cardId);
    this.startTurn(cardId, sessionId, this.specFirstMessage(cardId, specPath), options);
  }

  /**
   * Spec → Plan, only while the spec on disk is the text the last finished review produced, or, during an amendment,
   * the text its spec writer vouched for when it skipped the review. `auto` is an amendment signing off on its own
   * (docs/specs/2026-11-28-try-it-send-back.md). Every sign-off, yours or the hive's own, reads the card's Pause before
   * the planner at the move: with it on, the card waits in Plan, paused, with the planner not started until Resume
   * (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md, docs/specs/2026-12-03-pause-before-build.md).
   */
  async signoff(cardId: string, opts: { auto?: boolean } = {}): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    const to = laneAfter(card.lane, "signoff");
    if (!to || !card.specPath) throw new HttpError(409, "Sign off moves a card on from Spec.");
    if (this.anyTurnRunning(cardId)) throw new HttpError(409, "Wait for the running turn to finish.");
    this.refuseWhileWaiting(card);
    if (card.reviewApplying) throw new HttpError(409, "The review wasn't finished. Retry it first.");
    const amendment = this.openAmendment(card);
    const { hash } = readSpec(card.worktreePath!, card.specPath);
    const reviewed = !!card.reviewedSpecHash && hash === card.reviewedSpecHash;
    const skipped = !!amendment?.skippedHash && hash === amendment.skippedHash;
    if (!reviewed && !skipped) {
      if (!card.reviewedSpecHash && !amendment?.skippedHash) throw new HttpError(409, "Run the review first.");
      this.refreshSpec(cardId);
      throw new HttpError(409, "The spec changed since the review. Review it again first.");
    }
    return this.oneMoveAtATime(cardId, async () => {
      try {
        await this.deps.git.commitFile(card.worktreePath!, card.specPath!,
          amendment ? `Spec: ${card.title}, amendment ${amendment.n}` : `Spec: ${card.title}`);
      } catch (error) {
        throw new HttpError(409, (error as Error).message);
      }
      // A mockup you didn't keep was never committed. It stays in the worktree for the build to read, and git ignores
      // it from now on, before Build's checkpoint (`git add -A`) could commit it. A Keep that git or a hook refused left
      // it staged, which `.gitignore` doesn't touch, so it's unstaged first. A failure refuses sign-off
      // (docs/changelog/2026-12-22-unkept-mockup-stays-for-the-build.md). The spec commit above finds nothing to do on
      // the next try.
      const mockup = this.requireCard(cardId).mockup;
      if (mockup?.kept === false && existsSync(join(card.worktreePath!, mockup.folder))) {
        try {
          await this.deps.git.unstage(card.worktreePath!, mockup.folder);
          ignoreMockup(join(card.worktreePath!, mockup.folder));
        } catch (error) {
          throw new HttpError(409,
            `The mockup you didn't keep couldn't be kept out of git in ${mockup.folder}/: ${(error as Error).message}`);
        }
      }
      // An amendment's planner plans only what's left, from the spec's diff since the amendment started. It's read
      // whatever the switch says, since the switch is read only at the move; a pause drops it, and Resume reads it again.
      let diff: string | null = null;
      if (amendment) {
        try {
          diff = await this.deps.git.diffFile(card.worktreePath!, amendment.base, card.specPath!);
        } catch (error) {
          throw new HttpError(409, `The amendment's changes couldn't be read: ${(error as Error).message}`);
        }
      }
      this.watch.unwatch(cardId);
      // The hive's copy of the spec as this Spec visit leaves it, written with the move, so a Done card keeps every
      // version it signed off (docs/specs/2026-12-01-a-card-s-lane-history-with-times.md, The spec of a Spec visit).
      const { text } = readSpec(card.worktreePath!, card.specPath!);
      // Keeper fix rounds count from sign-off (docs/specs/2026-11-28-spec-keeper.md, After the batch).
      // The move ends a Review & sign off request in the same update (docs/specs/2026-11-29-review-sign-off.md).
      // Pause before the planner is read here, after the last await and in the same synchronous step as the move: a
      // flip while the spec committed still counts, and one after the move is refused, since the card is in Plan. The
      // pause lands with the lane, so a restart can't leave a half-paused card; needs-you restarts waitingSince, and
      // the lane change turns the switch off.
      const pause = this.requireCard(cardId).pauseBeforePlanner;
      this.db.transaction(() => {
        this.db.updateCard(cardId, {
          lane: to, keeperRounds: 0, signoffAfterReview: false, ...(pause ? { paused: true, state: "needs-you" as const } : {}),
        });
        if (text !== null) this.db.addEvent(cardId, "spec", { path: card.specPath!, text }, randomUUID());
      });
      if (amendment) {
        this.db.updateAmendment(amendment.id, { step: "plan", signedOff: opts.auto ? "auto" : "you", reviewed });
        if (opts.auto) {
          this.addNote(cardId, "spec", `Amendment ${amendment.n} signed off on its own, ` +
            (reviewed ? "reviewed." : `review skipped: ${sentence(amendment.reason ?? "the spec writer saw no need")}`));
        }
      } else if (opts.auto) {
        // Outside an amendment, only a Review & sign off request signs off by itself: set by Review & sign off, or by
        // your Send & sign off answer, read from the card as it was before the move
        // (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md, The sign-off note and the Review bar).
        this.addNote(cardId, "spec", card.signoffAfterAnswers
          ? "Signed off by itself after your answers."
          : "Signed off by itself: the review asked you nothing.");
      }
      if (pause) {
        // In Plan now, so the note reaches the page live (addChat emits only for the card's lane). It names the switch,
        // since a sign-off you didn't press can pause too.
        this.addNote(cardId, "plan",
          "Signed off and paused: Pause before the planner was on. The planner starts when you press Resume.");
        this.emitCard(cardId);
        return this.summary(cardId);
      }
      // The move ends once main is in and the planner's turn has started, so nothing moves the card meanwhile.
      await this.startPlanner(cardId, amendment && diff !== null ? { amendment, diff } : null);
      return this.summary(cardId);
    });
  }

  /**
   * Sign off from the page. It takes no options: a page left open from before Pause before the planner still sends
   * Sign off & pause's `{ pause }`, and signing off on it would start the planner, the opposite of what was pressed
   * (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md, Sign-off).
   */
  async signoffFromPage(cardId: string, body: unknown = {}): Promise<CardSummary> {
    if (body !== null && typeof body === "object" && "pause" in body) {
      throw new HttpError(400, "Reload the page: pausing is now the Pause before the planner switch.");
    }
    return this.signoff(cardId);
  }

  /**
   * Pause before the planner, set in Spec (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md, The switch
   * on the card). Nothing but the lane refuses it: not a running turn, a review, an open question, the spec writer
   * waiting or a wait for Claude's API. It doesn't take oneMoveAtATime: sign-off reads the switch at its move, so a
   * flip during a sign-off counts until the move, and is refused after it.
   */
  setPauseBeforePlanner(cardId: string, on: unknown): CardSummary {
    const card = this.requireCard(cardId);
    if (typeof on !== "boolean") throw new HttpError(400, "on must be true or false.");
    if (card.lane !== "spec") throw new HttpError(409, "Pause before the planner is set in Spec.");
    this.db.updateCard(cardId, { pauseBeforePlanner: on });
    this.emitCard(cardId);
    return this.summary(cardId);
  }

  /**
   * Resume a paused card: the rest of sign-off, the planner started as sign-off would have started it, an amendment's
   * diff read again (docs/specs/2026-12-03-pause-before-build.md, Resume). While the limit hold stands, startTurn holds
   * the planner back as after any sign-off.
   */
  async resume(cardId: string): Promise<CardSummary> {
    const before = this.requireCard(cardId);
    if (before.lane !== "plan" || !before.paused) throw new HttpError(409, "Only a paused card in Plan can resume.");
    return this.oneMoveAtATime(cardId, async () => {
      const card = this.requireCard(cardId);
      if (card.lane !== "plan" || !card.paused) throw new HttpError(409, "Only a paused card in Plan can resume.");
      const amendment = this.openAmendment(card);
      let diff: string | null = null;
      if (amendment?.step === "plan") {
        try {
          diff = await this.deps.git.diffFile(card.worktreePath!, amendment.base, card.specPath!);
        } catch (error) {
          throw new HttpError(409, `The amendment's changes couldn't be read: ${(error as Error).message}`);
        }
      }
      // A broken role file leaves the card paused, rather than resumed with no planner to run.
      if (!this.db.getSessionFor(cardId, "plan", LANE_ROLE.plan!)) {
        try {
          this.deps.role(LANE_ROLE.plan!);
        } catch (error) {
          throw new HttpError(409, (error as Error).message);
        }
      }
      this.db.updateCard(cardId, { paused: false });
      this.addNote(cardId, "plan", "Resumed. The planner starts.");
      await this.startPlanner(cardId, amendment && diff !== null ? { amendment: this.db.getAmendment(amendment.id)!, diff } : null);
      return this.summary(cardId);
    });
  }

  /**
   * A blocked plan or build goes back to the spec writer with its reason; a new review and sign-off follow. A build's
   * partial work is committed first, after aborting an unfinished merge of main, which the next Build merges again. A
   * paused card goes back with no turn started: only you know what to change
   * (docs/specs/2026-12-03-pause-before-build.md, Back to Spec from a pause).
   */
  /**
   * Back to Refine, from Mockup or Spec, and Back to Mockup, from Spec: one step back before the card's first sign-off,
   * keeping its brief, chats, mockup folder and worktree (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md).
   * Leaving Spec drops the draft spec, and undoes Keep's commit when the mockup was kept. No turn starts: the earlier
   * session's next turn opens with a back note.
   */
  async goBack(cardId: string, to: "refine" | "mockup"): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    const from = card.lane;
    const action = to === "refine" ? "back-to-refine" : "back-to-mockup";
    if (laneAfter(from, action) !== to) {
      throw new HttpError(409, to === "refine"
        ? "Only a card in Mockup or Spec goes back to Refine." : "Only a card in Spec goes back to Mockup.");
    }
    this.refuseWhileWaiting(card);
    const who = from === "mockup" ? "designer" : "spec writer";
    // The review first: its own turn, and the writer's applying it, count as running turns too.
    if (this.reviews.has(cardId) || card.reviewApplying) throw new HttpError(409, "Wait for the review to finish.");
    if (this.anyTurnRunning(cardId) || this.db.openPendingFor(cardId)) throw new HttpError(409, `Wait for the ${who} to finish.`);
    if (this.signedOff(cardId)) throw new HttpError(409, "Only a card that hasn't been signed off goes back to Refine or Mockup.");
    if (to === "mockup" && !card.mockup) {
      throw new HttpError(409, "This card skipped Mockup. Go back to Refine and say Good · on to Mockup.");
    }
    return this.oneMoveAtATime(cardId, async () => {
      const now = this.requireCard(cardId);
      const fromSpec = from === "spec";
      let keepUndone = false;
      if (fromSpec) {
        // Git first, each step safe to repeat: a failure refuses the move with the card in Spec, its spec still watched,
        // and `kept` saying what git now holds, so a second press finishes what this one started.
        const worktree = now.worktreePath!;
        try {
          if (now.mockup?.kept) {
            await this.deps.git.takeBackMockup(worktree, now.mockup.folder, now.title);
            keepUndone = true;
            this.db.updateCard(cardId, { mockup: { ...now.mockup, kept: null } });
          }
          if (now.specPath) await this.deps.git.dropSpecFile(worktree, now.specPath, now.title);
        } catch (error) {
          this.emitMockup(cardId);
          throw new HttpError(409, `The card couldn't go back: ${(error as Error).message}`);
        }
        this.watch.unwatch(cardId);
        this.lastSpec.delete(cardId);
      }
      const mockup = this.requireCard(cardId).mockup;
      const leaving = `${LANE_ACTION_LABEL[action]}.${fromSpec ? " The draft spec is dropped." : ""}`;
      this.db.transaction(() => {
        // The note in the lane being left is what History reads as the next visit's cause.
        this.db.addEvent(cardId, "chat", { from: "hive", text: leaving, lane: from }, randomUUID());
        // What Good · on to Mockup's resumed designer is told (designerResumeMessage).
        this.db.addEvent(cardId, "go-back", { from, to, specDropped: fromSpec, keepUndone }, randomUUID());
        // The lane change clears every unread back note and pending retry, the spec writer's included.
        this.db.updateCard(cardId, {
          lane: to, state: "needs-you", turnStatus: null, moveError: null,
          ...(fromSpec ? {
            specPath: null, reviewedSpecHash: null, reviewApplying: false, signoffAfterReview: false,
            signoffAfterAnswers: false, mockup: mockup ? { ...mockup, kept: null } : null,
          } : {}),
        });
        const session = this.db.getSessionFor(cardId, to, LANE_ROLE[to]!);
        if (session) this.db.updateSession(session.id, { backNote: backNote(from, to, keepUndone) });
      });
      this.addNote(cardId, to, `Back from ${laneName(from)}. Write to the ${to === "refine" ? "product owner" : "designer"}, ` +
        "or say Good again.");
      this.emitCard(cardId);
      this.emitMockup(cardId);
      return this.summary(cardId);
    });
  }

  async backToSpec(cardId: string): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    const from = card.lane;
    const to = laneAfter(from, "back-to-spec");
    if (!to) throw new HttpError(409, "Only a card in Plan, Build or Check can go back to Spec.");
    this.refuseWhileWaiting(card);
    // A Send back whose pick failed: your stored words go to Spec, as an amendment.
    if (from === "tryit") {
      this.requireOffered(cardId, "tryit", "back-to-spec");
      return this.feedback(cardId, { text: card.sendBack?.text ?? "", lane: "spec" });
    }
    const who = from === "build" ? "developer" : from === "check" ? "spec keeper" : "planner";
    if (this.anyTurnRunning(cardId)) throw new HttpError(409, `Wait for the ${who} to finish.`);
    const paused = from === "plan" && card.paused;
    const last = this.db.lastChatItem(cardId, from);
    if (!paused && (!last || last.kind !== "error" || !last.actions.includes("back-to-spec"))) {
      throw new HttpError(409, from === "check"
        ? "Only a card the spec keeper stopped goes back to Spec from Check."
        : `Only a blocked ${from === "build" ? "build" : "plan"} goes back to Spec.`);
    }
    const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!);
    if (!writer) throw new HttpError(409, "This card has no spec writer to go back to.");
    // The keeper stopped the card on a severe issue: its own finding goes back to it, as the spec writer.
    const severe = this.db.issuesFor(cardId).some((i) => i.status === "severe");
    // An open amendment stays open: this trip back to Spec is part of it (docs/specs/2026-11-28-try-it-send-back.md).
    const amendment = this.openAmendment(card);
    return this.oneMoveAtATime(cardId, async () => {
      if (from === "check") await this.stopCardServers(cardId, "check");
      if (from === "build") {
        const worktree = card.worktreePath!;
        try {
          await this.stopCardServers(cardId, "build");
          if (await this.deps.git.mergeInProgress(worktree)) await this.deps.git.abortMerge(worktree);
          await this.deps.git.commitAll(worktree, `Build (unfinished): ${card.title}`);
        } catch (error) {
          throw new HttpError(409, `The build's partial work couldn't be committed: ${(error as Error).message}`);
        }
      }
      // Every issue not yet settled is settled in Spec: the spec writer gets them, and none is judged or asked after
      // the new sign-off (docs/specs/2026-11-28-spec-keeper.md, After the batch).
      const settled = this.db.issuesFor(cardId).filter((i) => UNSETTLED.includes(i.status));
      const open = this.db.openPendingFor(cardId);
      const question = open?.item.kind === "question" && open.item.issueIds ? open : null;
      // Stored Try it feedback goes with it: the developer's reason carries it to the spec writer, and after the new
      // sign-off the developer must get the new plan. During an amendment your words stay for the developer, who gets
      // them with the amendment's plan.
      this.db.transaction(() => {
        this.db.setIssueStatus(settled.map((i) => i.id), "settled");
        if (question) this.db.setPendingAnswer(question.id, { withdrawn: true });
        this.db.updateCard(cardId, {
          lane: to, reviewedSpecHash: null, reviewApplying: false, signoffAfterReview: false, shipAfterCheck: false,
          judging: null, ...(amendment ? {} : { feedback: null, keeperFixes: null }),
        });
      });
      if (question) this.deps.hub.emit({ type: "pending.updated", cardId, pending: null });
      this.watchSpec(cardId);
      if (paused) {
        // The amendment's own summary, review and reason stay: only its sign-off is undone, so Sign off waits for a
        // new review. You pulled the card back to change it, so the amendment is taken over and Sign off is yours: it
        // won't sign off on its own after a fresh review (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md,
        // Back to Spec from a pause).
        if (amendment) {
          this.db.updateAmendment(amendment.id, { step: "spec", skippedHash: null, signedOff: null, reviewed: false, takenOver: true });
        }
        this.addNote(cardId, "spec", (amendment ? `Back to Spec, still Amendment ${amendment.n}. ` : "") +
          "Back to Spec from the pause. Tell the spec writer what to change. The spec needs a new review and sign-off.");
        this.emitCard(cardId);
        return this.summary(cardId);
      }
      if (!last || last.kind !== "error") throw new Error("Back to Spec needs the error line it was offered on.");
      if (amendment) {
        this.db.updateAmendment(amendment.id, { summary: null, review: null, reason: null, skippedHash: null, signedOff: null, reviewed: false });
        this.addNote(cardId, "spec", `Back to Spec, still Amendment ${amendment.n}.`);
        this.startAmendment(cardId, this.db.getAmendment(amendment.id)!, {
          kind: "stopped", from, reason: last.message, settled, ...(last.wait ? { wait: true as const } : {}),
        });
        return this.summary(cardId);
      }
      // A plan that had to wait: the spec writer changes the spec so the card no longer needs that code
      // (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, Back to Spec and Retry).
      const opening = last.wait
        ? ["The planner found that the spec builds on code that isn't in this card's worktree. What it reported:", "",
          last.message, "", `${WAIT_ASK} It needs a new review and sign-off.`]
        : severe
        ? [`As the spec keeper, you stopped the card on a severe issue:`, "", last.message, "",
          "The person sent the card back to Spec. Revise the spec with them, then say briefly what you changed. It " +
            "needs a new review and sign-off."]
        : [`The ${who} couldn't ${from === "build" ? "build" : "plan"} from the signed-off spec. What it reported:`, "",
          last.message, "",
          "Revise the spec to resolve this, then say briefly what you changed. It needs a new review and sign-off."];
      const closing = settled.length
        ? ["", "These spec issues were still open on the card. They're closed now; settle in the spec what needs it:",
          issueList(settled)]
        : [];
      this.startTurn(cardId, writer.id, [...opening, ...closing].join("\n"), this.turnOptions(LANE_ROLE.spec!));
      return this.summary(cardId);
    });
  }

  /** One more round for a card that Check stopped: back to the same developer with the last round's bugs. */
  async backToBuild(cardId: string): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    const to = laneAfter(card.lane, "back-to-build");
    if (!to) throw new HttpError(409, "Only a card in Check or Ship can go back to Build.");
    this.refuseWhileWaiting(card);
    // A Send back whose pick failed: your stored words go to Build (docs/specs/2026-11-28-try-it-send-back.md).
    if (card.lane === "tryit") {
      this.requireOffered(cardId, "tryit", "back-to-build");
      return this.feedback(cardId, { text: card.sendBack?.text ?? "", lane: "build" });
    }
    this.requireOffered(cardId, card.lane, "back-to-build");
    if (card.lane === "ship") {
      // A Retry's landing runs with the old error line still last until its first note: it mustn't be pulled from under it.
      if (this.landingProjects.get(card.projectId) === cardId) throw new HttpError(409, "The card is landing.");
      this.refuseWhilePressing(cardId);
      // The tests failed on the squash: their output goes to the developer, and after Check the card returns to Ship.
      const last = this.db.lastChatItem(cardId, "ship");
      return this.oneMoveAtATime(cardId, async () => {
        this.shipToBuild(cardId, last?.kind === "error" ? last.message : "Landing on main stopped.");
        return this.summary(cardId);
      });
    }
    return this.oneMoveAtATime(cardId, async () => {
      const developer = this.db.getSessionFor(cardId, "build", LANE_ROLE.build!);
      this.db.transaction(() => {
        this.db.updateCard(cardId, { lane: to, build: null });
        if (developer) this.db.updateSession(developer.id, { lastMessage: null });
      });
      this.emitCard(cardId);
      void this.startDeveloper(cardId)
        .catch((error: unknown) => this.log(`Starting the developer of card ${cardId} failed: ${String(error)}`));
      return this.summary(cardId);
    });
  }

  /**
   * Try it as built, for a card that Check stopped or couldn't review, or Ship as built for a card whose spec says
   * there's nothing to try (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md). The line it was pressed
   * on is kept as `Card.movedOn`, for Ship and Home to say Check didn't pass.
   */
  async moveOn(cardId: string): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    const to = laneAfter(card.lane, "move-on");
    if (!to) throw new HttpError(409, "Only a card in Check can move on to Try it.");
    this.refuseWhileWaiting(card);
    this.requireOffered(cardId, card.lane, "move-on");
    return this.oneMoveAtATime(cardId, async () => {
      // Past a seeder that didn't finish before the tester: on to the tester without the seed, not to Try it. It finds
      // the seed set and runs, and the round lands and routes as usual
      // (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md, The seeder's turn in Check). The card
      // doesn't move, so no Move on line is kept.
      if (card.lane === "check" && isSeederLine(card.seed, this.db.lastChatItem(cardId, "check") ?? null)) {
        this.addNote(cardId, "check", "You moved on without the test data. The tester runs on the data as the seeder left it.");
        void this.handOff(cardId, () => this.startTester(cardId));
        return this.summary(cardId);
      }
      const pressed = this.db.lastChatItem(cardId, "check");
      const movedOn = pressed?.kind === "error" ? pressed.message : null;
      this.db.updateCard(cardId, { movedOn });
      // Past a tester that didn't finish, the round lands first as it stands: every bullet is yours to try, and its
      // issues are open with the rest (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, Check's way on).
      if (card.checkRun?.reviewer) {
        const last = this.db.lastChatItem(cardId, "check");
        const reason = last?.kind === "error" ? last.message : "The tester didn't finish.";
        const spec = card.specPath && card.worktreePath ? readSpec(card.worktreePath, card.specPath).text : null;
        const bullets = card.checkRun.bullets ?? howToVerify(spec);
        this.addNote(cardId, "check",
          `Round ${card.checkRun.round} lands as it stands: the tester didn't finish, so its bullets are yours to try.`);
        this.landRound(cardId, {
          outcome: "didnt-finish", reason, summary: "", mockup: null, app: [], shared: [], issues: [],
          bullets: unverified(bullets, reason),
        }, { move: false });
      }
      const issues = this.db.issuesFor(cardId);
      const open = issues.filter((i) => i.status === "open");
      // Move on means Try it as built, so a card Ship sent back goes to Try it after its questions, not back to Ship
      // (docs/specs/2026-11-28-keeper-questions-in-check.md). Only the spec's Nothing to try line takes it to Ship.
      if (card.shipAfterCheck) this.db.updateCard(cardId, { shipAfterCheck: false });
      const past = this.pastCheckOf(this.requireCard(cardId));
      const where = movesOnTo(past);
      // Past a keeper turn that failed: the issues it was judging stay open, shown as not judged.
      if (card.judging) {
        this.db.updateCard(cardId, { judging: null });
        this.addNote(cardId, "check", `You moved the card on to ${where} past the spec keeper. Its issues aren't judged.`);
      } else if (issues.some((i) => i.status === "severe")) {
        // After a severe verdict, the batch is taken as built: the severe issue and its code fixes are asked here, and
        // your answers move the card on.
        this.db.setIssueStatus(issues.filter((i) => i.status === "severe" || i.status === "judged").map((i) => i.id), "waiting");
        this.emitIssues(cardId);
        this.addNote(cardId, "check",
          "You moved the card on as built. The spec keeper's questions wait here for your answers, then the card goes " +
            `back to Build if you ask for a code change, otherwise on to ${where}.`);
        this.askWaitingIssues(cardId);
        return this.summary(cardId);
      } else if (open.length > 0) {
        // The batch is judged first, as built: every code fix becomes a question.
        this.addNote(cardId, "check", `You moved the card on to ${where} as built.`);
        this.startKeeper(cardId, "as-built", open);
        return this.summary(cardId);
      } else {
        this.addNote(cardId, "check", `You moved the card on to ${where} as built.`);
      }
      if (past.skipped !== null) await this.enterShipBySkip(cardId, past.skipped, movedOn);
      else await this.moveToTryIt(cardId, "check");
      return this.summary(cardId);
    });
  }

  /**
   * The card moves on to Try it: whatever listens on its ports goes, and its app starts. The spec keeper's questions
   * were asked in Check (docs/specs/2026-11-28-keeper-questions-in-check.md). `also` lands with the lane change.
   * The lane changes before the ports are swept, as Check's passing round does, so a restart can't find the card
   * still in Check with its answers given or its keeper turn marked unfinished.
   */
  private async moveToTryIt(cardId: string, from: Lane, also: Partial<CardRow> = {}, note?: string): Promise<void> {
    // The amendment's trip ends here: it's no longer open (docs/specs/2026-11-28-try-it-send-back.md).
    this.db.updateCard(cardId, { lane: "tryit", shipAfterCheck: false, amendment: null, ...also });
    this.emitCard(cardId);
    // In Try it now, so the note reaches the page live (addChat emits only for the card's lane).
    if (note) this.addNote(cardId, "tryit", note);
    if (from === "check") this.laneNotes(cardId, "tryit");
    // The seeder prepares the test data first on the card's first visit, then the app starts
    // (docs/specs/2026-12-03-test-data-for-try-it.md, When the seeder runs).
    await this.openTryIt(cardId, () => this.stopCardServers(cardId, from));
  }

  /** A button on an error line counts only while nothing runs and that line is still the lane's last. */
  private requireOffered(cardId: string, lane: Lane, action: ErrorAction): void {
    if (this.anyTurnRunning(cardId)) throw new HttpError(409, "Wait for the running turn to finish.");
    const last = this.db.lastChatItem(cardId, lane);
    if (!last || last.kind !== "error" || !last.actions.includes(action)) {
      throw new HttpError(409, "That isn't on offer for this card any more.");
    }
  }

  // ---------- deleting a card ----------

  /** A card being deleted counts as gone at the public entry points (the routes ask before calling in). */
  isDeleting(cardId: string): boolean {
    return this.deleting.has(cardId);
  }

  /**
   * Background work for the card stands down: it's being deleted, or already is, or it's being parked. The mark alone
   * isn't enough, since it lifts when the delete ends while a start awaiting git may still be on its way. A Park's
   * mark lifts too: work that started before it checks the card's worktree as well (startSetup).
   */
  private gone(cardId: string): boolean {
    return this.deleting.has(cardId) || this.parking.has(cardId) || !this.db.getCard(cardId);
  }

  /**
   * The hive's own starters stand down for a card that's gone, and for one Delete is stopping for the bin. Not `gone()`,
   * which turn-end handlers ask: a turn Delete stopped still ends through its role's stopped handler, which writes its
   * line and Retry (docs/specs/2026-12-14-bin-for-deleted-cards.md, Delete).
   */
  private standsDown(cardId: string): boolean {
    return this.gone(cardId) || this.binning.has(cardId);
  }

  /** A card the page no longer sees: being deleted for good, or on its way to the bin. Readers that list cards skip it. */
  private hidden(cardId: string): boolean {
    return this.deleting.has(cardId) || this.binning.has(cardId);
  }

  /** `hidden()` as a set, for the waits checks (board/waits.ts). */
  private hiddenIds(): ReadonlySet<string> {
    return new Set([...this.deleting, ...this.binning]);
  }

  /** Whether the card is on its way to the bin or in it: the card routes answer "This card is in the bin." */
  binState(cardId: string): "binning" | "binned" | null {
    if (this.binning.has(cardId)) return "binning";
    return this.db.getCard(cardId, { binned: true })?.binned ? "binned" : null;
  }

  /**
   * Delete card: the card goes to the bin for an hour, with the ideas that wait for it
   * (docs/specs/2026-12-14-bin-for-deleted-cards.md). It leaves the page at once, everything it runs stops as Stop stops
   * it, and once the stopped turns have ended, at most Park's wait later, it's stamped binned. Its worktree, branches,
   * port block and rows stay; the hour, Delete for good and a project's removal delete it for good (`deleteCardNow`).
   * Refused only while it lands on main, a move is in flight, a press runs its checks, or a start brings in main.
   */
  async deleteCard(cardId: string, also: readonly string[] = []): Promise<DeleteCardResult> {
    if (this.hidden(cardId)) throw new HttpError(404, "No such card.");
    const card = this.requireCard(cardId); // read once; the steps below work from this row
    if (this.landingProjects.get(card.projectId) === cardId) throw new HttpError(409, "Wait for the landing to finish.");
    if (this.moving.has(cardId)) throw new HttpError(409, "This card is moving. Try again in a moment.");
    this.refuseWhilePressing(cardId);
    // A start bringing in main can't be stopped half way, so Delete waits for it as Stop and Park do: a restored card
    // would otherwise come back in Build with nothing running.
    if (this.starting.has(cardId)) throw new HttpError(409, bringingInMain(card.lane, "Delete"));
    // The ideas that wait for it go too, and only the ones the question named: a chain that changed since is refused,
    // so Delete never removes an idea you weren't shown (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Delete).
    const chain = waitingChain(cardId, this.db.listCards().filter((c) => !this.hidden(c.id))).map((e) => e.id);
    const named = new Set(also);
    if (named.size !== chain.length || chain.some((id) => !named.has(id))) {
      throw new HttpError(409, "The ideas that wait for this card changed. Look again before you delete.");
    }
    if (chain.some((id) => this.moving.has(id))) throw new HttpError(409, "An idea that waits for it is moving. Try again in a moment.");

    // 1. Mark, in the same tick as the press: the card and its ideas leave the page, and nothing new starts for them.
    this.binning.add(cardId);
    for (const id of chain) this.binning.add(id);
    for (const id of [cardId, ...chain]) this.deps.hub.emit({ type: "card.deleted", cardId: id });
    // A card that waited for the limit no longer counts in the header.
    if (card.waiting?.kind === "limit") this.hold.countChanged();
    const stopped = this.stoppedForBin(card);
    try {
      this.leaveQueueForBin(card);
      for (const session of this.db.sessionsFor(cardId)) {
        if (session.retryOnLift) this.db.updateSession(session.id, { retryOnLift: null });
      }
    } catch (error) {
      this.log(`Taking card ${cardId} out of its queue and retries failed: ${String(error)}`);
    }
    try {
      await this.stopForBin(card);
    } catch (error) {
      this.log(`Stopping card ${cardId} for the bin failed: ${String(error)}`);
    } finally {
      // 4. Stamp, whatever happened above: a card that left the page always gets its entry.
      const at = new Date().toISOString();
      try {
        this.db.setBinned(cardId, chain, { at, stopped });
      } finally {
        this.binning.delete(cardId);
        for (const id of chain) this.binning.delete(id);
      }
      this.armBinTimer(cardId, at);
      // The card it waited for loses it from its waitedBy.
      if (card.waitsFor && this.db.getCard(card.waitsFor) && !this.hidden(card.waitsFor)) this.emitCard(card.waitsFor);
      this.emitBinCount();
    }
    return { entry: this.binEntry(this.db.getCard(cardId, { binned: true })!) };
  }

  /**
   * The roles whose work Delete stops, as words for the bin's entry: each running turn's, a wait's, and the work that's
   * under way before its turn (a tester's run beginning, Build waiting for a setup, a seeder's start). A setup Build or
   * the tester waits for counts as theirs; a setup in the background counts for no one, since nothing waits for Retry.
   */
  private stoppedForBin(card: CardRow): string[] {
    const words = new Set<string>();
    const turnOf = (session: SessionRow | undefined) => !!session && this.turns.has(session.id);
    for (const session of this.cardSessions(card.id)) {
      if (!this.turns.has(session.id)) continue;
      words.add(session.role === SETUP ? (card.lane === "build" ? ROLE_WORDS[LANE_ROLE.build!]! : ROLE_WORDS[TESTER]!)
        : this.whoOf(card, session));
    }
    const wait = card.waiting;
    if (wait && this.isWaiting(card)) {
      if (wait.what === "review") words.add(this.whoOf(card, null));
      else if (wait.what === "landing") words.add(ROLE_WORDS[COMMITTER]!);
      else {
        const session = wait.sessionId ? this.db.getSession(wait.sessionId) : undefined;
        if (session) words.add(this.whoOf(card, session));
      }
    }
    const tester = this.db.getSessionFor(card.id, "check", TESTER);
    if (card.lane === "check" && (this.testerRuns.has(card.id) || this.testerWaitsForSetup.has(card.id)) && !turnOf(tester)) {
      words.add(ROLE_WORDS[TESTER]!);
    }
    const setup = this.db.getSessionFor(card.id, "refine", SETUP);
    if (card.lane === "build" && card.setup?.status === "running" && !turnOf(setup)) words.add(ROLE_WORDS[LANE_ROLE.build!]!);
    if ((card.lane === "tryit" || card.lane === "check") && card.seed?.state === "running" &&
      !turnOf(this.db.getSessionFor(card.id, card.lane, SEEDER))) {
      words.add(ROLE_WORDS[SEEDER]!);
    }
    return [...words];
  }

  /** A queued card leaves Ship's queue as Leave the queue takes it out, before any await, so the cards behind move up. */
  private leaveQueueForBin(card: CardRow): void {
    if (card.queueTicket === null) return;
    this.db.updateCard(card.id, { queueTicket: null, state: "needs-you" });
    this.addNote(card.id, "ship", "Left the queue.");
    this.renumber(card.projectId);
  }

  /**
   * Delete's steps 2 and 3: stop everything as Stop does, plus a background setup, then wait for the stopped turns to
   * have ended (their stopped lines written) at most Park's wait, and stop what runs beside them: the tester's run and its
   * put back, the app, what listens on the card's ports, the spec watch and setup's timers. Each step is best effort:
   * one that throws is logged, and the rest go on.
   */
  private async stopForBin(card: CardRow): Promise<void> {
    const cardId = card.id;
    const step = async (what: string, run: () => unknown): Promise<void> => {
      try {
        await run();
      } catch (error) {
        this.log(`${what} of card ${cardId} failed: ${String(error)}`);
      }
    };
    // Every turn of the card's that is ending or still runs, read before anything stops, and the tester's run beginning.
    const ends = this.db.sessionsFor(cardId).flatMap((s) => {
      const end = this.turnEnds.get(s.id);
      return end ? [end] : [];
    });
    const begins = this.testerBegins.get(cardId);
    const stopping = (async () => {
      await step("Stopping", () => this.stop(cardId));
      // What Stop leaves running (a setup in the background), and a turn whose interrupt Stop never reached.
      for (const session of this.db.sessionsFor(cardId)) {
        const turn = this.turns.get(session.id);
        if (!turn || this.stopping.has(session.id)) continue;
        this.stopping.add(session.id);
        void turn.interrupt().catch((error: unknown) => this.log(`Interrupting a turn of card ${cardId} failed: ${String(error)}`));
      }
    })();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all([stopping, ...ends, begins?.catch(() => false)]),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, this.deps.parkWaitMs ?? PARK_WAIT_MS);
        timer.unref?.();
      }),
    ]);
    clearTimeout(timer);

    // The tester's run that's left ends as Stop ends it, and its data goes back into the kept worktree.
    if (this.testerRuns.has(cardId)) await step("Ending the tester's run", () => this.endTesterRun(cardId));
    await this.putBacks.get(cardId)?.catch(() => undefined);
    // Try it's app stays stopped after a Restore, as after your own Stop of it.
    await step("Stopping the app", () => this.apps.clear(cardId));
    await step("Marking the app stopped", () => {
      if (this.db.getCard(cardId)?.lane === "tryit") this.db.updateCard(cardId, { appStopped: true });
    });
    const now = this.db.getCard(cardId) ?? card;
    if (now.port !== null && now.worktreePath) {
      await step("Clearing the ports", () => this.ports.stopListeners(cardPorts(now.port!), now.worktreePath!));
    }
    await step("Unwatching the spec", () => this.watch.unwatch(cardId));
    for (const session of this.db.sessionsFor(cardId)) {
      clearTimeout(this.setupTimers.get(session.id));
      this.setupTimers.delete(session.id);
    }
    // Try it's seeder waiting for a setup Delete caught listing files: Restore ends that setup as stopped, and its end
    // must not open Try it and start the seeder.
    this.seederWaitsForSetup.delete(cardId);
  }

  // ---------- the bin (docs/specs/2026-12-14-bin-for-deleted-cards.md) ----------

  private binHourMs(): number {
    return this.deps.binHourMs ?? BIN_HOUR_MS;
  }

  /** The bin's entries, newest first: each card Delete stamped, with the ideas that went with it. */
  bin(): BinEntry[] {
    const binned = this.db.listBinned();
    // Newest first; two stamped in the same millisecond, the newer card first (listBinned is oldest first).
    return binned
      .filter((card) => card.binned!.with === null)
      .map((card) => this.binEntry(card, binned))
      .reverse()
      .sort((a, b) => (a.binnedAt < b.binnedAt ? 1 : a.binnedAt > b.binnedAt ? -1 : 0));
  }

  private binEntry(card: CardRow, binned: CardRow[] = this.db.listBinned()): BinEntry {
    const stamp = card.binned!;
    return {
      card: {
        id: card.id, projectId: card.projectId, title: card.title, lane: card.lane,
        // An idea's own branch is gone; a parked one is what Delete for good removes.
        branch: card.branch ?? this.parkedBranches(card.id).at(-1) ?? null,
      },
      binnedAt: stamp.at,
      goesAt: new Date(Date.parse(stamp.at) + this.binHourMs()).toISOString(),
      stopped: stamp.stopped,
      ideas: binned.filter((c) => c.binned!.with === card.id).map((c) => ({ id: c.id, title: c.title })),
    };
  }

  private emitBinCount(): void {
    const count = this.db.listBinned().filter((card) => card.binned!.with === null).length;
    this.deps.hub.emit({ type: "bin.updated", count });
  }

  /** The entry's hour: at its end the card goes for good, as Delete for good deletes it. A `left` goes to the log. */
  private armBinTimer(cardId: string, at: string): void {
    clearTimeout(this.binTimers.get(cardId));
    const timer = setTimeout(() => {
      this.binTimers.delete(cardId);
      void this.deleteForGood(cardId)
        .then(({ left }) => {
          if (left.length) this.log(`Card ${cardId} went for good after its hour in the bin, leaving: ${left.join(" ")}`);
        })
        .catch((error: unknown) => this.log(`Deleting card ${cardId} for good after its hour in the bin failed: ${String(error)}`));
    }, Math.max(0, Date.parse(at) + this.binHourMs() - Date.now()));
    timer.unref?.();
    this.binTimers.set(cardId, timer);
  }

  /** The bin's entry for the card, or 404 once it's going for good or its project is being removed. */
  private requireBinEntry(cardId: string): CardRow {
    const card = this.db.getCard(cardId, { binned: true });
    if (!card?.binned || card.binned.with !== null || this.binGoing.has(cardId) || this.hidden(cardId) ||
      this.removingProjects.has(card.projectId)) {
      throw new HttpError(404, "It's gone for good.");
    }
    return card;
  }

  /**
   * Restore, and the Undo line's Undo: the card and its ideas come back where they were, and nothing starts by itself.
   * What Delete left marked running with nothing behind it ends as stopped, and a card that reads ▶ working with no turn
   * running, or one whose session the stop cut off, gets the cut-off line with Retry. Never `recoverAfterRestart`, which
   * resumes cut-off turns.
   */
  restore(cardId: string): RestoreResult {
    const entry = this.requireBinEntry(cardId);
    if (entry.lane === "ideas" && entry.waitsFor) {
      const first = this.db.getCard(entry.waitsFor, { binned: true });
      if (first?.binned) throw new HttpError(409, `Restore “${first.title}” first: this idea waits for it.`);
    }
    const ideas = this.db.listBinned().filter((card) => card.binned!.with === cardId).map((card) => card.id);
    clearTimeout(this.binTimers.get(cardId));
    this.binTimers.delete(cardId);
    this.db.setBinned(cardId, ideas, null);

    const card = this.requireCard(cardId);
    if (card.lane === "spec" && card.specPath) this.watchSpec(cardId);
    let wroteLine = false;
    // A setup still listing files when Delete came stood down with no turn: it ends as stopped, and Build doesn't go on.
    const setup = this.db.getSessionFor(cardId, "refine", SETUP);
    if (card.setup?.status === "running" && !(setup && this.turns.has(setup.id))) {
      this.endSetup(cardId, { reason: "It was stopped." }, { continueBuild: false });
    }
    // So does a seeder whose run never reached its turn, or whose turn outlived Delete's wait, and its app doesn't start.
    const seed = this.requireCard(cardId).seed;
    const seeder = seed ? this.db.getSessionFor(cardId, seed.lane, SEEDER) : undefined;
    if (seed?.state === "running" && !(seeder && this.turns.has(seeder.id))) {
      const line = "The seeder was stopped.";
      this.setSeed(cardId, { ...seed, state: "didnt-finish", reason: line, endedAt: new Date().toISOString() });
      if (card.lane === "check" && seed.lane === "check") this.addError(cardId, "check", line, ["retry", "move-on"]);
      if (card.lane === "tryit" && seed.lane === "tryit") this.addError(cardId, "tryit", line, ["retry"]);
      wroteLine = card.lane === seed.lane;
    }
    // Sessions still marked running with no live turn were cut off: a turn that outlived Delete's wait, or a restart.
    let cutOff = false;
    for (const session of this.db.sessionsFor(cardId)) {
      if (!session.turnRunning || this.turns.has(session.id)) continue;
      this.db.updateSession(session.id, { turnRunning: false });
      cutOff = true;
    }
    const now = this.requireCard(cardId);
    if (!this.anyTurnRunning(cardId)) {
      const last = this.db.lastChatItem(cardId, now.lane);
      const wayOn = last?.kind === "error" && last.actions.length > 0;
      // A hands-off lane with nothing running and nothing to answer needs a Retry, as at a restart (offerBuildWayOn).
      const handsOff = now.lane === "plan" || now.lane === "build" || now.lane === "check";
      const stuck = handsOff && !now.paused && !wayOn && !this.db.openPendingFor(cardId);
      // Try it's Retry is the seeder's, and an idea runs nothing: neither gets the line.
      const retries = now.lane !== "tryit" && now.lane !== "ideas";
      if (retries && !wroteLine && (cutOff || stuck || (now.state === "working" && !wayOn))) {
        this.addError(cardId, now.lane, "The last turn was cut off when the card was deleted. Retry carries on.", ["retry"]);
      }
      if (now.state === "working") {
        this.setState(cardId, "needs-you");
        this.deps.hub.emit({ type: "turn.ended", cardId });
      }
    }

    const restored = [cardId, ...ideas];
    for (const id of restored) this.emitCard(id);
    // The card it waits for gains it back in its waitedBy.
    if (card.waitsFor && this.db.getCard(card.waitsFor) && !this.hidden(card.waitsFor)) this.emitCard(card.waitsFor);
    this.emitBinCount();
    return { restored: restored.map((id) => this.summary(id)) };
  }

  /**
   * Delete for good, from the Bin page and at the end of the hour: today's delete (`deleteCardNow`) on the card, its
   * entry's ideas, and every binned idea that waits for it, directly or through other ideas, with their own entries'
   * ideas. An idea binned on its own that waits for a card going now would otherwise come back naming a card that isn't
   * there, which reads as landed (docs/specs/2026-12-14-bin-for-deleted-cards.md, The hour).
   */
  async deleteForGood(cardId: string): Promise<DeleteResult> {
    const card = this.requireBinEntry(cardId);
    this.binGoing.add(cardId);
    try {
      const binned = this.db.listBinned();
      const going = new Set([cardId]);
      for (let grew = true; grew;) {
        grew = false;
        for (const c of binned) {
          if (going.has(c.id)) continue;
          const goes = (c.binned!.with !== null && going.has(c.binned!.with)) ||
            (c.lane === "ideas" && c.waitsFor !== null && going.has(c.waitsFor));
          if (goes) {
            going.add(c.id);
            grew = true;
          }
        }
      }
      const ideas = [...going].filter((id) => id !== cardId);
      for (const id of ideas) {
        this.deleting.add(id);
        clearTimeout(this.binTimers.get(id));
        this.binTimers.delete(id);
        this.binGoing.add(id);
      }
      return await this.deleteCardNow(card, ideas);
    } finally {
      this.binGoing.delete(cardId);
      for (const id of this.binGoing) if (!this.db.getCard(id, { binned: true })) this.binGoing.delete(id);
      this.emitBinCount();
    }
  }

  /** Empty the bin: Delete for good on every entry, one after another, each `left` line named by its card. */
  async emptyBin(): Promise<DeleteResult> {
    const left: string[] = [];
    for (const entry of this.bin()) {
      try {
        const result = await this.deleteForGood(entry.card.id);
        left.push(...result.left.map((line) => `${entry.card.title}: ${line}`));
      } catch (error) {
        // An entry the hour or another press took meanwhile is gone already.
        if (!(error instanceof HttpError && error.status === 404)) throw error;
      }
    }
    return { left };
  }

  /**
   * Marks the card as going and interrupts every running turn of every session of it, not waiting for them: the mark
   * stays until the last of them has ended, so even a late one stands down. A turn already interrupted for it isn't
   * interrupted again.
   */
  private markDeleting(cardId: string): void {
    this.deleting.add(cardId);
    this.cancelApiWait(cardId);
    const interrupted = this.deletingTurns.get(cardId) ?? new Set<string>();
    for (const session of this.db.sessionsFor(cardId)) {
      const turn = this.turns.get(session.id);
      if (!turn || interrupted.has(session.id)) continue;
      interrupted.add(session.id);
      this.stopping.add(session.id);
      void turn.interrupt().catch(() => undefined);
    }
    if (interrupted.size) this.deletingTurns.set(cardId, interrupted);
  }

  /**
   * Delete card's steps, after its refusals: shared by Delete card and a project's removal. `chain` is the ideas that
   * wait for the card, already marked deleting: their rows go in the card's transaction, since they have no worktree,
   * branch or app of their own to clear.
   */
  private async deleteCardNow(card: CardRow, chain: readonly string[] = []): Promise<{ left: string[] }> {
    const cardId = card.id;
    const root = this.db.getProject(card.projectId)?.path;
    const sessions = this.db.sessionsFor(cardId);
    this.markDeleting(cardId);
    for (const id of [cardId, ...chain]) {
      clearTimeout(this.binTimers.get(id));
      this.binTimers.delete(id);
    }
    // Out of the queue before any await, so the cards behind it move up at once.
    if (this.db.getCard(cardId)?.queueTicket != null) {
      this.db.updateCard(cardId, { queueTicket: null });
      this.renumber(card.projectId);
    }

    // The tester's run: a set-aside under way stops, a put back under way finishes, and the copy goes without being put
    // back, since the worktree goes too (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
    this.testerRuns.get(cardId)?.abort.abort();
    await this.putBacks.get(cardId)?.catch(() => undefined);
    await this.apps.clear(cardId).catch((error: unknown) => this.log(`Stopping the app of card ${cardId} failed: ${String(error)}`));
    if (card.port !== null && card.worktreePath) {
      await this.ports.stopListeners(cardPorts(card.port), card.worktreePath)
        .catch((error: unknown) => this.log(`Clearing the ports of card ${cardId} failed: ${String(error)}`));
    }
    rmSync(this.setAsideFolder(cardId), { recursive: true, force: true });
    this.watch.unwatch(cardId);

    const left: string[] = [];
    if (root && card.worktreePath) {
      try {
        if (existsSync(card.worktreePath)) await this.deps.git.removeWorktree(root, card.worktreePath);
        else await this.deps.git.pruneWorktrees(root);
      } catch (error) {
        left.push(`The worktree ${card.worktreePath}: ${sentence((error as Error).message)}`);
      }
    }
    if (root && card.branch && (await this.deps.git.hasBranch(root, card.branch).catch(() => false))) {
      try {
        await this.deps.git.deleteBranch(root, card.branch);
      } catch (error) {
        left.push(`The branch ${card.branch}: ${sentence((error as Error).message)}`);
      }
    }
    // Every branch an earlier start was parked on goes too, the card's own and those of the ideas in its waiting chain,
    // which go with it: once their rows are gone, nothing in the hive could find those branches again
    // (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, Delete and removal).
    const parked = [...new Set([cardId, ...chain].flatMap((id) => this.parkedBranches(id)))];
    for (const branch of parked) {
      if (!root || branch === card.branch || !(await this.deps.git.hasBranch(root, branch).catch(() => false))) continue;
      try {
        await this.deps.git.deleteBranch(root, branch);
      } catch (error) {
        left.push(`The branch ${branch}: ${sentence((error as Error).message)}`);
      }
    }

    // The cards' images go with their rows; their files once the rows are gone.
    this.images.unlink(this.db.deleteCards([cardId, ...chain]));
    this.pulse.dropCard(cardId);
    for (const id of [cardId, ...chain]) {
      this.reviews.delete(id);
      this.lastSpec.delete(id);
      this.landedSpecs.delete(id);
      this.historySpecs.delete(id);
      this.moving.delete(id);
      this.starting.delete(id);
      this.setupStopped.delete(id);
      this.testerWaitsForSetup.delete(id);
      this.seederWaitsForSetup.delete(id);
      this.seederStopped.delete(id);
      this.seederStoodDown.delete(id);
      this.testerStopWaits.delete(id);
      this.waitsForPutBack.delete(id);
      this.resumeStopped.delete(id);
      this.appFailures.delete(id);
      // A run whose turn was interrupted ends without its turn's end, which stands down for a deleted card.
      const run = this.testerRuns.get(id);
      if (run) {
        rmSync(run.output, { recursive: true, force: true });
        this.testerRuns.delete(id);
      }
      clearTimeout(this.appTimers.get(id));
      this.appTimers.delete(id);
    }
    const interrupted = this.deletingTurns.get(cardId);
    for (const session of sessions) {
      if (interrupted?.has(session.id)) continue; // its turn end clears its own
      this.followUps.delete(session.id);
      this.withdrawn.delete(session.id);
      this.stopping.delete(session.id);
      clearTimeout(this.setupTimers.get(session.id));
      this.setupTimers.delete(session.id);
      this.timedOut.delete(session.id);
    }
    for (const [itemId] of [...this.waiters]) {
      if (!this.db.getPending(itemId)) this.waiters.delete(itemId);
    }
    if (!this.deletingTurns.has(cardId)) this.deleting.delete(cardId);
    for (const id of chain) this.deleting.delete(id);
    for (const id of [cardId, ...chain]) this.deps.hub.emit({ type: "card.deleted", cardId: id });
    // The card it waited for loses it from its waitedBy.
    if (card.waitsFor && this.db.getCard(card.waitsFor) && !this.deleting.has(card.waitsFor)) this.emitCard(card.waitsFor);
    // A card that waited for the limit no longer counts in the header.
    if (card.waiting?.kind === "limit") this.hold.countChanged();
    return { left };
  }

  /** An interrupted turn of a deleted card has ended: its bookkeeping goes, and the last one lifts the mark. */
  private standDown(cardId: string, sessionId: string): void {
    this.followUps.delete(sessionId);
    this.withdrawn.delete(sessionId);
    this.stopping.delete(sessionId);
    clearTimeout(this.setupTimers.get(sessionId));
    this.setupTimers.delete(sessionId);
    this.timedOut.delete(sessionId);
    const left = this.deletingTurns.get(cardId);
    left?.delete(sessionId);
    if (!left || left.size === 0) {
      this.deletingTurns.delete(cardId);
      if (!this.db.getCard(cardId)) this.deleting.delete(cardId);
    }
  }

  // ---------- Park (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md) ----------

  /**
   * Park: the card goes back to Ideas from Refine through Try it, whatever it's doing. Everything running on it stops,
   * an unfinished merge is aborted, the work is committed to the card's branch as a checkpoint, the worktree is removed
   * and the branch kept. Then one transaction closes what's open and resets the card to its idea, stamping `parkedAt`,
   * which cuts every earlier row out of the current start. A git step that fails leaves the card as Stop would.
   */
  async park(cardId: string): Promise<CardSummary> {
    if (this.hidden(cardId)) throw new HttpError(404, "No such card.");
    const card = this.requireCard(cardId);
    if (!laneAfter(card.lane, "park")) throw new HttpError(409, "Park sends a card back to Ideas from Refine through Try it.");
    if (this.starting.has(cardId)) throw new HttpError(409, bringingInMain(card.lane, "Park"));
    return this.oneMoveAtATime(cardId, () => this.parkNow(cardId));
  }

  private async parkNow(cardId: string): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    const lane = card.lane;
    const root = this.db.getProject(card.projectId)!.path;
    // What the park event keeps, read before anything stops: the mockup's files while the worktree is still there.
    const parked = { lane, branch: card.branch, specPath: card.specPath, mockup: this.mockupInfo(card) };
    // A plan's wait that names a card sets the idea's Waits for: only in Plan, with the wait as the lane's newest line
    // and no turn running (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, Park). Read before anything
    // stops, as the page's question read it; the card itself is checked again in the transaction.
    const waitLine = lane === "plan" && !this.anyTurnRunning(cardId) ? this.db.lastChatItem(cardId, "plan") : undefined;
    const named = waitLine?.kind === "error" ? waitLine.wait?.card?.id ?? null : null;
    this.parking.add(cardId);
    const marked: string[] = [];
    // A tester's run that hasn't reached its turn yet stands down with no turn end of its own, so a Park that fails
    // must end it as Stop does (`parkFailed`).
    const testerRunning = this.testerRuns.has(cardId) || this.testerBegins.has(cardId);
    try {
      // 1. Stop: the API wait's timer, then every running turn of every session of the card, each session marked.
      this.cancelApiWait(cardId);
      // Check's tester waiting for the setup is stopped as Stop stops it: the setup's end, if Park fails and dispatches
      // it, gives "The tester was stopped." instead of starting the tester.
      if (lane === "check" && this.testerWaitsForSetup.has(cardId)) this.testerStopWaits.add(cardId);
      const ends: Promise<void>[] = [];
      for (const session of this.db.sessionsFor(cardId)) {
        const turn = this.turns.get(session.id);
        if (!turn) continue;
        this.parkedSessions.add(session.id);
        this.stopping.add(session.id);
        marked.push(session.id);
        ends.push(new Promise<void>((resolve) => this.parkWaiters.set(session.id, resolve)));
        void turn.interrupt().catch(() => undefined);
      }
      // The tester's run beginning, before its turn, stops too.
      this.testerRuns.get(cardId)?.abort.abort();
      // The checkpoint must hold what the stopped turns wrote, so Park waits for them, but not for ever.
      if (ends.length) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          Promise.all(ends),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, this.deps.parkWaitMs ?? PARK_WAIT_MS);
            timer.unref?.();
          }),
        ]);
        clearTimeout(timer);
      }
      await this.testerBegins.get(cardId)?.catch(() => false);
      if (this.testerRuns.has(cardId)) await this.endTesterRun(cardId);
      await this.putBacks.get(cardId)?.catch(() => undefined);

      // 2. What runs beside the turns: the app, whatever listens on the card's ports, the spec watch, setup's timer.
      await this.apps.clear(cardId).catch((error: unknown) => this.log(`Stopping the app of card ${cardId} failed: ${String(error)}`));
      if (card.port !== null && card.worktreePath) {
        await this.ports.stopListeners(cardPorts(card.port), card.worktreePath)
          .catch((error: unknown) => this.log(`Clearing the ports of card ${cardId} failed: ${String(error)}`));
      }
      this.watch.unwatch(cardId);
      for (const session of this.db.sessionsFor(cardId)) {
        clearTimeout(this.setupTimers.get(session.id));
        this.setupTimers.delete(session.id);
      }

      // 3. Git: the checkpoint on the card's branch, as Back to Spec commits a build's partial work, then the worktree.
      try {
        const worktree = card.worktreePath;
        if (worktree && existsSync(worktree)) {
          if (await this.deps.git.mergeInProgress(worktree)) await this.deps.git.abortMerge(worktree);
          await this.deps.git.commitAll(worktree, `Parked (unfinished): ${card.title}`);
          await this.deps.git.removeWorktree(root, worktree);
        } else {
          // A Park the hive's restart cut off after git: the folder is gone, and git forgets it.
          await this.deps.git.pruneWorktrees(root);
        }
      } catch (error) {
        const testerTurn = marked.some((id) => this.db.getSession(id)?.role === TESTER);
        return await this.parkFailed(cardId, marked, sentence((error as Error).message), testerRunning && !testerTurn);
      }

      // 4. One transaction, every row at one time at or before the stamp, so all of them belong to the earlier start.
      const at = new Date().toISOString();
      const kept = card.branch ?? "its branch";
      let closed: PendingRow[] = [];
      let waitsFor: string | null = null;
      this.db.transaction(() => {
        const target = named === null ? null : parkWaitTarget(named, {
          ideaId: cardId, projectId: card.projectId, cards: this.db.listCards(), deleting: this.hiddenIds(),
        });
        const note = target === null
          ? `Parked. The work is kept on ${kept}.`
          : target.lane === "done"
            ? `Parked. “${target.title}” is on main, so it's ready to Start. The work is kept on ${kept}.`
            : `Parked. It waits for “${target.title}”. The work is kept on ${kept}.`;
        closed = this.db.withdrawOpenPending(cardId);
        const questions = closed.flatMap((p) => (p.item.kind === "question" ? p.item.questions : []));
        // History shows what was asked and never answered: nothing else records it once the question closes.
        if (questions.length) {
          const text = ["Not answered, the card was parked:", ...questions.map((q) => q.question)].join("\n");
          this.db.addEvent(cardId, "chat", { from: "hive", text, lane }, randomUUID(), at);
        }
        this.db.addEvent(cardId, "chat", { from: "hive", text: note, lane }, randomUUID(), at);
        this.db.addEvent(cardId, "park", parked, randomUUID(), at);
        this.db.setIssueStatus(this.db.issuesFor(cardId).filter((i) => UNSETTLED.includes(i.status)).map((i) => i.id), "parked");
        this.db.updateCard(cardId, {
          lane: "ideas", state: "needs-you", title: card.ideaTitle, parkedAt: at,
          branch: null, worktreePath: null, brief: null, mockup: null, port: null, setup: null, specPath: null,
          reviewedSpecHash: null, plan: null, build: null, check: null, judging: null, keeperFixes: null, checklist: null,
          feedback: null, sendBack: null, amendment: null, waiting: null, moveError: null,
          reviewApplying: false, signoffAfterReview: false, signoffAfterAnswers: false, blockJudged: false,
          appStopped: false, shipAfterCheck: false, keeperRounds: 0, seed: null, skippedTryIt: null, movedOn: null,
          // It replaces the link the idea had before Start: that card is on main or gone, since Start waited for it.
          ...(target ? { waitsFor: target.id } : {}),
        });
        waitsFor = target?.id ?? null;
      });

      // 5. The card's memory goes, and the stopped turns' that have ended. One still running keeps its mark, so its
      // late end stands down too.
      for (const id of [this.reviews, this.lastSpec, this.historySpecs, this.appFailures]) id.delete(cardId);
      for (const set of [
        this.setupStopped, this.setupStoodDown, this.testerWaitsForSetup, this.testerStopWaits, this.seederWaitsForSetup,
        this.seederStopped, this.seederStoodDown,
      ]) {
        set.delete(cardId);
      }
      for (const item of closed) this.waiters.delete(item.id);
      for (const sessionId of marked) {
        this.parkWaiters.delete(sessionId);
        this.followUps.delete(sessionId);
        this.withdrawn.delete(sessionId);
        if (this.parkEnds.delete(sessionId)) {
          this.parkedSessions.delete(sessionId);
          this.stopping.delete(sessionId);
          this.timedOut.delete(sessionId);
        }
      }
      this.parking.delete(cardId);
      this.emitCard(cardId);
      // The card it now waits for gains it in its waited-by list, as an edit of Waits for sends both ends.
      if (waitsFor !== null && this.db.getCard(waitsFor) && !this.hidden(waitsFor)) this.emitCard(waitsFor);
      this.deps.hub.emit({ type: "pending.updated", cardId, pending: null });
      this.deps.hub.emit({ type: "turn.ended", cardId });
      if (card.waiting?.kind === "limit") this.hold.countChanged();
      return this.summary(cardId);
    } finally {
      // A throw that isn't git's (a database error) still lifts the marks, so the card isn't stuck.
      if (this.parking.delete(cardId)) {
        for (const sessionId of marked) {
          this.parkWaiters.delete(sessionId);
          this.parkEnds.delete(sessionId);
          this.parkedSessions.delete(sessionId);
        }
      }
    }
  }

  /**
   * Park's git step failed: the card ends as if you had pressed Stop. A note says why first, since only a lane's newest
   * line offers its actions; then each stopped turn that ended goes through its role's own stopped handler, with its
   * Retry, Back to Spec or Move on. A turn still running keeps `stopping`, and ends later as an ordinary stopped turn.
   */
  private async parkFailed(cardId: string, marked: string[], reason: string, testerStoodDown: boolean): Promise<never> {
    const card = this.requireCard(cardId);
    const ended = marked.flatMap((id) => {
      const end = this.parkEnds.get(id);
      return end ? [end] : [];
    });
    for (const sessionId of marked) {
      this.parkWaiters.delete(sessionId);
      this.parkEnds.delete(sessionId);
      this.parkedSessions.delete(sessionId);
    }
    this.parking.delete(cardId);
    this.addNote(cardId, card.lane, `Park didn't finish: ${reason} The card's work is still on its branch and in its worktree.`);
    let coveredWait = false;
    for (const { session, keeper, outcome, withdrew } of ended) {
      if (this.gone(cardId)) break;
      this.stopping.delete(session.id);
      this.dropOpenPending(cardId, session.id);
      const now = this.requireCard(cardId);
      // A stopped hands-off turn ends the wait it carried on from, as the turn's own end does.
      if (session.role !== SETUP && this.waitsOnApi(now, session)) {
        if (now.waiting) coveredWait = true;
        this.endWait(cardId);
        this.hold.turnEndedWithoutLimit();
      } else if (now.waiting?.kind === "api" && now.waiting.sessionId === session.id) {
        coveredWait = true;
        this.endWait(cardId);
      }
      if (!keeper && this.saysStatus(session.role)) this.clearTurnStatus(cardId);
      try {
        await this.dispatchTurnEnd(cardId, session, keeper, outcome, true, withdrew);
      } catch (error) {
        this.log(`Handling the end of a turn on card ${cardId} failed: ${String(error)}`);
      }
      if (session.role === LANE_ROLE.mockup) this.emitMockup(cardId);
    }
    // A tester's run Park stopped before its turn began ends as Stop ends one during its begin.
    if (testerStoodDown && this.db.getCard(cardId)?.lane === "check") {
      this.onTesterEnded(cardId, { kind: "ok", interrupted: true }, true);
    }
    // A wait no stopped turn ended goes as Stop ends a wait: its role's own stopped line.
    if (!coveredWait && this.db.getCard(cardId)?.waiting) await this.stopWaiting(cardId);
    // A setup that stood down while it listed files ends as stopped, as Build's Stop ends one.
    if (this.setupStoodDown.delete(cardId) && this.db.getCard(cardId)?.setup?.status === "running") {
      this.endSetup(cardId, { reason: "It was stopped." });
    }
    // So does a seeder that stood down before its turn started.
    const seed = this.db.getCard(cardId)?.seed;
    if (this.seederStoodDown.delete(cardId) && seed?.state === "running") {
      await this.endSeeder(cardId, { ...seed, state: "didnt-finish", reason: "The seeder was stopped." }, "The seeder was stopped.", true);
    }
    const now = this.db.getCard(cardId);
    if (now?.lane === "spec" && now.specPath) this.watchSpec(cardId);
    // Try it's app comes back, unless you had stopped it: Stop never stops it.
    if (now?.lane === "tryit" && !now.appStopped) {
      void this.startApp(cardId).catch((error: unknown) => this.log(`Starting the app of card ${cardId} failed: ${String(error)}`));
    }
    this.deps.hub.emit({ type: "chat.activity", cardId, text: null });
    this.settle(cardId);
    throw new HttpError(409, `Park didn't finish: ${reason}`);
  }

  /**
   * A turn Park stopped has ended: its row and usage are stored already, and its session no longer runs. While Park
   * still runs, it keeps how the turn ended and tells Park; once Park has finished, only its bookkeeping goes.
   */
  private parkedTurnEnded(session: SessionRow, keeper: boolean, outcome: TurnOutcome): void {
    const sessionId = session.id;
    this.db.updateSession(sessionId, { turnRunning: false });
    const waiter = this.parkWaiters.get(sessionId);
    if (waiter) {
      this.parkEnds.set(sessionId, { session, keeper, outcome, withdrew: this.withdrawn.has(sessionId) });
      waiter();
      return;
    }
    this.parkedSessions.delete(sessionId);
    this.stopping.delete(sessionId);
    this.followUps.delete(sessionId);
    this.withdrawn.delete(sessionId);
    clearTimeout(this.setupTimers.get(sessionId));
    this.setupTimers.delete(sessionId);
    this.timedOut.delete(sessionId);
  }

  // ---------- chat ----------

  sendMessage(cardId: string, text: string): void {
    if (typeof text !== "string" || !text.trim()) throw new HttpError(400, "Type a message first.");
    const card = this.requireCard(cardId);
    if (!CHAT_LANES.includes(card.lane)) throw new HttpError(409, "Nobody to chat with in this lane.");
    this.refuseWhileMoving(cardId);
    this.refuseWhileWaiting(card);
    const session = this.requireLaneSession(cardId);
    // A command is refused before anything is written, and otherwise goes as a message of its own that leaves an open
    // question open (docs/specs/2026-12-14-commands-in-all-chats.md, A command as a message).
    this.refuseCommand(card, session, text, "talk");
    const command = commandWord(text) !== null;
    const open = this.db.openPendingFor(cardId);
    const answersQuestion = open?.item.kind === "question";
    this.claimImages(cardId, text);

    // While a review runs or is being applied, the spec mustn't change outside it (spec: Review).
    if (card.lane === "spec") {
      if (this.reviews.has(cardId)) throw new HttpError(409, "Wait for the review to finish.");
      if (card.reviewApplying && this.turns.has(session.id) && !answersQuestion) {
        throw new HttpError(409, "The spec writer is applying the review. Answer its questions, or wait.");
      }
      if (card.reviewApplying && !this.turns.has(session.id)) {
        this.db.updateCard(cardId, { reviewApplying: false, signoffAfterReview: false });
        this.addNote(cardId, "spec", "The unfinished review is set aside. Press Review again when the spec is ready.");
        this.refreshSpec(cardId);
      }
    }

    // A message sent while a question waits talks it over, as Chat about this does: the question closes unanswered.
    // It returns before the amendment takeover below, so chatting doesn't take an amendment over either. A command
    // talks nothing over: it waits behind the question.
    if (!command && open && canChatAbout(open.item)) {
      this.answer(open.id, { chat: text.trim() });
      return;
    }
    // Writing in the Spec chat takes an open amendment over: from now on Sign off is yours. Answering or chatting about
    // its questions doesn't (docs/specs/2026-11-28-try-it-send-back.md, After the amendment turn). The note goes in before
    // your line, so the page's Esc, which walks back from the reply to your line and stops at any hive line, still finds
    // the message the reply answers (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md, What comes back).
    if (!answersQuestion || command) {
      const amendment = card.lane === "spec" ? this.openAmendment(card) : null;
      // With no amendment turn running (its turn failed and waits for Retry), this message starts an ordinary Spec turn:
      // the amendment leaves `amending`, so that turn's end, and a review applied after it, aren't read as the amendment's.
      const idleAmending = !!amendment && amendment.step === "amending" && !this.turns.has(session.id);
      if (amendment && (!amendment.takenOver || idleAmending)) {
        this.db.updateAmendment(amendment.id, { takenOver: true, ...(idleAmending ? { step: "spec" as const } : {}) });
        if (!amendment.takenOver) {
          this.addNote(cardId, "spec", `You're in the chat, so Sign off is yours for Amendment ${amendment.n}.`);
        }
      }
    }
    this.addChat(cardId, card.lane, "you", text.trim());
    // A question asked while a review is applied takes the message as its answer (docs/specs/2026-11-29-chat-about-this.md).
    // A command answers nothing.
    if (!command && open && open.item.kind === "question") {
      const answers = Object.fromEntries(open.item.questions.map((q) => [q.question, text.trim()]));
      this.answer(open.id, { answers }, { alreadyInChat: true });
      return;
    }
    this.deliver(cardId, session.id, text.trim());
  }

  answer(itemId: string, body: AnswerBody, opts: { alreadyInChat?: boolean } = {}): void {
    const pending = this.db.getPending(itemId);
    if (!pending) throw new HttpError(404, "Nothing is waiting with that id.");
    if (pending.answered) throw new HttpError(409, "That has already been answered.");
    if (isTalk(body)) return this.talkAbout(pending);
    if (isChat(body)) return this.chatAbout(pending, body.chat, opts);
    // A question stamped talking has no way back to its options: a page that hasn't seen the stamp may still show them
    // (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md, The press).
    if (pending.item.kind === "question" && pending.item.talking) {
      throw new HttpError(409, "You chose to talk this over: write in the chat.");
    }
    if (pending.item.kind === "question" && !isAnswers(body)) throw new HttpError(400, "Send answers.");
    if (pending.item.kind === "permission" && !("allow" in body)) throw new HttpError(400, "Send allow.");
    // A spec keeper question is asked in the lane the card is in, and plain code routes its answers.
    const keeperItem = pending.item.kind === "question" && !!pending.item.issueIds;
    const lane = keeperItem
      ? this.requireCard(pending.cardId).lane
      : this.db.getSession(pending.sessionId)?.lane ?? this.requireCard(pending.cardId).lane;
    if (keeperItem && this.anyTurnRunning(pending.cardId)) throw new HttpError(409, "Wait for the running turn to finish.");
    // Your answers move the card, so they wait for a move already under way (docs/specs/2026-11-28-keeper-questions-in-check.md).
    if (keeperItem && this.moving.has(pending.cardId)) throw new HttpError(409, "Wait for the card's move to finish.");
    // Any other answer waits for a move too: a Park under way must not see a turn start or carry on
    // (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, Nothing new starts while Park runs).
    this.refuseWhileMoving(pending.cardId);
    // Send & sign off (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md, The answer): only on a question
    // that offers it, while its review is still being applied. A refusal records nothing.
    const signoff = (body as { signoff?: unknown }).signoff;
    if (signoff !== undefined && typeof signoff !== "boolean") throw new HttpError(400, "signoff must be true or false.");
    const offers = pending.item.kind === "question" && !!pending.item.offersSignoff;
    if (signoff === true) {
      const card = this.requireCard(pending.cardId);
      if (!offers || card.lane !== "spec" || !card.reviewApplying) {
        throw new HttpError(409, "This question can't sign off: the review isn't being applied any more. Press Send.");
      }
    }

    if (isAnswers(body)) this.claimImages(pending.cardId, ...Object.values(body.answers));
    this.db.setPendingAnswer(itemId, body);
    this.deps.hub.emit({ type: "pending.updated", cardId: pending.cardId, pending: null });
    // Your answer stays in the chat however it was given, since the question card goes once it's answered.
    if (isAnswers(body) && !opts.alreadyInChat) {
      this.addChat(pending.cardId, lane, "you", summarizeAnswers(body.answers));
    }
    // A question that offers Send & sign off leaves the request to its answer, so your last answer decides. It's
    // written before the answer reaches the session, through its waiter or as a new turn.
    if (offers && isAnswers(body)) {
      if (signoff === true) {
        this.db.updateCard(pending.cardId, { signoffAfterReview: true, signoffAfterAnswers: true });
      } else if (this.requireCard(pending.cardId).signoffAfterReview) {
        this.db.updateCard(pending.cardId, { signoffAfterReview: false, signoffAfterAnswers: false });
        this.addNote(pending.cardId, "spec", "You answered without Send & sign off, so Sign off is yours.");
      }
      this.refreshSpec(pending.cardId);
    }
    if (keeperItem && pending.item.kind === "question" && isAnswers(body)) {
      this.answerKeeper(pending.cardId, pending.item.questions, pending.item.issueIds!, body.answers);
      return;
    }

    const waiter = this.waiters.get(itemId);
    if (waiter) {
      this.waiters.delete(itemId);
      this.setState(pending.cardId, "working");
      waiter.resolve(body);
      // A tool result is only text: the answer's images follow as a message that joins the running turn.
      const images = pending.item.kind === "question" && isAnswers(body) ? imagesFollowUp(pending.item.questions, body) : null;
      if (images) this.deliver(pending.cardId, pending.sessionId, images);
      return;
    }
    // The turn that asked is gone (a restart, or its canUseTool call was aborted): the answer goes to the session
    // as a message, joining a turn that is still running rather than starting a second one beside it.
    if (pending.item.kind === "question" && isAnswers(body)) {
      let message = answerAsMessage(pending.item.questions, body.answers);
      // Send & sign off on a new turn sends the findings again first, as Retry would, so the card signs off only after
      // the whole review is applied. A running turn (a Retry) already carries them, and Send keeps your answers alone.
      const writer = this.db.getSession(pending.sessionId);
      if (offers && signoff === true && !this.turns.has(pending.sessionId) && writer?.lastMessage) {
        message = `${writer.lastMessage}\n\n${message}`;
      }
      this.deliver(pending.cardId, pending.sessionId, message);
    } else {
      this.setState(pending.cardId, "needs-you");
    }
  }

  /**
   * Chat about this (docs/specs/2026-11-29-chat-about-this.md): the question closes unanswered, the chat notes it and
   * shows your words, and the session gets them as the question's result, or as a new turn when the turn that asked
   * is gone. Only on a question `canChatAbout` allows: never the keeper's, one asked during a review, or a permission.
   */
  private chatAbout(pending: PendingRow, chat: unknown, opts: { alreadyInChat?: boolean }): void {
    this.refuseWhileMoving(pending.cardId);
    const text = typeof chat === "string" ? chat.trim() : "";
    if (!text) throw new HttpError(400, "Write a message first.");
    if (pending.item.kind !== "question" || !canChatAbout(pending.item)) {
      throw new HttpError(400, "You can't chat about this. Answer it instead.");
    }
    const { questions } = pending.item;
    const lane = this.db.getSession(pending.sessionId)?.lane ?? this.requireCard(pending.cardId).lane;
    // A command leaves the question open, with no note and no result for the turn that asked: it waits behind the
    // question, or starts a turn of its own when that turn is gone (docs/specs/2026-12-14-commands-in-all-chats.md).
    const session = this.db.getSession(pending.sessionId);
    if (session) this.refuseCommand(this.requireCard(pending.cardId), session, text, this.chatWording(pending.cardId, lane));
    if (session && commandWord(text) !== null) {
      if (!opts.alreadyInChat) this.addChat(pending.cardId, lane, "you", text);
      this.deliver(pending.cardId, pending.sessionId, text);
      return;
    }
    this.claimImages(pending.cardId, text);
    this.db.setPendingAnswer(pending.id, { chat: text });
    this.deps.hub.emit({ type: "pending.updated", cardId: pending.cardId, pending: null });
    // A talking question's note went in at the press.
    if (!pending.item.talking) this.addNote(pending.cardId, lane, chatNote(questions));
    if (!opts.alreadyInChat) this.addChat(pending.cardId, lane, "you", text);

    const waiter = this.waiters.get(pending.id);
    if (waiter) {
      this.waiters.delete(pending.id);
      this.setState(pending.cardId, "working");
      waiter.resolve({ chat: text });
      const images = imagesFollowUp(questions, { chat: text });
      if (images) this.deliver(pending.cardId, pending.sessionId, images);
      return;
    }
    const wording = this.chatWording(pending.cardId, lane);
    this.deliver(pending.cardId, pending.sessionId, chatAsMessage(questions, text, wording) + sayWaiting(wording));
  }

  /**
   * Chat about this's press, `{ talk: true }` (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md). Where
   * the session can wait for you (`talk`), the question closes unanswered and the turn that asked is told to end and
   * wait for your words; with no turn waiting, nothing is delivered and your next message starts one. Where the turn
   * must end with its report (`ask-again`), the question is stamped `talking` and stays open: its waiter waits for your
   * words through `chatAbout`. The note goes into the chat at the press, either way.
   */
  private talkAbout(pending: PendingRow): void {
    this.refuseWhileMoving(pending.cardId);
    if (pending.item.kind !== "question" || !canChatAbout(pending.item)) {
      throw new HttpError(400, "You can't chat about this. Answer it instead.");
    }
    if (pending.item.talking) throw new HttpError(409, "You're already talking it over.");
    const { questions } = pending.item;
    const lane = this.db.getSession(pending.sessionId)?.lane ?? this.requireCard(pending.cardId).lane;
    const wording = this.chatWording(pending.cardId, lane);
    if (wording === "ask-again") {
      this.db.setPendingTalking(pending.id);
      const stamped = this.db.getPending(pending.id)!.item;
      this.deps.hub.emit({ type: "pending.updated", cardId: pending.cardId, pending: stamped });
      this.addNote(pending.cardId, lane, chatNote(questions));
      return;
    }
    this.db.setPendingAnswer(pending.id, { talk: true });
    this.deps.hub.emit({ type: "pending.updated", cardId: pending.cardId, pending: null });
    this.addNote(pending.cardId, lane, chatNote(questions));
    const waiter = this.waiters.get(pending.id);
    if (!waiter) return;
    this.waiters.delete(pending.id);
    this.setState(pending.cardId, "working");
    waiter.resolve({ talk: true });
  }

  /** Whether a session chatted about can wait for your reply in the chat (`talk`), or must carry on (`ask-again`). */
  private chatWording(cardId: string, lane: Lane): ChatWording {
    const card = this.db.getCard(cardId);
    return CHAT_LANES.includes(lane) && !(card && this.amending(card)) ? "talk" : "ask-again";
  }

  /**
   * The rules for a message that starts with a command, checked before anything is written: no `/hive:`, no refused
   * command, no images, not where the turn must end with its report (`ask-again`), not while a hands-off turn runs on the
   * session, and not while a retry waits for the plan's limit (docs/specs/2026-12-14-commands-in-all-chats.md).
   */
  private refuseCommand(card: CardRow, session: SessionRow, text: string, wording: ChatWording): void {
    const role = this.whoOf(card, session);
    const refusal = commandRefusal(text, `the ${role}`, ", which the card keeps for the whole lane");
    if (refusal) throw new HttpError(400, refusal);
    const word = commandWord(text);
    if (word === null) return;
    if (wording === "ask-again") {
      throw new HttpError(409, `The ${role} has to finish its turn with a report: chat in words, or answer.`);
    }
    if (this.turns.has(session.id) && this.waitsOnApi(card, session)) {
      const then = `then run /${word}.`;
      const amendment = this.amending(card);
      throw new HttpError(409,
        card.judging?.kind === "send-back" ? `Wait for the spec keeper to finish reading your feedback, ${then}`
        : card.judging ? `Wait for the spec keeper to finish judging, ${then}`
        : amendment && !amendment.takenOver ? `Wait for the spec writer to finish the amendment, ${then}`
        : card.reviewApplying ? `Wait for the spec writer to finish applying the review, ${then}`
        : `Wait for the ${role} to finish its turn, ${then}`);
    }
    const hold = this.hold.standing();
    if (session.retryOnLift && hold) throw new HttpError(409, commandHeldLine(hold, `the ${role}`, word));
  }

  async stop(cardId: string): Promise<void> {
    const card = this.requireCard(cardId);
    // Park is stopping everything already, and ends it as Stop would if it fails.
    if (this.parking.has(cardId)) return;
    if (this.starting.has(cardId)) throw new HttpError(409, bringingInMain(card.lane, "Stop"));
    // A cut-off turn that waits for the startup put back ends as a stopped turn once that's done, instead of resuming.
    if (this.waitsForPutBack.has(cardId)) {
      this.resumeStopped.add(cardId);
      return;
    }
    // A card that waits for Claude's API has no turn to interrupt: its wait ends as a stopped turn would
    // (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, The wait).
    if (card.waiting && !this.anyTurnRunning(cardId)) return this.stopWaiting(cardId);
    // The tester's run beginning, before its turn: the set-aside and the app's wait stop, and the run ends.
    const run = this.testerRuns.get(cardId);
    const tester = this.db.getSessionFor(cardId, "check", TESTER);
    if (run && !(tester && this.turns.has(tester.id))) run.abort.abort();
    // Check's tester waiting for a setup is stopped as its run would be: the setup ends as Build's Stop ends it, and
    // the setup's end gives "The tester was stopped." with Retry, so the round never lands untested
    // (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, The tester's run).
    const testerWaits = card.lane === "check" && this.testerWaitsForSetup.has(cardId);
    if (testerWaits) this.testerStopWaits.add(cardId);
    // The seeder before its turn starts (the sweep, the data folder), in Try it or before Check's tester: it ends as
    // stopped as soon as it gets there.
    if ((card.lane === "tryit" || card.lane === "check") && card.seed?.state === "running") {
      const seeder = this.db.getSessionFor(cardId, card.lane, SEEDER);
      if (!seeder || !this.turns.has(seeder.id)) this.seederStopped.add(cardId);
    }
    // Build waits for a setup that is still listing files, before its turn starts: it ends as soon as it gets there.
    if ((card.lane === "build" || testerWaits) && card.setup?.status === "running") {
      const setup = this.db.getSessionFor(cardId, "refine", SETUP);
      if (!setup || !this.turns.has(setup.id)) this.setupStopped.add(cardId);
    }
    for (const session of this.cardSessions(cardId)) {
      const running = this.turns.get(session.id);
      if (!running) continue;
      this.stopping.add(session.id);
      await running.interrupt();
    }
  }

  retry(cardId: string): void | Promise<void> {
    const card = this.requireCard(cardId);
    this.refuseWhileMoving(cardId);
    this.refuseWhileWaiting(card);
    const last = this.db.lastChatItem(cardId, card.lane);
    if (this.anyTurnRunning(cardId)) {
      // A second press of the same Retry: the turn runs again already, which is what it asked for.
      if (!(last?.kind === "error" && last.actions.includes("retry"))) return;
      throw new HttpError(409, "A turn is already running.");
    }
    if (!last || last.kind !== "error" || !last.actions.includes("retry")) {
      throw new HttpError(409, "There is no failed turn to retry.");
    }
    // A seeder that didn't finish, whose line is the lane's last: the app stops and the seeder runs again in its session
    // (docs/specs/2026-12-03-test-data-for-try-it.md, The seeder's turn). A failed Send back pick's line offers Retry too,
    // and its `judging` stays set either way round, so the newer line decides, by whose it is: the seeder's opens with
    // the seed's reason, the hive's own words, written after `seed.endedAt` (`isSeederLine`).
    if (card.lane === "tryit" && isSeederLine(card.seed, last)) return this.seedAgain(cardId);
    // Check's seeder, before the tester: again in Check's session, with no app to clear; its `done` end starts the
    // tester (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md, The seeder's turn in Check).
    if (card.lane === "check" && isSeederLine(card.seed, last)) return this.startSeeder(cardId, "check", { again: true });
    // A spec keeper turn that failed: the same message goes to the spec writer's session again.
    if (card.judging) {
      const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!);
      const { kind, issueIds } = card.judging;
      // A keeper message that couldn't be built (a broken role file): build it again.
      if (writer && !writer.lastMessage && kind === "send-back") {
        this.startSendBack(cardId, card.sendBack?.text ?? "");
        return;
      }
      if (writer && !writer.lastMessage && kind !== "answers" && kind !== "send-back") {
        return this.startKeeper(cardId, kind, this.db.issuesFor(cardId).filter((i) => issueIds.includes(i.id)));
      }
      if (!writer?.lastMessage) throw new HttpError(409, "There is no spec keeper turn to retry.");
      this.startTurn(cardId, writer.id, writer.lastMessage,
        { ...this.keeperOptions(card.judging), origin: this.lastOrigin(writer.id) });
      return;
    }
    // Every Retry in Ship starts the landing over (docs/specs/2026-11-27-ship-lane.md).
    if (card.lane === "ship") return this.land(cardId, {});
    // An amendment turn that failed: the same message again, with the amendment report (or built again, when it
    // couldn't be built the first time).
    const amendment = this.amending(card);
    if (amendment) {
      const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!)!;
      if (!writer.lastMessage) return this.startAmendment(cardId, amendment, { kind: "tryit", settled: [] });
      this.startTurn(cardId, writer.id, writer.lastMessage,
        { ...this.amendmentOptions(), origin: this.lastOrigin(writer.id) });
      return;
    }
    // Every Retry in Plan brings in the latest main first, so a plan that waited for code that has landed since reads it
    // (docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md).
    if (card.lane === "plan") return this.startPlanner(cardId, null, { retry: true });
    if (card.lane === "check") {
      // A round whose reviewer is in gets a new tester, without the reviewer again
      // (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, Check's way on).
      if (card.checkRun?.reviewer) {
        void this.handOff(cardId, () => this.startTester(cardId));
        return;
      }
      // A review is a fresh read: Retry starts a new reviewer for the same round.
      this.startReviewer(cardId);
      return;
    }
    if (card.lane === "build") {
      // A stored report whose checkpoint failed: redo only the checkpoint and the move, not the build.
      if (card.build) {
        void this.oneMoveAtATime(cardId, () => this.finishBuild(cardId))
          .catch((error: unknown) => this.log(`Finishing the build of card ${cardId} failed: ${String(error)}`));
        return;
      }
      // A developer that has had no turn yet in this visit: start it afresh, bringing in main again.
      const developer = this.db.getSessionFor(cardId, "build", LANE_ROLE.build!);
      if (!developer?.lastMessage) {
        void this.startDeveloper(cardId)
          .catch((error: unknown) => this.log(`Starting the developer of card ${cardId} failed: ${String(error)}`));
        return;
      }
    }
    const session = this.requireLaneSession(cardId);
    if (!session.lastMessage) throw new HttpError(409, "There is no failed turn to retry.");
    // An unfinished review whose Review & sign off request has ended (a Stop or a failure): its findings go again
    // without the sign-off line, which is no longer true. A restart keeps the request, and the line with it.
    const message = card.lane === "spec" && card.reviewApplying && !card.signoffAfterReview
      ? withoutSignoffLine(session.lastMessage)
      : session.lastMessage;
    this.startTurn(cardId, session.id, message, { ...this.turnOptions(session.role), origin: this.lastOrigin(session.id) });
  }

  // ---------- the review gate ----------

  /**
   * Start the blind review of the spec as it is on disk now (spec: Review). During an amendment, `amendmentDiff` is the
   * spec's diff since it started, and the reviewer reports only on that change and what it breaks. `signoff` is Review &
   * sign off: every start writes the card's request, so it belongs to this review alone
   * (docs/specs/2026-11-29-review-sign-off.md).
   */
  review(cardId: string, amendmentDiff?: string, opts: { signoff?: boolean } = {}): void {
    const card = this.requireCard(cardId);
    if (card.lane !== "spec" || !card.specPath) throw new HttpError(409, "Only a spec can be reviewed.");
    this.refuseWhileMoving(cardId);
    if (this.anyTurnRunning(cardId)) throw new HttpError(409, "Wait for the running turn to finish.");
    if (card.reviewApplying) throw new HttpError(409, "The last review wasn't finished. Retry it first.");
    const { hash } = readSpec(card.worktreePath!, card.specPath);
    if (!hash) throw new HttpError(409, "There is no spec to review yet.");
    const reviewMd = join(this.deps.specFormatDir, "review.md");
    if (!existsSync(reviewMd)) throw new HttpError(409, `The review guide is missing: ${reviewMd}`);
    this.refuseWhileWaiting(card);

    const role = this.deps.role(SPEC_REVIEWER);
    // You judged the spec ready: the writer's pending retry mustn't run beside the review, held back or not
    // (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, What clears it).
    const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!);
    if (writer?.retryOnLift) this.db.updateSession(writer.id, { retryOnLift: null });
    // While the plan's limit holds, the review waits, and starts as Review would once it lifts
    // (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, Holding back new turns).
    if (this.hold.standing()) {
      this.db.updateCard(cardId, { signoffAfterReview: !!opts.signoff, signoffAfterAnswers: false });
      this.holdBack(cardId, null, "spec", "review");
      this.refreshSpec(cardId);
      return;
    }
    const sessionId = randomUUID();
    const amendment = this.openAmendment(card);
    const reviews = this.db.sessionsFor(cardId).filter((s) => s.role === SPEC_REVIEWER).length;
    this.db.insertSession({
      id: sessionId, cardId, lane: "spec", role: SPEC_REVIEWER, kind: role.kind,
      label: amendment ? `Amendment ${amendment.n} review` : `review ${reviews + 1}`,
    });
    this.reviews.set(cardId, { sessionId, hash });
    const brief = [
      `Review the spec at ${join(card.worktreePath!, card.specPath)}. Read ${reviewMd} and follow its "For the reviewer" part.`,
      ...(amendment && amendmentDiff !== undefined
        ? [
            "",
            `This is Amendment ${amendment.n} to a signed-off spec. What the spec writer changed: ` +
              `${sentence(amendment.summary ?? "(no summary)")} Report only on this change and on anything it breaks. ` +
              "The spec's diff since the amendment started:",
            "",
            "```diff",
            amendmentDiff.trim() || "(no change)",
            "```",
          ]
        : []),
    ].join("\n");
    this.startTurn(cardId, sessionId, brief, this.turnOptions(SPEC_REVIEWER));
    // Every review start writes the request, and why it's set: only an answer with Send & sign off sets the second.
    this.db.updateCard(cardId, { signoffAfterReview: !!opts.signoff, signoffAfterAnswers: false });
    this.refreshSpec(cardId);
  }

  private onReviewEnded(cardId: string, outcome: TurnOutcome, stopped: boolean): void {
    const started = this.reviews.get(cardId);
    this.reviews.delete(cardId);
    // A review that ends unfinished ends a Review & sign off request: Sign off is yours (docs/specs/2026-11-29-review-sign-off.md).
    const again = (message: string) => {
      this.db.updateCard(cardId, { signoffAfterReview: false });
      this.addError(cardId, "spec", message, ["review"]);
    };
    if (stopped || (outcome.kind === "ok" && outcome.interrupted)) return again("The review was stopped. Press Review again.");
    if (outcome.kind === "error") return again(outcome.line ?? `The review failed: ${outcome.message}`);
    const report = parseReviewReport(outcome.report);
    if (!report) return again("The review didn't return a report.");
    if (report.status === "blocked") return again(`The reviewer couldn't review the spec: ${report.reason}`);

    const card = this.requireCard(cardId);
    const { hash } = readSpec(card.worktreePath!, card.specPath!);
    if (!started || hash !== started.hash) {
      this.db.updateCard(cardId, { signoffAfterReview: false });
      this.addNote(cardId, "spec", "The spec changed during the review, so its findings may not fit. Press Review again.");
      return;
    }
    if (report.findings.length === 0) {
      this.db.updateCard(cardId, { reviewedSpecHash: hash });
      // With a Review & sign off request, the sign-off note follows instead (docs/specs/2026-11-29-review-sign-off.md).
      this.addNote(cardId, "spec", reviewNote({ fixes: 0, decisions: 0, signoff: card.signoffAfterReview }));
      this.afterReviewFresh(cardId);
      return;
    }
    const fixes = report.findings.filter((f) => f.kind === "fix").length;
    const decisions = report.findings.length - fixes;
    this.addNote(cardId, "spec", reviewNote({ fixes, decisions, signoff: card.signoffAfterReview }));
    let options: ReturnType<Hive["turnOptions"]>;
    try {
      options = this.turnOptions(LANE_ROLE.spec!);
    } catch (error) {
      return again(`The review's findings can't be sent to the spec writer: ${(error as Error).message}`);
    }
    this.db.updateCard(cardId, { reviewApplying: true });
    const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!)!;
    // A start that fails (a role file broken since the review began) must not leave this turn-end handler early: the
    // reviewer's turn has already left `turns`, so its turn.ended still has to follow, with Review again to offer.
    try {
      this.startTurn(cardId, writer.id, findingsMessage(report.findings, { signoff: card.signoffAfterReview }), options);
    } catch (error) {
      this.db.updateCard(cardId, { reviewApplying: false });
      return again(`The review's findings can't be sent to the spec writer: ${(error as Error).message}`);
    }
  }

  /** The spec writer's turn ended. If it was the review turn, only a finished one makes the spec reviewed. */
  private onWriterEnded(cardId: string, outcome: TurnOutcome, stopped: boolean, withdrew: boolean): void {
    const card = this.requireCard(cardId);
    if (!card.reviewApplying) return;
    const finished = outcome.kind === "ok" && !outcome.interrupted && !stopped && !withdrew;
    if (finished) {
      const { hash } = readSpec(card.worktreePath!, card.specPath!);
      this.db.updateCard(cardId, { reviewApplying: false, reviewedSpecHash: hash });
      // A question that didn't offer Send & sign off, or an answer with Send, has cleared a Review & sign off request,
      // so Sign off is yours again.
      this.addNote(cardId, "spec",
        card.signoffAfterReview ? "The review is applied." : "The review is applied. You can sign off.");
      this.afterReviewFresh(cardId);
    } else {
      const why = outcome.kind === "error" ? `: ${outcome.message}` : ".";
      // A Stop or a failure ends a Review & sign off request; only a restart that cuts off this turn keeps it
      // (recoverAfterRestart), and Retry sends the findings again without the sign-off line.
      this.db.updateCard(cardId, { signoffAfterReview: false });
      const line = outcome.kind === "error" && outcome.line ? outcome.line : `The review wasn't finished${why}`;
      this.addError(cardId, "spec", `${line} Retry sends its findings again.`, ["retry"]);
    }
  }

  // ---------- the planner ----------

  /**
   * Start the planner: at sign-off, at Resume, and at every Retry in Plan. Every planner turn outside an amendment first
   * brings in the latest main, as Build does, so the planner reads the code that's on main now, and a plan that waited
   * for code that has landed since goes on with Retry (docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md).
   * An amendment's planner plans from the branch Check passed: main coming in would change the code its empty plan's way
   * back to Try it rests on, and Build brings it in. Until the turn starts, the card reads ▶ working, and Retry, Stop,
   * Park and Back to Spec wait for it (`starting`), as while the developer is started.
   *
   * `retry` sends the planner's last message again, its opening paragraph replaced by what bringing in main did this
   * time. A planner with no last message, one a restart cut off before its turn, starts afresh.
   */
  private async startPlanner(
    cardId: string,
    amending: { amendment: AmendmentRow; diff: string } | null = null,
    { retry = false }: { retry?: boolean } = {},
  ): Promise<void> {
    if (this.standsDown(cardId)) return;
    this.starting.add(cardId);
    this.setState(cardId, "working");
    this.deps.hub.emit({ type: "turn.started", cardId }); // so the line shows while main comes in
    try {
      const card = this.requireCard(cardId);
      const existing = this.db.getSessionFor(cardId, "plan", LANE_ROLE.plan!);
      const resend = retry ? existing?.lastMessage ?? null : null;
      const open = this.openAmendment(card);
      const inAmendment = !!amending || open?.step === "plan";
      // Started afresh inside an amendment (a restart cut off its start): its diff is read again, as Resume reads it.
      if (!resend && !amending && open?.step === "plan") {
        amending = { amendment: open, diff: await this.deps.git.diffFile(card.worktreePath!, open.base, card.specPath!) };
      }
      // Until the new turn starts, a restart leaves no earlier message to send again: Retry then starts afresh.
      if (existing && !resend && !inAmendment) this.db.updateSession(existing.id, { lastMessage: null });
      const main = inAmendment ? null : await this.bringInMainForPlan(card);
      if (this.gone(cardId) || this.requireCard(cardId).lane !== "plan") return;
      let planner = existing;
      if (!planner) {
        const role = this.deps.role(LANE_ROLE.plan!);
        const id = randomUUID();
        this.db.insertSession({ id, cardId, lane: "plan", role: LANE_ROLE.plan!, kind: role.kind });
        planner = this.db.getSession(id)!;
      }
      const body = resend
        ? withFreshCardList(withoutMainLine(resend), this.plannerCardList(card))
        : this.plannerMessage(card, amending, !!existing);
      this.startTurn(cardId, planner.id, main ? `${main}\n\n${body}` : body, {
        ...this.turnOptions(LANE_ROLE.plan!), ...(resend ? { origin: this.lastOrigin(planner.id) } : {}),
      });
    } catch (error) {
      // Back to Spec too: this line replaces a wait line's, and Park stays in the card's ☰.
      if (!this.gone(cardId)) {
        this.addError(cardId, "plan", `The planner couldn't start: ${sentence((error as Error).message)}`, ["retry", "back-to-spec"]);
      }
    } finally {
      this.starting.delete(cardId);
      this.settle(cardId);
    }
  }

  /**
   * The planner's message: an amendment's diff, a revised spec, or a first plan. Every one ends with the project's cards
   * that aren't on main, so a plan that has to wait can name the one that brings the code
   * (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md). Retry sends it again with that list read afresh
   * (`withFreshCardList`).
   */
  private plannerMessage(card: CardRow, amending: { amendment: AmendmentRow; diff: string } | null, again: boolean): string {
    // An amendment is planned as what's left to build (docs/specs/2026-11-28-try-it-send-back.md, Plan and Build).
    const message = amending
      ? [
          `This is Amendment ${amending.amendment.n} to the spec at ${card.specPath}: ` +
            `${sentence(amending.amendment.summary ?? "(no summary)")} The spec's diff since the amendment started is ` +
            "below. The branch already builds the spec as it was before it. Plan only what's left to bring the branch " +
            "in line with the amended spec, and write that plan as your report. When the branch already builds the amended " +
            "spec, report `done` with no steps.",
          "",
          "```diff",
          amending.diff.trim() || "(no change)",
          "```",
        ].join("\n")
      : again
        ? `The spec was revised and signed off again: ${card.specPath}. Read it again and write the build plan as your report.`
        : `The spec for this card is signed off: ${card.specPath}. Read it and the code, and write the build plan as your report.`;
    return [message, ...this.unkeptMockupNote(card), this.plannerCardList(card)].join("\n\n");
  }

  /**
   * Bring the latest main into the card's branch before a planner turn, as Build does at its start: a freshly fetched
   * origin/main, or main without a remote, merged, never rebased. A merge that stops on conflicts is aborted, so the
   * planner reads the branch as it was and Build meets the conflicts; an unfinished merge already there is left for
   * Build. Notes what it did in Plan, and returns the paragraph that opens the planner's message.
   */
  private async bringInMainForPlan(card: CardRow): Promise<string> {
    const worktree = card.worktreePath!;
    const base = await this.deps.git.mainBase(this.db.getProject(card.projectId)!.path);
    if (this.gone(card.id)) return "";
    if (base.fetchFailed) this.addNote(card.id, "plan", `Couldn't fetch origin: ${sentence(base.fetchFailed)} Using the last fetched ${base.ref}.`);
    const lastFetched = base.fetchFailed ? ` Fetching origin failed, so ${base.ref} is as last fetched.` : "";
    if (await this.deps.git.mergeInProgress(worktree)) {
      if (this.gone(card.id)) return "";
      this.addNote(card.id, "plan", `An unfinished merge is in the worktree, so ${base.ref} wasn't brought in. Build finishes it.`);
      return `${MAIN_LINE} couldn't bring in ${base.ref}: an unfinished merge is in this worktree. ${MAY_LACK}${lastFetched}`;
    }
    const merge = await this.deps.git.mergeMain(worktree, base.ref);
    if (merge.kind === "conflict") {
      try {
        await this.deps.git.abortMerge(worktree);
      } catch (error) {
        this.log(`Aborting the merge of ${base.ref} on card ${card.id} before its planner failed: ${String(error)}`);
        // The conflicted merge is still in the worktree: say so, not that the branch is as it was.
        if (this.gone(card.id)) return "";
        this.addNote(card.id, "plan", `Bringing in ${base.ref} stopped on conflicts in ${merge.files.join(", ") || "some files"}, ` +
          "and the merge couldn't be undone, so it's unfinished in the worktree. Build finishes it.");
        return `${MAIN_LINE} couldn't bring in ${base.ref}: the merge stopped on conflicts in ` +
          `${merge.files.join(", ") || "some files"} and couldn't be undone, so this worktree holds an unfinished merge. ` +
          `${MAY_LACK}${lastFetched}`;
      }
    }
    if (this.gone(card.id)) return "";
    this.addNote(card.id, "plan", planMergeNote(merge, base.ref));
    return planMainLine(merge, base.ref) + lastFetched;
  }

  /**
   * The project's cards that aren't on main yet, for the planner: by id, title, lane and idea text, in board lane order
   * and oldest first within a lane, as the wait options list them. Leaves out the card itself, the ideas in its waiting
   * chain (they'd loop) and cards being deleted. The report's `waitsFor` is checked again when it arrives.
   */
  private plannerCardList(card: CardRow): string {
    const cards = this.db.listCards();
    const chain = new Set(waitingChain(card.id, cards.filter((c) => !this.hidden(c.id))).map((e) => e.id));
    const order = new Map(LANES.map((lane, i) => [lane.id, i]));
    const listed = cards
      .filter((c) => c.projectId === card.projectId && c.lane !== "done" && c.id !== card.id)
      .filter((c) => !chain.has(c.id) && !this.hidden(c.id))
      // Stable, so oldest first within a lane, as listCards returns them.
      .sort((a, b) => order.get(a.lane)! - order.get(b.lane)!);
    if (listed.length === 0) return NO_CARD_LIST;
    const name = (lane: Lane) => LANES.find((l) => l.id === lane)?.name ?? lane;
    return [
      CARD_LIST_HEAD,
      // Another card's images stay with it: its idea's markers are words here (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md).
      ...listed.map((c) => `- ${c.id}: “${c.title}” (${name(c.lane)}). The idea: ${imagesAsWords(c.ideaText).trim()}`),
    ].join("\n");
  }

  private async onPlannerEnded(cardId: string, outcome: TurnOutcome, stopped: boolean): Promise<void> {
    const fail = (message: string, actions: LaneErrorAction<"plan">[]) => this.addError(cardId, "plan", message, actions);
    if (stopped || (outcome.kind === "ok" && outcome.interrupted)) return fail("The planner was stopped.", ["retry"]);
    if (outcome.kind === "error") {
      // A hook that blocked the message blocks it again on Retry: the way out a missing plan offers is offered too.
      const blocked = outcome.blockedByHook !== undefined;
      return fail(outcome.line ?? `The planner failed: ${outcome.message}`, blocked ? ["retry", "back-to-spec"] : ["retry"]);
    }
    const report = parsePlanReport(outcome.report);
    if (!report) return fail("The planner didn't return a plan.", ["retry", "back-to-spec"]);
    if (report.status === "blocked") {
      return fail(`The planner couldn't plan from this spec: ${report.reason}`, ["retry", "back-to-spec"]);
    }
    // A plan that has to wait stays in Plan with its wait line, and turns needs-you as a blocked one does
    // (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md).
    if (report.status === "waiting") return this.addWait(cardId, report.missing, report.waitsFor);
    const card = this.requireCard(cardId);
    const amendment = this.openAmendment(card);
    // Only an amendment can have nothing left to build: a plan with no steps is no plan for a fresh spec. An amendment's
    // goes straight back to Try it while nothing would reach the developer, otherwise to Build like any plan
    // (laneAfterEmptyPlan, docs/changelog/2026-12-05-amendment-with-nothing-to-build.md).
    if (report.plan.steps.length === 0) {
      const planning = amendment?.step === "plan" ? amendment : null;
      let held = card.keeperFixes?.ids.length ?? 0;
      let changed: string[] | null = null;
      if (planning) {
        changed = await this.changedInAmendment(card, planning);
        // Parked, deleted or moved while git answered: nothing to move.
        const now = this.gone(cardId) ? null : this.requireCard(cardId);
        if (!now || now.lane !== "plan" || now.amendment !== planning.id) return;
        held = now.keeperFixes?.ids.length ?? 0;
      }
      const lane = laneAfterEmptyPlan(planning && { points: planning.points, heldFixes: held, changed });
      if (lane === "plan") return fail("The planner returned a plan with no steps.", ["retry", "back-to-spec"]);
      if (lane === "tryit") return this.backToTryItUnbuilt(cardId, planning!);
    }
    // A new plan starts Check's rounds over. An amendment's plan goes to the developer as the amendment's.
    if (amendment?.step === "plan") this.db.updateAmendment(amendment.id, { step: "build" });
    this.db.updateCard(cardId, { plan: report.plan, lane: laneAfterPlan("done"), check: null });
    this.db.addEvent(cardId, "plan", report.plan, randomUUID());
    this.deps.hub.emit({ type: "plan.updated", cardId, plan: report.plan });
    this.emitCard(cardId);
    void this.startDeveloper(cardId)
      .catch((error: unknown) => this.log(`Starting the developer of card ${cardId} failed: ${String(error)}`));
  }

  /**
   * The tracked files but the spec that changed since the amendment started, committed or not, so a Build that ran
   * inside the amendment before a Back to Spec still gets its Check; null when git couldn't tell, which counts as changed
   * (docs/changelog/2026-12-05-amendment-with-nothing-to-build.md).
   */
  private async changedInAmendment(card: CardRow, amendment: AmendmentRow): Promise<string[] | null> {
    try {
      return await this.deps.git.changedSince(card.worktreePath!, amendment.base, card.specPath!);
    } catch (error) {
      this.log(`Reading what changed on card ${card.id} since Amendment ${amendment.n} started failed: ${String(error)}`);
      return null;
    }
  }

  /**
   * Plan → Try it for an amendment with nothing to build: the code is as Check passed it, so `Card.plan` and
   * `Card.check` stay, the amendment closes, and your words, which only the developer reads, go.
   */
  private async backToTryItUnbuilt(cardId: string, amendment: AmendmentRow): Promise<void> {
    this.db.updateAmendment(amendment.id, { step: "after" });
    this.addNote(cardId, "plan", `Nothing is left to build for Amendment ${amendment.n}, and the code is as Check ` +
      "passed it, so the card goes back to Try it without Build or Check.");
    await this.moveToTryIt(cardId, "plan", { feedback: null },
      `Back from Amendment ${amendment.n} with nothing to build: the code is as you tried it.`);
  }

  // ---------- the worktree's setup ----------

  /**
   * A setup run for the card's worktree, in the background: the card's ports, the checkout's local files to choose
   * from, and a new setup session (docs/specs/2026-11-27-worktree-setup-and-try-it.md, Setup).
   */
  private async startSetup(cardId: string): Promise<void> {
    if (this.standsDown(cardId)) return;
    const card = this.requireCard(cardId);
    if (!card.worktreePath || card.setup?.status === "running") return;
    // A setup that was listing files when Park came stands down: during the Park, it's noted so a Park that fails ends
    // it as stopped; after it, the worktree it started for is gone, and a start again has its own
    // (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, Nothing new starts while Park runs).
    const standsDown = (): boolean => {
      if (this.parking.has(cardId)) {
        this.setupStoodDown.add(cardId);
        return true;
      }
      return this.gone(cardId) || this.db.getCard(cardId)?.worktreePath !== card.worktreePath;
    };
    // A new setup moves on from an earlier one that hit the limit
    // (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, What clears it).
    for (const s of this.db.sessionsFor(cardId)) {
      if (s.role === SETUP && s.retryOnLift) this.db.updateSession(s.id, { retryOnLift: null });
    }
    const project = this.db.getProject(card.projectId)!;
    // A re-run that fails keeps the setup that worked before it, stored with the running one so a restart keeps it too.
    const starting: SetupReport = card.setup?.status === "done" ? { ...noSetup(), previous: card.setup } : noSetup();
    // Marked running at once, so a second start (Build entry, a button) waits for this one instead of racing it.
    this.setSetup(cardId, starting);
    this.setupStopped.delete(cardId);
    try {
      // The setup checks its commands on the card's ports, where the app would be running.
      if (card.lane === "tryit") await this.apps.stop(cardId);
      // Nor beside a server the developer left on them, when it runs again at the end of Build.
      if (card.lane === "build") await this.stopCardServers(cardId, "build");
      if (standsDown()) return;
      const role = this.deps.role(SETUP);
      if (card.port === null) {
        const port = await this.assignPort(cardId);
        if (standsDown()) return;
        if (port === null) return this.endSetup(cardId, { reason: "No free ports: every block of 10 in 5200–5999 is taken by a card." });
      }
      // Where setup points the app's own data: git-ignored by its own .gitignore, so it never lands
      // (docs/specs/2026-12-03-test-data-for-try-it.md, The data folder and setup).
      const dataFolder = await this.deps.git.ensureDataFolder(card.worktreePath);
      if (standsDown()) return;
      const instructions = await this.deps.git.instructionsHash(card.worktreePath);
      if (standsDown()) return;
      // What this setup prepares for: a landing whose base has commits it lacks prepares again (prepareForTests).
      const head = await this.deps.git.headCommit(card.worktreePath).catch(() => null);
      if (standsDown()) return;
      const local = await this.deps.git.listLocalFiles(project.path);
      if (standsDown()) return;
      // What wasn't copied: the candidates first, as the ones worth a look, then the junk. `.claude/` holds the hive's
      // own worktrees and your Claude settings, and is never worth naming.
      const junk = local.junk.filter((j) => j !== ".claude/" && !j.startsWith(".claude/"));
      this.setSetup(cardId, { ...starting, instructions, head, leftOut: [...local.candidates.map((c) => c.path), ...junk] });
      // Stop was pressed while Build waited and the files were still being listed: no turn to interrupt yet.
      if (this.setupStopped.delete(cardId)) return this.endSetup(cardId, { reason: "It was stopped." });
      const id = randomUUID();
      this.db.insertSession({ id, cardId, lane: "refine", role: SETUP, kind: role.kind });
      const port = this.requireCard(cardId).port!;
      this.startTurn(cardId, id, [
        "Set up this card's worktree so it runs like the person's checkout, without stepping on it.",
        "",
        `The checkout: ${project.path}`,
        `This worktree: ${card.worktreePath}`,
        `The card's ports: ${portRange(port)}`,
        `The data folder: ${dataFolder}`,
        "",
        "Point the app's own data into the data folder, by this absolute path, wherever an environment variable or flag " +
          "can move it: never /tmp or a folder in the person's home. Report where it lives in `data`.",
        "",
        "Git-ignored entries in the checkout you may copy, with their sizes:",
        list(local.candidates.map((c) => `${c.path} (${human(c.bytes)})`)),
        "",
        junk.length ? `Left out already as junk: ${some(junk)}.` : "Nothing was left out as junk.",
        "",
        // A re-run finds the first run's work in place, and would take it for current.
        ...(starting.previous ? [
          "This worktree was set up before, and its code has changed since: main was brought in, or the card's own work " +
            "was added. What's already here may be out of date, so don't skip a step because its result exists. Install " +
            "the dependencies again, and run again whatever is built or generated from the code, such as an import " +
            "step, generated files or a cache of the project's classes.",
          "",
        ] : []),
        "End with your report.",
      ].join("\n"), this.turnOptions(SETUP));
    } catch (error) {
      if (standsDown()) return;
      this.endSetup(cardId, { reason: sentence((error as Error).message) });
    }
  }

  /**
   * Gives the card a free block of ports, one card at a time: two setups starting together would otherwise both read
   * the same blocks as free while the other's lsof checks were still running.
   */
  private assignPort(cardId: string): Promise<number | null> {
    const next = this.portQueue.then(async () => {
      const card = this.requireCard(cardId);
      if (card.port !== null) return card.port;
      // A card parked meanwhile, or never started, gets no ports: a start again assigns its own.
      if (card.lane === "ideas" || !card.worktreePath) return null;
      // A binned card's block stays reserved for its Restore.
      const taken = this.db.listCards({ binned: true }).map((c) => c.port).filter((p): p is number => p !== null);
      const port = await this.ports.assign(taken);
      if (port !== null) this.db.updateCard(cardId, { port });
      return port;
    });
    this.portQueue = next.catch(() => undefined);
    return next;
  }

  /** The copy tool's work: the hive's code copies, under the guards, and keeps track of what's in the worktree. */
  private async copyLocalFiles(cardId: string, paths: string[]): Promise<string> {
    const card = this.requireCard(cardId);
    const project = this.db.getProject(card.projectId)!;
    const outcomes = await this.deps.git.copyLocalFiles(project.path, card.worktreePath!, paths);
    const present = new Set(outcomes.filter((o) => o.result !== "refused").map((o) => bare(o.path)));
    const setup = this.requireCard(cardId).setup ?? noSetup();
    const copied = [...setup.copied, ...setup.leftOut.filter((p) => present.has(bare(p)))];
    // A path inside a listed folder (data/dev.db out of data/) isn't in the list, but it is in the worktree now.
    for (const o of outcomes) {
      if (o.result !== "refused" && !copied.some((c) => bare(c) === bare(o.path))) copied.push(o.path);
    }
    this.setSetup(cardId, { ...setup, copied, leftOut: setup.leftOut.filter((p) => !present.has(bare(p))) });
    return outcomes
      .map((o) => o.result === "copied" ? `${o.path}: copied (${count(o.files, "file", "files")})`
        : o.result === "kept" ? `${o.path}: kept (already in the worktree)`
          : `${o.path}: refused (${o.reason ?? "no reason given"})`)
      .join("\n");
  }

  private onSetupEnded(cardId: string, sessionId: string, outcome: TurnOutcome, stopped: boolean): void {
    clearTimeout(this.setupTimers.get(sessionId));
    this.setupTimers.delete(sessionId);
    const timedOut = this.timedOut.delete(sessionId);
    if (timedOut) return this.endSetup(cardId, { reason: "It ran longer than 10 minutes and was stopped." });
    if (stopped || (outcome.kind === "ok" && outcome.interrupted)) return this.endSetup(cardId, { reason: "It was stopped." });
    if (outcome.kind === "error") return this.endSetup(cardId, { reason: outcome.line ?? `It failed: ${sentence(outcome.message)}` });
    const report = parseSetupReport(outcome.report);
    if (!report) return this.endSetup(cardId, { reason: "It didn't return a report." });
    if (report.status === "blocked") return this.endSetup(cardId, { reason: sentence(report.reason) });
    this.endSetup(cardId, { done: { ...report, start: report.start.map((s) => ({ ...s, url: openableUrl(s.url) })) } });
  }

  /** A setup ends done or failed: stored, noted in the card's current lane, and Build goes on if it was waiting. */
  private endSetup(
    cardId: string,
    end: { reason: string } | { done: Extract<ReturnType<typeof parseSetupReport>, { status: "done" }> },
    { continueBuild = true } = {},
  ): void {
    const card = this.requireCard(cardId);
    const { previous, ...was } = card.setup ?? noSetup();
    // A landing waits for it, and reads what's stored below once this has run to its end.
    this.landingSetups.get(cardId)?.("done" in end ? null : end.reason);
    this.landingSetups.delete(cardId);
    if (!("done" in end) && previous) {
      // Preparing it again didn't finish: the setup that worked stays, commands and all.
      this.setSetup(cardId, previous);
      this.addNote(cardId, card.lane, `Preparing the worktree again didn't finish: ${end.reason} The earlier setup stays.`);
      this.tryItAfterSetup(cardId);
      if (continueBuild && card.lane === "build" && !this.starting.has(cardId)) {
        const developer = this.db.getSessionFor(cardId, "build", LANE_ROLE.build!);
        if (!developer?.lastMessage) {
          void this.startDeveloper(cardId)
            .catch((error: unknown) => this.log(`Starting the developer of card ${cardId} failed: ${String(error)}`));
        }
      }
      this.testerAfterSetup(cardId);
      if (continueBuild) this.checkAfterSetup(cardId);
      return;
    }
    const setup: SetupReport = "done" in end
      ? { ...was, ...end.done, status: "done", reason: null }
      : { ...was, status: "failed", reason: end.reason };
    this.setSetup(cardId, setup);
    this.db.addEvent(cardId, "setup", setup, randomUUID());
    const note = setup.status === "done"
      ? [
          "The worktree is set up.",
          setup.copied.length ? `Copied: ${some(setup.copied)}.` : "No local files were copied.",
          setup.leftOut.length ? `Left out: ${some(setup.leftOut)}.` : "",
          setup.shared.length ? `Shared with your checkout: ${setup.shared.join("; ")}.` : "",
          setup.data && setup.data.kind !== "none" && setup.data.where ? `The app's data: ${setup.data.where}.` : "",
        ].filter(Boolean).join(" ")
      : `The worktree's setup didn't finish: ${setup.reason} The developer installs what it needs itself.`;
    this.addNote(cardId, card.lane, note);
    // In Try it, the app starts again with the new commands, unless you stopped it.
    this.tryItAfterSetup(cardId);
    // Build waited for this setup: the developer starts now, whether it finished or not.
    const developer = this.db.getSessionFor(cardId, "build", LANE_ROLE.build!);
    if (continueBuild && card.lane === "build" && !developer?.lastMessage && !this.starting.has(cardId)) {
      void this.startDeveloper(cardId)
        .catch((error: unknown) => this.log(`Starting the developer of card ${cardId} failed: ${String(error)}`));
    }
    this.testerAfterSetup(cardId);
    if (continueBuild) this.checkAfterSetup(cardId);
  }

  /**
   * A finished build waited for this setup, run again because the project's instructions changed: it goes on to Check
   * now, on the new setup or, when that didn't finish, on the earlier one.
   */
  private checkAfterSetup(cardId: string): void {
    const card = this.requireCard(cardId);
    if (card.lane !== "build" || !card.build || this.starting.has(cardId)) return;
    void this.handOff(cardId, () => this.finishBuild(cardId, { refreshSetup: false }));
  }

  /**
   * Whether a CLAUDE.md changed in the worktree since its setup read them, through a merge of main or the card's own
   * work: the setup's commands, Ship's test command among them, may be out of date. A setup from before the fingerprint
   * counts as changed, once (docs/changelog/2026-12-24-setup-follows-claude-md.md). So does one that failed: what
   * changed may be what it lacked, and Ship runs no tests without a finished setup.
   */
  private async setupIsStale(card: CardRow): Promise<boolean> {
    if (!card.setup || card.setup.status === "running") return false;
    const now = await this.deps.git.instructionsHash(card.worktreePath!);
    return now !== null && now !== card.setup.instructions;
  }

  /**
   * Whether the base a landing squashes onto has commits the worktree's setup never saw: what it installed, imported or
   * generated may lack what they brought, such as a dependency or a class the tests load. A setup from before `head`
   * never counts, nor one git can't place (docs/changelog/2026-12-24-ship-prepares-when-main-moved.md).
   */
  private async setupIsBehind(card: CardRow, root: string, base: string): Promise<boolean> {
    const head = card.setup?.status === "done" ? card.setup.head : null;
    if (!head) return false;
    try {
      return !(await this.deps.git.isOn(root, base, head));
    } catch {
      return false;
    }
  }

  /**
   * In Try it, a setup's end starts the app again with its commands, unless you stopped it. A card that entered Try it
   * while this setup ran opens Try it now instead: the seeder may be due (docs/specs/2026-12-03-test-data-for-try-it.md).
   */
  private tryItAfterSetup(cardId: string): void {
    const waited = this.seederWaitsForSetup.delete(cardId);
    const card = this.db.getCard(cardId);
    if (!card || card.lane !== "tryit" || this.binning.has(cardId)) return;
    if (waited) {
      void this.openTryIt(cardId).catch((error: unknown) => this.log(`Opening Try it for card ${cardId} failed: ${String(error)}`));
      return;
    }
    if (card.setup?.status === "done" && !card.appStopped) {
      void this.startApp(cardId).catch((error: unknown) => this.log(`Starting the app of card ${cardId} failed: ${String(error)}`));
    }
  }

  /**
   * Check's tester waited for this setup: it starts now, whether the setup finished or not, as Build's developer does.
   * One you stopped while it waited is stopped instead, after the setup's own note, so its line and Retry come last.
   */
  private testerAfterSetup(cardId: string): void {
    if (!this.testerWaitsForSetup.delete(cardId)) return;
    const stopped = this.testerStopWaits.delete(cardId);
    if (this.requireCard(cardId).lane !== "check") return;
    if (stopped) {
      this.onTesterEnded(cardId, { kind: "ok", interrupted: true }, true);
      this.settle(cardId);
      return;
    }
    void this.handOff(cardId, () => this.startTester(cardId));
  }

  private setSetup(cardId: string, setup: SetupReport): void {
    this.db.updateCard(cardId, { setup });
    this.deps.hub.emit({ type: "setup.updated", cardId, setup, port: this.requireCard(cardId).port });
  }

  /** Set up the worktree again, from Try it's button: new files are copied, existing ones kept. */
  setupAgain(cardId: string): void {
    const card = this.requireCard(cardId);
    this.refuseWhileMoving(cardId);
    if (!card.worktreePath) throw new HttpError(409, "This card has no worktree yet.");
    if (card.setup?.status === "running") throw new HttpError(409, "The worktree is being set up already.");
    if (this.landingProjects.get(card.projectId) === cardId) throw new HttpError(409, "The card is landing.");
    this.refuseWhileSeeding(card, "The seeder is preparing the test data. Prepare it again once it's done.");
    // A setup never starts beside the tester's app (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, A round).
    if (card.lane === "check") {
      const reviewer = this.db.getSessionFor(cardId, "check", LANE_ROLE.check!);
      // Nor beside the seeder before the tester (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md).
      if ((reviewer && this.turns.has(reviewer.id)) || this.testerRuns.has(cardId) || this.isWaiting(card) ||
        card.seed?.state === "running") {
        throw new HttpError(409, "Check's round is under way. Prepare it again once it's done.");
      }
    }
    void this.startSetup(cardId).catch((error: unknown) => this.log(`Setting up card ${cardId} failed: ${String(error)}`));
  }

  /**
   * Stops what still listens on the card's ports from inside its worktree, as the card leaves Build, Check or Try it,
   * before the next lane's work starts. A failure is logged; it never holds up the move.
   */
  private async stopCardServers(cardId: string, leaving: Lane): Promise<void> {
    const card = this.requireCard(cardId);
    if (card.port === null || !card.worktreePath) return;
    try {
      const stopped = await this.ports.stopListeners(cardPorts(card.port), card.worktreePath);
      const ports = [...new Set(stopped.map((s) => s.port))];
      if (ports.length) this.addNote(cardId, leaving, `Stopped what was running on ${ports.join(" and ")}.`);
    } catch (error) {
      this.log(`Stopping the servers of card ${cardId} failed: ${String(error)}`);
    }
  }

  // ---------- Try it's seeder (docs/specs/2026-12-03-test-data-for-try-it.md) ----------

  /**
   * The card's seed as the page shows it: `laterVisit` once some Try it visit other than the open one ended after the
   * run started (or, for a `none` seed, after it was written). So a seed made before Check's tester isn't a later visit
   * on the card's first Try it visit, and is on the next
   * (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md, Try it after a seed in Check).
   */
  private seedDetail(card: CardRow): CardDetail["seed"] {
    const seed = card.seed;
    if (!seed) return null;
    const since = seed.startedAt ?? seed.endedAt;
    const visits = card.lane === "tryit" ? this.db.visitsFor(card.id).filter((v) => v.lane === "tryit") : [];
    const open = visits.filter((v) => v.leftAt === null).at(-1);
    const laterVisit = !!since && !!open && visits.some((v) => v !== open && v.leftAt !== null && v.leftAt > since);
    return { ...seed, laterVisit };
  }

  /** Writes the card's seed and tells the page, as setSetup does. */
  private setSeed(cardId: string, seed: SeedRun | null): void {
    this.db.updateCard(cardId, { seed });
    const card = this.db.getCard(cardId);
    if (card) this.deps.hub.emit({ type: "seed.updated", cardId, seed: this.seedDetail(card) });
  }

  /** The project's rules for the seeder as the rulebook holds them now; the rules for every role reach it as usual. */
  private seederRules(projectId: string): string[] {
    return ownRules(this.rulebookOf(projectId), SEEDER);
  }

  /** The card's first Try it visit since its last start: the seeder runs by itself only then. */
  private firstTryItVisit(card: CardRow): boolean {
    const since = card.parkedAt;
    return this.db.visitsFor(card.id).filter((v) => v.lane === "tryit" && (!since || v.enteredAt > since)).length <= 1;
  }

  /**
   * The card enters Try it (When the seeder runs): on the first visit since its last start, `seederPlan` decides
   * whether the seeder prepares the test data before the app starts; on a later visit the app starts on the data as it
   * was left. A setup still running is waited for: its end opens Try it. The seeder is marked running in the same tick
   * as the call, before `sweep` (the ports the last lane left), so the card reads ▶ working before anything settles it.
   * Returns once `sweep` is done; the seeder or the app starts after it.
   */
  private async openTryIt(cardId: string, sweep?: () => Promise<void>): Promise<void> {
    if (this.standsDown(cardId)) return;
    const card = this.requireCard(cardId);
    if (card.lane !== "tryit") return;
    if (card.setup?.status === "running") {
      this.seederWaitsForSetup.add(cardId);
      await sweep?.();
      return;
    }
    this.seederWaitsForSetup.delete(cardId);
    const project = this.db.getProject(card.projectId)!;
    const plan = !card.seed && this.firstTryItVisit(card) ? seederPlan({ setup: card.setup, projectName: project.name }) : null;
    if (plan?.kind === "run") {
      const starting = this.startSeeder(cardId, "tryit", { again: false, before: sweep });
      // The caller waits only for the sweep, as it did for the app; the seeder's start goes on.
      await this.seederSwept.get(cardId);
      void starting.catch((error: unknown) => this.log(`Starting the seeder of card ${cardId} failed: ${String(error)}`));
      return;
    }
    await sweep?.();
    if (this.gone(cardId) || this.requireCard(cardId).lane !== "tryit") return;
    if (plan) {
      const now = new Date().toISOString();
      this.setSeed(cardId, {
        state: "none", lane: "tryit", reason: plan.reason, summary: null, made: [], where: null, rules: [], startedAt: null,
        endedAt: now, changed: [],
      });
      if (plan.note) this.addNote(cardId, "tryit", plan.note);
    } else if (card.seed?.lane === "check" && this.firstTryItVisit(card)) {
      // The first visit after a seed before Check's tester: no seeder runs, and the note says where the data came from
      // (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md, Try it after a seed in Check).
      if (card.seed.state === "ready") {
        this.addNote(cardId, "tryit",
          "The test data was prepared before Check's tester. The tester worked on it and its changes were put back, so " +
            "the app opens on the seeder's data.");
      } else if (card.seed.state === "didnt-finish") {
        this.addNote(cardId, "tryit",
          "The seeder didn't finish before Check's tester, so the app opens on the data as it left it. Prepare test data " +
            "again runs it again.");
      }
    } else if (card.seed?.state === "ready" || card.seed?.state === "didnt-finish") {
      this.addNote(cardId, "tryit", "The test data is as you left it: the seeder runs only the first time a card enters Try it.");
    }
    void this.startApp(cardId).catch((error: unknown) => this.log(`Starting the app of card ${cardId} failed: ${String(error)}`));
  }

  /**
   * The seeder's run (The seeder's turn): marked running at once, with the rules it follows, then `before` (a sweep of
   * the last lane's ports, or clearing Try it's app for a run again), the data folder, and its turn in the card's seeder
   * session for this start in `lane`: Check's, before the tester of the first round the reviewer passed, or Try it's
   * (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md). While the limit holds, Try it's doesn't start
   * and ends at once; Check's is a hands-off turn, which startTurn holds back. `again` is Retry and Prepare test data
   * again: the data may already hold what the last run made, or what you changed.
   */
  private async startSeeder(
    cardId: string, lane: "check" | "tryit", { again, before }: { again: boolean; before?: () => Promise<void> },
  ): Promise<void> {
    if (this.standsDown(cardId)) return;
    const card = this.requireCard(cardId);
    // Read before the running seed replaces it: a run again names what the last one made.
    const lastMade = again ? card.seed?.made ?? [] : [];
    const startedAt = new Date().toISOString();
    const running: SeedRun = {
      state: "running", lane, reason: null, summary: null, made: [], where: null,
      rules: this.seederRules(card.projectId), startedAt, endedAt: null, changed: [],
    };
    this.seederStopped.delete(cardId);
    this.setSeed(cardId, running);
    this.setState(cardId, "working");
    this.deps.hub.emit({ type: "turn.started", cardId });
    const swept = (async () => {
      await before?.();
    })();
    this.seederSwept.set(cardId, swept.catch(() => undefined));
    // Park and Delete stop everything, and Park clears the seed: a run they caught before its turn stands down. During a
    // Park it's noted, so a Park that fails ends it as stopped, as it ends a setup still listing files.
    const standsDown = () => {
      if (this.parking.has(cardId)) {
        this.seederStoodDown.add(cardId);
        return true;
      }
      return this.gone(cardId) || this.db.getCard(cardId)?.worktreePath !== card.worktreePath;
    };
    // An end with no turn settles the card itself; a turn's end is settled by its handler.
    const didntRun = async (reason: string) => {
      await this.endSeeder(cardId, { ...running, state: "didnt-finish", reason }, reason, true);
      this.settle(cardId);
    };
    let folder: string;
    try {
      await swept;
      if (standsDown()) return;
      folder = await this.deps.git.ensureDataFolder(card.worktreePath!);
    } catch (error) {
      if (standsDown()) return;
      return didntRun(`The seeder couldn't start: ${sentence((error as Error).message)}`);
    } finally {
      if (this.seederSwept.get(cardId) === swept) this.seederSwept.delete(cardId);
    }
    if (standsDown()) return;
    // Stop was pressed before there was a turn to interrupt.
    if (this.seederStopped.delete(cardId)) return didntRun("The seeder was stopped.");
    // Try it's never waits for the plan's limit: Try it opens on the data as it is (Key decisions). Check's is held back
    // by startTurn as any hands-off turn.
    const hold = lane === "tryit" ? this.hold.standing() : null;
    if (hold) {
      return didntRun(`The seeder didn't run: the ${limitWords(hold.type)} holds. ` +
        (hold.resetsAt ? `It resets ${resetWhen(hold.resetsAt)}. Retry then.` : "Retry once it resets."));
    }
    try {
      const role = this.deps.role(SEEDER);
      const session = this.db.getSessionFor(cardId, lane, SEEDER);
      const id = session?.id ?? randomUUID();
      if (!session) this.db.insertSession({ id, cardId, lane, role: SEEDER, kind: role.kind, label: "Test data" });
      this.addNote(cardId, lane, lane === "check"
        ? "The seeder is putting test data in the app, so the tester's How-to-verify checks start where they should. The " +
          "tester starts when it's done."
        : "The seeder is putting test data in the app, so the How-to-verify checks start where they should. The app starts " +
          "when it's done.");
      this.startTurn(cardId, id, this.seederMessage(this.requireCard(cardId), folder, lane, again, lastMade),
        this.turnOptions(SEEDER));
    } catch (error) {
      if (standsDown()) return;
      return didntRun(`The seeder couldn't start: ${sentence((error as Error).message)}`);
    }
  }

  /**
   * What the seeder is told: where the card is, the spec's goal and bullets, where the data lives, how the app runs,
   * what's shared, and on a run again what the last run made.
   */
  private seederMessage(card: CardRow, folder: string, lane: "check" | "tryit", again: boolean, lastMade: string[]): string {
    const spec = card.specPath && card.worktreePath ? readSpec(card.worktreePath, card.specPath).text : null;
    const what = whatYouGet(spec);
    const bullets = howToVerify(spec);
    const data = card.setup?.data ?? null;
    const shared = card.setup?.shared ?? [];
    const entries = appEntries(card);
    return [
      lane === "check"
        ? `The card "${card.title}" is in Check. The reviewer has read the branch; the tester checks the How-to-verify ` +
          "bullets in a browser on the app next, and then the person tries them in Try it. Put the app's data in the " +
          `state the spec's How-to-verify bullets start from, so they can start at once, then end with your report. ` +
          `The spec is at ${card.specPath}.`
        : `The card "${card.title}" enters Try it. Put the app's data in the state the spec's How-to-verify bullets start ` +
          `from, so the person can try them at once, then end with your report. The spec is at ${card.specPath}.`,
      "",
      "What the person gets, from the spec:",
      "",
      what?.trim() || "(The spec has no What you get.)",
      "",
      ...(bullets.length
        ? ["The How-to-verify bullets the data is for:", "", ...bullets.map((b, i) => `${i + 1}. ${b.split("\n").join("\n   ")}`)]
        : ["The spec has no How-to-verify bullets: make what What you get needs to be seen at work."]),
      "",
      data?.kind === "worktree"
        ? `Where the app keeps its data, as the worktree's setup reports it: ${data.where}, in this worktree.`
        : "The worktree's setup didn't say where the app keeps its data: find it, and keep it in the data folder.",
      `The data folder: ${folder}. Git ignores it. Anything the data points at (a repo, a folder, an upload) is a ` +
        "throwaway you make in there.",
      `This worktree: ${card.worktreePath}`,
      ...(card.port !== null
        ? [`The card's ports: ${portRange(card.port)}. Start anything only on these, and stop everything you started.`]
        : []),
      "",
      (lane === "check"
        ? "The app isn't running. The hive starts it for the tester once you're done, from these commands; you may " +
          "start it briefly the same way, each with sh -c in its folder, to use its API:"
        : "The app isn't running. The hive starts it from these commands once you're done; you may start it briefly the " +
          "same way, each with sh -c in its folder, to use its API:"),
      ...(entries.length
        ? entries.map((e) => `- ${e.what}: \`${e.command}\` in ${e.dir}${e.port !== null ? `, on port ${e.port}` : ""}` +
            `${e.url ? ` (${e.url})` : ""}`)
        : ["- (none)"]),
      ...(shared.length
        ? ["", "Shared with the person's checkout, as setup reports it. Don't touch any of it:", list(shared)]
        : []),
      ...(again
        ? [
            "",
            "This is another run. The data may already hold what the last run made, or what the person changed while " +
              "trying the app: bring it to the state the bullets start from, rather than make it all again.",
            ...(lastMade.length ? ["", "What the last run made:", list(lastMade)] : []),
          ]
        : []),
    ].join("\n");
  }

  /**
   * The seeder's turn has ended, however it ended (The seeder's turn, its end): its seed and its line, then the same
   * steps for every end. The lane is the session's: Check's run, before the tester, or Try it's
   * (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md, The seeder's turn in Check).
   */
  private async onSeederEnded(cardId: string, session: SessionRow, outcome: TurnOutcome, stopped: boolean): Promise<void> {
    clearTimeout(this.setupTimers.get(session.id));
    this.setupTimers.delete(session.id);
    const timedOut = this.timedOut.delete(session.id);
    const card = this.requireCard(cardId);
    const lane: SeedRun["lane"] = session.lane === "check" ? "check" : "tryit";
    const base: SeedRun = card.seed ?? {
      state: "running", lane, reason: null, summary: null, made: [], where: null, rules: [], startedAt: null,
      endedAt: null, changed: [],
    };
    const fallbackWhere = card.setup?.data?.kind === "worktree" ? card.setup.data.where || null : null;
    const didnt = (reason: string, line = reason, more: Partial<SeedRun> = {}) =>
      this.endSeeder(cardId, { ...base, lane, state: "didnt-finish", reason, where: fallbackWhere, ...more }, line, true);
    // In Check nothing has opened: the card stops there, with Retry and Move on.
    const ANYWAY = lane === "tryit" ? " Try it opened anyway, on the data as it left it." : "";
    if (timedOut) return didnt("The seeder ran longer than 10 minutes and was stopped.");
    if (stopped || (outcome.kind === "ok" && outcome.interrupted)) return didnt("The seeder was stopped.");
    if (outcome.kind === "error") return didnt(outcome.line ?? `The seeder failed: ${sentence(outcome.message)}`);
    const report = parseSeederReport(outcome.report);
    if (!report) return didnt("The seeder didn't return a report.", `The seeder didn't return a report.${ANYWAY}`);
    if (report.status === "blocked") {
      const reason = `The seeder couldn't finish the test data: ${sentence(report.reason)}`;
      return didnt(reason, `${reason}${ANYWAY}`, { made: report.made, where: report.where || fallbackWhere });
    }
    const open = openStart(card.setup?.start ?? []);
    const url = open?.url ? openableUrl(open.url) : null;
    const line = lane === "check" ? "The test data is ready. The tester starts."
      : card.appStopped ? "The test data is ready. Start the app to try it."
      : `The test data is ready. The app is starting${url ? ` at ${url}` : ""}.`;
    return this.endSeeder(cardId, {
      ...base, lane, state: "ready", reason: null, summary: report.summary || null, made: report.made,
      where: report.where || fallbackWhere,
    }, line, false);
  }

  /**
   * The same steps for every end of the seeder, in the lane it ran in (`seed.lane`): the seed is written, the card's
   * ports swept from inside its worktree, any change `git status` shows noted, then the seeder's line, last, so a Retry
   * it offers is the lane's last line. In Try it the app starts unless you stopped it. In Check a line that didn't
   * finish offers Retry and Move on, the round not landed, and a ready seed starts the tester, the card ▶ working
   * (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md). The caller's turn end settles the card.
   */
  private async endSeeder(cardId: string, seed: SeedRun, line: string, error: boolean): Promise<void> {
    if (this.gone(cardId)) return;
    const ended: SeedRun = { ...seed, endedAt: new Date().toISOString() };
    this.setSeed(cardId, ended);
    const card = this.requireCard(cardId);
    const lane = seed.lane;
    if (card.lane !== lane) return;
    await this.stopCardServers(cardId, lane);
    if (this.gone(cardId)) return;
    if (card.worktreePath) {
      try {
        const changed = await this.deps.git.worktreeStatus(card.worktreePath);
        if (changed.length && lane === "check") {
          // A trip back to Build ends with a checkpoint of everything, so these would land with the card's work: the
          // developer's message on the next entry to Build lists them, to undo first.
          if (this.gone(cardId)) return;
          this.setSeed(cardId, { ...ended, changed });
          this.addNote(cardId, "check",
            `The seeder left changes outside its data folder: ${some(changed)}. A trip back to Build would commit them ` +
              "with the card's work, so they need undoing: the developer is told.");
        } else if (changed.length) {
          this.addNote(cardId, "tryit",
            `The worktree has uncommitted changes after the seeder: ${some(changed)}. They won't land: Land on main ` +
              "refuses while they're there, and offers to commit them or discard them.");
        }
      } catch (e) {
        this.log(`Reading the worktree status of card ${cardId} failed: ${String(e)}`);
      }
    }
    if (this.gone(cardId)) return;
    if (lane === "check") {
      if (error) {
        this.addError(cardId, "check", line, ["retry", "move-on"]);
        return;
      }
      const run = this.requireCard(cardId).checkRun;
      if (run) this.db.updateCard(cardId, { checkRun: { ...run, seeded: true } });
      this.emitCheck(cardId);
      this.addNote(cardId, "check", line);
      void this.handOff(cardId, () => this.startTester(cardId));
      return;
    }
    if (error) this.addError(cardId, "tryit", line, ["retry"]);
    else this.addNote(cardId, "tryit", line);
    await this.startApp(cardId).catch((e: unknown) => this.log(`Starting the app of card ${cardId} failed: ${String(e)}`));
  }

  /**
   * Check's seeder couldn't carry on after a wait, or restart, because its turn wouldn't start: it ends as a failed
   * turn, so its seed doesn't stay running and its line offers Retry and Move on.
   */
  private async seederCouldntGoOn(cardId: string, session: SessionRow, line: string): Promise<void> {
    await this.onSeederEnded(cardId, session, { kind: "error", message: line, line }, false);
  }

  /**
   * Retry after a seeder that didn't finish, and Prepare test data again: the app stops, and the seeder runs again in
   * its session. The app starts at its end. The seed is marked running before the app is cleared, in the same tick as
   * the press, so a second press, Send back and Accept are refused while the app stops, as while the seeder runs.
   */
  private seedAgain(cardId: string): Promise<void> {
    return this.startSeeder(cardId, "tryit", {
      again: true,
      before: async () => {
        await this.apps.clear(cardId);
        this.emitApps(cardId);
      },
    });
  }

  /**
   * Prepare test data again (POST /api/cards/:id/seed), on any Try it visit: `seederPlan` again, so a setup made good by
   * Prepare it again now seeds, and a plan that still isn't `run` only stores its new reason.
   */
  async prepareTestData(cardId: string): Promise<void> {
    const card = this.requireCard(cardId);
    if (card.lane !== "tryit") throw new HttpError(409, "Test data is prepared only in Try it.");
    this.refuseWhileMoving(cardId);
    this.refuseWhileWaiting(card);
    if (card.seed?.state === "running") throw new HttpError(409, "The seeder is preparing the test data already.");
    if (this.anyTurnRunning(cardId)) throw new HttpError(409, "Wait for the running turn to finish.");
    if (card.setup?.status === "running") {
      throw new HttpError(409, "The worktree is being prepared. Prepare test data again once it's done.");
    }
    const project = this.db.getProject(card.projectId)!;
    const plan = seederPlan({ setup: card.setup, projectName: project.name });
    if (plan.kind !== "run") {
      this.setSeed(cardId, {
        state: "none", lane: "tryit", reason: plan.reason, summary: null, made: [], where: null, rules: [], startedAt: null,
        endedAt: new Date().toISOString(), changed: [],
      });
      if (plan.note) this.addNote(cardId, "tryit", plan.note);
      return;
    }
    await this.seedAgain(cardId);
  }

  // ---------- the card's app in Try it ----------

  /**
   * Starts whatever of the card's app isn't running, after sweeping the ports it's about to use, so a copy you
   * started by hand, or a leftover, can't pass for it (docs/specs/2026-11-27-try-it-runs-the-app.md).
   */
  private async startApp(cardId: string): Promise<void> {
    if (this.standsDown(cardId)) return;
    // Try it starts on the data the build left: a put back under way finishes first.
    await this.putBacks.get(cardId)?.catch(() => undefined);
    if (this.standsDown(cardId)) return;
    const card = this.requireCard(cardId);
    if (card.lane !== "tryit" || card.setup?.status !== "done" || !card.worktreePath) return;
    // The app starts after the seeder, so a setup's end can't start it mid-seed (docs/specs/2026-12-03-test-data-for-try-it.md).
    if (card.seed?.state === "running") return;
    const entries = appEntries(card);
    const live = new Set(this.apps.livePorts(cardId));
    const sweep = entries.filter((e) => !e.refused && e.port !== null && !live.has(e.port)).map((e) => e.port!);
    if (sweep.length) {
      try {
        await this.ports.stopListeners(sweep, card.worktreePath);
      } catch (error) {
        this.log(`Clearing the ports of card ${cardId} failed: ${String(error)}`);
      }
    }
    // It moved on, or you pressed Stop, or the seeder started, while the ports were cleared.
    if (this.gone(cardId)) return;
    const now = this.requireCard(cardId);
    if (now.lane !== "tryit" || now.appStopped || now.seed?.state === "running") return;
    this.apps.start(cardId, entries, card.worktreePath, (kind) => this.appChanged(cardId, kind));
  }

  /** A change of state goes to the page at once; output at most once a second. */
  private appChanged(cardId: string, kind: "state" | "output"): void {
    if (kind === "output") {
      if (this.appTimers.has(cardId)) return;
      const timer = setTimeout(() => {
        this.appTimers.delete(cardId);
        this.emitApps(cardId);
      }, 1000);
      timer.unref?.();
      this.appTimers.set(cardId, timer);
      return;
    }
    clearTimeout(this.appTimers.get(cardId));
    this.appTimers.delete(cardId);
    this.emitApps(cardId);
  }

  private emitApps(cardId: string): void {
    try {
      const card = this.db.getCard(cardId);
      if (!card) return;
      const apps = card.lane === "tryit" ? this.apps.status(cardId) : [];
      this.deps.hub.emit({ type: "app.updated", cardId, apps, appStopped: card.appStopped });
    } catch (error) {
      this.log(`Sending the app status of card ${cardId} failed: ${String(error)}`);
    }
  }

  private requireAppLane(cardId: string, needsSetup: boolean): CardRow {
    const card = this.requireCard(cardId);
    if (card.lane !== "tryit") throw new HttpError(409, "The card's app runs only in Try it.");
    if (needsSetup && card.setup?.status !== "done") throw new HttpError(409, "Prepare the worktree first.");
    return card;
  }

  /** While the seeder prepares the test data, the app waits for it. */
  private refuseWhileSeeding(card: CardRow, message: string): void {
    if (card.lane === "tryit" && card.seed?.state === "running") throw new HttpError(409, message);
  }

  /** Start: whatever isn't running, and your Stop is forgotten. */
  async appStart(cardId: string): Promise<void> {
    this.refuseWhileSeeding(this.requireAppLane(cardId, true), APP_AFTER_SEEDER);
    this.refuseWhileMoving(cardId);
    this.db.updateCard(cardId, { appStopped: false });
    await this.startApp(cardId);
  }

  /** Stop: everything, and remembered, so a hive restart or a finished setup leaves it stopped. */
  async appStop(cardId: string): Promise<void> {
    this.requireAppLane(cardId, false);
    await this.apps.stop(cardId);
    this.db.updateCard(cardId, { appStopped: true });
    this.emitApps(cardId);
  }

  async appRestart(cardId: string): Promise<void> {
    this.refuseWhileSeeding(this.requireAppLane(cardId, true), APP_AFTER_SEEDER);
    this.refuseWhileMoving(cardId);
    this.db.updateCard(cardId, { appStopped: false });
    await this.apps.stop(cardId);
    await this.startApp(cardId);
  }

  // ---------- Try it ----------

  /**
   * Send back (docs/specs/2026-11-28-try-it-send-back.md). Without a lane, the spec keeper reads your words and code
   * picks Build or Spec from its reading; with one, the card goes there at once. It always carries words: the keeper's
   * questions are answered in Check, so no answer waits here (docs/specs/2026-11-28-keeper-questions-in-check.md).
   */
  async feedback(cardId: string, body: FeedbackBody): Promise<CardSummary> {
    const typed = typeof body?.text === "string" ? body.text.trim() : "";
    const lane = body?.lane;
    if (lane !== undefined && lane !== "build" && lane !== "spec") throw new HttpError(400, "Send back goes to Build or Spec.");
    const card = this.requireCard(cardId);
    if (!laneAfter(card.lane, "feedback")) throw new HttpError(409, "Only a card in Try it can be sent back with feedback.");
    this.refuseWhileMoving(cardId);
    this.refuseWhileSeeding(card, SEEDER_WORKS);
    if (this.anyTurnRunning(cardId)) throw new HttpError(409, "Wait for the running turn to finish.");
    this.refuseWhileKeeperAsks(cardId);
    // A lane after a failed pick sends the words that pick was reading.
    const text = typed || (lane ? card.sendBack?.text ?? "" : "");
    if (!text) throw new HttpError(400, "Write what's wrong first.");
    // A `/hive:` word is one of the actions beside Send back, never feedback (docs/specs/2026-12-14-commands-in-all-chats.md).
    const hiveWord = hiveWordRefusal(text);
    if (hiveWord) throw new HttpError(400, hiveWord);
    // Words with images alone are feedback too; their images are the card's from here on.
    this.claimImages(cardId, text);
    if (lane) return this.sendBackTo(cardId, lane, text, null);
    return this.startSendBack(cardId, text);
  }

  /** The pick: a keeper turn that reads your words and edits nothing. The card stays in Try it until it ends. */
  private startSendBack(cardId: string, text: string): CardSummary {
    const card = this.requireCard(cardId);
    const judging: KeeperJudging = { kind: "send-back", issueIds: [] };
    this.db.updateCard(cardId, { sendBack: { text }, judging });
    this.emitCard(cardId);
    const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!);
    let built = false;
    try {
      if (!writer) throw new Error("This card has no spec writer to read your feedback.");
      const role = this.deps.role(FEEDBACK_READER); // a broken role file fails here, before the turn
      const message = [
        role.instructions,
        "",
        ...this.riderLines(card.projectId, FEEDBACK_READER),
        "The person tried the card's build in Try it and pressed Send back with this feedback:",
        "",
        text,
        "",
        `The spec is ${card.specPath}. Read it, and the code where a point needs it, then end with your report.`,
      ].join("\n");
      built = true;
      this.addNote(cardId, "tryit", "The spec keeper is reading your feedback.");
      this.startTurn(cardId, writer.id, message, this.keeperOptions(judging));
    } catch (error) {
      if (writer) this.db.updateSession(writer.id, { turnRunning: false, ...(built ? {} : { lastMessage: null }) });
      this.setState(cardId, "needs-you");
      this.keeperFailed(cardId, `The spec keeper couldn't read your feedback: ${sentence((error as Error).message)}`);
    }
    return this.summary(cardId);
  }

  /** The pick's report: code picks the lane from its points, and the card goes there without asking. */
  private async onSendBackEnded(cardId: string, raw: unknown): Promise<void> {
    const report = parseSendBackReport(raw);
    if (!report) return this.keeperFailed(cardId, "The spec keeper didn't say where your feedback goes.");
    if (report.status === "blocked") return this.keeperFailed(cardId, `The spec keeper couldn't read your feedback: ${report.reason}`);
    const text = this.requireCard(cardId).sendBack?.text ?? "";
    try {
      await this.sendBackTo(cardId, laneAfterSendBack(report.points), text, { reason: report.reason, points: report.points });
    } catch (error) {
      if (!this.gone(cardId)) this.keeperFailed(cardId, `Your feedback couldn't be sent on: ${sentence((error as Error).message)}`);
    }
  }

  /**
   * Edit: your stored Send back words go back to the box, and the failed pick with them, so Accept is open again. The
   * page keeps the words; this only clears them on the card.
   */
  editSendBack(cardId: string): CardSummary {
    const card = this.requireCard(cardId);
    if (card.lane !== "tryit") throw new HttpError(409, "Only a card in Try it has feedback to edit.");
    if (this.anyTurnRunning(cardId)) throw new HttpError(409, "Wait for the spec keeper to finish reading.");
    // Without stored words there's nothing to edit, and the note below would bury another failed turn's Retry.
    if (!card.sendBack) throw new HttpError(409, "There is no sent feedback to edit.");
    this.db.updateCard(cardId, { sendBack: null, ...(card.judging?.kind === "send-back" ? { judging: null } : {}) });
    // A line after the failed pick's error, so its Retry and Back buttons, which would send nothing now, go with it.
    this.addNote(cardId, "tryit", "Your feedback is back in the box.");
    this.emitCard(cardId);
    return this.summary(cardId);
  }

  /** Your feedback goes to Build, as Send to Build used to, or to Spec, where it opens an amendment. */
  private async sendBackTo(
    cardId: string, to: "build" | "spec", text: string, reading: SendBackReading | null,
  ): Promise<CardSummary> {
    if (to === "spec") return this.amend(cardId, text, reading);
    return this.oneMoveAtATime(cardId, async () => {
      await this.apps.clear(cardId);
      const developer = this.db.getSessionFor(cardId, "build", LANE_ROLE.build!);
      this.db.transaction(() => {
        this.db.updateCard(cardId, {
          lane: "build", build: null, check: null, feedback: text, appStopped: false, shipAfterCheck: false,
          keeperFixes: null, sendBack: null, judging: null,
        });
        if (developer) this.db.updateSession(developer.id, { lastMessage: null });
        this.db.addEvent(cardId, "feedback", { text, reading }, randomUUID());
      });
      if (reading) this.addNote(cardId, "build", readingNote(reading.reason, reading.points));
      this.emitCard(cardId);
      void this.startDeveloper(cardId)
        .catch((error: unknown) => this.log(`Starting the developer of card ${cardId} failed: ${String(error)}`));
      return this.summary(cardId);
    });
  }

  // ---------- amendments (docs/specs/2026-11-28-try-it-send-back.md) ----------

  /** The amendment the card carries, from Send back until it's next in Try it. */
  private openAmendment(card: CardRow): AmendmentRow | null {
    return card.amendment ? this.db.getAmendment(card.amendment) ?? null : null;
  }

  /**
   * Into Spec with an amendment: Back to Spec's way in, except that your words wait for the developer. The spec writer
   * then makes the amendment in a turn that ends with a report.
   */
  private async amend(cardId: string, text: string, reading: SendBackReading | null): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    if (!card.specPath || !card.worktreePath) throw new HttpError(409, "This card has no spec to amend.");
    const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!);
    if (!writer) throw new HttpError(409, "This card has no spec writer to amend its spec.");
    return this.oneMoveAtATime(cardId, async () => {
      await this.apps.clear(cardId);
      await this.stopCardServers(cardId, "tryit");
      let base: string;
      try {
        base = await this.deps.git.headCommit(card.worktreePath!);
      } catch (error) {
        throw new HttpError(409, `The card's branch couldn't be read: ${(error as Error).message}`);
      }
      const issues = this.db.issuesFor(cardId);
      const unsettled: IssueStatus[] = ["open", "judged", "severe", "waiting"];
      const settled = issues.filter((i) => unsettled.includes(i.status));
      const id = randomUUID();
      let amendment!: AmendmentRow;
      this.db.transaction(() => {
        this.db.setIssueStatus(settled.map((i) => i.id), "settled");
        amendment = this.db.insertAmendment({ id, cardId, words: text, points: reading?.points ?? [], base });
        this.db.updateCard(cardId, {
          lane: "spec", reviewedSpecHash: null, reviewApplying: false, signoffAfterReview: false, judging: null,
          sendBack: null, amendment: id, feedback: text || null, keeperFixes: null, appStopped: false, shipAfterCheck: false,
        });
        this.db.addEvent(cardId, "feedback", { text, amendment: id, reading }, randomUUID());
      });
      this.emitIssues(cardId);
      this.emitCard(cardId);
      this.watchSpec(cardId);
      this.addNote(cardId, "spec", `Amendment ${amendment.n}, from your Try it feedback: ${imagesAsWords(text)}`);
      if (reading) this.addNote(cardId, "spec", readingNote(reading.reason, reading.points));
      this.startAmendment(cardId, amendment, { kind: "tryit", settled });
      return this.summary(cardId);
    });
  }

  /** The spec writer's amendment turn: its message, and a report that says what changed and whether to review. */
  private startAmendment(
    cardId: string, amendment: AmendmentRow,
    cause:
      | { kind: "tryit"; settled: SpecIssue[] }
      /** `wait`: the planner's report was a wait, not a block (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md). */
      | { kind: "stopped"; from: Lane; reason: string; settled: SpecIssue[]; wait?: true },
  ): void {
    const card = this.requireCard(cardId);
    const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!)!;
    this.db.updateAmendment(amendment.id, { step: "amending" });
    let built = false;
    try {
      const role = this.deps.role(SPEC_AMENDER); // a broken role file fails here, before the turn
      const point = (p: SendBackPoint) => `- ${p.kind}: ${p.what} (${p.why})`;
      const opening = cause.kind === "tryit"
        ? [
            `This is Amendment ${amendment.n} to the signed-off spec at ${card.specPath}. The person tried the build in ` +
              "Try it and sent it back with this feedback:",
            "",
            amendment.words,
            ...(amendment.points.length
              ? ["", "The spec keeper read it as:", ...amendment.points.map(point), "",
                "Change the spec for the `spec` points only. The `bug` points go to the developer as they are."]
              : []),
          ]
        : cause.wait
        ? [
            `Amendment ${amendment.n} to the spec at ${card.specPath} couldn't go on: the planner found that the spec ` +
              "builds on code that isn't in this card's worktree. What it reported:",
            "",
            cause.reason,
            "",
            `${WAIT_ASK} The amendment began with this feedback from Try it: ${amendment.words}`,
          ]
        : [
            `Amendment ${amendment.n} to the spec at ${card.specPath} couldn't go on: the ` +
              `${cause.from === "plan" ? "planner" : cause.from === "build" ? "developer" : "spec keeper"} stopped. ` +
              "What it reported:",
            "",
            cause.reason,
            "",
            "The person sent the card back to Spec. Change the spec so the amendment can go on. The amendment began with " +
              `this feedback from Try it: ${amendment.words}`,
          ];
      const message = [
        role.instructions,
        "",
        ...this.riderLines(card.projectId, SPEC_AMENDER),
        ...opening,
        ...(cause.settled.length
          ? ["", "These spec issues were still open on the card. They're closed now; settle in the spec what needs it:",
            issueList(cause.settled)]
          : []),
        "",
        `Today is ${(this.deps.today ?? localDate)()}, for the Amendments line.`,
        "",
        "End with your report.",
      ].join("\n");
      built = true;
      this.startTurn(cardId, writer.id, message, this.amendmentOptions());
    } catch (error) {
      this.db.updateSession(writer.id, { turnRunning: false, ...(built ? {} : { lastMessage: null }) });
      this.setState(cardId, "needs-you");
      this.addError(cardId, "spec", `The amendment couldn't start: ${sentence((error as Error).message)}`, ["retry"]);
    }
  }

  /** The spec writer's options for an amendment turn: its own, plus the amendment report. */
  private amendmentOptions(): TurnOptions {
    return {
      ...this.turnOptions(LANE_ROLE.spec!),
      outputFormat: ROLE_TURNS[SPEC_AMENDER]!.report,
      ...this.effortOf(SPEC_AMENDER),
    };
  }

  /** A riding role's own effort, as turn options: nothing when its file sets none. A broken role file throws. */
  private effortOf(roleName: string): Pick<TurnOptions, "effort"> {
    const effort = this.deps.role(roleName).effort;
    return effort ? { effort } : {};
  }

  /** The card is in Spec and its amendment's turn is the spec writer's current one, or failed and waits for Retry. */
  private amending(card: CardRow): AmendmentRow | null {
    const amendment = card.lane === "spec" ? this.openAmendment(card) : null;
    return amendment?.step === "amending" ? amendment : null;
  }

  /**
   * The amendment turn ended. Its report says what changed and whether to review; plain code then decides: a review
   * the writer skipped counts for the text it vouched for, you who took over sign off yourself, otherwise the blind
   * review runs or the amendment signs off on its own.
   */
  private async onAmendmentEnded(cardId: string, outcome: TurnOutcome, stopped: boolean, withdrew: boolean): Promise<void> {
    const amendment = this.openAmendment(this.requireCard(cardId))!;
    const fail = (message: string) => this.addError(cardId, "spec", message, ["retry"]);
    if (stopped || withdrew || (outcome.kind === "ok" && outcome.interrupted)) {
      return fail("The amendment was stopped. Retry carries on with it.");
    }
    if (outcome.kind === "error") return fail(outcome.line ?? `The amendment failed: ${outcome.message}`);
    const report = parseAmendmentReport(outcome.report);
    if (!report) {
      // A turn you started in the chat after the amendment's own turn failed has no report: that's your Spec visit now.
      if (amendment.takenOver) {
        this.db.updateAmendment(amendment.id, { step: "spec" });
        return;
      }
      return fail("The spec writer didn't report on the amendment. Retry asks it again.");
    }
    if (report.status === "blocked") return fail(`The spec writer couldn't make the amendment: ${report.reason}`);
    const card = this.requireCard(cardId);
    const { hash } = readSpec(card.worktreePath!, card.specPath!);
    this.db.updateAmendment(amendment.id, {
      step: "spec", summary: report.summary, review: report.review, reason: report.reason,
      skippedHash: report.review ? null : hash,
    });
    this.addNote(cardId, "spec", `Amendment ${amendment.n}: ${sentence(report.summary)} ` +
      (report.review ? `It goes to the blind review: ${sentence(report.reason)}` : `No review needed: ${sentence(report.reason)}`));
    // The spec writer ended this turn waiting for your reply: it takes the amendment over, as writing in its chat does
    // (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The hive's own sign-off).
    const writerWaits = !amendment.takenOver && card.turnStatus?.status === "waiting";
    if (writerWaits) this.db.updateAmendment(amendment.id, { takenOver: true });
    this.emitCard(cardId);
    this.refreshSpec(cardId);
    if (amendment.takenOver || writerWaits) {
      this.addNote(cardId, "spec", writerWaits
        ? "The spec writer is waiting for your reply, so Sign off is yours for this amendment."
        : "You wrote in the chat, so Sign off is yours for this amendment.");
      return;
    }
    if (!report.review) return this.autoSignoff(cardId);
    let diff: string;
    try {
      diff = await this.deps.git.diffFile(card.worktreePath!, amendment.base, card.specPath!);
      this.review(cardId, diff);
    } catch (error) {
      this.addError(cardId, "spec", `The blind review couldn't start: ${sentence((error as Error).message)}`, ["review"]);
    }
  }

  /** Drops the card's ready or waiting, for a talk turn that failed or stopped: the card waits on its error line now. */
  private clearTurnStatus(cardId: string): void {
    if (!this.db.getCard(cardId)?.turnStatus) return;
    this.db.updateCard(cardId, { turnStatus: null });
    this.emitCard(cardId);
  }

  /**
   * A spec writer turn ended `waiting`: the hive doesn't sign the card off by itself while its writer waits on you
   * (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The hive's own sign-off). A Review & sign off request
   * ends, as a question ends it, and an open amendment you haven't taken over is taken over, as writing in its chat
   * does. Runs before the turn's handler, so neither signs off. The amendment's own turn is left to onAmendmentEnded,
   * which takes it over only once its report arrived: a missing or blocked report still fails with Retry.
   */
  private waitingEndsSignoff(cardId: string): void {
    const card = this.requireCard(cardId);
    if (card.lane !== "spec" || card.turnStatus?.status !== "waiting") return;
    const amendment = this.openAmendment(card);
    const ownAmendment = !!amendment && !amendment.takenOver && !amendment.signedOff && amendment.step !== "amending";
    if (!card.signoffAfterReview && !ownAmendment) return;
    if (card.signoffAfterReview) this.db.updateCard(cardId, { signoffAfterReview: false, signoffAfterAnswers: false });
    if (ownAmendment) this.db.updateAmendment(amendment.id, { takenOver: true });
    this.addNote(cardId, "spec", "The spec writer is waiting for your reply, so Sign off is yours.");
    this.refreshSpec(cardId);
  }

  /**
   * The review is fresh. A Review & sign off request signs off now, and autoSignoff clears it when the sign-off settles
   * (docs/specs/2026-11-29-review-sign-off.md). Otherwise, during an open amendment, it signs off on its own unless you
   * took over. Says whether a sign-off started. Either one is a hand-off, so the turn-end handler that called this
   * doesn't settle the card ● needs you while the spec commits (docs/specs/2026-11-29-card-popping-in-and-out-of-for-you.md).
   */
  private afterReviewFresh(cardId: string): boolean {
    const card = this.requireCard(cardId);
    if (card.lane === "spec" && card.signoffAfterReview) {
      void this.handOff(cardId, () => this.autoSignoff(cardId));
      return true;
    }
    if (this.signoffIsYours(card)) return false;
    void this.handOff(cardId, () => this.autoSignoff(cardId));
    return true;
  }

  /**
   * Whether Sign off is yours: false only for a card in Spec with an open amendment you haven't taken over and that
   * hasn't signed off, since that one signs off on its own once its review is fresh. The "asked you" note, the Send &
   * sign off offer and afterReviewFresh's amendment rule all read it
   * (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md).
   */
  private signoffIsYours(card: CardRow): boolean {
    const amendment = card.lane === "spec" ? this.openAmendment(card) : null;
    return !amendment || amendment.takenOver || !!amendment.signedOff;
  }

  /**
   * Sign off on the amendment's behalf, or for a Review & sign off request. A sign-off that fails leaves the card in
   * Spec for you to press Sign off, and ends the request, so nothing retries by itself; a successful one ends it in
   * its move.
   */
  private async autoSignoff(cardId: string): Promise<void> {
    try {
      await this.signoff(cardId, { auto: true });
    } catch (error) {
      if (this.gone(cardId)) return;
      this.db.updateCard(cardId, { signoffAfterReview: false });
      const reason = sentence((error as Error).message);
      const n = this.openAmendment(this.requireCard(cardId))?.n;
      this.addError(cardId, "spec", n !== undefined
        ? `Amendment ${n} couldn't sign off on its own: ${reason} Press Sign off.`
        : `The card couldn't sign off by itself: ${reason} Press Sign off.`, []);
      this.refreshSpec(cardId);
    }
  }

  /**
   * The Review button, and Review & sign off with `signoff`: during an amendment, the blind reviewer is told what the
   * amendment changed.
   */
  async reviewFromPage(cardId: string, body: ReviewBody = {}): Promise<void> {
    if (body?.signoff !== undefined && typeof body.signoff !== "boolean") {
      throw new HttpError(400, "signoff must be true or false.");
    }
    const opts = { signoff: body?.signoff === true };
    const card = this.requireCard(cardId);
    const amendment = card.lane === "spec" ? this.openAmendment(card) : null;
    if (!amendment || !card.worktreePath || !card.specPath) return this.review(cardId, undefined, opts);
    let diff: string;
    try {
      diff = await this.deps.git.diffFile(card.worktreePath, amendment.base, card.specPath);
    } catch (error) {
      throw new HttpError(409, `The amendment's changes couldn't be read: ${(error as Error).message}`);
    }
    this.review(cardId, diff, opts);
  }

  /**
   * You accept the card: it goes on to Ship. With `land`, Accept & land on main: Land on main's checks run first, inside
   * the move, so a refusal leaves the card in Try it with its app running, and the card then starts or queues its
   * landing as it enters Ship, with no stop there (docs/specs/2026-12-08-accept-land-on-main-in-try-it.md, The server).
   * The move's lock keeps Send back, Park, Delete, Retry and Prepare test data again out while git runs, so it needs no
   * `pressing` mark. With `discard`, Home's Discard them and land, the worktree's uncommitted work is thrown away once
   * the checks pass and the app has stopped, so what the app writes as it stops goes too, and a refusal still leaves
   * everything as it was. With `commit`, Commit them and land, they're committed on the card's branch at the same point
   * instead, everything present at the press and not only what the page listed
   * (docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md).
   */
  async accept(cardId: string, body: AcceptBody = {}): Promise<CardSummary> {
    if (body?.land !== undefined && typeof body.land !== "boolean") throw new HttpError(400, "land must be true or false.");
    if (body?.discard !== undefined && typeof body.discard !== "boolean") {
      throw new HttpError(400, "discard must be true or false.");
    }
    if (body?.commit !== undefined && typeof body.commit !== "boolean") {
      throw new HttpError(400, "commit must be true or false.");
    }
    const land = body?.land === true;
    const discard = body?.discard === true;
    const commit = body?.commit === true;
    if (discard && !land) throw new HttpError(400, "discard comes only with land.");
    if (commit && !land) throw new HttpError(400, "commit comes only with land.");
    if (discard && commit) throw new HttpError(400, "Discard the files or commit them, not both.");
    const card = this.requireCard(cardId);
    const to = laneAfter(card.lane, "accept");
    if (!to) throw new HttpError(409, "Only a card in Try it can be accepted.");
    this.refuseWhileSeeding(card, SEEDER_WORKS);
    if (this.anyTurnRunning(cardId)) throw new HttpError(409, "Wait for the running turn to finish.");
    this.refuseWhileWaiting(card);
    if (card.sendBack) throw new HttpError(409, "Send your feedback, or edit it away first.");
    this.refuseWhileKeeperAsks(cardId);
    return this.oneMoveAtATime(cardId, async () => {
      if (land) {
        if (!card.worktreePath || !card.branch) throw new HttpError(409, "Only a card with a worktree can land on main.");
        refuseWhileSettingUp(card);
        const root = this.db.getProject(card.projectId)!.path;
        const failure = await this.landingCheck(card.worktreePath, root, { allowUncommitted: discard || commit });
        if (failure.kind !== "ok") throw new HttpError(409, pressRefusal(failure, "Accept & land on main"));
        // Nothing is touched yet: a card a Delete began on before the press stays as it is.
        if (this.hidden(cardId)) throw new HttpError(409, "The card is being deleted.");
      }
      await this.apps.clear(cardId);
      await this.stopCardServers(cardId, "tryit");
      if (discard) await this.deps.git.discardChanges(card.worktreePath!);
      // A failed commit leaves the card in Try it with its app stopped, as a failed discard does.
      let committed = false;
      if (commit) {
        try {
          committed = await this.deps.git.commitAll(card.worktreePath!, UNCOMMITTED_COMMIT_MESSAGE);
        } catch (error) {
          throw new HttpError(409, `The uncommitted files couldn't be committed: ${sentence((error as Error).message)} ` +
            "Discard them and land instead, or send the card back.");
        }
      }
      // A card that lands enters Ship ▶ working, so no event shows it waiting there for a press it won't need.
      this.db.updateCard(cardId, { lane: to, appStopped: false, ...(land ? { state: "working" as const } : {}) });
      this.db.addEvent(cardId, "accept", {}, randomUUID());
      this.emitCard(cardId);
      if (land) {
        // No await since the lane changed, so the decision is made in one synchronous step, as Land on main's is.
        this.addNote(cardId, "ship", "Accepted in Try it with Accept & land on main.");
        if (discard) this.addNote(cardId, "ship", "Discarded the uncommitted work in the card's worktree.");
        if (committed) this.addNote(cardId, "ship", COMMITTED_NOTE);
        this.startOrQueueLanding(cardId, card.projectId);
      }
      return this.summary(cardId);
    });
  }

  /**
   * Out of Ship, until Ship is built, so a misclick or a late bug doesn't strand the card. A card that skipped Try it
   * opens it as a first visit: Try it's notes, then the seeder where `seederPlan` says so, then the app
   * (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md, Back to Try it).
   */
  async backToTryIt(cardId: string): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    const to = laneAfter(card.lane, "back-to-tryit");
    if (!to) throw new HttpError(409, "Only a card in Ship can go back to Try it.");
    if (this.landingProjects.get(card.projectId) === cardId) throw new HttpError(409, "The card is landing.");
    this.refuseWhileWaiting(card);
    this.refuseWhilePressing(cardId);
    return this.oneMoveAtATime(cardId, async () => {
      // Files a setup changed during a landing can have kept the worktree on that landing's commit. Build would then
      // commit there, off the card's branch, and the next landing would leave that work out.
      if (card.worktreePath && card.branch) {
        try {
          await this.deps.git.switchWorktree(card.worktreePath, { branch: card.branch });
        } catch (error) {
          throw new HttpError(409, `The worktree couldn't go back to the card's branch: ${sentence((error as Error).message)} ` +
            `Discard the changes in ${card.worktreePath} first.`);
        }
      }
      // A line in Ship's chat, so a failed landing's error isn't what the card reads as when it comes back.
      this.addNote(cardId, "ship", "Back to Try it.");
      // A queued card leaves the queue in the same step as Ship (docs/specs/2026-11-29-queue-land-on-main.md).
      const { queueTicket, skippedTryIt } = this.requireCard(cardId);
      const queued = queueTicket !== null;
      // Entering Try it clears the skip (HiveDb.updateCard).
      this.db.updateCard(cardId, { lane: to, shipAfterCheck: false, queueTicket: null, ...(queued ? { state: "needs-you" } : {}) });
      this.emitCard(cardId);
      if (queued) this.renumber(card.projectId);
      if (skippedTryIt) {
        this.laneNotes(cardId, "tryit");
        void this.openTryIt(cardId).catch((error: unknown) => this.log(`Opening Try it for card ${cardId} failed: ${String(error)}`));
      } else {
        void this.startApp(cardId).catch((error: unknown) => this.log(`Starting the app of card ${cardId} failed: ${String(error)}`));
      }
      return this.summary(cardId);
    });
  }

  // ---------- Ship ----------

  /** Takes a queued card out of its project's Land on main queue before its turn comes. */
  async leaveQueue(cardId: string): Promise<CardSummary> {
    const card = this.requireCard(cardId);
    // The lock first: a landing card holds no ticket.
    if (this.landingProjects.get(card.projectId) === cardId) throw new HttpError(409, "The card is landing.");
    if (card.queueTicket === null) throw new HttpError(409, "The card isn't queued.");
    this.db.updateCard(cardId, { queueTicket: null, state: "needs-you" });
    this.addNote(cardId, "ship", "Left the queue.");
    this.emitCard(cardId);
    this.renumber(card.projectId);
    return this.summary(cardId);
  }

  /**
   * What Land on main would do now, for the Ship page (docs/specs/2026-11-27-ship-lane.md, The page), and for Home's
   * confirm row before Accept & land on main in Try it (docs/specs/2026-12-08-accept-land-on-main-in-try-it.md).
   */
  async shipPlan(cardId: string): Promise<ShipPlan> {
    const card = this.requireCard(cardId);
    if (card.lane !== "ship" && card.lane !== "tryit") throw new HttpError(409, "Only a card in Try it or Ship has a landing to plan.");
    const root = this.db.getProject(card.projectId)!.path;
    const origin = await this.deps.git.hasOrigin(root);
    const test = this.landingTests(card);
    const last = card.lane === "ship" ? this.db.lastChatItem(cardId, "ship") : undefined;
    const offers = SHIP_OFFERS.filter((id) => last?.kind === "error" && last.actions.includes(id));
    const where = origin ? null : await this.deps.git.mainCheckout(root);
    return {
      base: origin ? "origin/main" : "main",
      uncommitted: card.worktreePath ? await this.deps.git.worktreeStatus(card.worktreePath) : [],
      unpushed: origin ? await this.deps.git.unpushedCount(root) : 0,
      tests: test.command,
      noTestsReason: test.why,
      ...(offers.length ? { offers } : {}),
      checkoutBlocks: !!where?.dirty,
      wouldQueue: this.wouldQueue(this.requireCard(cardId)),
    };
  }

  /**
   * The place Land on main would give the card now: null when it would land at once, and for a card that lands or is
   * queued already, which Land on main refuses.
   */
  private wouldQueue(card: CardRow): number | null {
    const landing = this.landingProjects.get(card.projectId);
    if (landing === card.id || card.queueTicket !== null) return null;
    const queued = this.queuedCards(card.projectId).length;
    return landing === undefined && queued === 0 ? null : queued + 1;
  }

  /** The test command that runs on the squash, or why none will. */
  private landingTests(card: CardRow): { command: string | null; why: string | null } {
    if (card.setup?.status !== "done") return { command: null, why: "the worktree has no finished setup" };
    if (!card.setup.test.trim()) return { command: null, why: "the setup found no test command" };
    return { command: card.setup.test.trim(), why: null };
  }

  /**
   * Land on main is your approval. The press runs the checks that need nothing but git, so a refusal reaches the page,
   * discards the uncommitted work you chose to throw away, and then lands the card at once or puts it in the project's
   * queue (docs/specs/2026-11-29-queue-land-on-main.md, Pressing Land on main). The landing itself runs in the
   * background, step by step in Ship's history (docs/specs/2026-11-27-ship-lane.md).
   */
  async land(cardId: string, body: LandBody): Promise<void> {
    const card = this.requireCard(cardId);
    const discard = body?.discard === true;
    const commit = body?.commit === true;
    const prepare = body?.prepare === true;
    if (discard && commit) throw new HttpError(400, "Discard the files or commit them, not both.");
    if (card.lane !== "ship" || !card.worktreePath || !card.branch) {
      throw new HttpError(409, "Only a card in Ship can land on main.");
    }
    this.refuseWhileMoving(cardId);
    if (this.anyTurnRunning(cardId)) throw new HttpError(409, "Wait for the running turn to finish.");
    this.refuseWhileWaiting(card);
    if (this.landingProjects.get(card.projectId) === cardId) throw new HttpError(409, "The card is landing.");
    if (card.queueTicket !== null) throw new HttpError(409, "The card is already queued to land.");
    this.refuseWhilePressing(cardId);
    refuseWhileSettingUp(card);
    if (prepare) this.requireOffered(cardId, "ship", "prepare-and-land");
    // Marked in the same tick as the refusals, so a second press, a Delete or Back to Try it can't slip in while the
    // checks below await git. The project's lock stays free, so another card's landing can end meanwhile.
    this.pressing.add(cardId);
    try {
      const root = this.db.getProject(card.projectId)!.path;
      const failure = await this.landingCheck(card.worktreePath, root, { allowUncommitted: discard || commit });
      if (failure.kind !== "ok") throw new HttpError(409, pressRefusal(failure, "Land on main"));
      if (discard) await this.deps.git.discardChanges(card.worktreePath);
      if (discard || commit) {
        // Files a setup changed during a landing can have kept the worktree on that landing's commit.
        try {
          await this.deps.git.switchWorktree(card.worktreePath, { branch: card.branch });
        } catch (error) {
          throw new HttpError(409, `The worktree couldn't go back to the card's branch: ${sentence((error as Error).message)}` +
            (commit ? " Discard them and land instead." : ""));
        }
      }
      if (discard) this.addNote(cardId, "ship", "Discarded the uncommitted work in the card's worktree.");
      if (commit && await this.deps.git.commitAll(card.worktreePath, UNCOMMITTED_COMMIT_MESSAGE)) {
        this.addNote(cardId, "ship", COMMITTED_NOTE);
      }
      const now = this.db.getCard(cardId);
      if (!now || now.lane !== "ship" || this.hidden(cardId)) throw new HttpError(409, "The card has left Ship.");
      // Forgetting what the setup read makes the landing run it again, also after a wait in the queue or a restart.
      if (prepare && now.setup) this.setSetup(cardId, { ...now.setup, instructions: null });
      this.startOrQueueLanding(cardId, card.projectId);
    } finally {
      this.pressing.delete(cardId);
    }
  }

  /**
   * A card in Ship that passed the press's checks lands at once, claiming its project's lock, or takes a ticket in the
   * project's queue. Land on main and Accept & land on main both end here
   * (docs/specs/2026-12-08-accept-land-on-main-in-try-it.md). Its caller decides after its last await and calls this
   * in the same synchronous step, so racing presses and a landing that ended during the checks can't break press order.
   */
  private startOrQueueLanding(cardId: string, projectId: string): void {
    if (!this.landingProjects.has(projectId) && this.queuedCards(projectId).length === 0) {
      this.landingProjects.set(projectId, cardId);
      this.setState(cardId, "working");
      void this.runLanding(cardId);
      return;
    }
    this.db.updateCard(cardId, { queueTicket: this.db.nextQueueTicket(), state: "working" });
    const place = this.summary(cardId).queuePlace ?? 1;
    this.addNote(cardId, "ship", `Queued to land on main: ${ordinal(place)} in line.`);
    this.renumber(projectId);
    // Nothing lands, yet a card waits: the queue stalled, so start it again.
    if (!this.landingProjects.has(projectId)) this.landNext(projectId);
  }

  /** Land on main is still running its checks for the card: nothing may move or delete it until it decides. */
  private refuseWhilePressing(cardId: string): void {
    if (this.pressing.has(cardId)) throw new HttpError(409, "Land on main is still checking this card. Try again in a moment.");
  }

  /**
   * Landing's three checks, in this order: uncommitted work in the card's worktree (skipped when you chose to discard
   * it), unpushed commits on your main, and, without a remote, a checkout with main checked out and dirty. Run at the
   * press and again when the card's turn comes.
   */
  private async landingCheck(worktree: string, root: string, opts: { allowUncommitted: boolean }): Promise<LandingCheck> {
    const uncommitted = await this.deps.git.worktreeStatus(worktree);
    if (uncommitted.length > 0 && !opts.allowUncommitted) return { kind: "uncommitted" };
    const origin = await this.deps.git.hasOrigin(root);
    const unpushed = origin ? await this.deps.git.unpushedCount(root) : 0;
    if (unpushed > 0) return { kind: "unpushed", unpushed };
    if (!origin && (await this.deps.git.mainCheckout(root))?.dirty) return { kind: "checkout" };
    return { kind: "ok", origin };
  }

  /**
   * The card's turn to land: its caller has claimed the project's lock for it. The checks run again, since the card
   * may have waited in the queue, and a failure is an error line with Retry. However it ends, the lock is released and
   * the next queued card starts, so no throw can leave the queue stuck at ▶ working with nothing landing.
   */
  private async runLanding(cardId: string): Promise<void> {
    let projectId: string | undefined;
    let started = false;
    try {
      const card = this.requireCard(cardId);
      projectId = card.projectId;
      const root = this.db.getProject(card.projectId)!.path;
      const check = await this.landingCheck(card.worktreePath!, root, { allowUncommitted: false });
      if (check.kind !== "ok") {
        this.addError(cardId, "ship", turnRefusal(check), ["retry"]);
        return;
      }
      started = true;
      await this.landFlow(cardId, { origin: check.origin });
    } catch (error) {
      if (started) this.log(`Landing card ${cardId} failed: ${String(error)}`);
      else {
        try {
          this.addError(cardId, "ship", `Landing didn't start: ${sentence((error as Error).message)}`, ["retry"]);
        } catch {
          // the card or the database is gone
        }
      }
    } finally {
      try {
        if (projectId && this.landingProjects.get(projectId) === cardId) this.landingProjects.delete(projectId);
        // A card sent back to Build has its developer starting, and one waiting for the plan's limit stays ▶ working;
        // anything else waits for you.
        const after = this.db.getCard(cardId);
        if (after && !after.waiting && !this.anyTurnRunning(cardId)) this.setState(cardId, "needs-you");
        if (projectId) this.landNext(projectId);
      } catch (error) {
        // the database closed under a test
        this.log(`Ending the landing of card ${cardId} failed: ${String(error)}`);
      }
    }
  }

  /**
   * Starts the project's next queued card, the one with the lowest ticket, when nothing of the project lands; does
   * nothing while something does, so it's safe to call from anywhere. A card being deleted drops out of the queue.
   */
  private landNext(projectId: string): void {
    if (this.landingProjects.has(projectId)) return;
    for (const card of this.queuedCards(projectId)) {
      if (this.hidden(card.id) || card.lane !== "ship") {
        this.db.updateCard(card.id, { queueTicket: null });
        continue;
      }
      this.landingProjects.set(projectId, card.id);
      this.db.updateCard(card.id, { queueTicket: null, state: "working" });
      this.addNote(card.id, "ship", "Its turn came: landing now.");
      this.emitCard(card.id);
      this.renumber(projectId);
      void this.runLanding(card.id);
      return;
    }
  }

  private async landFlow(cardId: string, opts: { origin: boolean }): Promise<void> {
    const card = this.requireCard(cardId);
    const root = this.db.getProject(card.projectId)!.path;
    const worktree = card.worktreePath!;
    const branch = card.branch!;
    const note = (text: string) => this.addNote(cardId, "ship", text);
    // A landing left from a cut-off run may have left the worktree detached on its commit: put it back on any way out.
    let switched = card.landing !== null;
    // Every way out that isn't a landing puts the worktree back on the card's branch and forgets the commit.
    const stop = async (message: string, actions: LaneErrorAction<"ship">[] = ["retry"]) => {
      if (switched) await this.deps.git.switchWorktree(worktree, { branch }).catch(() => undefined);
      this.db.updateCard(cardId, { landing: null });
      this.addError(cardId, "ship", message, actions);
    };
    // The plan's limit: the landing stops the same way, with no error line, and waits to carry on by itself
    // (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, Ship's committer). `hit` is the committer's own
    // failure; null when the hold already stood and the committer never started, or when it's the setup that waits.
    const waitForLimit = async (hit: ApiError | null, who = "committer") => {
      if (switched) await this.deps.git.switchWorktree(worktree, { branch }).catch(() => undefined);
      if (hit) this.hold.hit({ type: hit.limit?.type ?? "unknown", resetsAt: hit.limit?.resetsAt ?? null, cardId });
      const hold = this.hold.standing();
      this.db.updateCard(cardId, {
        landing: null,
        waiting: { kind: "limit", what: "landing", sessionId: null, started: !!hit, since: new Date().toISOString() },
        state: "working",
      });
      note(hit
        ? `The committer hit the ${limitWords(hit.limit?.type)}, so nothing has reached main. Landing carries on by itself ${whenItLifts(hold)}.`
        : `The ${limitWords(hold?.type)} holds, so the ${who} doesn't start yet. Landing carries on by itself ${whenItLifts(hold)}.`);
      this.emitCard(cardId);
      this.hold.countChanged();
    };
    try {
      let message: string | null = null;
      for (let attempt = 1; ; attempt++) {
        const base = await this.deps.git.mainBase(root);
        if (opts.origin && base.fetchFailed) {
          return await stop(`Couldn't fetch origin: ${sentence(base.fetchFailed)} Nothing reached main.`);
        }
        const squash = await this.deps.git.squashTree(root, base.ref, branch);
        if (squash.kind === "conflict") {
          if (switched) await this.deps.git.switchWorktree(worktree, { branch });
          return this.shipToBuild(cardId,
            `Landing on main stopped on conflicts with ${base.ref} in ${squash.files.join(", ")}. Bring ${base.ref} in and resolve them.`);
        }
        if (squash.kind === "same") {
          note(`The card's changes are already on ${base.ref}.`);
          const checkout = opts.origin ? await this.deps.git.moveLocalMain(root, squash.base) : "updated";
          return await this.finishLanding(cardId, {
            commit: squash.base, subject: "(already on main)", base: base.ref, remote: opts.origin, checkout,
          });
        }
        if (message === null) {
          if (this.hold.standing()) return await waitForLimit(null);
          const written = await this.commitMessage(this.requireCard(cardId), root, base.ref, squash.tree);
          if (written.kind === "limit") return await waitForLimit(written.apiError);
          if (written.kind === "failed") return await stop(written.line);
          message = written.text;
        }
        const commit = await this.deps.git.commitTree(root, squash.tree, squash.base, message);
        this.db.updateCard(cardId, { landing: { base: base.ref, commit, pushed: false } });
        note(`Squashed onto ${base.ref} as ${commit.slice(0, 7)}.`);

        // On the commit, so a CLAUDE.md that only main changed counts too, and the setup reads what lands.
        await this.deps.git.switchWorktree(worktree, { commit });
        switched = true;
        const prepared = await this.prepareForTests(cardId, root, squash.base);
        if (prepared.kind === "limit") return await waitForLimit(null, "worktree's setup");
        if (prepared.kind === "failed") {
          // With files left, landing is refused until they're committed or discarded, so the line offers that first.
          const left = prepared.files.length
            ? ` It left files that aren't on the card's branch: commit them or discard them.\n\n${prepared.files.join("\n")}` : "";
          return await stop(`The worktree couldn't be prepared again: ${prepared.reason} Nothing reached main.${left}`,
            left ? ["commit-and-land", "discard-and-land"] : ["prepare-and-land", "retry", "back-to-build"]);
        }
        if (prepared.kind === "files") {
          return await stop("Preparing the worktree again left files that aren't on the card's branch. Commit them if they " +
            `belong with the card, or discard them. Nothing reached main.\n\n${prepared.files.join("\n")}`,
          ["commit-and-land", "discard-and-land"]);
        }
        const test = this.landingTests(this.requireCard(cardId));
        if (test.command) {
          note(`Running the tests on it: ${test.command}`);
          const testsFrom = Date.now();
          const result = await runToEnd(test.command, worktree, LANDING_TESTS_LIMIT_MS);
          const cut = result.ok ? null : cutShort(test.command, result);
          // Every run counts on Stats, a squash tried again after main moved included
          // (docs/specs/2026-12-25-measure-how-much-time-tests-take.md, Ship's run).
          this.db.addEvent(cardId, "ship-tests", {
            ms: Math.max(0, Date.now() - testsFrom),
            result: result.ok ? "passed" : cut !== null ? "cut-short" : "failed",
            command: test.command,
          }, randomUUID());
          if (!result.ok) {
            const shown = failureExcerpt(result.output, { cutShort: cut !== null }).join("\n");
            return await stop(`${cut ? `The tests didn't finish on the squash. ${cut}` : `The tests failed on the squash. ${result.reason}`}${shown ? `\n\n${shown}` : ""}`,
            ["prepare-and-land", "retry", "back-to-build"]);
          }
          note("The tests passed.");
        } else {
          note(`No tests ran: ${test.why}.`);
        }

        if (opts.origin) {
          const push = await this.deps.git.pushMain(root, commit);
          if (push.kind === "moved") {
            if (attempt >= 3) return await stop("Main kept moving: the push was refused 3 times. Nothing reached main.");
            note("Main moved on meanwhile. Squashing again.");
            continue;
          }
          if (push.kind === "failed") return await stop(`The push was refused: ${sentence(push.reason)} Nothing reached main.`);
          note(`Pushed to origin/main as ${commit.slice(0, 7)}.`);
        } else {
          const moved = await this.deps.git.moveLocalMain(root, commit);
          if (moved !== "updated") {
            return await stop(`Your main couldn't move: ${moved}. Commit or stash your changes, then press Land on main again.`);
          }
          note(`Moved main to ${commit.slice(0, 7)}.`);
        }
        this.db.updateCard(cardId, { landing: { base: base.ref, commit, pushed: true } });
        const checkout = opts.origin ? await this.deps.git.moveLocalMain(root, commit) : "updated";
        return await this.finishLanding(cardId, {
          commit, subject: message.split("\n")[0]!, base: base.ref, remote: opts.origin, checkout,
        });
      }
    } catch (error) {
      if (this.requireCard(cardId).landing?.pushed) {
        this.log(`Finishing the landing of card ${cardId} failed: ${String(error)}`);
        return;
      }
      await stop(`Landing stopped: ${sentence((error as Error).message)} Nothing reached main.`);
    }
  }

  /**
   * Before a landing's tests, with the worktree on the squash commit: the setup runs again when a CLAUDE.md there
   * differs from what it read, when `base`, which the squash sits on, has commits the setup never saw, or when you
   * pressed Prepare again & land. `files` is what it left uncommitted, which is
   * yours to commit or discard, also after one that didn't finish. One that doesn't finish leaves the earlier setup, and
   * the tests run with it, unless you asked for it; one that the plan's limit stops waits with the landing
   * (docs/changelog/2026-12-24-prepare-again-in-ship.md).
   */
  private async prepareForTests(
    cardId: string, root: string, base: string,
  ): Promise<{ kind: "ok" } | { kind: "limit" } | { kind: "failed"; reason: string; files: string[] } | { kind: "files"; files: string[] }> {
    const card = this.requireCard(cardId);
    if (card.setup?.status === "running") {
      return { kind: "failed", reason: "It's being set up already. Try again once that's done.", files: [] };
    }
    const stale = await this.setupIsStale(card);
    if (!stale && !(await this.setupIsBehind(card, root, base))) return { kind: "ok" };
    if (this.hold.standing()) return { kind: "limit" };
    const asked = card.setup!.instructions === null;
    this.addNote(cardId, "ship", asked
      ? "Preparing the worktree again before the tests."
      : stale
        ? "The project's CLAUDE.md changed since the worktree was set up, so the setup runs again before the tests."
        : "Main has commits the worktree's setup never saw, so the setup runs again before the tests.");
    const ended = new Promise<string | null>((resolve) => this.landingSetups.set(cardId, resolve));
    await this.startSetup(cardId);
    const failed = await ended;
    // One cut off, by its time limit say, can leave a server on the card's ports, where the tests would meet it.
    await this.stopCardServers(cardId, "ship");
    const files = await this.deps.git.worktreeStatus(card.worktreePath!);
    if (failed !== null && this.hold.standing()) {
      // The landing runs it again itself once the limit lifts, so the setup's own retry goes: the two would collide.
      const session = this.db.getSessionFor(cardId, "refine", SETUP);
      if (session?.retryOnLift) this.db.updateSession(session.id, { retryOnLift: null });
      const kept = this.requireCard(cardId).setup;
      if (kept?.status === "failed") this.setSetup(cardId, { ...kept, instructions: null });
      // Files it left would stop the landing once the limit lifts, so they're asked about now.
      return files.length ? { kind: "files", files } : { kind: "limit" };
    }
    if (failed !== null && (asked || files.length)) {
      // Asked for once: Land on main then goes ahead with the earlier setup, and the button asks again. So does one that
      // left files: run again at every press, it could leave them each time, and the card would never land.
      const kept = this.requireCard(cardId).setup;
      const instructions = await this.deps.git.instructionsHash(card.worktreePath!);
      const head = await this.deps.git.headCommit(card.worktreePath!).catch(() => null);
      if (kept) this.setSetup(cardId, { ...kept, instructions, head });
      if (asked) return { kind: "failed", reason: failed, files };
    }
    return files.length ? { kind: "files", files } : { kind: "ok" };
  }

  /**
   * The commit message, in the repo's style, from a short one-off session; the hive adds the Spec and Hive-Card lines.
   * A session that reports nothing, a broken role file or one that runs past 3 minutes gives way to a message from the
   * card. Claude's API failing it doesn't (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, Ship's
   * committer): the plan's limit comes back as `limit`, a passing failure is tried again three times inside the
   * landing, and anything else, or a fourth passing failure, comes back as `failed` with the landing's line.
   */
  private async commitMessage(
    card: CardRow, root: string, baseRef: string, tree: string,
  ): Promise<{ kind: "message"; text: string } | { kind: "limit"; apiError: ApiError } | { kind: "failed"; line: string }> {
    const trailers = `${card.specPath ? `Spec: ${card.specPath}\n` : ""}Hive-Card: ${card.id}`;
    const fallback = (why: string) => {
      this.addNote(card.id, "ship", `The commit message was written from the card: ${why}`);
      const spec = card.specPath && card.worktreePath ? readSpec(card.worktreePath, card.specPath).text : null;
      const bullet = spec?.split("**What you get:**")[1]?.split("\n").find((l) => l.trim().startsWith("- "));
      const line = bullet?.trim().replace(/^- /, "").replace(/\*\*/g, "");
      return { kind: "message" as const, text: [card.title, ...(line ? ["", line] : []), "", trailers].join("\n") };
    };
    let role: Role;
    try {
      role = this.deps.role("committer");
    } catch (error) {
      return fallback(sentence((error as Error).message));
    }
    const [stat, recent] = await Promise.all([
      this.deps.git.diffStat(root, baseRef, tree),
      this.deps.git.recentMessages(root, baseRef, 15),
    ]);
    const message = [
      "Write the commit message for this card. It lands on main as one commit.",
      "",
      `The card: ${card.title}`,
      `Its spec: ${card.specPath ?? "(none)"}. Read its Outcome.`,
      "",
      "The changes:",
      stat || "(none listed)",
      "",
      "The last commit messages on main, for the repo's style:",
      ...recent.flatMap((m) => ["---", m]),
      "---",
      "",
      "Return the subject and the body in that style. Don't add Spec: or Hive-Card: lines; the hive adds them.",
    ].join("\n");
    const cardId = card.id;
    const firstAt = Date.now();
    for (let attempt = 1; ; attempt++) {
      const outcome = await this.runCommitter(card, role, message);
      const apiError = outcome.kind === "error" ? outcome.apiError : undefined;
      if (apiError?.kind === "limit") return { kind: "limit", apiError };
      if (apiError?.kind === "other") {
        return { kind: "failed", line: `Landing didn't finish: the committer failed: ${sentence(apiError.text || (outcome as { message: string }).message)} Nothing reached main.` };
      }
      if (apiError?.kind === "passing") {
        const words = passingWords(apiError.error);
        if (attempt > API_RETRY_MS.length) {
          const minutes = Math.max(1, Math.round((Date.now() - firstAt) / 60_000));
          return {
            kind: "failed",
            line: `Landing didn't finish: the committer failed ${attempt} times in ${minutes} min, ${words.cause}. Nothing reached main.`,
          };
        }
        // The retries live inside this landing, which keeps the project's lock; a restart cuts it off as any landing.
        const delay = API_RETRY_MS[attempt - 1]!;
        this.addNote(cardId, "ship", attempt === 1
          ? `${words.cause}. Trying the committer again in ${delayWords(delay)}, retry 1 of ${API_RETRY_MS.length}.`
          : `${words.still}. Trying again in ${delayWords(delay)}, retry ${attempt} of ${API_RETRY_MS.length}.`);
        this.deps.hub.emit({ type: "chat.activity", cardId, text: `Trying the committer again in ${delayWords(delay)}`, wait: true });
        await new Promise<void>((resolve) => this.schedule(delay, resolve));
        this.deps.hub.emit({ type: "chat.activity", cardId, text: null });
        if (this.gone(cardId)) return { kind: "failed", line: "Landing stopped: the card is gone. Nothing reached main." };
        continue;
      }
      if (outcome.kind === "error") return fallback(sentence(outcome.message));
      const report = parseCommitReport(outcome.report);
      if (!report) return fallback(outcome.interrupted ? "the session took longer than 3 minutes." : "the session returned no message.");
      return { kind: "message", text: [report.subject, ...(report.body ? ["", report.body] : []), "", trailers].join("\n") };
    }
  }

  /** One committer turn, with its session and turn rows; ends after 3 minutes. */
  private async runCommitter(card: CardRow, role: Role, message: string): Promise<TurnOutcome> {
    // Kept on disk with a session row and a turn row, so the card's Sessions page lists it with its feed. It stays
    // one-off: never resumed, and not one of the card's running turns, so Stop and Retry in Ship are as they were
    // (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, What the hive records).
    const sessionId = randomUUID();
    const cardId = card.id;
    this.db.insertSession({ id: sessionId, cardId, lane: "ship", role: COMMITTER, kind: role.kind });
    const turnRow = this.startTurnRow(cardId, sessionId, "hive", null);
    this.db.updateSession(sessionId, { turnRunning: true });
    this.pulse.now(cardId, sessionId);
    let turn: RunningTurn;
    try {
      turn = this.deps.runner.start(
        {
          sessionId, resume: false, cwd: card.worktreePath!, role, message,
          outputFormat: ROLE_TURNS.committer!.report!,
          testCommand: turnTestCommand(card),
          ...rulesOption(rulesBlock(this.rulebookOf(card.projectId), COMMITTER)),
        },
        {
          onTextDelta: (text) => this.deps.hub.emit({ type: "session.delta", cardId, sessionId, text }),
          onTextBlock: () => {},
          onActivity: (text) => this.deps.hub.emit({ type: "session.activity", cardId, sessionId, text }),
          onChecklist: () => {},
          onMessage: () => this.pulse.touch(cardId, sessionId),
          onSessionCreated: () => this.db.updateSession(sessionId, { existsYet: true }),
          canUseTool: async (toolName, input) => toolName === "AskUserQuestion"
            ? { behavior: "deny", message: "Nobody is there to answer. Decide, and write the message." }
            : { behavior: "allow", updatedInput: input },
        },
      );
    } catch (error) {
      // It never started, so it used nothing.
      this.endTurnRow(cardId, turnRow.id, `failed: ${(error as Error).message}`, NO_USAGE);
      this.db.updateSession(sessionId, { turnRunning: false });
      this.pulse.now(cardId, sessionId);
      throw error;
    }
    const timer = setTimeout(() => void turn.interrupt(), 3 * 60_000);
    timer.unref?.();
    let outcome: TurnOutcome = { kind: "error", message: "The turn ended without a result." };
    try {
      outcome = await turn.done;
    } catch (error) {
      outcome = { kind: "error", message: (error as Error).message };
    } finally {
      clearTimeout(timer);
      // However the turn ended, its rows say so.
      this.endTurnRow(cardId, turnRow.id, turnOutcomeLine(outcome, false, true), outcome.usage ?? null, outcome.testMs ?? null);
      this.db.updateSession(sessionId, { turnRunning: false });
      this.pulse.now(cardId, sessionId);
    }
    return outcome;
  }

  /** The card is on main: its app stopped, its worktree and branch removed, its ports freed, and on to Done. */
  private async finishLanding(cardId: string, landed: Landed): Promise<void> {
    const card = this.requireCard(cardId);
    const root = this.db.getProject(card.projectId)!.path;
    // The commit is on main: a failed clean-up is a note, and the card still goes to Done.
    try {
      await this.apps.clear(cardId);
      await this.stopCardServers(cardId, "ship");
    } catch (error) {
      this.addNote(cardId, "ship", `The card's app couldn't be stopped: ${sentence((error as Error).message)}`);
    }
    if (card.worktreePath && card.branch) {
      try {
        await this.deps.git.removeCardWorktree(root, card.worktreePath, card.branch);
      } catch (error) {
        this.addNote(cardId, "ship", `The card's worktree and branch couldn't be removed: ${sentence((error as Error).message)}`);
      }
    }
    // Every branch an earlier start was parked on goes too, as Delete removes them: no branch is left behind
    // (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, Delete and removal).
    for (const branch of this.parkedBranches(cardId)) {
      if (branch === card.branch || !(await this.deps.git.hasBranch(root, branch).catch(() => false))) continue;
      try {
        await this.deps.git.deleteBranch(root, branch);
      } catch (error) {
        this.addNote(cardId, "ship", `The branch ${branch}, kept by a Park, couldn't be removed: ${sentence((error as Error).message)}`);
      }
    }
    // The card's assets are on main now: its images' unshrunk originals go, and the pictures stay with the card
    // (docs/specs/2026-12-30-pasted-images-reach-sessions-as-files-th.md, Storing). A failure is only logged.
    try {
      this.images.dropOriginals({ kind: "card", id: cardId });
    } catch (error) {
      this.log(`Dropping the image originals of card ${cardId} failed: ${String(error)}`);
    }
    const checkout = landed.checkout === "updated"
      ? "updated"
      : `behind ${landed.base}: ${landed.checkout}. Bring it up to date when you're ready`;
    this.addNote(cardId, "ship", `Landed on ${landed.base} as ${landed.commit.slice(0, 7)}.`);
    this.db.transaction(() => {
      this.db.updateCard(cardId, {
        lane: laneAfterLanding("landed"), landed: { ...landed, checkout }, landing: null, port: null, worktreePath: null,
        shipAfterCheck: false,
      });
      this.db.addEvent(cardId, "landed", { ...landed, checkout }, randomUUID());
      // The ideas that waited for it are ready now: Home sorts them by when they became ready, and the Notifier sees a
      // new wait (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Ready, on Home).
      this.db.restartWaiting(this.db.cardsWaitingFor(cardId).filter((idea) => idea.lane === "ideas").map((idea) => idea.id));
    });
    // Also sends each waiting idea's card.updated.
    this.emitCard(cardId);
  }

  /** Ship sends the card back to Build: the developer gets why, and after Check the card returns to Ship. */
  private shipToBuild(cardId: string, text: string): void {
    const developer = this.db.getSessionFor(cardId, "build", LANE_ROLE.build!);
    this.addNote(cardId, "ship", `Back to Build: ${text}`);
    this.db.transaction(() => {
      this.db.updateCard(cardId, {
        lane: laneAfterLanding("conflict"), build: null, check: null, feedback: text, shipAfterCheck: true, landing: null,
      });
      if (developer) this.db.updateSession(developer.id, { lastMessage: null });
    });
    this.emitCard(cardId);
    void this.startDeveloper(cardId)
      .catch((error: unknown) => this.log(`Starting the developer of card ${cardId} failed: ${String(error)}`));
  }

  /** After a restart: a landing that reached main is finished; any other is undone; without origin, nothing is said. */
  private async recoverLanding(cardId: string): Promise<void> {
    const card = this.requireCard(cardId);
    const landing = card.landing!;
    const root = this.db.getProject(card.projectId)!.path;
    const origin = await this.deps.git.hasOrigin(root);
    if (origin && (await this.deps.git.mainBase(root)).fetchFailed) {
      this.addError(cardId, "ship", "Landing was cut off, and the hive couldn't reach origin to see how far it got.", ["retry"]);
      return;
    }
    if (await this.deps.git.isOn(root, landing.commit, landing.base)) {
      const checkout = origin ? await this.deps.git.moveLocalMain(root, landing.commit) : "updated";
      return this.finishLanding(cardId, {
        commit: landing.commit, subject: "(landed before the hive restarted)", base: landing.base, remote: origin, checkout,
      });
    }
    if (card.worktreePath && card.branch) {
      await this.deps.git.switchWorktree(card.worktreePath, { branch: card.branch }).catch(() => undefined);
    }
    // A setup the landing ran carries on by itself, but on the card's branch now, whose CLAUDE.md may be the old one.
    // Without its fingerprint it counts as out of date, so the next landing runs it again on what lands.
    const setup = this.requireCard(cardId).setup;
    if (setup?.status === "running") this.setSetup(cardId, { ...setup, instructions: undefined });
    this.db.updateCard(cardId, { landing: null });
    this.addError(cardId, "ship", "Landing was cut off. Nothing reached main.", ["retry"]);
  }

  // ---------- the developer ----------

  /**
   * Each entry to Build: stop what the lane being left still runs on the card's ports, wait for the worktree's setup,
   * bring in main, then start the developer, or resume it with your Try it feedback, the bugs Check found, or the
   * revised spec and plan. Why the card is entering Build is read from what's stored, so Retry and a restart get it
   * right too: `Card.feedback` is set only between Send back (or Ship sending the card back) and the developer's next `done` report, and
   * `Card.check` holding bugs only ever means the card came back from Check, since a new plan and your feedback clear
   * it and a round without bugs moves the card on. Whatever bringing in main did is told to the developer; there is no
   * separate error path for it.
   */
  private async startDeveloper(cardId: string): Promise<void> {
    if (this.gone(cardId)) return;
    // Build waited for a setup that Delete stopped: the developer doesn't start, and the card comes back from the bin
    // with the developer's own stopped line and Retry, which starts it afresh (docs/specs/2026-12-14-bin-for-deleted-cards.md).
    if (this.binning.has(cardId)) {
      this.addError(cardId, "build", "The developer was stopped.", ["retry"]);
      return;
    }
    const roleName = LANE_ROLE.build!;
    this.starting.add(cardId);
    this.setState(cardId, "working");
    this.deps.hub.emit({ type: "turn.started", cardId }); // so a start with no lane change shows the line during the merge
    try {
      // The developer works on the data the build left: a put back under way finishes first.
      await this.putBacks.get(cardId)?.catch(() => undefined);
      const entering = this.requireCard(cardId);
      // An amendment's first Build visit gets its new plan, with your Try it feedback and held answers in the same
      // message, ahead of the plain feedback branch (docs/specs/2026-11-28-try-it-send-back.md, Plan and Build).
      const amendment = this.openAmendment(entering);
      const viaAmendment = amendment?.step === "build" ? amendment : null;
      const amendFixes = viaAmendment && entering.keeperFixes
        ? this.db.issuesFor(cardId).filter((i) => entering.keeperFixes!.ids.includes(i.id)) : [];
      const feedback = viaAmendment ? null : entering.feedback;
      // Code fixes from the spec keeper, or your held Change the code answers (docs/specs/2026-11-28-spec-keeper.md,
      // Back to the developer).
      const fixes = viaAmendment ? null : entering.keeperFixes;
      const fixIssues = fixes ? this.db.issuesFor(cardId).filter((i) => fixes.ids.includes(i.id)) : [];
      // Every bug of Check's last round: the reviewer's, the tester's failed bullets and the app that didn't come up.
      const checkBugs = entering.check ? roundBugs(entering.check) : [];
      const fromCheck = !feedback && !fixes && entering.check && checkBugs.length > 0 ? entering.check : null;
      // Check's small bugs ride along on any trip back to Build: from Check, the keeper, Try it or Ship
      // (docs/changelog/2026-12-03-small-bugs-in-check.md). Every trip but Check's own bugs clears Card.check, so they're
      // read from the last stored round. A fresh build and an amendment's get none.
      const lastRound = feedback || fromCheck || fixes ? this.db.eventsOf(cardId, ["check"]).at(-1)?.data : undefined;
      const smallBugs: Bug[] = lastRound?.smallBugs ?? [];
      const ridingAlong = smallBugsLines(lastRound?.round ?? 0, smallBugs);
      if (feedback || fromCheck || fixes) {
        await this.stopCardServers(cardId,
          feedback ? (entering.shipAfterCheck ? "ship" : "tryit") : fixes ? fixes.from : "check");
      }

      // A new visit starts without a report (Card.build is set only between a done report and the move to Check),
      // and without a last message: until this visit's first turn starts, Retry starts the developer afresh,
      // bringing in main again, instead of re-sending an earlier visit's message with its old plan. Cleared before
      // waiting for setup, so the setup's end sees a developer that hasn't started this visit.
      // A new visit also gets its own keeper turn for a blocked report (A blocked build).
      // What rides along is recorded, so the next round's reviewer checks it.
      this.db.updateCard(cardId, { build: null, blockJudged: false, smallBugsSent: smallBugs });
      const existing = this.db.getSessionFor(cardId, "build", roleName);
      if (existing) this.db.updateSession(existing.id, { lastMessage: null });

      // Build waits for the worktree's setup: one still running, or the first one for a worktree that never had one.
      // While it waits, the setup counts as the card's running turn, so the badge shows working and Stop ends it.
      if (entering.worktreePath && (entering.setup === null || entering.setup.status === "running")) {
        this.addNote(cardId, "build", "Build waits for the worktree's setup. Stop ends it, and Build goes ahead.");
        this.deps.hub.emit({ type: "turn.started", cardId });
        if (entering.setup === null) {
          void this.startSetup(cardId).catch((error: unknown) => this.log(`Setting up card ${cardId} failed: ${String(error)}`));
        }
        return;
      }

      const role = this.deps.role(roleName); // a broken role file fails here, before the merge
      const card = this.requireCard(cardId);
      if (feedback) {
        this.addNote(cardId, "build", `Sent back from ${card.shipAfterCheck ? "Ship" : "Try it"}: ${imagesAsWords(feedback)}`);
      }
      if (fixIssues.length) {
        // Your Change the code answers travel with the batch's own fixes (docs/specs/2026-11-28-keeper-questions-in-check.md).
        const asked = fixIssues.filter((i) => i.answer?.choice === "change").length;
        const sent = fixIssues.length - asked;
        const yours = `You asked for ${count(asked, "code change", "code changes")} on the spec keeper's ` +
          `${asked === 1 ? "question" : "questions"}`;
        const keepers = `${count(sent, "code fix", "code fixes")}`;
        this.addNote(cardId, "build",
          (asked && sent ? `${yours}, and the spec keeper sent ${keepers}.` : asked ? `${yours}.` : `The spec keeper sent ${keepers}.`) +
            " The developer is making them." + (card.shipAfterCheck ? " After Check, the card goes back to Ship." : ""));
      }
      if (fromCheck) {
        this.addNote(cardId, "build",
          `Check round ${fromCheck.round} found ${count(checkBugs.length, "bug", "bugs")}. The developer is fixing them.`);
      }
      if (smallBugs.length) {
        this.addNote(cardId, "build",
          `${count(smallBugs.length, "small bug", "small bugs")} from Check ${smallBugs.length === 1 ? "rides" : "ride"} along.`);
      }
      const base = await this.deps.git.mainBase(this.db.getProject(card.projectId)!.path);
      if (base.fetchFailed) this.addNote(cardId, "build", `Couldn't fetch origin: ${sentence(base.fetchFailed)} Using the last fetched ${base.ref}.`);
      const merge = await this.deps.git.mergeMain(card.worktreePath!, base.ref);
      if (this.gone(cardId)) return;
      this.addNote(cardId, "build", mergeNote(merge, base.ref));
      let developer = this.db.getSessionFor(cardId, "build", roleName);
      const again = !!developer?.existsYet;
      if (!developer) {
        const id = randomUUID();
        this.db.insertSession({ id, cardId, lane: "build", role: roleName, kind: role.kind });
        developer = this.db.getSession(id)!;
        // The checklist is the developer session's own list, so only a new session starts it empty. A card coming
        // back to Build resumes the same developer, which still holds its list (docs/specs/2026-11-28-build-lane-checklist.md).
        if (card.checklist) {
          this.db.updateCard(cardId, { checklist: null });
          this.deps.hub.emit({ type: "checklist.updated", cardId, checklist: [] });
        }
      }
      // Said in the fix messages as well as in the role, since a session keeps the instructions of its first turn.
      const wholeBuild = "Your report replaces the card's build report, so its summary and departures describe the " +
        "whole build as it stands now. List only the issues and decisions that are new since your last report.";
      const keepChecklist = "Keep a task list as you work, one item per piece of the work, and keep its statuses " +
        "current: the person follows the build from it on the card page.";
      const message = viaAmendment
        ? [
            `This is Amendment ${viaAmendment.n}: ${sentence(viaAmendment.summary ?? "the spec was amended")} The spec ` +
              `was amended and signed off again: ${card.specPath}, and the planner planned what's left. Bring your work ` +
              "in line with the amended spec and the plan below, then end with your report.",
            "",
            ...(entering.feedback
              ? ["The person's Try it feedback, which also had these points:", "", entering.feedback, ""]
              : []),
            ...(amendFixes.length
              ? ["They also asked for these code changes, on spec issues the spec keeper raised. " + FOLLOW_THE_FIX, keeperFixList(amendFixes), ""]
              : []),
            `Bringing in ${base.ref}: ${mergeInstruction(merge, base.ref)}`,
            "",
            "`git status` may show files left from trying the app. Remove what doesn't belong before you report.",
            "",
            wholeBuild,
            "",
            keepChecklist,
            "",
            "The plan:",
            "",
            planText(card.plan),
          ]
        : feedback && entering.shipAfterCheck
        ? [
            "Landing the card on main stopped:",
            "",
            feedback,
            "",
            "Fix it, then end with your report. After Check, the card goes back to Ship.",
            ...ridingAlong,
            "",
            `Bringing in ${base.ref}: ${mergeInstruction(merge, base.ref)}`,
            "",
            wholeBuild,
            "",
            keepChecklist,
          ]
        : feedback
        ? [
            "The person tried the card's build and found this:",
            "",
            feedback,
            "",
            ...(fixIssues.length
              ? ["They also asked for these code changes, on spec issues the spec keeper raised. " + FOLLOW_THE_FIX, keeperFixList(fixIssues), ""]
              : []),
            "Fix it, then end with your report.",
            ...ridingAlong,
            "",
            `Bringing in ${base.ref}: ${mergeInstruction(merge, base.ref)}`,
            "",
            "`git status` may show files left from trying the app. Remove what doesn't belong before you report.",
            "",
            wholeBuild,
            "",
            keepChecklist,
          ]
        : fixIssues.length
        ? [
            fixes!.from === "tryit"
              ? "The person tried the card's build and asked for these code changes, on spec issues the spec keeper " +
                `raised. ${FOLLOW_THE_FIX} Make each, then end with your report.`
              : "On these spec issues the code should change to match the spec, as the spec keeper judged or the person " +
                `chose when it asked them. ${FOLLOW_THE_FIX} Fix each, then end with your report. Check's next reviewer ` +
                "verifies each one.",
            "",
            `Bringing in ${base.ref}: ${mergeInstruction(merge, base.ref)}`,
            "",
            keeperFixList(fixIssues),
            ...ridingAlong,
            "",
            ...(fixes!.from === "tryit"
              ? ["`git status` may show files left from trying the app. Remove what doesn't belong before you report.", ""]
              : []),
            wholeBuild,
            "",
            keepChecklist,
          ]
        : fromCheck
          ? [
              `Check round ${fromCheck.round} found bugs in the branch. Fix them, then end with your report.`,
              "",
              `Bringing in ${base.ref}: ${mergeInstruction(merge, base.ref)}`,
              "",
              "The bugs:",
              bugList(checkBugs),
              ...ridingAlong,
              ...(checkBugs.length > fromCheck.bugs.length
                ? [
                    "",
                    "The tester checked the How-to-verify bullets in a browser, on the app the hive started from the " +
                      "setup's commands on the card's ports. Start it the same way to reproduce what it saw.",
                  ]
                : []),
              "",
              "If you think one isn't a bug, leave the code as it is, and end your summary with the bugs you left and " +
                "why. The next round's reviewer reads it.",
              "",
              wholeBuild,
              "",
              keepChecklist,
            ]
          : [
              again
                ? `The spec was revised and signed off again: ${card.specPath}, and the planner re-planned. Bring your ` +
                  "work in line with the spec and the new plan below, then end with your report."
                : `The spec for this card is signed off: ${card.specPath}. Read it, then build to the planner's plan ` +
                  "below, and end with your report.",
              "",
              `Bringing in ${base.ref}: ${mergeInstruction(merge, base.ref)}`,
              "",
              keepChecklist,
              "",
              "The plan:",
              "",
              planText(card.plan),
            ];
      const unkept = this.unkeptMockupNote(card).flatMap((line) => ["", line]);
      // Check's seeder left changes outside its data folder: the checkpoint as the card leaves Build would commit them
      // with the card's work, so the developer undoes them, once
      // (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md, The seeder's turn in Check).
      const seederChanged = card.seed?.changed ?? [];
      const seederLines = seederChanged.length
        ? [
            "",
            "Before Check's tester, the seeder left these changes outside its data folder. They aren't the card's work: " +
              "undo them before you report, so the checkpoint doesn't commit them with it.",
            list(seederChanged),
          ]
        : [];
      this.startTurn(cardId, developer.id, withRunning(card, [...message, ...unkept, ...seederLines]).join("\n"), this.turnOptions(roleName));
      if (seederChanged.length && card.seed) this.setSeed(cardId, { ...card.seed, changed: [] });
      if (viaAmendment) this.db.updateAmendment(viaAmendment.id, { step: "after" });
    } catch (error) {
      if (!this.gone(cardId)) this.addError(cardId, "build", `Build couldn't start: ${(error as Error).message}`, ["retry"]);
    } finally {
      this.starting.delete(cardId);
      this.settle(cardId);
    }
  }

  private async onDeveloperEnded(cardId: string, session: SessionRow, outcome: TurnOutcome, stopped: boolean): Promise<void> {
    const fail = (message: string, actions: LaneErrorAction<"build">[]) => this.addError(cardId, "build", message, actions);
    if (stopped || (outcome.kind === "ok" && outcome.interrupted)) return fail("The developer was stopped.", ["retry"]);
    if (outcome.kind === "error") {
      // A hook that blocked the message blocks it again on Retry: the way out a missing report offers is offered too.
      const blocked = outcome.blockedByHook !== undefined;
      return fail(outcome.line ?? `The developer failed: ${outcome.message}`, blocked ? ["retry", "back-to-spec"] : ["retry"]);
    }
    const report = parseDeveloperReport(outcome.report);
    if (!report) return fail("The developer didn't return a report.", ["retry", "back-to-spec"]);
    if (report.status === "blocked") {
      const blocked = this.requireCard(cardId);
      // The first block in a Build visit goes to the spec keeper at once; a second one stops as it always did
      // (docs/specs/2026-11-28-spec-keeper.md, A blocked build).
      if (blocked.blockJudged) {
        return fail(`The developer couldn't build this: ${report.reason}`, ["retry", "back-to-spec"]);
      }
      const id = this.db.addIssue(cardId, {
        foundIn: "build", where: "Blocking", problem: report.reason, guess: "Nothing yet: the build stopped here.",
      });
      this.db.updateCard(cardId, { blockJudged: true });
      this.addNote(cardId, "build", `The developer is blocked: ${report.reason} The spec keeper is judging it.`);
      this.startKeeper(cardId, "blocking", this.db.issuesFor(cardId).filter((i) => i.id === id));
      return;
    }
    const card = this.requireCard(cardId);
    const mergeUnfinished = await this.deps.git.mergeInProgress(card.worktreePath!);
    if (laneAfterBuild("done", mergeUnfinished) !== "check") {
      return fail("The developer reported done, but the merge of main isn't finished.", ["retry", "back-to-spec"]);
    }
    // The report is stored before the checkpoint, so nothing in it is lost if git refuses the commit.
    this.db.transaction(() => {
      // Your Try it feedback, and the keeper's code fixes, are handled once the developer reports done.
      this.db.updateCard(cardId, {
        build: { summary: report.summary, departures: report.departures, files: [] }, feedback: null, keeperFixes: null,
      });
      for (const issue of report.issues) this.db.addIssue(cardId, { foundIn: "build", ...issue });
      for (const decision of report.decisions) {
        this.db.addDecision(cardId, { lane: "build", source: "developer", ...decision }, session.id);
      }
      this.db.addEvent(cardId, "build", report, randomUUID());
    });
    await this.finishBuild(cardId);
  }

  /**
   * Leave Build with a done report stored: the checkpoint, the changed files, then the move to Check. When a CLAUDE.md
   * changed since the worktree's setup, the setup runs again first, with nothing else running in the worktree, and its
   * end comes back here (`checkAfterSetup`).
   */
  private async finishBuild(cardId: string, { refreshSetup = true } = {}): Promise<void> {
    const card = this.requireCard(cardId);
    let files: FileChange[];
    try {
      await this.deps.git.commitAll(card.worktreePath!, `Build: ${card.title}`);
      files = await this.deps.git.changedFiles(card.worktreePath!);
    } catch (error) {
      if (this.gone(cardId)) return;
      const why = sentence((error as Error).message);
      this.addError(cardId, "build", `The build's checkpoint couldn't be committed: ${why} Retry commits it again.`, ["retry"]);
      return;
    }
    const stale = refreshSetup && await this.setupIsStale(card);
    // Deleted while the checkpoint was committed: nothing to move.
    if (this.gone(cardId)) return;
    if (stale) {
      this.addNote(cardId, "build", "The project's CLAUDE.md changed since the worktree was set up, so the setup runs " +
        `again before Check. Stop ends it, and the card goes on ${card.setup?.status === "done" ? "with the earlier setup" : "without one"}.`);
      // A Retry of the checkpoint comes here with the card ● needs you, and the setup's background turn doesn't change that.
      if (this.requireCard(cardId).state !== "working") this.setState(cardId, "working");
      this.deps.hub.emit({ type: "turn.started", cardId });
      void this.startSetup(cardId).catch((error: unknown) => this.log(`Setting up card ${cardId} failed: ${String(error)}`));
      return;
    }
    this.db.updateCard(cardId, { build: { ...card.build!, files }, lane: laneAfterBuild("done") });
    this.emitCard(cardId);
    await this.stopCardServers(cardId, "build");
    this.startReviewer(cardId);
  }

  // ---------- Check's reviewer ----------

  /**
   * A Check round: a new reviewer session reads the whole branch against main and the spec. Retry starts a new one
   * for the same round, since a review is a fresh read (docs/specs/2026-11-27-check-lane-reviewer.md, A round).
   */
  private startReviewer(cardId: string): void {
    if (this.standsDown(cardId)) return;
    const roleName = LANE_ROLE.check!;
    const card = this.requireCard(cardId);
    const round = (card.check?.round ?? 0) + 1;
    let role: Role;
    try {
      role = this.deps.role(roleName);
    } catch (error) {
      this.addError(cardId, "check", `Check couldn't start: ${sentence((error as Error).message)}`, ["retry"]);
      return;
    }
    const id = randomUUID();
    this.db.insertSession({ id, cardId, lane: "check", role: roleName, kind: role.kind, label: `round ${round}` });
    this.addNote(cardId, "check", `Round ${round}: the reviewer is reading the branch.`);
    this.startTurn(cardId, id, this.reviewerMessage(card, round), this.turnOptions(roleName));
  }

  private reviewerMessage(card: CardRow, round: number): string {
    const build = card.build;
    const parts = [
      `Check round ${round} for the card "${card.title}". Review the whole branch against main ` +
        `(\`git diff main...HEAD\`) and against the spec at ${card.specPath}, then end with your report.`,
      "",
      "The developer's report:",
      "",
      build?.summary || "(The developer left no report.)",
      "",
      "Its departures from the plan:",
      list((build?.departures ?? []).map((d) => `${d.step}: ${d.what} (${d.why})`)),
      "",
      "Spec issues already on the card. Don't report them again:",
      issueList(this.db.issuesFor(card.id).filter((i) => i.status !== "sent")),
      "",
      "Decisions made without the person. They aren't bugs unless they break something:",
      list(this.db.decisionsFor(card.id).map((d) => d.what)),
      ...this.askedInTryIt(card, "reviewer"),
      ...this.unkeptMockupNote(card).flatMap((line) => ["", line]),
    ];
    const lastBugs = card.check ? roundBugs(card.check) : [];
    if (card.check && lastBugs.length > 0) {
      parts.push(
        "",
        `Round ${card.check.round} found these bugs. Check that each one is fixed, along with the rest of the branch:`,
        bugList(lastBugs),
      );
    }
    // Small bugs that went to the developer with this trip (docs/changelog/2026-12-03-small-bugs-in-check.md).
    if (card.smallBugsSent.length > 0) {
      parts.push(
        "",
        "Check's last reviewer also noted these small bugs, and they went to the developer with this trip. Check that " +
          "each one is fixed; one that's still there is a small bug again:",
        bugList(card.smallBugsSent),
      );
    }
    // Code fixes from the spec keeper or your answers: verified like bugs, since nothing else re-raises one that
    // wasn't made (docs/specs/2026-11-28-spec-keeper.md, Back to the developer).
    const sent = this.db.issuesFor(card.id).filter((i) => i.status === "sent");
    if (sent.length > 0) {
      parts.push(
        "",
        "These spec issues were sent to the developer as code fixes. Check that each one is fixed; one that isn't is a bug:",
        keeperFixList(sent),
      );
    }
    return withRunning(card, parts).join("\n");
  }

  private onReviewerEnded(cardId: string, outcome: TurnOutcome, stopped: boolean): void {
    const fail = (message: string, actions: LaneErrorAction<"check">[]) => this.addError(cardId, "check", message, actions);
    if (stopped || (outcome.kind === "ok" && outcome.interrupted)) return fail("The reviewer was stopped.", ["retry"]);
    if (outcome.kind === "error") {
      // A hook that blocked the message blocks it again on Retry: the way out a missing report offers is offered too.
      const blocked = outcome.blockedByHook !== undefined;
      return fail(outcome.line ?? `The reviewer failed: ${outcome.message}`, blocked ? ["retry", "move-on"] : ["retry"]);
    }
    // A reviewer that can't review, or can't report, may do so every time: Move on keeps the card from being stuck.
    const report = parseCheckReport(outcome.report);
    if (!report) return fail("The reviewer didn't return a report.", ["retry", "move-on"]);
    if (report.status === "blocked") {
      return fail(`The reviewer couldn't review this: ${report.reason}`, ["retry", "move-on"]);
    }

    // The reviewer's part waits on the card for the tester's, and the whole round lands once that's in
    // (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, A round).
    const card = this.requireCard(cardId);
    const round = (card.check?.round ?? 0) + 1;
    this.db.updateCard(cardId, {
      checkRun: {
        round,
        reviewer: { summary: report.summary, bugs: report.bugs, smallBugs: report.smallBugs, issues: report.issues },
        bullets: null,
        url: null,
        seeded: false,
      },
    });
    const small = count(report.smallBugs.length, "small bug", "small bugs");
    this.addNote(cardId, "check", report.bugs.length
      ? `Round ${round}: the reviewer found ${count(report.bugs.length, "bug", "bugs")}${report.smallBugs.length ? ` and ${small}` : ""}.`
      : `Round ${round}: the reviewer found no bugs${report.smallBugs.length ? `, only ${small}` : ""}.`);
    this.emitCheck(cardId);
    void this.handOff(cardId, () => this.startTester(cardId));
  }

  /** The card's Check round, landed and under way, with its issues, to the page. */
  private emitCheck(cardId: string): void {
    const card = this.requireCard(cardId);
    this.deps.hub.emit({
      type: "check.updated", cardId, check: card.check, checkRun: card.checkRun, issues: this.db.issuesFor(cardId),
    });
  }

  // ---------- Check's tester (docs/specs/2026-12-02-tester-in-check-for-web-apps.md) ----------

  /** The image store: `images`, or one in the hive's data folder, made on first use. The image routes use it too. */
  get images(): ImageStore {
    if (this.deps.images) return this.deps.images;
    this.ownImages ??= new ImageStore({ db: this.db, dir: join(this.dataDir(), "images"), log: (m) => this.log(m) });
    return this.ownImages;
  }

  /**
   * Claims the images your words name for the card, before or inside the write of the words, so a refusal ("An image
   * in it is gone.") stores nothing (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, Storing).
   */
  private claimImages(cardId: string, ...texts: unknown[]): void {
    for (const text of texts) if (typeof text === "string") this.images.claim(text, { kind: "card", id: cardId });
  }

  /** The hive's data folder: `dataDir`, or a temporary one made on first use. */
  private dataDir(): string {
    if (this.deps.dataDir) return this.deps.dataDir;
    this.tempDataDir ??= mkdtempSync(join(tmpdir(), "hive-data-"));
    return this.tempDataDir;
  }

  /** Where a card's local data is set aside while the tester runs: `<data dir>/set-aside/<card>/`. */
  private setAsideFolder(cardId: string): string {
    return join(this.dataDir(), "set-aside", cardId);
  }

  /** The kept mockup's pages, relative to its folder; none for a mockup you didn't keep, or a Claude Design link. */
  private keptMockupPages(card: CardRow): string[] {
    if (!card.mockup?.kept) return [];
    return this.mockupFiles(card).filter((file) => /\.html?$/i.test(file));
  }

  /**
   * The tester's part of the round, once the reviewer's is in: its plan, then its run and session, or the round lands
   * without it. A setup that's still running is waited for, as Build waits; the setup's end starts the tester.
   */
  private async startTester(cardId: string): Promise<void> {
    if (this.standsDown(cardId)) return;
    const card = this.requireCard(cardId);
    const run = card.checkRun;
    if (card.lane !== "check" || !run?.reviewer || this.testerRuns.has(cardId)) return;
    if (card.setup?.status === "running") {
      this.testerWaitsForSetup.add(cardId);
      this.addNote(cardId, "check", "The tester waits for the worktree's setup to finish.");
      return;
    }
    this.testerWaitsForSetup.delete(cardId);
    const spec = card.specPath && card.worktreePath ? readSpec(card.worktreePath, card.specPath).text : null;
    const bullets = howToVerify(spec);
    const plan = testerPlan({ setup: card.setup, bullets, mockupPages: this.keptMockupPages(card) });
    if (plan.kind !== "run") {
      this.addNote(cardId, "check", plan.kind === "no-page" ? plan.reason
        : plan.kind === "setup-failed" ? `${plan.reason} The tester doesn't run, so every How-to-verify bullet is yours to try.`
        : `${plan.reason} The tester doesn't run.`);
      this.landRound(cardId, {
        outcome: plan.kind, reason: plan.reason, summary: "", mockup: null, app: [], shared: [], issues: [],
        bullets: plan.kind === "setup-failed" ? unverified(bullets, plan.reason) : [],
      });
      return;
    }
    // The start's one seed comes before the tester of the first round the reviewer passed, and before its set-aside, so
    // the put back keeps it (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md, When Check seeds). A
    // round with reviewer bugs goes back to Build anyway, so its tester runs unseeded; small bugs don't count. A card
    // that goes on to Ship, not Try it, gets no seed here: one that skips Try it, or that skipped it and Ship sent back
    // (a card tried this start has its seed). So no "Test data" session, and Back to Try it seeds it as a first visit
    // (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md).
    const skips = run.reviewer.bugs.length === 0 && !card.seed && this.pastCheckOf(card).toShip;
    if (skips) this.addNote(cardId, "check", "No test data before the tester: the card goes on to Ship, not Try it.");
    if (run.reviewer.bugs.length === 0 && !card.seed && !skips) {
      const project = this.db.getProject(card.projectId)!;
      const seeds = seederPlan({ setup: card.setup, projectName: project.name });
      if (seeds.kind === "run") {
        await this.startSeeder(cardId, "check", { again: false });
        return;
      }
      this.setSeed(cardId, {
        state: "none", lane: "check", reason: seeds.reason, summary: null, made: [], where: null, rules: [],
        startedAt: null, endedAt: new Date().toISOString(), changed: [],
      });
      if (seeds.note) this.addNote(cardId, "check", seeds.note);
    }
    let role: Role;
    try {
      role = this.deps.role(TESTER);
    } catch (error) {
      this.addError(cardId, "check", `The tester couldn't start: ${sentence((error as Error).message)}`, ["retry", "move-on"]);
      return;
    }
    this.db.updateCard(cardId, { checkRun: { ...run, bullets, url: plan.open.url } });
    this.emitCheck(cardId);
    const id = randomUUID();
    this.db.insertSession({ id, cardId, lane: "check", role: TESTER, kind: role.kind, label: `round ${run.round}` });
    await this.runTesterTurn(cardId, id, (failures) => this.testerMessage(cardId, failures), this.turnOptions(TESTER));
  }

  /**
   * A tester turn runs inside its run: the run begins first, unless the plan's limit holds, when the turn holds back
   * with no app running and begins its run once the limit lifts. `message` gets the processes that didn't come up.
   */
  private async runTesterTurn(
    cardId: string, sessionId: string, message: (failures: TesterRound["app"]) => string, options: TurnOptions,
  ): Promise<void> {
    if (!this.hold.standing()) {
      // Kept while it runs, so a Park waits for it before the worktree goes.
      const begin = this.beginTesterRun(cardId);
      this.testerBegins.set(cardId, begin);
      let begun: boolean;
      try {
        begun = await begin;
      } finally {
        if (this.testerBegins.get(cardId) === begin) this.testerBegins.delete(cardId);
      }
      if (!begun) {
        // The run ended before the turn: a wait it carried on from is over.
        if (!this.parking.has(cardId)) this.endWait(cardId);
        return;
      }
    }
    // A limit hit while the app came up: the turn holds back, so the run ends first.
    if (this.hold.standing()) await this.endTesterRun(cardId);
    if (this.gone(cardId)) return;
    try {
      this.startTurn(cardId, sessionId, message(this.appFailures.get(cardId) ?? []), options);
    } catch (error) {
      await this.endTesterRun(cardId);
      if (this.gone(cardId)) return;
      this.endWait(cardId);
      this.addError(cardId, "check", `The tester couldn't start: ${sentence((error as Error).message)}`, ["retry", "move-on"]);
    }
  }

  /** A new run for the card, before anything of it starts. */
  private newTesterRun(cardId: string): TesterRun {
    const run: TesterRun = { abort: new AbortController(), output: mkdtempSync(join(tmpdir(), "hive-tester-")), setAside: false };
    this.testerRuns.set(cardId, run);
    return run;
  }

  /**
   * The tester's run begins: the card's ports swept from inside its worktree, its local data set aside, then its app
   * started and waited for. True once the entry to open is up and the tester may run; false when the run ended
   * instead, with the round landed or a line written.
   */
  private async beginTesterRun(cardId: string): Promise<boolean> {
    if (this.standsDown(cardId)) return false;
    const card = this.requireCard(cardId);
    const run = this.testerRuns.get(cardId) ?? this.newTesterRun(cardId);
    const { signal } = run.abort;
    const worktree = card.worktreePath!;
    this.setState(cardId, "working");
    this.deps.hub.emit({ type: "turn.started", cardId });
    try {
      // A put back the restart started comes first, so nothing is set aside over half-restored data.
      await this.putBacks.get(cardId)?.catch(() => undefined);
      // The reviewer's leftovers, or a copy started by hand, can't pass for the app.
      if (card.port !== null) {
        await this.ports.stopListeners(cardPorts(card.port), worktree)
          .catch((error: unknown) => this.log(`Clearing the ports of card ${cardId} failed: ${String(error)}`));
      }
      stopIfAborted(signal);
      run.setAside = true;
      await setAside(worktree, this.setAsideFolder(cardId), signal);
      stopIfAborted(signal);
      const now = this.requireCard(cardId);
      const entries = appEntries(now);
      const open = openStart(now.setup?.start ?? []);
      const openEntry = open ? entries[now.setup!.start.indexOf(open)] : undefined;
      this.apps.start(cardId, entries, worktree, (kind) => this.appChanged(cardId, kind));
      this.addNote(cardId, "check",
        `The worktree's local data is set aside, and the app is starting on port ${openEntry?.port ?? now.port} for the tester.`);
      await untilAborted(this.apps.settled(cardId), signal);
      stopIfAborted(signal);

      const status = this.apps.status(cardId);
      const procOf = (entry: AppEntry) => status.find((p) => p.what === entry.what && p.port === entry.port);
      // Each process that didn't come up is a bug; a refused one is a setup problem, not a bug.
      const failed = entries.filter((e) => !e.refused && procOf(e)?.state !== "running").map((e) => ({
        what: e.what, reason: procOf(e)?.reason ?? "It didn't start.", output: procOf(e)?.output ?? [],
      }));
      if (!openEntry || openEntry.refused || procOf(openEntry)?.state !== "running") {
        const reason = openEntry?.refused
          ? `The app wasn't started: ${openEntry.what}: ${openEntry.refused}`
          : `The app didn't start: ${openEntry?.what ?? "the page"}: ${procOf(openEntry!)?.reason ?? "it didn't come up."}`;
        await this.endTesterRun(cardId);
        if (this.gone(cardId)) return false;
        this.addNote(cardId, "check", `${reason} The tester doesn't run, so every How-to-verify bullet is yours to try.`);
        this.landRound(cardId, {
          outcome: "app-failed", reason, summary: "", mockup: null, app: failed, shared: [], issues: [],
          bullets: unverified(now.checkRun?.bullets ?? [], reason),
        });
        return false;
      }
      this.appFailures.set(cardId, failed);
      const bullets = now.checkRun?.bullets?.length ?? 0;
      const pages = this.keptMockupPages(now).length;
      this.addNote(cardId, "check", [
        bullets ? `The tester is checking the spec's ${count(bullets, "How-to-verify bullet", "How-to-verify bullets")} in a browser` : "",
        pages ? `${bullets ? ", and" : "The tester is comparing"} the kept mockup's ${count(pages, "page", "pages")}` : "",
        ".",
      ].join(""));
      return true;
    } catch (error) {
      const stopped = signal.aborted;
      await this.endTesterRun(cardId);
      if (this.gone(cardId)) return false;
      if (stopped) this.onTesterEnded(cardId, { kind: "ok", interrupted: true }, true);
      else {
        this.addError(cardId, "check", `The tester couldn't start: ${sentence((error as Error).message)}`, ["retry", "move-on"]);
      }
      return false;
    }
  }

  /**
   * The tester's run ends: the app is stopped and forgotten, the ports swept again, and the local data put back. A
   * put back that fails leaves its copy and a note, and the round still lands. A card being deleted drops the copy.
   */
  private async endTesterRun(cardId: string, finished = false): Promise<void> {
    const run = this.testerRuns.get(cardId);
    if (!run) return;
    run.abort.abort();
    try {
      await this.apps.clear(cardId).catch((error: unknown) => this.log(`Stopping the app of card ${cardId} failed: ${String(error)}`));
      const card = this.db.getCard(cardId);
      if (!card || this.deleting.has(cardId) || !card.worktreePath) {
        rmSync(this.setAsideFolder(cardId), { recursive: true, force: true });
        return;
      }
      if (card.port !== null) {
        await this.ports.stopListeners(cardPorts(card.port), card.worktreePath)
          .catch((error: unknown) => this.log(`Clearing the ports of card ${cardId} failed: ${String(error)}`));
      }
      if (!run.setAside) return;
      const folder = this.setAsideFolder(cardId);
      const back = putBack(card.worktreePath, folder);
      this.putBacks.set(cardId, back);
      try {
        await back;
        this.addNote(cardId, card.lane,
          `${finished ? "The tester is done. " : ""}The app is stopped, and the worktree's local data is back as the build left it.`);
      } catch (error) {
        this.addNote(cardId, card.lane,
          `Putting the local data back failed: ${sentence((error as Error).message)} The copy is kept at ${folder}.`);
      } finally {
        if (this.putBacks.get(cardId) === back) this.putBacks.delete(cardId);
      }
    } finally {
      rmSync(run.output, { recursive: true, force: true });
      if (this.testerRuns.get(cardId) === run) this.testerRuns.delete(cardId);
    }
  }

  /** What the tester is told: the round, the numbered bullets, the app, the kept mockup, what's shared, the issues. */
  private testerMessage(cardId: string, failures: TesterRound["app"]): string {
    const card = this.requireCard(cardId);
    const run = card.checkRun!;
    const bullets = run.bullets ?? [];
    const entries = appEntries(card);
    const open = openStart(card.setup?.start ?? []);
    const openIndex = open ? card.setup!.start.indexOf(open) : -1;
    const pages = this.keptMockupPages(card);
    const hive = this.deps.hiveUrl ?? "http://localhost:4317";
    const shared = card.setup?.shared ?? [];
    const onCard = this.db.issuesFor(cardId).filter((i) => i.status !== "sent").map((i) => `${i.where}: ${i.problem}`);
    const reviewers = (run.reviewer?.issues ?? []).map((i) => `${i.where}: ${i.problem}`);
    const link = (page: string) => `${hive}/api/cards/${card.id}/mockup/${page.split("/").map(encodeURIComponent).join("/")}`;
    return [
      `Check round ${run.round} for the card "${card.title}". The reviewer has read the branch. Check the spec's ` +
        `How-to-verify bullets in your browser on the card's app${pages.length ? ", compare the kept mockup's pages with it," : ""} ` +
        `and end with your report. The spec is at ${card.specPath}.`,
      "",
      ...(bullets.length
        ? [
            "The How-to-verify bullets, numbered as the hive read them from the spec. Report on each by its number:",
            "",
            ...bullets.map((b, i) => `${i + 1}. ${b.split("\n").join("\n   ")}`),
          ]
        : ["The spec has no How-to-verify bullets: compare the kept mockup, and report no bullets."]),
      "",
      "The app: the hive started it from the setup's commands, on the card's ports, and stops it when your turn ends. " +
        "Don't start, stop or restart it.",
      ...entries.map((e, i) =>
        `- ${e.what}${e.url ? `: ${e.url}` : e.port !== null ? `, on port ${e.port}` : ""}` +
          `${i === openIndex ? " (the one to open)" : ""}${e.refused ? ` (not started: ${e.refused})` : ""}`),
      ...(failures.length
        ? [
            "",
            "These processes didn't come up. Each is already a bug for the developer: check what you can without them.",
            ...failures.map((f) => `- ${f.what}: ${f.reason}`),
          ]
        : []),
      ...testDataBlock(card.seed, !!run.seeded),
      "",
      ...(pages.length
        ? [
            "The kept mockup's pages, on the hive's mockup route. Open each in your browser and compare it with the app. " +
              "Where the spec's words differ from the mockup, the words win. Each difference is a spec issue, never a fail.",
            ...pages.map((page) => `- ${link(page)}`),
          ]
        : ["There's no kept mockup to compare, so leave `mockup` empty."]),
      ...(shared.length
        ? [
            "",
            "Shared with the person's checkout, as the setup reports it. Undo what you create there where you can, and " +
              "list every change you made there in `shared`, with whether you undid it:",
            list(shared),
          ]
        : []),
      "",
      "Spec issues already on the card, the reviewer's of this round included. Don't report them again:",
      list([...onCard, ...reviewers]),
      ...this.askedInTryIt(card, "reviewer"),
    ].join("\n");
  }

  private onTesterEnded(cardId: string, outcome: TurnOutcome, stopped: boolean): void {
    const fail = (message: string, actions: LaneErrorAction<"check">[]) => this.addError(cardId, "check", message, actions);
    if (stopped || (outcome.kind === "ok" && outcome.interrupted)) return fail("The tester was stopped.", ["retry"]);
    if (outcome.kind === "error") {
      // A hook that blocked the message blocks it again on Retry: the way out a missing report offers is offered too.
      const blocked = outcome.blockedByHook !== undefined;
      return fail(outcome.line ?? `The tester failed: ${outcome.message}`, blocked ? ["retry", "move-on"] : ["retry"]);
    }
    // A tester that can't check, or can't report, may do so every time: Move on lands the round as it stands.
    const report = parseTesterReport(outcome.report);
    if (!report) return fail("The tester didn't return a report.", ["retry", "move-on"]);
    if (report.status === "blocked") return fail(`The tester couldn't check the bullets: ${report.reason}`, ["retry", "move-on"]);
    const run = this.requireCard(cardId).checkRun;
    this.landRound(cardId, {
      outcome: "checked", reason: "", summary: report.summary, bullets: joinBullets(run?.bullets ?? [], report.bullets),
      mockup: report.mockup.trim() || null, app: this.appFailures.get(cardId) ?? [], shared: report.shared,
      issues: report.issues,
    });
  }

  /**
   * The round lands in one transaction, as the reviewer's alone did: both roles' issues with `foundIn: "check"`,
   * `Card.check` with the tester's part and its own issues, the `check` event with the reviewer's issues as its own,
   * `checkRun` cleared, and the move from every bug of the round (`roundBugs`). With `move: false` (Move on past a tester
   * that didn't finish) the round is only stored.
   */
  private landRound(cardId: string, tester: TesterRound, { move = true } = {}): void {
    this.appFailures.delete(cardId);
    this.testerWaitsForSetup.delete(cardId);
    this.testerStopWaits.delete(cardId);
    const card = this.requireCard(cardId);
    const run = card.checkRun;
    if (!run?.reviewer) {
      this.log(`Card ${cardId} has no Check round under way to land.`);
      return;
    }
    const check: CheckRound = {
      round: run.round, summary: run.reviewer.summary, bugs: run.reviewer.bugs, smallBugs: run.reviewer.smallBugs, tester,
    };
    const reviewerIssues = run.reviewer.issues;
    const reported = [...reviewerIssues, ...tester.issues];
    const bugs = roundBugs(check);
    const found = `${count(bugs.length, "bug", "bugs")}${fromTesterWords(bugs.length - check.bugs.length, bugs.length)}`;
    const passed = testerPassedWords(tester);
    const before = this.db.issuesFor(cardId);
    // This round's issues are open too: they're stored with the round below.
    const openIssues = before.filter((i) => i.status === "open").length + reported.length;
    const past = this.pastCheckOf(card);
    const to = move ? laneAfterCheck("done", bugs.length, check.round, past.toShip, openIssues) : "check";
    const bySkip = to === "ship" && !card.shipAfterCheck;
    const fail = (message: string, actions: LaneErrorAction<"check">[]) => this.addError(cardId, "check", message, actions);
    const developer = this.db.getSessionFor(cardId, "build", LANE_ROLE.build!);
    let judge: SpecIssue[] = [];
    // The round and the move land together, so a restart can't fall between them. Going back to Build clears the
    // build report and the developer's last message, as every entry to Build does, so a restart before the developer
    // starts offers "Build hasn't started yet" and its Retry starts it with these bugs.
    this.db.transaction(() => {
      for (const issue of reported) this.db.addIssue(cardId, { foundIn: "check", ...issue });
      // The reviewer's issues are the round's own; the tester's ride in its part, so the page can tell them apart.
      this.db.addEvent(cardId, "check", { ...check, issues: reviewerIssues }, randomUUID());
      if (!move) {
        this.db.updateCard(cardId, { check, checkRun: null });
      } else if (bugs.length === 0) {
        // A passing round verifies every code fix it was asked to check.
        const issues = this.db.issuesFor(cardId);
        this.db.setIssueStatus(issues.filter((i) => i.status === "sent").map((i) => i.id), "fixed");
        // Open spec issues are judged before the card moves on, while it stays in Check
        // (docs/specs/2026-11-28-spec-keeper.md, The batch).
        if (to === "check") {
          judge = issues.filter((i) => i.status === "open");
          this.addNote(cardId, "check", `Round ${check.round}: no bugs.${passed}`);
          this.db.updateCard(cardId, { check, checkRun: null });
        } else {
          this.addNote(cardId, "check", `Round ${check.round}: no bugs.${passed}${to === "ship" ? shipEnding(bySkip) : ""}`);
          // Reaching Try it ends an open amendment's trip (docs/specs/2026-11-28-try-it-send-back.md).
          this.db.updateCard(cardId, {
            check, checkRun: null, lane: to, shipAfterCheck: false,
            ...(to === "tryit" ? { amendment: null } : this.shipEntry(card, past.skipped, null)),
          });
        }
      } else if (to === "build") {
        this.addNote(cardId, "check", `Round ${check.round} found ${found}. Back to the developer.`);
        this.db.updateCard(cardId, { check, checkRun: null, lane: to, build: null });
        if (developer) this.db.updateSession(developer.id, { lastMessage: null });
      } else {
        this.db.updateCard(cardId, { check, checkRun: null });
        fail(`Round ${check.round} still found ${found}, and Check runs only ${CHECK_ROUNDS} rounds without you. Back ` +
          `to Build gives the developer one more round; Move on takes the card to ${movesOnTo(past)} as built.`,
        ["back-to-build", "move-on"]);
      }
    });
    // A round that stops the card leaves it in Check, so the page wouldn't refetch the round or its issues.
    this.emitCheck(cardId);
    this.emitCard(cardId);
    if (!move) return;
    if (judge.length > 0) return this.startKeeper(cardId, "batch", judge);
    if (bySkip) this.shipSkipNotes(cardId);
    if (to === "ship") void this.stopCardServers(cardId, "check");
    if (to === "tryit") {
      this.laneNotes(cardId, "tryit");
      void this.openTryIt(cardId, () => this.stopCardServers(cardId, "check"))
        .catch((error: unknown) => this.log(`Opening Try it for card ${cardId} failed: ${String(error)}`));
    }
    if (to === "build") {
      void this.startDeveloper(cardId)
        .catch((error: unknown) => this.log(`Starting the developer of card ${cardId} failed: ${String(error)}`));
    }
  }

  /**
   * Entering Try it from Check, or Ship by the skip (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md),
   * in that lane's words: the small bugs Check left as they are, then, from a round the tester ran in, how many bullets
   * it passed, and how many are yours to try, or weren't tried.
   */
  private laneNotes(cardId: string, lane: "tryit" | "ship"): void {
    const check = this.db.getCard(cardId)?.check;
    const small = check?.smallBugs.length ?? 0;
    if (small > 0) {
      // docs/changelog/2026-12-03-small-bugs-in-check.md
      this.addNote(cardId, lane,
        `Check left ${count(small, "small bug", "small bugs")} as ${small === 1 ? "it is" : "they are"}: ` +
          `${small === 1 ? "it's" : "they're"} listed under Check. ` +
          (lane === "tryit" ? "Send back can ask for any of them." : "Back to Try it, then Send back, can ask for any of them."));
    }
    const tester = check?.tester;
    if (!tester || tester.bullets.length === 0) return;
    const total = tester.bullets.length;
    const passed = tester.bullets.filter((b) => b.result === "pass").length;
    const yours = total - passed;
    const bullets = count(total, "How-to-verify bullet", "How-to-verify bullets");
    if (lane === "ship") {
      this.addNote(cardId, lane, passed === 0
        ? `The tester passed none of the ${bullets}, so ${total === 1 ? "it wasn't" : `all ${total} weren't`} tried: ` +
          `Ship lists ${total === 1 ? "it" : "them"}.`
        : yours === 0
          ? `The tester passed all ${bullets}. Ship lists them.`
          : `The tester passed ${passed} of the ${total} How-to-verify bullets. ${yours} ` +
            `${yours === 1 ? "wasn't" : "weren't"} tried: Ship lists ${yours === 1 ? "it" : "them"}.`);
      return;
    }
    this.addNote(cardId, lane, passed === 0
      ? `The tester passed none of the ${bullets}, so ` +
        `${total === 1 ? "it's" : `all ${total} are`} yours to try. The test guide says why.`
      : yours === 0
        ? `The tester passed all ${bullets}. The test guide lists them.`
        : `The tester passed ${passed} of the ${total} How-to-verify bullets. ${yours} ${yours === 1 ? "is" : "are"} ` +
          "yours to try, in the test guide.");
  }

  /**
   * Where the card goes past Check, from the spec on disk and the card's lane visits
   * (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md, Where Check sends the card): `pastCheck` with
   * the spec's Nothing to try reason, and whether the card has entered Try it since its last start. A missing worktree,
   * spec or file reads as no line.
   */
  private pastCheckOf(card: CardRow): { toShip: boolean; skipped: string | null } {
    const spec = card.worktreePath && card.specPath ? readSpec(card.worktreePath, card.specPath).text : null;
    const since = card.parkedAt;
    const triedThisStart = this.db.visitsFor(card.id).some((v) => v.lane === "tryit" && (!since || v.enteredAt > since));
    return pastCheck({ shipAfterCheck: card.shipAfterCheck, nothingToTry: nothingToTry(spec), triedThisStart });
  }

  /**
   * What entering Ship from Check writes besides the lane: the skip's reason and the Check line Move on was pressed on.
   * A card Ship sent back keeps its earlier reason when the spec no longer gives one, so a card never in Try it always
   * shows the skip; one that never skipped writes nothing.
   */
  private shipEntry(card: CardRow, skipped: string | null, movedOn: string | null): Partial<CardRow> {
    const reason = skipped ?? (card.shipAfterCheck ? card.skippedTryIt?.reason ?? null : null);
    return reason === null ? {} : { skippedTryIt: { reason, movedOn } };
  }

  /**
   * Ship's chat as the card enters it by the skip: why Try it is skipped, and that Check didn't pass for a moved-on
   * card, then the small bugs and the tester's count in Ship's words. A card Ship sent back gets none of these.
   */
  private shipSkipNotes(cardId: string): void {
    const skipped = this.db.getCard(cardId)?.skippedTryIt;
    if (!skipped) return;
    const didnt = skipped.movedOn === null ? "" : `Check didn't pass: you moved the card on past “${skipped.movedOn}”. `;
    this.addNote(cardId, "ship",
      `Try it is skipped: ${sentence(skipped.reason)} ${didnt}Land on main when you're ready, or press Back to Try it ` +
        "to try it after all.");
    this.laneNotes(cardId, "ship");
  }

  /**
   * The card enters Ship from Check by the skip, with no Try it: Move on's direct move. `also` lands with the lane
   * change, and the ports are swept as Check → Ship does.
   */
  private async enterShipBySkip(cardId: string, reason: string, movedOn: string | null, also: Partial<CardRow> = {}): Promise<void> {
    this.db.updateCard(cardId, { lane: "ship", shipAfterCheck: false, skippedTryIt: { reason, movedOn }, ...also });
    this.emitCard(cardId);
    this.shipSkipNotes(cardId);
    await this.stopCardServers(cardId, "check");
  }

  // ---------- the spec keeper (docs/specs/2026-11-28-spec-keeper.md) ----------

  /**
   * A keeper turn's options: the spec writer's, plus the report its kind ends with: the keeper's on a turn that judges,
   * the feedback reader's on a Send back pick, none on an `answers` turn.
   */
  private keeperOptions(judging: KeeperJudging): TurnOptions {
    // Each rides with its own role file's effort; an `answers` turn is the spec keeper's.
    const rider = judging.kind === "send-back" ? FEEDBACK_READER : SPEC_KEEPER;
    const options = { ...this.turnOptions(LANE_ROLE.spec!), ...this.effortOf(rider) };
    if (judging.kind === "answers") return options;
    return { ...options, outputFormat: ROLE_TURNS[rider]!.report };
  }

  /**
   * A keeper turn that judges: the batch once Check passes, the batch as built after Move on, or a blocked build's
   * reason. It's a turn in the spec writer's session, with the keeper's instructions at the top of its message, since
   * the session keeps the system prompt of its first turn. `Card.judging` stays set until it succeeds.
   */
  private startKeeper(cardId: string, kind: "batch" | "as-built" | "blocking", issues: SpecIssue[]): void {
    if (this.gone(cardId)) return;
    const card = this.requireCard(cardId);
    const judging: KeeperJudging = { kind, issueIds: issues.map((i) => i.id) };
    this.db.updateCard(cardId, { judging });
    const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!);
    let built = false;
    try {
      if (!writer) throw new Error("This card has no spec writer to judge its issues.");
      const message = this.keeperMessage(card, kind, issues);
      built = true;
      this.addNote(cardId, card.lane,
        `The spec keeper is judging ${count(issues.length, "spec issue", "spec issues")}${kind === "as-built" ? " as built" : ""}.`);
      this.startTurn(cardId, writer.id, message, this.keeperOptions(judging));
    } catch (error) {
      // A message that was never built leaves no last message, so Retry builds it again instead of re-sending the
      // writer's earlier one.
      if (writer) this.db.updateSession(writer.id, { turnRunning: false, ...(built ? {} : { lastMessage: null }) });
      this.setState(cardId, "needs-you");
      this.keeperFailed(cardId, `The spec keeper couldn't start: ${sentence((error as Error).message)}`);
    }
  }

  private keeperMessage(card: CardRow, kind: "batch" | "as-built" | "blocking", issues: SpecIssue[]): string {
    const role = this.deps.role(SPEC_KEEPER); // a broken role file fails here, before the turn
    const ids = new Set(issues.map((i) => i.id));
    const earlier = this.db.issuesFor(card.id).filter((i) => i.judgment && !ids.has(i.id));
    const describe = (i: SpecIssue) =>
      [`- id ${i.id}, found in ${i.foundIn}`, `  Section: ${i.where}`, `  Problem: ${i.problem}`, `  Built: ${i.guess}`]
        .join("\n");
    return [
      role.instructions,
      "",
      ...this.riderLines(card.projectId, SPEC_KEEPER),
      kind === "blocking"
        ? "The developer is blocked and has stopped. Judge the problem it reported:"
        : kind === "as-built"
          ? `The person moved the card on to ${movesOnTo(this.pastCheckOf(card))} as built. Judge these spec issues:`
          : "Check passed. Judge these spec issues:",
      "",
      issues.map(describe).join("\n"),
      "",
      "Issues judged earlier on this card, for marking a repeat:",
      earlier.length
        ? earlier.map((i) => `- id ${i.id}: ${i.where}: ${i.problem} (you judged it ${i.judgment!.verdict})`).join("\n")
        : "- (none)",
      "",
      // The card's base is a fetched origin/main when there's a remote, so a stale local main would show changes that
      // aren't the card's (docs/specs/2026-11-28-spec-keeper.md, The batch: `git diff <base>...HEAD`).
      `The spec is ${card.specPath}. Read the branch against the base it was built on, in your working folder: ` +
        "`git diff origin/main...HEAD` if the repo has an origin remote, otherwise `git diff main...HEAD`.",
      `Today is ${(this.deps.today ?? localDate)()}, for the Amendments lines.`,
      ...(kind === "blocking" ? [] : this.askedInTryIt(card, "keeper")),
      "",
      // The keeper phrases the two choices for the buttons the person will see on this turn's question
      // (docs/specs/2026-11-29-readable-spec-keeper-questions.md, The keeper's report).
      "Write `plain` for every judgment, for the person. If it comes to them, their choices are " +
        (kind === "blocking"
          ? "\"Change the spec\" (`specChanges`) and \"Keep the spec\" (`codeChanges`)."
          : "\"Keep it as built\" (`specChanges`) and \"Change the code\" (`codeChanges`)."),
      "",
      "End with your report: one judgment for each issue above, by its id.",
    ].join("\n");
  }

  /**
   * What you asked for in Try it, for Check's reviewer and the keeper, so a change you asked for isn't undone as a
   * mismatch: every piece of feedback on the card, oldest first, and the amendment under way
   * (docs/specs/2026-11-28-try-it-send-back.md, What the reviewer and the keeper are told).
   */
  /** The card an idea waited for, while it still exists, for the product owner's first message; undefined otherwise. */
  private earlierCard(card: CardRow): EarlierCard | undefined {
    const named = card.waitsFor ? this.db.getCard(card.waitsFor) : undefined;
    if (!named) return undefined;
    const feedback = this.db.eventsOf(named.id, ["feedback"]).map((r) => String(r.data.text ?? "")).filter(Boolean);
    return { title: named.title, specPath: named.specPath, feedback };
  }

  private askedInTryIt(card: CardRow, who: "reviewer" | "keeper"): string[] {
    const asked = this.db.eventsOf(card.id, ["feedback"]).map((r) => String(r.data.text ?? "")).filter(Boolean);
    if (asked.length === 0) return [];
    const amendment = this.openAmendment(card);
    return [
      "",
      who === "reviewer"
        ? "What the person asked for in Try it, oldest first; later words win over earlier ones. A difference from the " +
          "spec that they asked for is still a spec issue, so the spec catches up: say in it that they asked for it."
        : "What the person asked for in Try it, oldest first; later words win over earlier ones. It stands where the " +
          "spec doesn't already settle the point: an issue that is one of these is `spec-wrong` and `minor`. Where an " +
          "amendment or a later answer settled a point differently, the spec wins.",
      list(asked),
      ...(amendment ? [`This round carries Amendment ${amendment.n}: ${sentence(amendment.summary ?? amendment.words)}`] : []),
    ];
  }

  /** The end of a keeper turn, whichever kind it was. */
  private async onKeeperEnded(cardId: string, outcome: TurnOutcome, stopped: boolean): Promise<void> {
    const judging = this.requireCard(cardId).judging!;
    if (stopped || (outcome.kind === "ok" && outcome.interrupted)) return this.keeperFailed(cardId, "The spec keeper was stopped.");
    if (outcome.kind === "error") return this.keeperFailed(cardId, outcome.line ?? `The spec keeper failed: ${outcome.message}`);
    if (judging.kind === "answers") return this.onAnswersEnded(cardId, judging);
    if (judging.kind === "send-back") return this.onSendBackEnded(cardId, outcome.report);
    const report = parseKeeperReport(outcome.report, judging.issueIds);
    if (!report) return this.keeperFailed(cardId, "The spec keeper didn't judge every issue.");
    if (report.status === "blocked") return this.keeperFailed(cardId, `The spec keeper couldn't judge: ${report.reason}`);
    await this.commitSpecChange(cardId);
    if (this.gone(cardId)) return;
    if (judging.kind === "blocking") return this.afterBlockingJudged(cardId, report.judgments[0]!);
    await this.afterBatchJudged(cardId, judging.kind, report.judgments);
  }

  /**
   * A keeper turn that failed: Retry sends the same message again, since `Card.judging` stays set. In Check, Move on
   * takes the card on past it, its issues not judged; in Build, Back to Spec stays the way out of a blocked build.
   */
  private keeperFailed(cardId: string, message: string): void {
    const card = this.requireCard(cardId);
    const lane = card.lane;
    // A failed Send back pick offers both lanes for your words (docs/specs/2026-11-28-try-it-send-back.md).
    // Your answers in Check go nowhere until the spec has them, so a failed answers turn there offers only Retry
    // (docs/specs/2026-11-28-keeper-questions-in-check.md).
    const answers = card.judging?.kind === "answers";
    const actions: ErrorAction[] = lane === "check" ? (answers ? ["retry"] : ["retry", "move-on"])
      : lane === "build" ? ["retry", "back-to-spec"]
      : card.judging?.kind === "send-back" ? ["retry", "back-to-build", "back-to-spec"] : ["retry"];
    this.addError(cardId, lane, message, actions);
  }

  /**
   * The keeper's change to the spec, committed alone. git refuses a one-file commit during a merge, so a change made
   * while a blocked build's merge is unfinished goes in with the merge commit or the next checkpoint.
   */
  private async commitSpecChange(cardId: string): Promise<void> {
    const card = this.requireCard(cardId);
    if (!card.worktreePath || !card.specPath) return;
    try {
      if (await this.deps.git.mergeInProgress(card.worktreePath)) return;
      await this.deps.git.commitFile(card.worktreePath, card.specPath, `Spec keeper: ${card.title}`);
    } catch (error) {
      this.addNote(cardId, card.lane,
        `The spec keeper's change to the spec couldn't be committed: ${sentence((error as Error).message)} It goes in with the next checkpoint.`);
    }
  }

  /** A judged batch: store each judgment with what it leads to, then move the card as plain code decides. */
  private async afterBatchJudged(
    cardId: string, kind: "batch" | "as-built", judgments: ({ issueId: string } & IssueJudgment)[],
  ): Promise<void> {
    const card = this.requireCard(cardId);
    const fates = new Map(judgments.map((j) => [j.issueId, fateOf(j, kind, card.keeperRounds)] as const));
    const all = [...fates.values()];
    const severe = all.includes("severe");
    const past = this.pastCheckOf(card);
    const to = laneAfterJudging(all, past.toShip);
    const bySkip = to === "ship" && !card.shipAfterCheck;
    // A batch stopped on a severe issue acts on nothing else yet: Move on asks the rest, Back to Spec settles them. A
    // batch that asks you holds its code fixes back as judged until your answers, which send them on with yours.
    const statusOf = (fate: IssueFate): IssueStatus =>
      fate === "fix" ? (severe || to === "ask" ? "judged" : "sent") : fate === "waits" ? (severe ? "judged" : "waiting") : fate;
    const fixIds = judgments.filter((j) => fates.get(j.issueId) === "fix").map((j) => j.issueId);
    const developer = this.db.getSessionFor(cardId, "build", LANE_ROLE.build!);
    const tally = (fate: IssueFate) => all.filter((f) => f === fate).length;
    this.db.transaction(() => {
      for (const { issueId, ...judgment } of judgments) {
        const flips = judgment.repeats ? this.db.flipsOf(judgment.repeats) + 1 : 0;
        this.db.judgeIssue(issueId, judgment, statusOf(fates.get(issueId)!), flips);
      }
      this.db.addEvent(cardId, "judged", { kind, judgments }, randomUUID());
      this.db.updateCard(cardId, { judging: null });
      const parts = [
        tally("spec-fixed") && `${count(tally("spec-fixed"), "spec fix", "spec fixes")}`,
        tally("fix") && `${count(tally("fix"), "code fix", "code fixes")}`,
        tally("waits") && `${tally("waits")} for you`,
        tally("no-change") && `${tally("no-change")} with no change`,
      ].filter(Boolean);
      if (to === "ask") {
        // Where the card goes after your answers, said before you give them (After your answers).
        const fixCount = tally("fix");
        const then = fixCount > 0
          ? `goes to Build with the spec keeper's ${count(fixCount, "code fix", "code fixes")}`
          : "goes back to Build if you ask for a code change, otherwise " +
            (card.shipAfterCheck ? "back to Ship" : `on to ${movesOnTo(past)}`);
        this.addNote(cardId, "check",
          `The spec keeper judged the issues: ${parts.join(", ")}. The card waits here for your answer, then ${then}.`);
      } else if (!severe) {
        this.addNote(cardId, "check", `The spec keeper judged the issues: ${parts.join(", ")}.${bySkip ? shipEnding(true) : ""}`);
      }
      if (to === "build") {
        this.addNote(cardId, "check", "The code fixes go to the developer, and Check starts again at round 1.");
        this.db.updateCard(cardId, {
          lane: "build", build: null, check: null, keeperRounds: card.keeperRounds + 1,
          keeperFixes: { from: "check", ids: fixIds },
        });
        if (developer) this.db.updateSession(developer.id, { lastMessage: null });
      } else if (to === "check") {
        const issue = judgments.find((j) => j.level === "severe")!;
        const where = this.db.issuesFor(cardId).find((i) => i.id === issue.issueId)?.where ?? "";
        this.addError(cardId, "check",
          `The spec keeper found a severe issue in ${where}: ${sentence(issue.reason)}` +
            (issue.recommendation ? ` It recommends: ${sentence(issue.recommendation)}` : "") +
            " Back to Spec revises the spec with the spec writer; Move on takes the card on as built, and the issues " +
            "are put to you here first.",
          ["back-to-spec", "move-on"]);
      } else if (to === "ship") {
        if (!bySkip) this.addNote(cardId, "check", "Back to Ship.");
        this.db.updateCard(cardId, { lane: "ship", shipAfterCheck: false, ...this.shipEntry(card, past.skipped, card.movedOn) });
      }
    });
    this.emitIssues(cardId);
    this.emitCard(cardId);
    if (to === "build") {
      void this.startDeveloper(cardId)
        .catch((error: unknown) => this.log(`Starting the developer of card ${cardId} failed: ${String(error)}`));
    } else if (to === "ask") {
      this.askWaitingIssues(cardId);
    } else if (to === "tryit") {
      await this.moveToTryIt(cardId, "check");
    } else if (to === "ship") {
      if (bySkip) this.shipSkipNotes(cardId);
      await this.stopCardServers(cardId, "check");
    }
  }

  /** The keeper judged a blocked build's reason: plain code decides what follows (A blocked build). */
  private afterBlockingJudged(cardId: string, judgment: { issueId: string } & IssueJudgment): void {
    const card = this.requireCard(cardId);
    const { issueId, ...j } = judgment;
    const next = afterBlocking(j);
    const status: IssueStatus = next === "stop" ? "severe" : next === "fall-back" ? "no-change" : next === "ask"
      ? "waiting" : next === "spec-fixed" ? "spec-fixed" : "sent";
    this.db.transaction(() => {
      this.db.judgeIssue(issueId, j, status, j.repeats ? this.db.flipsOf(j.repeats) + 1 : 0);
      this.db.addEvent(cardId, "judged", { kind: "blocking", judgments: [judgment] }, randomUUID());
      this.db.updateCard(cardId, { judging: null });
    });
    this.emitIssues(cardId);
    const issue = this.db.issuesFor(cardId).find((i) => i.id === issueId)!;
    switch (next) {
      case "stop":
        this.addError(cardId, "build",
          `The spec keeper found the block severe: ${sentence(j.reason)}` +
            (j.recommendation ? ` It recommends: ${sentence(j.recommendation)}` : ""),
          ["back-to-spec"]);
        return;
      case "fall-back":
        this.addError(cardId, "build",
          `The developer couldn't build this: ${sentence(issue.problem)} The spec keeper: ${sentence(j.reason)}`,
          ["retry", "back-to-spec"]);
        return;
      case "ask":
        this.askBlocking(cardId, issue);
        return;
      case "spec-fixed":
        this.resumeDeveloper(cardId,
          `The spec keeper changed the spec: ${sentence(j.reason)} Read ${card.specPath} again where it changed, then ` +
            "carry on and end with your report.");
        return;
      case "carry-on":
        this.resumeDeveloper(cardId, `The spec stands: ${sentence(j.reason)} Carry on, then end with your report.`);
    }
  }

  /** The same developer carries on after the keeper settled what blocked it. */
  private resumeDeveloper(cardId: string, message: string): void {
    const developer = this.db.getSessionFor(cardId, "build", LANE_ROLE.build!);
    try {
      if (!developer) throw new Error("This card has no developer to carry on.");
      this.startTurn(cardId, developer.id, message, this.turnOptions(LANE_ROLE.build!));
    } catch (error) {
      if (developer) this.db.updateSession(developer.id, { turnRunning: false });
      this.setState(cardId, "needs-you");
      this.addError(cardId, "build", `The developer couldn't carry on: ${sentence((error as Error).message)}`,
        ["retry", "back-to-spec"]);
    }
  }

  /**
   * One question about an issue the keeper puts to you; its choice is the first option. With the keeper's plain words
   * the question is the headline and each option says what it means for this issue, and the page gets the issue
   * itself to lay out (docs/specs/2026-11-29-readable-spec-keeper-questions.md, The question item). Without them it's
   * built as before plain words, with no `explained` entry.
   */
  private keeperQuestion(
    issue: SpecIssue, n: number, onBlockedBuild: boolean, issues: SpecIssue[],
  ): { question: Question; explained: ExplainedIssue | null } {
    const j = issue.judgment!;
    const plain = j.plain;
    const recommended = "The spec keeper recommends this.";
    const [spec, code] = onBlockedBuild
      ? [{ label: CHANGE_THE_SPEC, description: "The spec keeper changes the spec, and the developer carries on." },
        { label: KEEP_THE_SPEC, description: "The developer carries on with the spec as it is." }]
      : [{ label: KEEP_AS_BUILT, description: "The spec changes to describe what was built." },
        { label: CHANGE_THE_CODE, description: "The developer changes the code to match the spec, and Check runs again." }];
    const specFirst = j.verdict !== "code-wrong";
    if (!plain) {
      const options = (specFirst ? [spec, code] : [code, spec])
        .map((o, i) => (i === 0 ? { ...o, description: `${recommended} ${o.description}` } : o));
      return {
        question: {
          question: `${n + 1}. ${issue.where}: ${sentence(issue.problem)} ${sentence(j.recommendation || j.reason)}` +
            (j.repeats ? " It came back after it was settled once." : ""),
          header: "Spec issue",
          options,
          multiSelect: false,
        },
        explained: null,
      };
    }
    const specSide = { label: spec.label, description: plain.specChanges };
    const codeSide = { label: code.label, description: plain.codeChanges };
    const options = specFirst ? [specSide, codeSide] : [codeSide, specSide];
    const earlier = j.repeats ? issues.find((i) => i.id === j.repeats) : undefined;
    const repeatOf = !j.repeats ? null : earlier?.judgment?.plain?.headline ?? earlier?.where ?? null;
    return {
      question: { question: `${n + 1}. ${plain.headline}`, header: "Spec issue", options, multiSelect: false },
      explained: { issue, recommended: options[0]!.label, repeatOf },
    };
  }

  /**
   * Every issue waiting for you is asked in one question, while the card stays in Check
   * (docs/specs/2026-11-28-keeper-questions-in-check.md, Asking in Check).
   */
  private askWaitingIssues(cardId: string): void {
    if (this.db.openPendingFor(cardId)) return;
    const waiting = this.db.issuesFor(cardId).filter((i) => i.status === "waiting" && i.judgment);
    if (waiting.length === 0) return;
    this.raiseKeeperQuestion(cardId, waiting, false);
  }

  /** A blocked build's issue that needs you is asked at once, on the card in Build. */
  private askBlocking(cardId: string, issue: SpecIssue): void {
    this.raiseKeeperQuestion(cardId, [issue], true);
  }

  private raiseKeeperQuestion(cardId: string, issues: SpecIssue[], onBlockedBuild: boolean): void {
    const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!);
    if (!writer) return;
    const all = this.db.issuesFor(cardId);
    const built = issues.map((i, n) => this.keeperQuestion(i, n, onBlockedBuild, all));
    const explained = built.map((b) => b.explained);
    const item: PendingItem = {
      id: randomUUID(), kind: "question",
      questions: built.map((b) => b.question),
      issueIds: issues.map((i) => i.id),
      // Only when some question has plain words, so an item of older judgments looks as it did before them.
      ...(explained.some(Boolean) ? { explained } : {}),
    };
    this.db.insertPending({ item, cardId, sessionId: writer.id });
    this.deps.hub.emit({ type: "pending.updated", cardId, pending: item });
    this.setState(cardId, "needs-you");
  }

  /**
   * Your answers to a keeper question, routed by plain code (docs/specs/2026-11-28-keeper-questions-in-check.md, After
   * your answers; A blocked build). Keep it as built and your own words go to the keeper to change the spec first; then
   * the answers move the card, Change the code and your own words taking it to Build. On a blocked build, Change the
   * spec (or your words) goes to the keeper and Keep the spec straight back to the developer.
   */
  private answerKeeper(cardId: string, questions: Question[], issueIds: string[], answers: Record<string, string>): void {
    const card = this.requireCard(cardId);
    const onBlockedBuild = card.lane === "build";
    const issues = this.db.issuesFor(cardId);
    const toSpec: SpecIssue[] = [];
    const standing: SpecIssue[] = [];
    questions.forEach((q, n) => {
      const issue = issues.find((i) => i.id === issueIds[n]);
      if (!issue) return;
      const given = (answers[q.question] ?? "").trim() || q.options[0]!.label;
      const [keepLabel, changeLabel] = onBlockedBuild ? [CHANGE_THE_SPEC, KEEP_THE_SPEC] : [KEEP_AS_BUILT, CHANGE_THE_CODE];
      const answer: IssueAnswer = given === keepLabel ? { choice: "keep", words: null }
        : given === changeLabel ? { choice: "change", words: null }
        // Your own words: a change you want made, written into the spec as well.
        : { choice: onBlockedBuild ? "keep" : "change", words: given };
      const status: IssueStatus = answer.choice === "keep" ? "kept" : onBlockedBuild ? "sent" : "held";
      this.db.answerIssue(issue.id, answer, status);
      const answered = { ...issue, answer, status };
      // A no-change issue kept as built needs no edit (docs/specs/2026-11-28-spec-keeper.md, Your answer in Try it).
      if (answer.words || (answer.choice === "keep" && issue.judgment?.verdict !== "no-change")) toSpec.push(answered);
      else if (onBlockedBuild) standing.push(answered);
    });
    this.emitIssues(cardId);
    if (toSpec.length > 0) return this.startAnswersTurn(cardId, toSpec);
    if (onBlockedBuild) {
      const reasons = standing.map((i) => sentence(i.judgment?.reason ?? "")).join(" ");
      this.resumeDeveloper(cardId, `The spec stands: ${reasons} Carry on, then end with your report.`);
      return;
    }
    void this.moveAfterAnswers(cardId)
      .catch((error: unknown) => this.log(`Moving card ${cardId} after your answers failed: ${String(error)}`));
  }

  /**
   * Your answers are settled, and the spec has any change they asked for: plain code moves the card
   * (`laneAfterAnswers`). Clearing `Card.judging` lands with the move, so a restart finds either the answers turn to
   * resume or the card already moved (docs/specs/2026-11-28-keeper-questions-in-check.md, Restart).
   */
  private async moveAfterAnswers(cardId: string): Promise<void> {
    const card = this.requireCard(cardId);
    if (card.lane !== "check" && card.lane !== "tryit") return;
    const issues = this.db.issuesFor(cardId);
    // Another question still waiting means the answers aren't all in yet.
    if (this.db.openPendingFor(cardId) || issues.some((i) => i.status === "waiting")) {
      if (card.judging?.kind === "answers") this.db.updateCard(cardId, { judging: null });
      return;
    }
    const held = issues.filter((i) => i.status === "held");
    // The batch's own code fixes, held back as judged while you were asked.
    const batchFixes = card.lane === "check" ? issues.filter((i) => i.status === "judged") : [];
    const past = this.pastCheckOf(card);
    const to = laneAfterAnswers(held.length > 0, batchFixes.length > 0, past.toShip);
    const clearJudging: Partial<CardRow> = card.judging?.kind === "answers" ? { judging: null } : {};
    await this.oneMoveAtATime(cardId, async () => {
      if (to === "build") {
        const from = card.lane === "tryit" ? "tryit" : "check";
        if (from === "tryit") await this.apps.clear(cardId);
        const ids = [...batchFixes, ...held].map((i) => i.id);
        const developer = this.db.getSessionFor(cardId, "build", LANE_ROLE.build!);
        this.db.transaction(() => {
          this.db.setIssueStatus(ids, "sent");
          // Your answers don't count as a keeper fix round; the batch's own fixes do.
          this.db.updateCard(cardId, {
            lane: "build", build: null, check: null, appStopped: false, ...clearJudging,
            keeperFixes: { from, ids }, keeperRounds: card.keeperRounds + (batchFixes.length > 0 ? 1 : 0),
          });
          if (developer) this.db.updateSession(developer.id, { lastMessage: null });
        });
        this.emitIssues(cardId);
        this.emitCard(cardId);
        void this.startDeveloper(cardId)
          .catch((error: unknown) => this.log(`Starting the developer of card ${cardId} failed: ${String(error)}`));
      } else if (to === "ship") {
        const bySkip = !card.shipAfterCheck;
        this.db.transaction(() => {
          this.db.updateCard(cardId, {
            lane: "ship", shipAfterCheck: false, ...clearJudging, ...this.shipEntry(card, past.skipped, card.movedOn),
          });
          this.addNote(cardId, "check", `Your answers are in.${shipEnding(bySkip)}`);
        });
        this.emitCard(cardId);
        if (bySkip) this.shipSkipNotes(cardId);
        await this.stopCardServers(cardId, "check");
      } else if (card.lane === "check") {
        await this.moveToTryIt(cardId, "check", clearJudging);
      } else if (clearJudging.judging === null) {
        // A card already in Try it, answering a question it had when this changed, stays where it is.
        this.db.updateCard(cardId, clearJudging);
        this.emitCard(cardId);
      }
    });
  }

  /** The keeper changes the spec to match your answers, with an Amendments line each; no new judging. */
  private startAnswersTurn(cardId: string, issues: SpecIssue[]): void {
    const card = this.requireCard(cardId);
    const judging: KeeperJudging = { kind: "answers", issueIds: issues.map((i) => i.id) };
    this.db.updateCard(cardId, { judging });
    const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!);
    const what = (i: SpecIssue) =>
      i.answer?.words
        ? `  The person decided, in their own words: "${i.answer.words}". Make the spec say it; don't judge it again.`
        : card.lane === "build"
          ? "  The person chose to change the spec, so that this no longer blocks the build."
          : "  The person chose to keep it as built: change the spec to describe what was built.";
    const message = [
      "As the spec keeper: the person answered your questions on these spec issues. Change the spec to match each " +
        "answer, and add a line to the `## Amendments` section at the end of the spec for every change, creating it " +
        "if it isn't there: `- YYYY-MM-DD: <what changed>. <why, in one line>.` Change no other file, and end with a " +
        "short summary of what you changed.",
      "",
      issues.map((i) => [`- ${i.where}: ${i.problem}`, `  Built: ${i.guess}`, what(i)].join("\n")).join("\n"),
      "",
      `The spec is ${card.specPath}. Today is ${(this.deps.today ?? localDate)()}.`,
    ].join("\n");
    try {
      if (!writer) throw new Error("This card has no spec writer to change the spec.");
      this.addNote(cardId, card.lane, "The spec keeper is changing the spec to match your answers.");
      this.startTurn(cardId, writer.id, message, this.keeperOptions(judging));
    } catch (error) {
      if (writer) this.db.updateSession(writer.id, { turnRunning: false });
      this.setState(cardId, "needs-you");
      this.keeperFailed(cardId, `The spec keeper couldn't start: ${sentence((error as Error).message)}`);
    }
  }

  /**
   * The spec now matches your answers: commit it; then on a blocked build the developer carries on, and otherwise the
   * answers move the card.
   */
  private async onAnswersEnded(cardId: string, judging: KeeperJudging): Promise<void> {
    await this.commitSpecChange(cardId);
    if (this.gone(cardId)) return;
    const card = this.requireCard(cardId);
    this.addNote(cardId, card.lane, "The spec keeper changed the spec to match your answers.");
    if (card.lane !== "build") return this.moveAfterAnswers(cardId);
    this.db.updateCard(cardId, { judging: null });
    const words = this.db.issuesFor(cardId)
      .filter((i) => judging.issueIds.includes(i.id) && i.answer?.words)
      .map((i) => `The person said: "${i.answer!.words}"`);
    this.resumeDeveloper(cardId, [
      `The spec keeper changed the spec to settle what blocked you. Read ${card.specPath} again where it changed, then ` +
        "carry on and end with your report.",
      ...words,
    ].join("\n"));
  }

  /** Send back and Accept wait for the spec keeper: a question to answer, or a turn of its that failed. */
  private refuseWhileKeeperAsks(cardId: string): void {
    const card = this.requireCard(cardId);
    // A failed pick doesn't block: Send back with a lane is the way past it, and Accept refuses on `sendBack` itself.
    if (card.judging && card.judging.kind !== "send-back") {
      throw new HttpError(409, "The spec keeper's last turn didn't finish. Retry it first.");
    }
    const open = this.db.openPendingFor(cardId);
    const asking = open?.item.kind === "question" && !!open.item.issueIds;
    if (asking || this.db.issuesFor(cardId).some((i) => i.status === "waiting")) {
      throw new HttpError(409, "Answer the spec keeper's question first.");
    }
  }

  private emitIssues(cardId: string): void {
    this.deps.hub.emit({ type: "issues.updated", cardId, issues: this.db.issuesFor(cardId) });
  }

  // ---------- startup ----------

  /**
   * After a restart. A chat lane's cut-off turn is not resumed; it waits for you. A cut-off planner or developer turn
   * is resumed once, as for any hands-off lane. A cut-off review, or review turn, gets its own way to start again.
   * A card in Build or Check that nothing is resuming gets a line with Retry, so it's never stuck without a way on;
   * nothing starts a build or a review by itself, since that would spend a long Opus turn without anyone asking.
   */
  recoverAfterRestart(): void {
    // No turn is live at startup: every turn row still open was cut off.
    this.db.endOpenTurns("cut off");
    // Local data the tester's run set aside goes back first, before any app or turn starts on it.
    this.putBackAfterRestart();
    for (const session of this.db.listRunningSessions()) {
      this.db.updateSession(session.id, { turnRunning: false });
      // A card in the bin runs nothing: its cut-off turn is only no longer running, and Restore gives its line
      // (docs/specs/2026-12-14-bin-for-deleted-cards.md, What sees a binned card).
      if (this.db.getCard(session.cardId, { binned: true })?.binned) continue;
      // The committer is never resumed, and the landing's own recovery below needs the Ship card still working.
      if (session.role === COMMITTER) continue;
      // Nor is Try it's seeder: the cards below end its run as cut off, and Try it's app starts. Check's is resumed once,
      // as every hands-off turn in Check is (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md).
      if (session.role === SEEDER && session.lane !== "check") continue;
      // A turn Park stopped that never ended belongs to an earlier start: nothing of it is the card's now
      // (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, A restart).
      const parkedAt = this.db.getCard(session.cardId)?.parkedAt;
      if (parkedAt && session.startedAt <= parkedAt) continue;
      this.db.updateCard(session.cardId, { state: "needs-you" });
      const card = this.db.getCard(session.cardId);
      if (!card) continue;
      if (session.role === TESTER) {
        // A cut-off tester is resumed once, through its run, which is async: the run is registered now, so the sweeps
        // below see the card working, and the app starts again once the data is back.
        if (card.lane === "check" && card.checkRun?.reviewer) {
          this.newTesterRun(card.id);
          void this.handOff(card.id, () => this.resumeTester(card.id, session.id));
        }
        continue;
      }
      if (session.role === SPEC_REVIEWER) {
        // A review can't be resumed, so a Review & sign off request only picks the line's wording, and ends once it's
        // written: left set with no review running, a later question would write a false note, or a spec brought
        // back to the previous review's text would sign off at the next startup (docs/specs/2026-11-29-review-sign-off.md,
        // Restarts).
        if (card.signoffAfterReview) {
          this.addError(card.id, "spec", "The review was cut off when the hive stopped. Press Review & sign off again.",
            ["review-signoff"]);
          this.db.updateCard(card.id, { signoffAfterReview: false });
        } else {
          this.addError(card.id, "spec", "The review was cut off when the hive stopped. Press Review again.", ["review"]);
        }
      } else if (this.resumesAtStartup(card, session)) {
        // A turn on a card whose local data is being put back starts only once that's done, the card ▶ working
        // meanwhile, so nothing runs in the worktree while the copy is written back
        // (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, Setting the local data aside).
        const back = this.putBacks.get(card.id);
        if (back) this.resumeAfterPutBack(card.id, session.id, back);
        else this.resumeCutOff(card.id, session.id);
      } else if (session.role === LANE_ROLE.spec && card.reviewApplying) {
        // Retry continues the same review, so a kept Review & sign off request still applies. While a question that
        // offers Send & sign off waits, its answer decides, so the line doesn't promise anything; the pending row and
        // the request stay as they are (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md, Restarts).
        const open = this.db.openPendingFor(card.id)?.item;
        const answerDecides = open?.kind === "question" && !!open.offersSignoff;
        this.addError(card.id, "spec",
          "The review wasn't finished: the hive stopped while the spec writer was applying it. Retry sends its findings again." +
            (card.signoffAfterReview && !answerDecides ? " It still signs off by itself if it asks you nothing." : ""),
          ["retry"]);
      } else {
        this.addError(card.id, session.lane, "The last reply was cut off when the hive stopped. Send a message to carry on.", []);
      }
    }
    for (const card of this.db.listCards()) {
      // A setup the hive was still starting when it stopped has no turn to resume. It's marked failed, and a Build
      // waiting for it gets its Retry line below rather than starting by itself.
      const setup = this.db.getSessionFor(card.id, "refine", SETUP);
      const setupResumes = this.waitsForPutBack.has(card.id);
      if (card.setup?.status === "running" && !(setup && this.turns.has(setup.id)) && !setupResumes) {
        this.endSetup(card.id, { reason: "The hive stopped before it finished." }, { continueBuild: false });
      }
      if (card.lane === "spec" && card.specPath) this.watchSpec(card.id);
      // A card waiting for Claude's API is ▶ working with nothing running on purpose: it carries on by itself, so the
      // sweeps below that give a cut-off line pass it by (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md,
      // Restarts). An API wait gets its timer again; a limit wait carries on when the hold lifts.
      let waiting = this.db.getCard(card.id)?.waiting ?? null;
      if (waiting?.kind === "api" && !waiting.running) this.armApiWait(card.id, waiting.at);
      // A retry that was running and wasn't resumed above (a review's apply turn, a blind review, a chat reply, or a
      // resume that couldn't start) has nothing left to wait for: its cut-off line and Retry are the way on.
      if (waiting?.kind === "api" && waiting.running && !this.anyTurnRunning(card.id)) {
        this.endWait(card.id);
        waiting = null;
      }
      // A Spec card with nothing running that has a Review & sign off request, or is still stored ▶ working, was cut off
      // mid-hand-off: an auto sign-off, or an amendment on its way to the blind review. With a fresh or skipped review
      // afterReviewFresh signs off again, in its own hand-off. Any other such card left ▶ working waits for you, and
      // nothing starts a review by itself (docs/specs/2026-11-29-card-popping-in-and-out-of-for-you.md, Restarts).
      if (!waiting && card.lane === "spec" && !this.anyTurnRunning(card.id) && (card.signoffAfterReview || card.state === "working")) {
        const review = this.refreshSpec(card.id)?.review;
        const signable = review === "fresh" || review === "skipped";
        const started = signable && this.afterReviewFresh(card.id);
        if (!started && card.state === "working") {
          // Only true when there's no review to sign off on; a fresh one just leaves Sign off to you.
          if (!signable) {
            this.addError(card.id, "spec", "The review didn't start: the hive stopped first. Press Review.", ["review"]);
          }
          this.setState(card.id, "needs-you");
        }
      }
      if (!waiting && card.lane === "plan") this.offerPlanWayOn(this.requireCard(card.id));
      if (!waiting && card.lane === "build") this.offerBuildWayOn(this.requireCard(card.id));
      // A landing runs in this process only: a card left marked working in Ship has nothing running any more. A queued
      // card keeps ▶ working: it still waits its turn. One whose turn had started but stored no landing was cut off
      // before its squash, so nothing reached main.
      if (!waiting && card.lane === "ship" && card.state === "working" && card.queueTicket === null) {
        this.setState(card.id, "needs-you");
        if (!card.landing) this.addError(card.id, "ship", "Landing was cut off. Nothing reached main.", ["retry"]);
      }
      // A seeder the restart cut off isn't resumed: its run ends, with Retry, and the app starts below
      // (docs/specs/2026-12-03-test-data-for-try-it.md, While it runs).
      if (card.lane === "tryit" && card.seed?.state === "running") {
        const line = "The seeder was cut off by a restart.";
        this.setSeed(card.id, {
          ...card.seed, state: "didnt-finish", reason: line, where: card.setup?.data?.kind === "worktree" ? card.setup.data.where || null : null,
          endedAt: new Date().toISOString(),
        });
        this.addError(card.id, "tryit", line, ["retry"]);
        this.setState(card.id, "needs-you");
      }
      // Check's seeder cut off between its start and its turn (the data folder, a sweep): nothing resumes it, so it ends
      // with Retry and Move on before offerCheckWayOn would write "The tester hasn't started yet." A turn resumed above,
      // one waiting for a put back, and a wait are left as they are.
      const checkSeeder = card.lane === "check" ? this.db.getSessionFor(card.id, "check", SEEDER) : undefined;
      const seedNow = this.db.getCard(card.id)?.seed ?? null;
      if (card.lane === "check" && !waiting && seedNow?.state === "running" && !this.waitsForPutBack.has(card.id) &&
        !(checkSeeder && this.turns.has(checkSeeder.id))) {
        const line = "The seeder was cut off by a restart.";
        this.setSeed(card.id, {
          ...seedNow, lane: "check", state: "didnt-finish", reason: line,
          where: card.setup?.data?.kind === "worktree" ? card.setup.data.where || null : null, endedAt: new Date().toISOString(),
        });
        this.addError(card.id, "check", line, ["retry", "move-on"]);
        this.setState(card.id, "needs-you");
      }
      // The hive's children ended with it: a card in Try it gets its app again, unless you stopped it.
      if (card.lane === "tryit" && !card.appStopped) {
        void this.startApp(card.id).catch((error: unknown) => this.log(`Starting the app of card ${card.id} failed: ${String(error)}`));
      }
      if (!waiting && card.lane === "check") this.offerCheckWayOn(card);
    }
    this.recoverLandings();
    // Each entry's hour again, from its stamp: one whose time passed while the hive was down goes once recovery is done.
    for (const card of this.db.listBinned()) {
      if (card.binned!.with === null) this.armBinTimer(card.id, card.binned!.at);
    }
    // The limit hold's timer again; one whose reset passed while the hive was down lifts now, and its cards carry on.
    this.hold.start();
    // A pending retry with no hold standing (the hive stopped partway through a lift) runs now, as at a lift on its
    // timer. One the startup lift just ran has had its field cleared, so nothing runs twice
    // (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, Restarts).
    if (!this.hold.standing()) {
      for (const entry of this.pendingRetries(liftWhy("timer", null))) {
        try {
          entry.run();
        } catch (error) {
          this.log(`${entry.what} failed: ${String(error)}`);
        }
      }
    }
  }

  /** A hands-off turn the restart cut off that startup resumes: a role in RESUMED, a keeper turn, or an amendment's. */
  private resumesAtStartup(card: CardRow, session: SessionRow): boolean {
    if (RESUMED[session.role]) return true;
    if (session.role !== LANE_ROLE.spec) return false;
    const amendment = this.amending(card);
    return !!card.judging || (!!amendment && !amendment.takenOver);
  }

  /** Resumes a turn the restart cut off, told so, or sends its message again when its session was never created. */
  private resumeCutOff(cardId: string, sessionId: string): void {
    const card = this.requireCard(cardId);
    const session = this.db.getSession(sessionId)!;
    // A turn cut off before Claude Code created its session left nothing to resume: send its message again.
    const message = (!session.existsYet && session.lastMessage) || this.carryOnMessage(card, session, "restart")!;
    if (RESUMED[session.role]) {
      const { who } = RESUMED[session.role]!;
      // A missing spec format or role file must not stop the hive from starting; the session waits for Retry.
      try {
        this.startTurn(card.id, session.id, message, { ...this.turnOptions(session.role), resumedAfterRestart: true });
      } catch (error) {
        this.db.updateSession(session.id, { turnRunning: false });
        this.db.updateCard(card.id, { state: "needs-you" });
        const line = `The ${who} couldn't restart: ${(error as Error).message}`;
        if (session.role === SEEDER) {
          void this.seederCouldntGoOn(card.id, session, line)
            .catch((e: unknown) => this.log(`Ending the seeder of card ${card.id} failed: ${String(e)}`));
        } else {
          this.addError(card.id, session.lane, line, ["retry"]);
        }
      }
    } else if (card.judging) {
      // A keeper turn is hands-off: resumed, as a planner's or developer's is.
      try {
        this.startTurn(card.id, session.id, message, { ...this.keeperOptions(card.judging), resumedAfterRestart: true });
      } catch (error) {
        this.db.updateSession(session.id, { turnRunning: false });
        this.db.updateCard(card.id, { state: "needs-you" });
        this.keeperFailed(card.id, `The spec keeper couldn't restart: ${(error as Error).message}`);
      }
    } else {
      // An amendment's turn runs without you, unless you took over: resumed once, like a keeper turn.
      try {
        this.startTurn(card.id, session.id, message, { ...this.amendmentOptions(), resumedAfterRestart: true });
      } catch (error) {
        this.db.updateSession(session.id, { turnRunning: false });
        this.db.updateCard(card.id, { state: "needs-you" });
        this.addError(card.id, "spec", `The amendment couldn't restart: ${(error as Error).message}`, ["retry"]);
      }
    }
  }

  /**
   * A cut-off turn on a card whose local data the startup puts back waits for that, the card ▶ working meanwhile, then
   * resumes; a put back that failed has written its note, and the turn goes on. Stop meanwhile ends it as a stopped
   * turn once the put back is done, with the role's own line and Retry.
   */
  private resumeAfterPutBack(cardId: string, sessionId: string, back: Promise<void>): void {
    this.afterPutBack(cardId, back, () => this.resumeCutOff(cardId, sessionId), () => this.stopTurnBeforeStart(cardId, sessionId));
  }

  /**
   * Work that would start a turn on a card whose local data is being put back runs once that's done, the card ▶ working
   * meanwhile, whatever started it: a cut-off turn, a carry-on after a wait, a pending retry, or any other turn
   * (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, Setting the local data aside). A put back that failed has
   * written its note, and the work goes on. Stop meanwhile runs `stopped` instead, once the put back is done.
   */
  private afterPutBack(
    cardId: string, back: Promise<void>, run: () => void | Promise<void>, stopped: () => void | Promise<void>,
  ): void {
    this.waitsForPutBack.set(cardId, (this.waitsForPutBack.get(cardId) ?? 0) + 1);
    if (this.db.getCard(cardId)?.state !== "working") this.setState(cardId, "working");
    void back.catch(() => undefined).then(async () => {
      const left = (this.waitsForPutBack.get(cardId) ?? 1) - 1;
      const stop = this.resumeStopped.has(cardId);
      if (left > 0) this.waitsForPutBack.set(cardId, left);
      else {
        this.waitsForPutBack.delete(cardId);
        this.resumeStopped.delete(cardId);
      }
      if (this.gone(cardId)) return;
      await (stop ? stopped() : run());
      this.settle(cardId);
    }).catch((error: unknown) => this.log(`Carrying card ${cardId} on after its put back failed: ${String(error)}`));
  }

  /** A turn stopped before it started: the role's own handler for a stopped turn, with its line and Retry. */
  private async stopTurnBeforeStart(cardId: string, sessionId: string): Promise<void> {
    const session = this.db.getSession(sessionId);
    if (!session) return;
    const keeper = session.role === LANE_ROLE.spec && !!this.requireCard(cardId).judging;
    await this.dispatchTurnEnd(cardId, session, keeper, { kind: "ok", interrupted: true }, true, false);
  }

  /**
   * At startup, every folder under `set-aside/` is handled (docs/specs/2026-12-02-tester-in-check-for-web-apps.md,
   * Setting the local data aside): a card that still has a worktree gets its ports swept from inside it and its data put
   * back, and anything Try it, Build or a resumed tester starts waits for that; any other folder goes.
   */
  private putBackAfterRestart(): void {
    const root = join(this.dataDir(), "set-aside");
    let ids: string[];
    try {
      ids = readdirSync(root);
    } catch {
      return; // none was ever made
    }
    for (const id of ids) {
      const folder = join(root, id);
      // A card in the bin keeps its worktree, so its data goes back too, with no line: nothing of it runs.
      const card = this.db.getCard(id, { binned: true });
      const quiet = !!card?.binned;
      if (!card?.worktreePath || !existsSync(card.worktreePath)) {
        rmSync(folder, { recursive: true, force: true });
        continue;
      }
      const worktree = card.worktreePath;
      const setAsideDone = existsSync(join(folder, "entries.json"));
      const back: Promise<void> = (async () => {
        if (card.port !== null) {
          await this.ports.stopListeners(cardPorts(card.port), worktree)
            .catch((error: unknown) => this.log(`Clearing the ports of card ${id} failed: ${String(error)}`));
        }
        const lane = () => this.db.getCard(id)?.lane ?? card.lane;
        try {
          await putBack(worktree, folder);
          if (setAsideDone && !quiet) {
            this.addNote(id, lane(), "The hive stopped while the tester's app ran. The worktree's local data is back as the build left it.");
          }
        } catch (error) {
          if (quiet) this.log(`Putting the local data of binned card ${id} back failed: ${String(error)}`);
          else {
            this.addNote(id, lane(),
              `Putting the local data back failed: ${sentence((error as Error).message)} The copy is kept at ${folder}.`);
          }
        }
      })().finally(() => {
        if (this.putBacks.get(id) === back) this.putBacks.delete(id);
      });
      this.putBacks.set(id, back);
    }
  }

  /**
   * A tester turn the restart cut off: once its data is back, its run begins again and the same session carries on,
   * told the app was started again, or sends its message again when the session was never created.
   */
  private async resumeTester(cardId: string, sessionId: string): Promise<void> {
    try {
      await this.putBacks.get(cardId)?.catch(() => undefined);
      if (this.gone(cardId)) return;
      const card = this.requireCard(cardId);
      const session = this.db.getSession(sessionId)!;
      const resend = !session.existsYet && session.lastMessage;
      const told = `${this.carryOnMessage(card, session, "restart")} ${RESTARTED_APP}`;
      await this.runTesterTurn(cardId, sessionId, () => resend || told,
        { ...this.turnOptions(TESTER), resumedAfterRestart: true });
    } catch (error) {
      await this.endTesterRun(cardId);
      if (this.gone(cardId)) return;
      this.addError(cardId, "check", `The tester couldn't restart: ${sentence((error as Error).message)}`, ["retry"]);
    }
  }

  /**
   * After a restart, each project's cut-off landing is finished or undone first, under the project's lock; then its
   * queue starts again (docs/specs/2026-11-29-queue-land-on-main.md, Restart).
   */
  private recoverLandings(): void {
    const ship = this.db.listCards().filter((card) => card.lane === "ship");
    const projects = new Set(ship.filter((card) => card.landing || card.queueTicket !== null).map((card) => card.projectId));
    for (const projectId of projects) {
      const cut = ship.find((card) => card.projectId === projectId && card.landing);
      if (!cut) {
        this.landNext(projectId);
        continue;
      }
      this.landingProjects.set(projectId, cut.id);
      void this.recoverLanding(cut.id)
        .catch((error: unknown) => this.log(`Recovering the landing of card ${cut.id} failed: ${String(error)}`))
        .finally(() => {
          if (this.landingProjects.get(projectId) === cut.id) this.landingProjects.delete(projectId);
          try {
            this.landNext(projectId);
          } catch (error) {
            this.log(`Starting the next landing of project ${projectId} failed: ${String(error)}`);
          }
        });
    }
  }

  /** A card in Check with nothing running and no line offering a way on gets one. */
  private offerCheckWayOn(card: CardRow): void {
    if (this.anyTurnRunning(card.id)) return;
    // The spec keeper's question waiting for your answer is the card's way on (docs/specs/2026-11-28-keeper-questions-in-check.md).
    const open = this.db.openPendingFor(card.id);
    if (open?.item.kind === "question" && open.item.issueIds) return;
    const last = this.db.lastChatItem(card.id, "check");
    if (last?.kind === "error" && last.actions.length > 0) return;
    // Answers given, and the hive stopped before the card moved: it moves now.
    const issues = this.db.issuesFor(card.id);
    if (!card.judging && issues.some((i) => i.status === "held") && !issues.some((i) => i.status === "waiting")) {
      void this.moveAfterAnswers(card.id)
        .catch((error: unknown) => this.log(`Moving card ${card.id} after your answers failed: ${String(error)}`));
      return;
    }
    if (card.judging?.kind === "answers") {
      this.addError(card.id, "check", "The spec keeper hasn't finished changing the spec to match your answers.", ["retry"]);
    } else if (card.judging) {
      this.addError(card.id, "check", "The spec keeper hasn't finished judging.", ["retry", "move-on"]);
    } else if (card.checkRun?.reviewer) {
      // The reviewer's part is in, and the tester's never started (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
      this.addError(card.id, "check", "The tester hasn't started yet.", ["retry"]);
    } else {
      this.addError(card.id, "check", "Check hasn't started yet.", ["retry"]);
    }
    this.setState(card.id, "needs-you");
  }

  /**
   * A card in Plan with nothing running and not paused was cut off while its planner was being started, bringing in main
   * (docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md). A Retry's start leaves its line, with Retry, as the
   * way on, and the card waits for you again; a start with no such line gets one. So does a planner that reported in
   * this visit but whose report the hive stopped before acting on, such as an amendment's while its changed files were read.
   */
  private offerPlanWayOn(card: CardRow): void {
    if (card.paused || this.anyTurnRunning(card.id) || this.db.openPendingFor(card.id)) return;
    const last = this.db.lastChatItem(card.id, "plan");
    if (!(last?.kind === "error" && last.actions.length > 0)) {
      const visit = this.db.visitsFor(card.id).findLast((v) => v.lane === "plan" && v.leftAt === null);
      const planner = this.db.getSessionFor(card.id, "plan", LANE_ROLE.plan!);
      const reported = !!visit && !!planner &&
        this.db.turnsFor(planner.id).some((t) => t.visitId === visit.id && t.outcome?.startsWith("report"));
      this.addError(card.id, "plan", reported
        ? "The planner reported, but the hive stopped before the card moved on. Retry runs the planner again."
        : "The planner hasn't started yet: the hive stopped first.", ["retry"]);
    }
    if (card.state === "working") this.setState(card.id, "needs-you");
  }

  /** A card in Build with nothing running and no error line offering Retry gets one. */
  private offerBuildWayOn(card: CardRow): void {
    if (this.anyTurnRunning(card.id)) {
      // A resumed setup that Build waits for is the card's running turn, but as a background one it doesn't say so.
      if (card.setup?.status === "running" && card.state !== "working") this.setState(card.id, "working");
      return;
    }
    const last = this.db.lastChatItem(card.id, "build");
    // A line with a way on already, such as a severe block's Back to Spec, stays the last line.
    if (last?.kind === "error" && last.actions.length > 0) return;
    // A spec keeper question on a blocked build: answering it is the way on, not re-running the developer.
    const open = this.db.openPendingFor(card.id);
    if (open?.item.kind === "question" && open.item.issueIds) return;
    const developer = this.db.getSessionFor(card.id, "build", LANE_ROLE.build!);
    const message = card.build
      ? "The build's checkpoint wasn't committed: the hive stopped first. Retry commits it."
      : !developer?.lastMessage
        ? "Build hasn't started yet."
        : "Build was cut off when the hive stopped. Retry carries on.";
    this.addError(card.id, "build", message, ["retry"]);
    this.setState(card.id, "needs-you");
  }

  // ---------- the plan's usage limit and passing API failures (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md) ----------

  /** Retry all: the limit hold lifts whatever a read says, and every card waiting for it carries on. */
  retryAll(): void {
    this.hold.retryAll();
  }

  /** How many cards wait for the plan's usage limit: the header's count. */
  limitWaiting(): number {
    return this.db.listCards().filter((card) => card.waiting?.kind === "limit" && !this.hidden(card.id)).length;
  }

  /**
   * The notification the limit hold offers while it stands, named after the first card it stopped (or the oldest one
   * still waiting); null while it offers none. Its key comes from the hold, so a reset filled in later sends nothing new.
   */
  limitNotice(): LimitNotice | null {
    const notice = this.hold.notice();
    if (!notice) return null;
    const first = notice.firstCardId ? this.db.getCard(notice.firstCardId) : undefined;
    const card = first ?? this.db.listCards().find((c) => c.waiting?.kind === "limit");
    if (!card) return null;
    return {
      key: notice.key,
      cardId: card.id,
      projectId: card.projectId,
      project: this.db.getProject(card.projectId)?.name ?? "",
      card: card.title,
      lane: LANES.find((l) => l.id === card.lane)?.name ?? "",
      what: `${limitWords(notice.type)} hit${notice.resetsAt ? ` · resets ${resetWords(notice.resetsAt)}` : ""}`,
    };
  }

  /**
   * The cards that landed on main in the last `APP_HOLD_MS`, still in Done and out of the bin: the notifier's "landed"
   * waits (docs/specs/2026-12-25-notification-when-a-card-lands-on-main.md).
   */
  landedNotices(): LandedNotice[] {
    const names = new Map<string, string>();
    return this.db.landedSince(new Date(Date.now() - APP_HOLD_MS).toISOString()).map((l) => {
      if (!names.has(l.projectId)) names.set(l.projectId, this.db.getProject(l.projectId)?.name ?? "");
      return {
        cardId: l.cardId, projectId: l.projectId, project: names.get(l.projectId)!, card: l.title, at: l.at,
        commit: l.commit.slice(0, 7),
      };
    });
  }

  /**
   * Whether a session's turns wait for Claude's API instead of failing: the hands-off ones. The planner, developer,
   * reviewer, tester, Check's seeder and blind spec reviewer; and the spec writer's while it judges as the spec keeper,
   * makes an amendment you haven't taken over, or applies a review. Chat replies, setup, Try it's seeder and the
   * committer's own path don't.
   */
  private waitsOnApi(card: CardRow, session: SessionRow): boolean {
    const work = [LANE_ROLE.plan, LANE_ROLE.build, LANE_ROLE.check, TESTER, SPEC_REVIEWER];
    if (work.includes(session.role)) return true;
    // Check's seeder is hands-off; Try it's never holds the app back (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md).
    if (session.role === SEEDER) return session.lane === "check";
    if (session.role !== LANE_ROLE.spec) return false;
    const amendment = this.amending(card);
    return !!card.judging || (!!amendment && !amendment.takenOver) || card.reviewApplying;
  }

  /** The role in a chat line: "reviewer", "spec keeper". Null is the blind review held back before its session. */
  private whoOf(card: CardRow, session: SessionRow | null): string {
    if (!session) return ROLE_WORDS[SPEC_REVIEWER]!;
    if (session.role === LANE_ROLE.spec && card.judging) return "spec keeper";
    return ROLE_WORDS[session.role] ?? session.role.replace(/-/g, " ");
  }

  /** A limit outside a hands-off turn: the plain line, with Retry. */
  private plainLimitLine(card: CardRow, session: SessionRow, apiError: ApiError): string {
    const name = limitWords(apiError.limit?.type);
    const reset = apiError.limit?.resetsAt;
    const who = this.whoOf(card, session);
    return reset
      ? `The ${who} hit the ${name}. It resets ${resetWhen(reset)}. Retry then, or after you switch account.`
      : `The ${who} hit the ${name}. Retry once it resets, or after you switch account.`;
  }

  /**
   * The card waits for Claude's API, with nothing running. An API wait whose retried turn runs is an ordinary running
   * turn: the page shows no wait line and its usual actions, so nothing here treats it as waiting.
   */
  private isWaiting(card: CardRow): boolean {
    return !!card.waiting && !(card.waiting.kind === "api" && card.waiting.running);
  }

  /** A message to a waiting card, and anything else it isn't waiting for, is refused until you stop it. */
  private refuseWhileWaiting(card: CardRow): void {
    if (!card.waiting || !this.isWaiting(card)) return;
    throw new HttpError(409, card.waiting.kind === "limit"
      ? `The card waits for the ${limitWords(this.hold.standing()?.type)}. Stop it first.`
      : "The card waits to try Claude's API again. Stop it first.");
  }

  /**
   * A hands-off turn ended on a limit or a passing API failure. A limit sets the hold and the card waits for it. A
   * passing failure waits 30 s, 2 min, then 5 min, and runs the same turn again; after the third, the role's own
   * failure handler runs with the line this returns. Null when the card waits.
   */
  private waitOrStop(cardId: string, session: SessionRow, lane: Lane, apiError: ApiError): string | null {
    const card = this.requireCard(cardId);
    const who = this.whoOf(card, session);
    const what = session.role === SPEC_REVIEWER ? "review" : "turn";
    const now = new Date().toISOString();
    if (apiError.kind === "limit") {
      this.cancelApiWait(cardId);
      const limit = apiError.limit ?? { type: "unknown", resetsAt: null };
      this.hold.hit({ type: limit.type, resetsAt: limit.resetsAt, cardId });
      // A review starts again as a new review; its finished session is done with.
      if (what === "review") this.reviews.delete(cardId);
      this.db.updateCard(cardId, {
        waiting: { kind: "limit", what, sessionId: what === "turn" ? session.id : null, started: true, since: now },
        state: "working",
      });
      this.addNote(cardId, lane,
        `The ${who} hit the ${limitWords(limit.type)}. The card waits, and the ${who} carries on by itself ` +
          `${whenItLifts(this.hold.standing())}.`);
      this.emitCard(cardId);
      this.hold.countChanged();
      return null;
    }
    const prior = card.waiting?.kind === "api" ? card.waiting : null;
    const attempt = (prior?.attempt ?? 0) + 1;
    const firstAt = prior?.firstAt ?? now;
    const words = passingWords(apiError.error);
    if (attempt > API_RETRY_MS.length) {
      this.endWait(cardId);
      const minutes = Math.max(1, Math.round((Date.now() - Date.parse(firstAt)) / 60_000));
      return `The ${who} failed ${attempt} times in ${minutes} min: ${words.cause}.`;
    }
    const delay = API_RETRY_MS[attempt - 1]!;
    const at = new Date(Date.now() + delay).toISOString();
    if (what === "review") this.reviews.delete(cardId);
    this.db.updateCard(cardId, {
      waiting: {
        kind: "api", what, sessionId: session.id, attempt: attempt as 1 | 2 | 3, at, firstAt, cause: apiError.error, running: false,
      },
      state: "working",
    });
    this.addNote(cardId, lane, attempt === 1
      ? `${words.cause}. Trying the ${who} again in ${delayWords(delay)}, retry 1 of ${API_RETRY_MS.length}.`
      : `${words.still}. Trying again in ${delayWords(delay)}, retry ${attempt} of ${API_RETRY_MS.length}.`);
    this.armApiWait(cardId, at);
    this.emitCard(cardId);
    return null;
  }

  /** An API wait's timer: at `at` (at once when it has passed), the same turn runs again. */
  private armApiWait(cardId: string, at: string): void {
    this.cancelApiWait(cardId);
    const cancel = this.schedule(Math.max(0, Date.parse(at) - Date.now()), () => {
      this.apiTimers.delete(cardId);
      try {
        this.carryOn(cardId, null);
      } catch (error) {
        this.log(`Trying card ${cardId}'s turn again failed: ${String(error)}`);
      }
    });
    this.apiTimers.set(cardId, cancel);
  }

  private cancelApiWait(cardId: string): void {
    this.apiTimers.get(cardId)?.();
    this.apiTimers.delete(cardId);
  }

  /** The card no longer waits: its wait and its timer go, and the header's count follows. */
  private endWait(cardId: string): void {
    this.cancelApiWait(cardId);
    const card = this.db.getCard(cardId);
    if (!card?.waiting) return;
    this.db.updateCard(cardId, { waiting: null });
    if (card.waiting.kind === "limit") this.hold.countChanged();
    this.emitCard(cardId);
  }

  /**
   * A hands-off turn that would start while the limit holds waits instead, its message stored as Retry would send it.
   * `session` is null for the blind review, held back before its session exists.
   */
  private holdBack(cardId: string, session: SessionRow | null, lane: Lane, what: "turn" | "review"): void {
    const card = this.requireCard(cardId);
    const hold = this.hold.standing();
    this.cancelApiWait(cardId);
    this.db.updateCard(cardId, {
      waiting: { kind: "limit", what, sessionId: session?.id ?? null, started: false, since: new Date().toISOString() },
      state: "working",
    });
    this.addNote(cardId, lane,
      `The ${limitWords(hold?.type)} holds, so the ${this.whoOf(card, session)} doesn't start yet. ` +
        `It starts by itself ${whenItLifts(hold)}.`);
    this.emitCard(cardId);
    this.hold.countChanged();
  }

  /**
   * What a hands-off session is told when its turn runs again after it was cut off (`restart`), stopped at the plan's
   * limit (`limit`) or on a passing API failure (`api`): one line of why, then the role's own carry-on words. Null for a
   * role the hive doesn't resume, which gets its last message again.
   */
  private carryOnMessage(card: CardRow, session: SessionRow, why: "restart" | "limit" | "api"): string | null {
    const words = this.carryOnWords(card, session);
    if (!words) return null;
    const lead = why === "restart" ? "Your last turn was cut off when the hive stopped."
      : why === "limit" ? "Your last turn stopped at the plan's usage limit." : "Your last turn stopped on an API error.";
    return `${lead} ${words}`;
  }

  private carryOnWords(card: CardRow, session: SessionRow): string | null {
    const resumed = RESUMED[session.role];
    if (resumed) return resumed.message;
    if (session.role !== LANE_ROLE.spec) return null;
    if (card.judging) {
      return card.judging.kind === "answers" ? "Finish changing the spec to match the person's answers."
        : card.judging.kind === "send-back" ? "Finish reading the person's feedback, then end with your report."
        : "Finish judging the issues, then end with your report.";
    }
    const amendment = this.amending(card);
    if (amendment && !amendment.takenOver) return "Finish the amendment, then end with your report.";
    return null;
  }

  /**
   * The hold lifted: every card waiting for it carries on, and every talk or setup turn that hit it runs again, in one
   * list, the one that waited longest first (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, When the
   * hold lifts).
   */
  private carryOnAll(reason: LiftReason, lifted: Hold | null): void {
    const why = liftWhy(reason, lifted);
    const entries: { at: string; what: string; run: () => void }[] = [];
    for (const card of this.db.listCards()) {
      if (card.waiting?.kind !== "limit" || this.hidden(card.id)) continue;
      entries.push({ at: card.waiting.since, what: `Carrying card ${card.id} on`, run: () => this.carryOn(card.id, why) });
    }
    entries.push(...this.pendingRetries(why));
    // A stable sort: on the same time, cards come before sessions, each in their own order.
    entries.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    for (const entry of entries) {
      try {
        entry.run();
      } catch (error) {
        this.log(`${entry.what} failed: ${String(error)}`);
      }
    }
    this.hold.countChanged();
  }

  /** The sessions whose turn hit the limit and waits to run again, the oldest hit first, as carryOnAll's entries. */
  private pendingRetries(why: string): { at: string; what: string; run: () => void }[] {
    return this.db.sessionsRetryingOnLift().map((session) => ({
      at: session.retryOnLift!,
      what: `Retrying session ${session.id} of card ${session.cardId}`,
      run: () => this.retryOnLift(session.id, why),
    }));
  }

  /**
   * A talk or setup turn that hit the limit runs again as Retry, or Set up again, would run it: the same session and
   * message, not told why it stopped. The field goes first, so it runs once; it doesn't run when the card has moved on
   * (the field was cleared then) or a race left it somewhere it can't (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md).
   */
  private retryOnLift(sessionId: string, why: string): void {
    const session = this.db.getSession(sessionId);
    if (!session?.retryOnLift) return;
    // Nothing starts on a card being parked: its move to Ideas drops the retry, or a Park that fails leaves it be.
    if (this.parking.has(session.cardId)) return;
    // A card whose local data is being put back retries once that's done; Stop meanwhile drops the retry.
    const back = this.putBacks.get(session.cardId);
    if (back) {
      this.afterPutBack(session.cardId, back, () => this.retryOnLift(sessionId, why),
        () => this.db.updateSession(sessionId, { retryOnLift: null }));
      return;
    }
    this.db.updateSession(sessionId, { retryOnLift: null });
    const card = this.db.getCard(session.cardId);
    if (!card || this.hidden(card.id)) return;
    if (session.role === SETUP) {
      if (!card.worktreePath || card.setup?.status === "running" || !SETUP_RETRY_LANES.includes(card.lane)) return;
      this.addNote(card.id, card.lane, `${why} The worktree's setup runs again.`);
      void this.startSetup(card.id)
        .catch((error: unknown) => this.log(`Setting up card ${card.id} again failed: ${String(error)}`));
      return;
    }
    if (this.moving.has(card.id) || card.lane !== session.lane) return;
    if (this.turns.has(session.id) || session.turnRunning) return;
    const who = this.whoOf(card, session);
    const options = session.role === LANE_ROLE.spec && this.amending(card)
      ? this.amendmentOptions() : this.turnOptions(session.role);
    this.addNote(card.id, session.lane, `${why} The ${who} carries on.`);
    try {
      this.startTurn(card.id, session.id, session.lastMessage ?? "", { ...options, origin: this.lastOrigin(session.id) });
    } catch (error) {
      this.addError(card.id, session.lane, `The ${who} couldn't carry on: ${sentence((error as Error).message)}`, ["retry"]);
      this.settle(card.id);
    }
  }

  /**
   * A waiting card's turn runs again: the same session's turn, the blind review as Review starts it, or the landing as
   * Retry starts it. `why` says why a limit wait carries on (`liftWhy()`); null for an API wait's own timer.
   */
  private carryOn(cardId: string, why: string | null): void {
    const card = this.db.getCard(cardId);
    const wait = card?.waiting;
    // A card being parked keeps its wait: Park clears it, or ends it as Stop would if Park fails.
    if (!card || !wait || this.hidden(cardId) || this.parking.has(cardId)) return;
    if ((wait.kind === "limit") !== !!why) return;
    // A card whose local data is being put back carries on once that's done; its wait stays until then, and Stop
    // meanwhile ends the wait as a stopped turn.
    const back = this.putBacks.get(cardId);
    if (back) {
      this.afterPutBack(cardId, back, () => {
        this.carryOn(cardId, why);
        this.hold.countChanged();
      }, () => this.stopWaiting(cardId));
      return;
    }

    if (wait.kind === "limit" && wait.what === "landing") {
      this.db.updateCard(cardId, { waiting: null });
      this.addNote(cardId, "ship", `${why} Landing carries on.`);
      // A press runs its checks before it claims the project's lock: one at a time, the oldest wait first.
      this.landingCarryOn = this.landingCarryOn.then(() => this.land(cardId, {}).catch((error: unknown) => {
        if (this.gone(cardId)) return;
        this.addError(cardId, "ship", `Landing couldn't carry on: ${sentence((error as Error).message)}`, ["retry"]);
        this.settle(cardId);
      }));
      return;
    }
    if (wait.what === "review") {
      // A limit wait ends here; an API wait stays on the card while the new review runs, so its next passing failure
      // counts as the next retry, and the fourth gives up.
      this.db.updateCard(cardId, { waiting: wait.kind === "api" ? { ...wait, running: true } : null });
      if (why) this.addNote(cardId, "spec", `${why} The review starts again.`);
      void this.reviewAgain(cardId);
      return;
    }

    const session = wait.sessionId ? this.db.getSession(wait.sessionId) : undefined;
    if (!session) {
      this.endWait(cardId);
      this.addError(cardId, card.lane, "The turn that waited is gone. Retry starts it again.", ["retry"]);
      this.settle(cardId);
      return;
    }
    const keeper = session.role === LANE_ROLE.spec && !!card.judging;
    const lane = keeper ? card.lane : session.lane;
    const who = this.whoOf(card, session);
    if (wait.kind === "limit") this.db.updateCard(cardId, { waiting: null });
    else this.db.updateCard(cardId, { waiting: { ...wait, running: true } });
    // A held-back turn never got its message; a turn that ran is told why it stopped, in a role the hive resumes.
    const ran = wait.kind === "api" || wait.started;
    const told = ran && session.existsYet ? this.carryOnMessage(card, session, wait.kind === "limit" ? "limit" : "api") : null;
    let message = told ?? session.lastMessage ?? "";
    // An unfinished review whose Review & sign off request has ended goes again without the sign-off line, as Retry.
    if (!told && session.role === LANE_ROLE.spec && card.reviewApplying && !card.signoffAfterReview) {
      message = withoutSignoffLine(message);
    }
    const options = keeper ? this.keeperOptions(card.judging!)
      : this.amending(card) ? this.amendmentOptions() : this.turnOptions(session.role);
    if (why) this.addNote(cardId, lane, `${why} The ${who} ${ran ? "carries on" : "starts"}.`);
    // The tester's run begins again first: the app starts, and the data is set aside again. A turn that ran is told so
    // (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, Every path keeps to this).
    if (session.role === TESTER) {
      const tell = told ? `${told} ${RESTARTED_APP}` : message;
      void this.handOff(cardId, () =>
        this.runTesterTurn(cardId, session.id, () => tell, { ...options, origin: this.lastOrigin(session.id) }));
      return;
    }
    try {
      this.startTurn(cardId, session.id, message, { ...options, origin: this.lastOrigin(session.id) });
    } catch (error) {
      this.endWait(cardId);
      const line = `The ${who} couldn't carry on: ${sentence((error as Error).message)}`;
      if (keeper) this.keeperFailed(cardId, line);
      else if (session.role === SEEDER) {
        void this.seederCouldntGoOn(cardId, session, line)
          .catch((e: unknown) => this.log(`Ending the seeder of card ${cardId} failed: ${String(e)}`))
          .finally(() => this.settle(cardId));
        return;
      } else this.addError(cardId, lane, line, ["retry"]);
      this.settle(cardId);
    }
  }

  /** A blind review that waited starts again as Review starts it, with the card's sign-off request and its amendment. */
  private async reviewAgain(cardId: string): Promise<void> {
    try {
      const card = this.requireCard(cardId);
      const amendment = this.openAmendment(card);
      const diff = amendment ? await this.deps.git.diffFile(card.worktreePath!, amendment.base, card.specPath!) : undefined;
      this.review(cardId, diff, { signoff: card.signoffAfterReview });
    } catch (error) {
      if (this.gone(cardId)) return;
      this.endWait(cardId);
      this.db.updateCard(cardId, { signoffAfterReview: false });
      this.addError(cardId, "spec", `The review couldn't start again: ${sentence((error as Error).message)}`, ["review"]);
      this.settle(cardId);
    }
  }

  /**
   * Stop on a waiting card: the wait ends, and the role's own handler for a stopped turn runs, as if the turn had been
   * stopped while it ran.
   */
  private async stopWaiting(cardId: string): Promise<void> {
    const card = this.requireCard(cardId);
    const wait = card.waiting!;
    const name = limitWords(this.hold.standing()?.type);
    this.endWait(cardId);
    if (wait.kind === "limit" && wait.what === "landing") {
      this.addError(cardId, "ship", `Landing was stopped while it waited for the ${name}. Nothing reached main.`, ["retry"]);
    } else if (wait.what === "review") {
      this.onReviewEnded(cardId, { kind: "ok", interrupted: true }, true);
    } else {
      const session = wait.sessionId ? this.db.getSession(wait.sessionId) : undefined;
      if (session) {
        const keeper = session.role === LANE_ROLE.spec && !!card.judging;
        await this.dispatchTurnEnd(cardId, session, keeper, { kind: "ok", interrupted: true }, true, false);
      }
    }
    this.settle(cardId);
  }

  // ---------- turns ----------

  /** What a role's turns need beyond the basics (spec: Session runner). */
  private turnOptions(roleName: string): TurnOptions {
    const turn = ROLE_TURNS[roleName] ?? {};
    return {
      ...(turn.specFormat?.length
        ? { extraInstructions: turn.specFormat.map((file) => this.formatFile(file)).join("\n\n") }
        : {}),
      ...(turn.report ? { outputFormat: turn.report } : {}),
      ...(turn.taskTools ? { taskTools: true } : {}),
      // Turn settings the session isn't told about stay here, out of ROLE_TURNS.
      ...(roleName === SETUP ? { background: true } : {}),
    };
  }

  /**
   * The hive's own tools a role's sessions are offered, from ROLE_TURNS, bound to the card. A turn Park stopped writes
   * nothing through them: they answer in text, as their own refusals do.
   */
  private hiveToolsFor(roleName: string, cardId: string, sessionId: string, card?: CardRow, session?: SessionRow): HiveTools | undefined {
    const names = ROLE_TURNS[roleName]?.tools ?? [];
    if (names.length === 0) return undefined;
    // The idea tools only on the turns you take part in (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md).
    const ideas = !!card && !!session && ideasOffered(card, session);
    // A late call from a turn that outlived Delete's wait finds no card: it's answered as Park's are.
    const parked = () => this.parkedSessions.has(sessionId) || !this.db.getCard(cardId);
    const PARKED = "Not saved: the card was parked.";
    return {
      ...(names.includes("write_brief")
        ? { writeBrief: (brief: Brief) => Promise.resolve(parked() ? PARKED : this.writeBrief(cardId, brief)) }
        : {}),
      ...(names.includes("copy_local_files")
        ? { copyLocalFiles: (paths: string[]) => (parked() ? Promise.resolve(PARKED) : this.copyLocalFiles(cardId, paths)) }
        : {}),
      ...(names.includes("set_mockup")
        ? { setMockup: (input: { page?: string; link?: string }) => Promise.resolve(parked() ? PARKED : this.setMockup(cardId, input)) }
        : {}),
      ...(names.includes("set_status")
        ? {
            setStatus: (input: { status: "ready" | "waiting"; waitingFor?: string }) =>
              Promise.resolve(parked() ? "Not recorded: the card was parked." : this.setStatus(cardId, input)),
          }
        : {}),
      // A read writes nothing, so Park doesn't stop it; it's bound to the card's project and marks the card itself
      // (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, The tools for card roles).
      ...(names.includes("list_cards")
        ? { listCards: () => this.cardRead(cardId, (card) => this.cardList(card.projectId, { cardId })) }
        : {}),
      ...(names.includes("read_card")
        ? { readCard: (input: { card: string }) => this.cardRead(cardId, (card) => this.readCardText(card.projectId, input?.card)) }
        : {}),
      ...(ideas && names.includes("make_idea")
        ? { makeIdea: (input: MakeCardIdeaInput) => this.cardIdeaAnswer(cardId, sessionId, () => this.cardMakeIdea(cardId, sessionId, input)) }
        : {}),
      ...(ideas && names.includes("make_phases")
        ? { makePhases: (input: MakeCardPhasesInput) => this.cardIdeaAnswer(cardId, sessionId, () => this.cardMakePhases(cardId, sessionId, input)) }
        : {}),
      ...(ideas && (names.includes("make_idea") || names.includes("make_phases")) ? { ideasFor: "card" as const } : {}),
    };
  }

  /**
   * A card session's make_idea or make_phases, answered in text: refused unless the card is still there, not parked
   * away from this session, not going to the bin, and still offers ideas to the session's lane; any other refusal is
   * the add's own, "Not done: <reason>" (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md, A call).
   */
  private async cardIdeaAnswer(cardId: string, sessionId: string, work: () => string | Promise<string>): Promise<string> {
    const card = this.db.getCard(cardId);
    // Park sends the card back to Ideas: a call from a session of its earlier start says so.
    if (!card || this.parkedSessions.has(sessionId) || this.parking.has(cardId) || card.lane === "ideas") {
      return "Not done: the card was parked.";
    }
    if (this.binning.has(cardId) || this.hidden(cardId)) return "Not done: the card is going to the bin.";
    const session = this.db.getSession(sessionId);
    if (!session || !ideasOffered(card, session)) return "Not done: the card has moved on.";
    try {
      return await work();
    } catch (error) {
      return `Not done: ${(error as Error)?.message || String(error)}`;
    }
  }

  /**
   * A card session's add refuses an idea this card already made, in any start and from any lane, unless its card is in
   * the bin: the cards this card's chat notes link to, each compared without the origin line and image markers.
   */
  private refuseCardRepeat(cardId: string, ideas: { title?: unknown; text?: unknown }[], phases: boolean): void {
    const linked = new Set<string>();
    for (const event of this.db.eventsOf(cardId, ["chat"], { all: true })) {
      if (typeof event.data?.cardId === "string") linked.add(event.data.cardId);
    }
    const made = [...linked]
      .filter((id) => !this.hidden(id))
      .map((id) => this.db.getCard(id))
      .filter((card): card is CardRow => card !== undefined);
    const trimmed = (words: unknown) => (typeof words === "string" ? words.trim() : "");
    const words = (text: string) => splitImages(text).words;
    ideas.forEach((idea, i) => {
      const title = trimmed(idea?.title);
      const text = words(trimmed(idea?.text));
      if (!made.some((card) => card.ideaTitle === title && words(withoutOriginLine(card.ideaText)) === text)) return;
      throw new HttpError(409, phases
        ? `that idea was already added (phase ${i + 2}, “${title}”). Nothing was added.`
        : "that idea was already added.");
    });
  }

  /** make_idea for a card session: a plain idea in the card's project, waiting for this card when asked. */
  private cardMakeIdea(cardId: string, sessionId: string, input: MakeCardIdeaInput): string {
    this.refuseCardRepeat(cardId, [input], false);
    const card = this.requireCard(cardId);
    const lane = this.db.getSession(sessionId)!.lane;
    const waits = input?.waitsForThisCard === true;
    const made = this.createCard(
      card.projectId, input?.title, withOriginLine(input?.text, card), null, undefined, waits ? cardId : undefined, "tool");
    const what = waits ? "It waits for this card." : "It waits for nothing.";
    this.addNote(cardId, lane, `Made an idea: ${made.title}. ${what}`, made.id);
    return `Made the idea “${made.title}”, id ${made.id}, in Ideas. ${what}`;
  }

  /** make_phases for a card session: this card is phase 1, the phases it gives are 2 and on, the first waiting for it. */
  private async cardMakePhases(cardId: string, sessionId: string, input: MakeCardPhasesInput): Promise<string> {
    const asked = Array.isArray(input?.phases) ? input.phases : [];
    this.refuseCardRepeat(cardId, asked, true);
    const card = this.requireCard(cardId);
    const lane = this.db.getSession(sessionId)!.lane;
    const phases = asked.map((phase) => ({ title: phase?.title, text: withOriginLine(phase?.text, card) }));
    const { cards } = await this.addPhases(card.projectId, null, { phases, waitsFor: cardId }, "tool");
    const total = cards.length + 1;
    cards.forEach((made, i) => {
      const what = i === 0 ? "It waits for this card." : `It waits for phase ${i + 1}.`;
      this.addNote(cardId, lane, `Made phase ${i + 2} of ${total}: ${made.title}. ${what}`, made.id);
    });
    return [
      `Made ${cards.length === 1 ? "1 phase" : `${cards.length} phases`} in Ideas, after this card as phase 1: the ` +
        "first waits for this card, each later one for the one before:",
      ...cards.map((made, i) => `${i + 2}. “${made.title}”, id ${made.id}`),
    ].join("\n");
  }

  /** A card session's list_cards or read_card, answered in text as a chat's are: a failure is "Not done: …". */
  private async cardRead(cardId: string, work: (card: CardRow) => string | Promise<string>): Promise<string> {
    const card = this.db.getCard(cardId);
    if (!card) return "Not done: this card is gone.";
    try {
      return await work(card);
    } catch (error) {
      return `Not done: ${(error as Error)?.message || String(error)}`;
    }
  }

  /** Whether a role's sessions say ready or waiting as their turns end: the three talk lanes' roles. */
  private saysStatus(role: string): boolean {
    return ROLE_TURNS[role]?.tools?.includes("set_status") ?? false;
  }

  private startTurn(cardId: string, sessionId: string, message: string, options: TurnOptions = {}): void {
    // Nothing new starts on a card Delete is stopping for the bin: Restore leaves it to your Retry
    // (docs/specs/2026-12-14-bin-for-deleted-cards.md, Delete). The message is stored first, as for any turn that
    // couldn't start, so that Retry sends this one: a hand-off caught by Delete (a keeper batch, a review to apply) has
    // set the card up for it already.
    if (this.binning.has(cardId)) {
      this.db.updateSession(sessionId, { lastMessage: message });
      this.log(`Not starting a turn of session ${sessionId}: card ${cardId} is going to the bin.`);
      return;
    }
    const card = this.requireCard(cardId);
    let session = this.db.getSession(sessionId)!;
    // The card came back to this session's lane: its next turn opens with the hive's note, once. A command keeps it for
    // the turn after, since it must start its message (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md).
    if (session.backNote && commandWord(message) === null) {
      message = `${session.backNote}\n\n${message}`;
      this.db.updateSession(sessionId, { backNote: null });
      session = this.db.getSession(sessionId)!;
    }
    // No turn starts on a card whose local data is being put back: it starts once that's done, whatever started it.
    // The tester's run waits for it already.
    const back = session.role === TESTER ? undefined : this.putBacks.get(cardId);
    if (back) {
      this.afterPutBack(cardId, back, () => {
        try {
          this.startTurn(cardId, sessionId, message, options);
        } catch (error) {
          const who = this.whoOf(this.requireCard(cardId), session);
          this.addError(cardId, session.lane, `The ${who} couldn't start: ${sentence((error as Error).message)}`, ["retry"]);
        }
      }, () => this.stopTurnBeforeStart(cardId, sessionId));
      return;
    }
    const { background, origin = "hive", resumedAfterRestart, ...turnOptions } = options;
    // The spec reviewer's report and a background setup's working are for the hive, not for the chat.
    const quiet = session.role === SPEC_REVIEWER || !!background;
    // A spec keeper turn speaks in the lane the card is in, as the keeper, not in Spec's chat as the writer.
    const keeper = session.role === LANE_ROLE.spec && !!card.judging;
    const chatLane = keeper ? card.lane : session.lane;
    const author: ChatAuthor = keeper ? "spec-keeper" : AUTHOR[session.role] ?? "hive";
    const hiveTools = this.hiveToolsFor(session.role, cardId, sessionId, card, session);
    // The tester's own headless browser, and none of the person's MCP servers (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
    const browser = ROLE_TURNS[session.role]?.browser
      ? { mcp: { browser: browserServer(this.testerRuns.get(cardId)?.output ?? join(tmpdir(), "hive-tester-output")) }, strictMcp: true }
      : {};
    // The project's rules for this role ride after everything else the role gets; with none, the request is as before.
    const rules = rulesBlock(this.rulebookOf(card.projectId), session.role);
    if (rules) turnOptions.extraInstructions = [turnOptions.extraInstructions, rules].filter(Boolean).join("\n\n");
    // Stored first: Retry after a turn that couldn't start sends this message again.
    this.db.updateSession(sessionId, { lastMessage: message });
    // Resolved before the turn is marked running, so a broken role file leaves no running turn behind.
    const role = this.deps.role(session.role);
    // While the plan's limit holds, a hands-off turn waits with its message stored, and starts when the limit lifts
    // (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, Holding back new turns). The blind review is held
    // back in review(), before its session exists.
    if (!background && session.role !== SPEC_REVIEWER && this.hold.standing() && this.waitsOnApi(card, session)) {
      this.holdBack(cardId, session, chatLane, "turn");
      return;
    }
    // The turn's row, for the session's feed: who started it, and the role it rides as in another role's session.
    const turnRow = this.startTurnRow(cardId, sessionId, origin, this.turnLabel(card, session, !!resumedAfterRestart));
    this.db.updateSession(sessionId, { turnRunning: true });
    this.withdrawn.delete(sessionId);
    if (!background) {
      // A talk session's ready or waiting speaks for the turn that said it, so the next one starts without it
      // (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, What it's stored as). A keeper turn isn't its talk, and
      // a command's turn keeps it: only a set_status during it replaces it (docs/specs/2026-12-14-commands-in-all-chats.md).
      if (!keeper && this.saysStatus(session.role) && card.turnStatus && commandWord(message) === null) {
        this.db.updateCard(cardId, { turnStatus: null });
      }
      this.setState(cardId, "working");
      this.deps.hub.emit({ type: "turn.started", cardId });
    }
    this.pulse.now(cardId, sessionId);

    // A late write lands only on a card that's still there: not one being deleted, parked away from, or in the bin.
    const writesBack = () => !this.deleting.has(cardId) && !this.parkedSessions.has(sessionId) && !!this.db.getCard(cardId);
    let turn: RunningTurn;
    try {
      turn = this.deps.runner.start(
        {
          sessionId,
          resume: session.existsYet,
          cwd: card.worktreePath!,
          role,
          message,
          ...(hiveTools ? { hiveTools } : {}),
          ...browser,
          ...turnOptions,
          testCommand: turnTestCommand(card),
        },
        {
          // A turn Park stopped writes nothing more, however late: the card it would write to has started over
          // (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, Park, step by step).
          onTextDelta: (text) => {
            if (this.parkedSessions.has(sessionId)) return;
            if (!quiet) this.deps.hub.emit({ type: "chat.delta", cardId, text });
            this.deps.hub.emit({ type: "session.delta", cardId, sessionId, text });
          },
          onTextBlock: (text) => {
            // An interrupted turn of a card being deleted, or already in the bin, may still flush a block: there's no
            // card to write it to.
            if (!quiet && writesBack()) {
              this.addChat(cardId, chatLane, author, text);
            }
          },
          onActivity: (text) => {
            if (this.parkedSessions.has(sessionId)) return;
            if (!background) this.deps.hub.emit({ type: "chat.activity", cardId, text });
            this.deps.hub.emit({ type: "session.activity", cardId, sessionId, text });
          },
          onMessage: () => {
            if (writesBack()) this.pulse.touch(cardId, sessionId);
          },
          // Only the developer's list is shown (docs/specs/2026-11-28-build-lane-checklist.md).
          onChecklist: (change) => {
            if (session.role === LANE_ROLE.build && writesBack()) {
              this.changeChecklist(cardId, change);
            }
          },
          onSessionCreated: () => this.db.updateSession(sessionId, { existsYet: true }),
          canUseTool: (toolName, input, signal) => this.canUseTool(cardId, session, toolName, input, signal),
        },
      );
    } catch (error) {
      // The turn never started: take its mark back, the way a turn's normal end does. No error line: callers report it.
      // It never started, so it used nothing.
      this.endTurnRow(cardId, turnRow.id, `failed: ${error instanceof Error ? error.message : String(error)}`, NO_USAGE);
      this.db.updateSession(sessionId, { turnRunning: false });
      if (!background) this.settle(cardId);
      this.pulse.now(cardId, sessionId);
      throw error;
    }
    this.turns.set(sessionId, turn);
    // A turn on the session is moving on from a turn that hit the limit: its pending retry goes
    // (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, What clears it).
    if (this.db.getSession(sessionId)?.retryOnLift) this.db.updateSession(sessionId, { retryOnLift: null });
    if (session.lane === "spec") this.refreshSpec(cardId);
    if (session.role === SETUP || session.role === SEEDER) {
      // An install prompt or a server that never returns mustn't hang setup, and Build with it; nor the seeder, and Try
      // it with it. They share the limit (docs/specs/2026-12-03-test-data-for-try-it.md, The seeder's turn).
      const timer = setTimeout(() => {
        if (this.turns.get(sessionId) !== turn) return;
        this.timedOut.add(sessionId);
        void turn.interrupt();
      }, this.deps.setupLimitMs ?? 10 * 60_000);
      timer.unref?.();
      this.setupTimers.set(sessionId, timer);
    }

    const ended = turn.done
      .catch((error: unknown): TurnOutcome => ({
        kind: "error",
        message: error instanceof Error ? error.message : String(error),
      }))
      .then(async (outcome) => {
        if (this.turns.get(sessionId) === turn) this.turns.delete(sessionId);
        // Before the deleting card's early return: an update that may find no row, once the card's rows are gone.
        this.endTurnRow(
          cardId, turnRow.id, turnOutcomeLine(outcome, this.stopping.has(sessionId), !!turnOptions.outputFormat),
          outcome.usage ?? null, outcome.testMs ?? null,
        );
        // A card being deleted, or one already in the bin (a turn that outlived Delete's wait): nothing is written back,
        // only this turn's bookkeeping goes. A binned card's session stays marked running, so Restore gives its cut-off line.
        if (this.deleting.has(cardId) || !this.db.getCard(cardId)) return this.standDown(cardId, sessionId);
        // A turn Park stopped: its row and usage are stored, and nothing else of it reaches the card.
        if (this.parkedSessions.has(sessionId)) return this.parkedTurnEnded(session, keeper, outcome);
        const stopped = this.stopping.delete(sessionId);
        this.db.updateSession(sessionId, { turnRunning: false });
        this.pulse.now(cardId, sessionId);
        this.dropOpenPending(cardId, sessionId);
        const withdrew = this.withdrawn.delete(sessionId);
        // The tester's run ends with its turn, however it ends, before the round can land or the turn wait for Claude's
        // API: no app runs in Check outside a tester turn (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
        if (session.role === TESTER) {
          await this.endTesterRun(cardId, outcome.kind === "ok" && !outcome.interrupted && !stopped);
          if (this.deleting.has(cardId) || !this.db.getCard(cardId)) return;
        }

        // A hands-off turn that hit the plan's limit, or a passing API failure, waits instead of failing: its role's
        // handler doesn't run, so nothing it would clear is cleared (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md).
        const handsOff = !background && this.waitsOnApi(this.requireCard(cardId), session);
        const apiError = !stopped && outcome.kind === "error" ? outcome.apiError : undefined;
        let ended = outcome;
        let waits = false;
        if (handsOff && (apiError?.kind === "limit" || apiError?.kind === "passing")) {
          const gaveUp = this.waitOrStop(cardId, session, chatLane, apiError);
          if (gaveUp === null) waits = true;
          else ended = { ...(outcome as Extract<TurnOutcome, { kind: "error" }>), line: gaveUp };
        } else if (handsOff) {
          // A turn that ended without an API failure ends any wait it carried on from.
          this.endWait(cardId);
          this.hold.turnEndedWithoutLimit();
        } else {
          // A retried turn that stopped being hands-off meanwhile (you took its amendment over) ends its wait too.
          const wait = this.db.getCard(cardId)?.waiting;
          if (wait?.kind === "api" && wait.sessionId === sessionId) this.endWait(cardId);
          if (apiError?.kind === "limit" && outcome.kind === "error") {
            ended = { ...outcome, line: this.plainLimitLine(this.requireCard(cardId), session, apiError) };
            // A talk or setup turn ends as before, but sets the one hold quietly and leaves a pending retry, run once the
            // limit lifts (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, When a talk turn hits the limit).
            const limit = apiError.limit ?? { type: "unknown", resetsAt: null };
            this.hold.hit({ type: limit.type, resetsAt: limit.resetsAt, cardId, quiet: true });
            // The seeder gets no pending retry: one would stop the app under you once the limit lifted
            // (docs/specs/2026-12-03-test-data-for-try-it.md, Key decisions).
            if (session.role !== SEEDER) this.db.updateSession(sessionId, { retryOnLift: new Date().toISOString() });
          }
        }
        // A message a hook blocked never reached the session: the line says so, and names the role.
        if (!stopped && ended.kind === "error" && ended.blockedByHook !== undefined && !ended.line) {
          ended = { ...ended, line: hookBlockedLine(this.whoOf(this.requireCard(cardId), session), ended.blockedByHook) };
        }
        // Before the role's handler, which may sign the card off by itself: a talk turn that failed or stopped leaves no
        // status, and a spec writer's `waiting` ends the hive's own sign-off
        // (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The hive's own sign-off).
        if (!waits && !keeper && this.saysStatus(session.role)) {
          const clean = ended.kind === "ok" && !ended.interrupted && !stopped && !withdrew;
          if (!clean) this.clearTurnStatus(cardId);
          else if (session.role === LANE_ROLE.spec) this.waitingEndsSignoff(cardId);
        }
        if (!waits) await this.dispatchTurnEnd(cardId, session, keeper, ended, stopped, withdrew);
        // The designer may have changed the folder's files without naming a new mockup (exports copied in beside a
        // link, pages removed), so the page's file list and Good's hints are read again once its turn ends.
        if (session.role === LANE_ROLE.mockup) this.emitMockup(cardId);

        if (!background) this.deps.hub.emit({ type: "chat.activity", cardId, text: null });
        // A handler above may have started the next turn (a review's findings go straight to the spec writer), or a
        // move the hive makes on its own (an auto sign-off): turn.ended then would tell the page nothing runs.
        this.settle(cardId);
        if (this.requireCard(cardId).specPath) this.refreshSpec(cardId);

        // The follow-ups run a group at a time: the words up to a command joined, then the command alone, each starting
        // the next turn when the one before ends (docs/specs/2026-12-14-commands-in-all-chats.md, A turn of its own).
        const queue = this.followUps.get(sessionId);
        const next = queue ? takeFollowUp(queue) : null;
        if (next) {
          if (next.rest.length) this.followUps.set(sessionId, next.rest);
          else this.followUps.delete(sessionId);
          // Delete stopped the turn your message was meant to follow: no turn starts, so its first group is kept for
          // your Retry, and the line says how many came after it, since a command can't be joined to them.
          if (this.binning.has(cardId)) {
            this.followUps.delete(sessionId);
            this.holdFollowUp(cardId, session, next.message, next.rest.length);
          } else {
            try {
              this.startTurn(cardId, sessionId, next.message, { ...this.turnOptions(session.role), origin: "you" });
            } catch (error) {
              this.addError(cardId, session.lane, `Your last message couldn't be sent: ${(error as Error).message}`, []);
            }
          }
        }
      })
      // Nothing thrown while handling a turn's end may become an unhandled rejection, which would stop the hive.
      .catch((error: unknown) => this.log(`Handling the end of a turn on card ${cardId} failed: ${String(error)}`));
    // Delete waits for the turns it stopped to have ended, their stopped lines written, before it bins the card.
    this.turnEnds.set(sessionId, ended);
    void ended.finally(() => {
      if (this.turnEnds.get(sessionId) === ended) this.turnEnds.delete(sessionId);
    });
  }

  /**
   * A message that missed a turn Delete stopped: no turn starts for a card going to the bin, so it's kept, and a line
   * on its lane says it wasn't sent. Where Retry sends the session's last message again (the lane's own chat in Refine,
   * Mockup and Spec, and the developer), it becomes that message and the line offers Retry; elsewhere Retry starts
   * something else, so the line only says so (docs/specs/2026-12-14-bin-for-deleted-cards.md).
   */
  private holdFollowUp(cardId: string, session: SessionRow, message: string, later = 0): void {
    const card = this.requireCard(cardId);
    const own = session.lane === card.lane && LANE_ROLE[card.lane] === session.role;
    const plain = !card.judging && !this.amending(card) && !card.reviewApplying;
    const resends = own && plain && ["refine", "mockup", "spec", "build"].includes(card.lane);
    const deleted = "the card was deleted before the turn ended.";
    if (!resends) {
      return this.addNote(cardId, session.lane, `Your ${later ? "messages weren't" : "message wasn't"} sent: ${deleted}`);
    }
    // A command runs as a turn of its own, so Retry sends the first group alone; the rest are named, never dropped
    // without a word (docs/specs/2026-12-14-commands-in-all-chats.md, A turn of its own).
    const rest = later === 0 ? ""
      : later === 1 ? " The message after it wasn't sent either: send it again once Retry's turn has ended."
      : ` The ${later} messages after it weren't sent either: send them again once Retry's turn has ended.`;
    this.db.updateSession(session.id, { lastMessage: message });
    this.addError(cardId, session.lane, `Your message wasn't sent: ${deleted} Retry sends it.${rest}`, ["retry"]);
  }

  /** A turn's end, to its role's handler; a hands-off turn's stopped wait goes the same way (stopWaiting). */
  private async dispatchTurnEnd(
    cardId: string, session: SessionRow, keeper: boolean, outcome: TurnOutcome, stopped: boolean, withdrew: boolean,
  ): Promise<void> {
    if (session.role === SPEC_REVIEWER) this.onReviewEnded(cardId, outcome, stopped);
    else if (session.role === LANE_ROLE.plan) await this.onPlannerEnded(cardId, outcome, stopped);
    else if (session.role === LANE_ROLE.build) await this.onDeveloperEnded(cardId, session, outcome, stopped);
    else if (session.role === LANE_ROLE.check) this.onReviewerEnded(cardId, outcome, stopped);
    else if (session.role === TESTER) this.onTesterEnded(cardId, outcome, stopped);
    else if (session.role === SETUP) this.onSetupEnded(cardId, session.id, outcome, stopped);
    else if (session.role === SEEDER) await this.onSeederEnded(cardId, session, outcome, stopped);
    else if (keeper) await this.onKeeperEnded(cardId, outcome, stopped);
    else if (session.role === LANE_ROLE.spec && this.amending(this.requireCard(cardId))) {
      await this.onAmendmentEnded(cardId, outcome, stopped, withdrew);
    } else if (session.role === LANE_ROLE.spec && this.requireCard(cardId).reviewApplying) {
      this.onWriterEnded(cardId, outcome, stopped, withdrew);
    } else if (outcome.kind === "error" && !stopped) {
      this.addError(cardId, session.lane, outcome.line ?? outcome.message, ["retry"]);
    }
  }

  /**
   * The label of a turn in the session's feed: the role it rides as in the spec writer's session, or the review findings
   * it applies, worked out from what the card holds as the turn starts.
   */
  private turnLabel(card: CardRow, session: SessionRow, resumed: boolean): string | null {
    let label: string | null = null;
    if (session.role === LANE_ROLE.spec) {
      const amendment = this.amending(card);
      if (card.judging?.kind === "send-back") label = "Feedback reader · Send back";
      else if (card.judging) label = KEEPER_TURN_LABEL[card.judging.kind];
      else if (amendment) label = `Spec amender · Amendment ${amendment.n}`;
      else if (card.reviewApplying) label = "Review findings";
    }
    if (resumed) label = label ? `${label} · resumed after a restart` : "Resumed after a restart";
    return label;
  }

  /** Who started the session's last turn, so Retry sends its message again as theirs. */
  private lastOrigin(sessionId: string): TurnOrigin {
    return this.db.lastTurnFor(sessionId)?.origin ?? "hive";
  }

  /**
   * A message for the session: it joins the running turn, or waits for it to end, or starts a new turn. A session whose
   * turn hit the limit and waits to run again keeps it for that retry while the limit holds
   * (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, A message meanwhile).
   */
  private deliver(cardId: string, sessionId: string, message: string): void {
    const running = this.turns.get(sessionId);
    const session = this.db.getSession(sessionId)!;
    const role = session.role;
    const hold = this.hold.standing();
    if (!running && !session.turnRunning && session.retryOnLift && hold) {
      this.db.updateSession(sessionId, {
        lastMessage: session.lastMessage ? `${session.lastMessage}\n\n${message}` : message,
      });
      this.addNote(cardId, session.lane, heldMessageLine(hold));
      // Home's entry reads the lane's last line, which is no longer the limit line: card.updated has it fetch again.
      this.emitCard(cardId);
      return;
    }
    if (!running) return this.startTurn(cardId, sessionId, message, { ...this.turnOptions(role), origin: "you" });
    // A command never joins a running turn: only a message that starts a turn surely runs as one. Whatever comes after
    // it waits behind it, so the order holds (docs/specs/2026-12-14-commands-in-all-chats.md, A turn of its own).
    const queued = this.followUps.get(sessionId) ?? [];
    if (commandWord(message) === null && queued.length === 0 && running.push(message)) return;
    this.followUps.set(sessionId, [...queued, message]);
  }

  private async canUseTool(
    cardId: string, session: SessionRow, toolName: string, input: Record<string, unknown>, signal: AbortSignal,
  ): Promise<ToolDecision> {
    // A turn Park stopped opens no question and runs no tool: it's to end (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md).
    if (this.parkedSessions.has(session.id)) return { behavior: "deny", message: "The card was parked.", interrupt: true };
    if (toolName.startsWith("mcp__hive__")) return { behavior: "allow", updatedInput: input };
    if (session.role === TESTER && toolName.startsWith("mcp__browser__")) return { behavior: "allow", updatedInput: input };
    // A card being deleted has nobody to ask, and no row to hang a question on.
    if (this.hidden(cardId)) return { behavior: "deny", message: "The card is being deleted.", interrupt: true };
    if (session.role === SPEC_REVIEWER && toolName === "AskUserQuestion") {
      return { behavior: "deny", message: "A blind reviewer has nobody to ask. Put the question in a finding instead." };
    }
    if (session.role === SETUP && toolName === "AskUserQuestion") {
      return { behavior: "deny", message: "Setup runs in the background with nobody to ask. Decide, and say what you decided in your notes." };
    }
    // Try it waits for the seeder, so it decides (docs/specs/2026-12-03-test-data-for-try-it.md, Key decisions).
    if (session.role === SEEDER && toolName === "AskUserQuestion") {
      return {
        behavior: "deny",
        message: `The seeder has nobody to ask, and ${session.lane === "check" ? "Check's tester" : "Try it"} waits for you. ` +
          "Decide, and say what you decided in your summary, or report blocked saying what you made.",
      };
    }
    // An app running with nobody watching mustn't wait on a person (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
    if (session.role === TESTER && toolName === "AskUserQuestion") {
      return {
        behavior: "deny",
        message: "The tester has nobody to ask. Mark the bullet cant-verify with why, or report a spec issue, and carry on.",
      };
    }
    // The keeper's turns are hands-off, though its session's lane is Spec (docs/specs/2026-11-28-spec-keeper.md).
    if (session.role === LANE_ROLE.spec && toolName === "AskUserQuestion" && this.db.getCard(cardId)?.judging) {
      return {
        behavior: "deny",
        message: "As the spec keeper you have nobody to ask. Put it in the judgment as changes-signoff, or report blocked.",
      };
    }

    // A question the spec writer asks while it applies a review gets no Chat about this: chatting would let the apply
    // turn end with the decision open (docs/specs/2026-11-29-chat-about-this.md).
    const current = this.db.getCard(cardId);
    const duringReview = session.role === LANE_ROLE.spec && !!current?.reviewApplying;
    // It also offers Send & sign off, when Sign off would be yours: an open amendment you haven't taken over signs off
    // on its own anyway (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md, Which questions offer it).
    const offersSignoff = toolName === "AskUserQuestion" && duringReview && current?.lane === "spec" && !current.judging &&
      this.signoffIsYours(current);
    const item: PendingItem =
      toolName === "AskUserQuestion"
        ? {
            id: randomUUID(), kind: "question", questions: toQuestions(input.questions),
            ...(duringReview ? { duringReview: true } : {}),
            ...(offersSignoff ? { offersSignoff: true } : {}),
          }
        : { id: randomUUID(), kind: "permission", toolName, detail: JSON.stringify(input).slice(0, 500) };
    this.db.insertPending({ item, cardId, sessionId: session.id });
    // Asking you ends a Review & sign off request, whichever session asks: plain code reads the pending row, never prose
    // (docs/specs/2026-11-29-review-sign-off.md). A question that offers Send & sign off leaves the request to its
    // answer, and the card itself asks, so it writes no note. The note says so only where Sign off really becomes yours:
    // an open amendment you haven't taken over still signs off on its own once the review is fresh.
    const asked = this.db.getCard(cardId);
    if (!offersSignoff && asked?.signoffAfterReview) {
      this.db.updateCard(cardId, { signoffAfterReview: false });
      if (this.signoffIsYours(asked)) this.addNote(cardId, "spec", "The spec writer asked you, so Sign off is yours.");
      this.refreshSpec(cardId);
    }
    // A ready or waiting said before the question no longer holds: the session says it again once you've answered
    // (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, What it's stored as).
    if (asked?.turnStatus) this.db.updateCard(cardId, { turnStatus: null });
    this.deps.hub.emit({ type: "pending.updated", cardId, pending: item });
    this.setState(cardId, "needs-you");

    let answer: AnswerBody;
    try {
      answer = await new Promise<AnswerBody>((resolve, reject) => {
        this.waiters.set(item.id, { resolve });
        if (signal.aborted) reject(new Error("aborted"));
        else signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    } catch {
      this.waiters.delete(item.id);
      this.withdrawn.add(session.id);
      // Stop, or any other abort, closes the question it cut off: with the waiter gone, the turn's end would leave the
      // row open and every move refused (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md, The Stop
      // fix). Park and Delete close it themselves, so History keeps what was never answered.
      const row = this.db.getPending(item.id);
      if (row && !row.answered && !this.parking.has(cardId) && !this.binning.has(cardId)) {
        this.db.setPendingAnswer(item.id, { withdrawn: true });
        this.deps.hub.emit({ type: "pending.updated", cardId, pending: null });
      }
      return { behavior: "deny", message: "The question was withdrawn.", interrupt: true };
    }

    // Chat about this: the question closes unanswered, and your words come back as its result. No interrupt, so the
    // turn carries on: a hands-off session doesn't end without its report, and a chat lane's turn replies to you.
    // Images in your words go in a message right after (Hive.answer, chatAbout): the result says they're coming.
    // Chat about this's press in a talk lane: the turn says it's listening and ends; your words come as a new message.
    if (item.kind === "question" && isTalk(answer)) {
      return { behavior: "deny", message: talkResult() + sayWaiting("talk") };
    }
    if (item.kind === "question" && isChat(answer)) {
      const wording = this.chatWording(cardId, session.lane);
      return { behavior: "deny", message: chatResult(imagesLater(answer.chat), wording) + sayWaiting(wording) };
    }
    if (item.kind === "question" && isAnswers(answer)) {
      return { behavior: "allow", updatedInput: { ...input, answers: answersWithImagesLater(answer.answers) } };
    }
    return "allow" in answer && answer.allow
      ? { behavior: "allow", updatedInput: input }
      : { behavior: "deny", message: "The person declined this action." };
  }

  /** A turn that ended with a question still open (stopped, or failed) leaves nothing waiting on it. */
  private dropOpenPending(cardId: string, sessionId: string): void {
    const open = this.db.openPendingFor(cardId);
    if (open && open.sessionId === sessionId && this.waiters.has(open.id)) {
      this.waiters.delete(open.id);
      this.withdrawn.add(sessionId);
      this.db.setPendingAnswer(open.id, { withdrawn: true });
      this.deps.hub.emit({ type: "pending.updated", cardId, pending: null });
    }
  }

  private writeBrief(cardId: string, brief: Brief): string {
    const clean: Brief = {
      title: brief.title.trim(),
      problem: brief.problem.trim(),
      whoItsFor: brief.whoItsFor.trim(),
      whatDoneLooksLike: brief.whatDoneLooksLike,
      outOfScope: brief.outOfScope,
      openPoints: brief.openPoints,
    };
    if (!clean.title || !clean.problem) return "Not saved: title and problem are required.";
    this.db.updateCard(cardId, { brief: clean, title: clean.title });
    this.db.addEvent(cardId, "brief", clean, randomUUID());
    this.deps.hub.emit({ type: "brief.updated", cardId, brief: clean });
    this.emitCard(cardId);
    return "The brief is saved and shown next to the chat.";
  }

  /**
   * set_status (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The tool): what the talk lane's session says
   * as its turn ends, stored on the card for Home and the card page. It never moves the card. Answers in text and never
   * throws, like write_brief. A keeper turn rides in the spec writer's session and isn't its talk, so it isn't recorded.
   */
  private setStatus(cardId: string, input: { status?: unknown; waitingFor?: unknown }): string {
    const card = this.db.getCard(cardId);
    if (!card) return "Not recorded: the card is gone.";
    if (card.judging) return "Not recorded during a keeper turn.";
    const status = input?.status;
    if (status !== "ready" && status !== "waiting") return "Not recorded: status must be ready or waiting.";
    let turnStatus: TurnStatus = { status: "ready", waitingFor: null };
    if (status === "waiting") {
      const words = typeof input.waitingFor === "string" ? oneLine(input.waitingFor, STATUS_WORDS_MAX) : "";
      if (!words) return "Not recorded: say what you're waiting for in waitingFor.";
      turnStatus = { status: "waiting", waitingFor: words };
    }
    this.db.updateCard(cardId, { turnStatus });
    this.emitCard(cardId);
    return turnStatus.status === "ready"
      ? "Recorded: ready. The person sees it once your turn ends."
      : `Recorded: waiting for ${turnStatus.waitingFor}. The person sees it once your turn ends.`;
  }

  // ---------- the mockup (docs/specs/2026-11-28-mockup-lane-and-designer-role.md) ----------

  /**
   * set_mockup: names the card's current mockup. A page must be an existing .html file whose real path lies inside
   * the card's folder; a link must be https. Answers in text and never throws, like write_brief.
   */
  private setMockup(cardId: string, input: { page?: string; link?: string }): string {
    const card = this.db.getCard(cardId);
    if (!card || card.lane !== "mockup" || !card.mockup || !card.worktreePath) {
      return "Not saved: the card isn't in Mockup any more.";
    }
    const page = typeof input?.page === "string" && input.page.trim() ? input.page.trim() : null;
    const link = typeof input?.link === "string" && input.link.trim() ? input.link.trim() : null;
    if ((page === null) === (link === null)) return "Not saved: set exactly one of page and link.";
    const { folder } = card.mockup;
    let current: MockupRef;
    if (link !== null) {
      let url: URL;
      try {
        url = new URL(link);
      } catch {
        return `Not saved: ${link} isn't a URL.`;
      }
      if (url.protocol !== "https:") return "Not saved: a link must start with https://.";
      current = { kind: "link", url: url.href };
    } else {
      if (!page!.toLowerCase().endsWith(".html")) return `Not saved: the page must be an .html file in ${folder}/.`;
      const worktree = card.worktreePath;
      let realFolder: string;
      let realPage: string;
      try {
        realFolder = realpathSync(join(worktree, folder));
        realPage = realpathSync(resolve(worktree, page!));
      } catch {
        return `Not saved: ${page} doesn't exist. Write the page in ${folder}/ first.`;
      }
      if (!realPage.startsWith(realFolder + sep)) return `Not saved: the page must be inside ${folder}/.`;
      if (!statSync(realPage).isFile()) return `Not saved: ${page} isn't a file.`;
      // Stored as the page's path within the folder as it really is, so `..` or a symlink can't make it point elsewhere.
      current = { kind: "pages", page: `${folder}/${relative(realFolder, realPage).split(sep).join("/")}` };
    }
    this.db.updateCard(cardId, { mockup: { ...card.mockup, current } });
    this.emitMockup(cardId);
    return `The Mockup panel now opens ${current.kind === "pages" ? current.page : current.url}.`;
  }

  /** The card's mockup for the page: what's stored, with the folder's files read now. */
  private mockupInfo(card: CardRow): MockupInfo | null {
    return card.mockup ? { ...card.mockup, files: this.mockupFiles(card) } : null;
  }

  /** The mockup folder's files, relative to it: [] once the folder or the worktree is gone. */
  private mockupFiles(card: CardRow): string[] {
    if (!card.mockup || !card.worktreePath) return [];
    return listMockupFiles(join(card.worktreePath, card.mockup.folder));
  }

  private emitMockup(cardId: string): void {
    const mockup = this.mockupInfo(this.requireCard(cardId));
    if (mockup) this.deps.hub.emit({ type: "mockup.updated", cardId, mockup });
  }

  /**
   * A file of the card's mockup to serve: the folder, and the file's path within it. 404 for no card, no mockup or
   * no worktree, a dot segment, a missing file, or a real path outside the folder.
   */
  mockupFile(cardId: string, path: string): { root: string; file: string } {
    const notFound = new HttpError(404, "No such file in the mockup.");
    const card = this.db.getCard(cardId);
    if (!card?.mockup || !card.worktreePath) throw notFound;
    const segments = path.split("/");
    if (!path || segments.some((s) => s === "" || s.startsWith(".") || s.includes("\\") || s.includes("\0"))) throw notFound;
    let root: string;
    let real: string;
    try {
      root = realpathSync(join(card.worktreePath, card.mockup.folder));
      real = realpathSync(join(root, ...segments));
      if (!statSync(real).isFile()) throw notFound;
    } catch {
      throw notFound;
    }
    if (!real.startsWith(root + sep)) throw notFound;
    return { root, file: relative(root, real) };
  }

  // ---------- the spec on disk ----------

  /** A lane's chat as `you:` / `<label>:` lines, without the hive's notes, for a later role's first message. */
  private chatTranscript(cardId: string, lane: Lane, label: string): string {
    return this.db
      .chatFor(cardId, lane)
      .filter((c): c is Extract<ChatItem, { kind: "message" }> => c.kind === "message" && c.from !== "hive")
      .map((c) => `${c.from === "you" ? "you" : label}: ${c.text}`)
      .join("\n\n");
  }

  private designerFirstMessage(cardId: string): string {
    const card = this.requireCard(cardId);
    const project = this.db.getProject(card.projectId)!;
    const folder = card.mockup!.folder;
    return [
      `The idea for this card, in the project ${project.name}:`,
      "",
      `Title: ${card.ideaTitle}`,
      "",
      `The idea: ${card.ideaText}`,
      "",
      "The brief the product owner wrote with the person:",
      "",
      briefText(card.brief),
      "",
      "The Refine chat:",
      "",
      this.chatTranscript(cardId, "refine", "product owner") || "(empty)",
      "",
      `The mockup's folder is ${folder}/, relative to your working folder. It's empty, and it's the only place you ` +
        "write.",
      "",
      "Open with a first mockup: write its HTML pages in that folder, then name the page to open with set_mockup.",
    ].join("\n");
  }

  /**
   * Good · on to Mockup for a card that went back to Refine after its mockup: the designer carries on, told what
   * happened and the brief as it now reads (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md).
   */
  private designerResumeMessage(cardId: string): string {
    const card = this.requireCard(cardId);
    const back = this.db.eventsOf(cardId, ["go-back"]).filter((e) => e.data?.to === "refine").at(-1)?.data ?? {};
    return [
      [
        "The person sent the card back to Refine after your mockup, and has now said Good · on to Mockup again.",
        ...(back.specDropped ? ["The spec writer's draft spec was dropped."] : []),
        ...(back.keepUndone ? ["The earlier Keep was undone: the mockup's pages are in its folder, uncommitted."] : []),
      ].join(" "),
      "",
      "The brief now reads:",
      "",
      briefText(card.brief),
      "",
      "Carry on from the mockup you have, and say what the brief's changes mean for it.",
    ].join("\n");
  }

  /**
   * Your own words from the earlier Spec visits of this start: your messages, comments and answers, in order, as a
   * section of the new spec writer's first message; none on a first visit. An answer names the question it answers.
   * The dropped writer's own text stays out (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md).
   */
  private earlierSpecWords(cardId: string): string[] {
    const yours = this.db.chatFor(cardId, "spec")
      .filter((c): c is Extract<ChatItem, { kind: "message" }> => c.kind === "message" && c.from === "you");
    if (yours.length === 0) return [];
    const asked = new Map<string, string>();
    for (const row of this.db.answeredPendingFor(cardId)) {
      if (row.item.kind !== "question" || this.db.getSession(row.sessionId)?.lane !== "spec") continue;
      const answers = (row.answer as { answers?: Record<string, string> } | null)?.answers;
      if (!answers || typeof answers !== "object") continue;
      const pairs = Object.entries(answers).map(([question, answer]) => `Asked: ${question}\nAnswered: ${answer}`);
      asked.set(summarizeAnswers(answers), pairs.join("\n"));
    }
    return [
      "What the person told an earlier spec writer on this card:",
      "",
      yours.map((c) => asked.get(c.text) ?? c.text).join("\n\n"),
      "",
      "These are the person's own words from a draft spec that was dropped when the card went back. Honour them as " +
        "earlier decisions unless the brief or the mockup has changed them.",
      "",
    ];
  }

  /** What the spec writer is told about the mockup, by case (Design, The spec writer's first message). */
  private mockupParagraph(card: CardRow): string {
    const mockup = card.mockup;
    if (!mockup) return "The person skipped Mockup, so there's no mockup.";
    const { folder, current, kept } = mockup;
    if (!current) return "The person went on without a mockup. Go by the chat for the look.";
    if (current.kind === "pages") {
      return kept
        ? `The mockup is HTML pages in ${folder}/, and the page the person approved is ${current.page}. They're ` +
            "committed and land with the card. Read them, and point the spec at them as the look."
        : `The mockup is HTML pages in ${folder}/, opening at ${current.page}. The person didn't keep it: ` +
            `${UNKEPT_FOR_THE_SPEC}`;
    }
    return kept
      ? `The mockup is a link the person made elsewhere, such as in Claude Design: ${current.url}. You can't open it, ` +
          "since it needs the person's login. Go by the designer's summary of the look in the Mockup chat, and by the " +
          `README.md and any exported files in ${folder}/, which are committed and land with the card.`
      : `The mockup is a link the person made elsewhere, such as in Claude Design: ${current.url}. You can't open it. ` +
          "Go by the designer's summary of the look in the Mockup chat, and by any exported files in " +
          `${folder}/. The person didn't keep the mockup: ${UNKEPT_FOR_THE_SPEC}`;
  }

  /**
   * What the planner, the developer and the reviewer are told about a mockup you didn't keep, while its files are in
   * the worktree: they can be read and built from, and never land. One paragraph, or none.
   */
  private unkeptMockupNote(card: CardRow): string[] {
    if (card.mockup?.kept !== false || this.mockupFiles(card).length === 0) return [];
    return [
      `The card's mockup is in ${card.mockup.folder}/. The person didn't keep it, so git ignores the folder and it ` +
        "never lands on main. Its files can be read, run and built from where the spec says so. Don't change, commit " +
        "or move the folder, and let nothing that lands need it.",
    ];
  }

  private specFirstMessage(cardId: string, specPath: string): string {
    const card = this.requireCard(cardId);
    const project = this.db.getProject(card.projectId)!;
    const mockupChat = card.mockup
      ? ["The Mockup chat:", "", this.chatTranscript(cardId, "mockup", "designer") || "(empty)", ""]
      : [];
    return [
      `The idea for this card, in the project ${project.name}:`,
      "",
      `Title: ${card.ideaTitle}`,
      "",
      `The idea: ${card.ideaText}`,
      "",
      "The brief the product owner wrote with the person:",
      "",
      briefText(card.brief),
      "",
      "The Refine chat:",
      "",
      this.chatTranscript(cardId, "refine", "product owner") || "(empty)",
      "",
      ...mockupChat,
      "The mockup:",
      "",
      this.mockupParagraph(card),
      "",
      ...this.earlierSpecWords(cardId),
      `Write the whole spec to ${specPath}, relative to your working folder, in one go, following the spec format in ` +
        "your instructions. Then sum up in a few sentences what it proposes.",
    ].join("\n");
  }

  private watchSpec(cardId: string): void {
    const card = this.requireCard(cardId);
    if (!card.worktreePath || !card.specPath) return;
    try {
      this.watch.watch(cardId, card.worktreePath, card.specPath, () => this.refreshSpec(cardId));
    } catch (error) {
      this.log(`Can't watch the spec of card ${cardId}: ${(error as Error).message}`);
    }
  }

  /** Read the spec from disk, work out its review state, and send spec.updated if either changed. */
  private refreshSpec(cardId: string): SpecInfo | null {
    const card = this.db.getCard(cardId);
    if (!card?.specPath || !card.worktreePath) return null;
    const { text, hash } = readSpec(card.worktreePath, card.specPath);
    const writer = this.db.getSessionFor(cardId, "spec", LANE_ROLE.spec!);
    const spec: SpecInfo = {
      path: card.specPath,
      text,
      review: reviewState({
        hash,
        reviewedSpecHash: card.reviewedSpecHash,
        skippedHash: card.lane === "spec" ? this.openAmendment(card)?.skippedHash ?? null : null,
        reviewApplying: card.reviewApplying,
        reviewerRunning: this.reviews.has(cardId),
        writerRunning: !!writer && this.turns.has(writer.id),
      }),
      signoffAfterReview: card.signoffAfterReview,
      signoffAfterAnswers: card.signoffAfterAnswers,
    };
    const key = `${hash}|${spec.review}|${spec.signoffAfterReview}|${spec.signoffAfterAnswers}`;
    if (this.lastSpec.get(cardId) !== key) {
      this.lastSpec.set(cardId, key);
      this.deps.hub.emit({ type: "spec.updated", cardId, spec });
    }
    return spec;
  }

  private formatFile(name: string): string {
    const path = join(this.deps.specFormatDir, name);
    try {
      return readFileSync(path, "utf8");
    } catch {
      throw new HttpError(409, `The spec format is missing: ${path}`);
    }
  }

  // ---------- helpers ----------

  /** A line in a lane's chat; `linkTo` makes it link to that card, as a card session's "Made an idea" note does. */
  private addChat(cardId: string, lane: Lane, from: ChatAuthor, text: string, linkTo?: string): void {
    const item: ChatItem = {
      kind: "message", id: randomUUID(), at: new Date().toISOString(), from, text, ...(linkTo ? { cardId: linkTo } : {}),
    };
    this.db.addEvent(cardId, "chat", { from, text, lane, ...(linkTo ? { cardId: linkTo } : {}) }, item.id, item.at);
    if (this.requireCard(cardId).lane === lane) this.deps.hub.emit({ type: "chat.message", cardId, item });
  }

  private addNote(cardId: string, lane: Lane, text: string, linkTo?: string): void {
    this.addChat(cardId, lane, "hive", text, linkTo);
  }

  /**
   * An error line in a lane's chat, with the lane actions it offers. Each action must be in its lane's LANE_ACTIONS,
   * or the page would drop it: a literal lane is checked here, a variable one by errorActions.test.ts.
   */
  private addError<L extends Lane>(cardId: string, lane: L, message: string, actions: NoInfer<LaneErrorAction<L>>[]): void {
    const item: ChatItem = { kind: "error", id: randomUUID(), at: new Date().toISOString(), message, actions };
    this.db.addEvent(cardId, "error", { message, actions, lane }, item.id, item.at);
    if (this.requireCard(cardId).lane === lane) this.deps.hub.emit({ type: "chat.message", cardId, item });
  }

  /**
   * A plan that has to wait for code that isn't in the card's worktree: an error line in Plan with Park, Retry and Back
   * to Spec, and the wait (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, The wait line). The named card
   * is kept when Park would set it (`parkWaitTarget`), a card that landed during the planner's turn included: its line
   * then says it's on main, and Retry brings it in (docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md). Its
   * title as it is now goes into the line's words.
   */
  private addWait(cardId: string, missing: string, waitsFor: string | null): void {
    const card = this.requireCard(cardId);
    const cards = this.db.listCards();
    const ctx = { ideaId: cardId, projectId: card.projectId, cards, deleting: this.hiddenIds() };
    const target = waitsFor === null ? null : parkWaitTarget(waitsFor, ctx);
    const kept = target?.id ?? null;
    const message = planWaitMessage(planWaitWords({ missing, title: target?.title ?? null, landed: target?.lane === "done" }));
    const actions: LaneErrorAction<"plan">[] = ["park", "retry", "back-to-spec"];
    const item: ChatItem = { kind: "error", id: randomUUID(), at: new Date().toISOString(), message, actions };
    this.db.addEvent(cardId, "error", { message, actions, lane: "plan", wait: { missing, cardId: kept } }, item.id, item.at);
    if (card.lane !== "plan") return;
    const stored = { ...item, wait: { missing, card: kept === null ? null : { id: kept, title: null, lane: null } } };
    this.deps.hub.emit({ type: "chat.message", cardId, item: this.resolveWait(card, stored) });
  }

  /**
   * A chat line with its plan's wait resolved: the named card as it is now, or null when Park wouldn't set it as the
   * idea's Waits for (`parkWaitTarget`). Every other line is as it was.
   */
  private resolveWait<T extends ChatItem | null>(card: CardRow, item: T): T {
    // A note's link to a card that's gone or in the bin reads as plain text, as ProjectChats.detail does it
    // (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md).
    if (item?.kind === "message" && item.cardId !== undefined) {
      if (this.db.getCard(item.cardId) && !this.hidden(item.cardId)) return item;
      const { cardId: _gone, ...plain } = item;
      return plain as T;
    }
    if (item?.kind !== "error" || !item.wait?.card) return item;
    const target = parkWaitTarget(item.wait.card.id, {
      ideaId: card.id, projectId: card.projectId, cards: this.db.listCards(), deleting: this.hiddenIds(),
    });
    const link: WaitLink | null = target ? { id: target.id, title: target.title, lane: target.lane } : null;
    return { ...item, wait: { ...item.wait, card: link } };
  }

  private resolveWaits(card: CardRow, items: ChatItem[]): ChatItem[] {
    return items.map((item) => this.resolveWait(card, item));
  }

  private resolveChats(card: CardRow, chats: Partial<Record<Lane, ChatItem[]>>): Partial<Record<Lane, ChatItem[]>> {
    return Object.fromEntries(Object.entries(chats).map(([lane, items]) => [lane, this.resolveWaits(card, items)]));
  }

  private setState(cardId: string, state: CardRow["state"]): void {
    this.db.updateCard(cardId, { state });
    this.emitCard(cardId);
  }

  /** The developer changed its task list: store the list as it now stands and send it to the page. */
  private changeChecklist(cardId: string, change: ChecklistChange): void {
    const card = this.db.getCard(cardId);
    if (!card) return;
    const checklist = applyChecklistChange(card.checklist, change);
    if (!checklist) return;
    this.db.updateCard(cardId, { checklist });
    this.deps.hub.emit({ type: "checklist.updated", cardId, checklist });
  }

  /**
   * Inserts a turn's row and tells the Tokens page, which shows it running. A background turn (setup) sends no
   * `turn.started`, so this is how the page learns it began.
   */
  private startTurnRow(cardId: string, sessionId: string, origin: TurnOrigin, label: string | null): TurnRow {
    const row = this.db.insertTurn(sessionId, origin, label);
    this.deps.hub.emit({ type: "tokens.updated", cardId });
    return row;
  }

  /**
   * Ends a turn's row with how it ended and what it used, and tells the Tokens page. Setup and the committer send no
   * `turn.ended`, so this is how the page learns their figures (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md).
   */
  private endTurnRow(cardId: string, turnId: string, line: string, usage: TurnUsage | null, testMs: number | null = null): void {
    this.db.endTurn(turnId, line, usage, testMs);
    if (!this.deleting.has(cardId)) this.deps.hub.emit({ type: "tokens.updated", cardId });
  }

  /**
   * Sends the card, then every card whose link names it, one level only: a waiting idea's lane chip and Start follow
   * the card it waits for (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, The link).
   */
  private emitCard(id: string): void {
    // A card on its way to the bin, or in it, is gone from the page until Restore sends it again
    // (docs/specs/2026-12-14-bin-for-deleted-cards.md, Delete).
    const card = this.db.getCard(id, { binned: true });
    if (!card) throw new HttpError(404, "No such card.");
    if (card.binned || this.hidden(id)) return;
    this.deps.hub.emit({ type: "card.updated", card: this.summaryOf(card) });
    for (const waiting of this.db.cardsWaitingFor(id)) {
      if (!this.hidden(waiting.id)) this.deps.hub.emit({ type: "card.updated", card: this.summaryOf(waiting) });
    }
  }

  /** A card as the page sees it, with its place in its project's Land on main queue. */
  private summary(id: string): CardSummary {
    return this.summaryOf(this.requireCard(id));
  }

  private summaryOf(card: CardRow): CardSummary {
    const limit = this.hold.standing();
    const link = waitLink(card, (id) => this.db.getCard(id));
    const parks = this.db.parkCount(card.id);
    if (card.queueTicket === null) return cardSummary(card, null, limit, link, parks);
    return cardSummary(card, queuePlaces(this.queuedCards(card.projectId)).get(card.id) ?? null, limit, link, parks);
  }

  /** The project's cards that hold a Land on main ticket, lowest ticket first. */
  private queuedCards(projectId: string): CardRow[] {
    return this.db.listCards()
      .filter((card) => card.projectId === projectId && card.queueTicket !== null)
      .sort((a, b) => a.queueTicket! - b.queueTicket!);
  }

  /** A ticket was given out or taken back: every queued card of the project gets its new place on the page. */
  private renumber(projectId: string): void {
    for (const card of this.queuedCards(projectId)) this.emitCard(card.id);
  }

  private requireCard(id: string): CardRow {
    const card = this.db.getCard(id);
    if (!card) throw new HttpError(404, "No such card.");
    return card;
  }

  /** A move in flight (Sign off committing the spec) must not race a turn that would change what it moves. */
  private refuseWhileMoving(cardId: string): void {
    if (this.moving.has(cardId)) throw new HttpError(409, "This card is moving. Try again in a moment.");
  }

  /** Every session the card has had: the lane roles' sessions and any reviewer. */
  private cardSessions(cardId: string): SessionRow[] {
    const ids = [...Object.entries(LANE_ROLE).map(([lane, role]) => this.db.getSessionFor(cardId, lane as Lane, role!))];
    const review = this.reviews.get(cardId);
    if (review) ids.push(this.db.getSession(review.sessionId));
    // Setup runs in the background, except while Build waits for it: then it's the card's running turn, and Stop ends it.
    // So does Check's tester (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
    const lane = this.db.getCard(cardId)?.lane;
    if (lane === "build" || (lane === "check" && this.testerWaitsForSetup.has(cardId))) {
      ids.push(this.db.getSessionFor(cardId, "refine", SETUP));
    }
    // Check's tester runs after the reviewer in each round: the newest one is the card's. So does Check's seeder, before
    // the tester of the first round the reviewer passed.
    if (lane === "check") {
      ids.push(this.db.getSessionFor(cardId, "check", TESTER));
      ids.push(this.db.getSessionFor(cardId, "check", SEEDER));
    }
    // Try it's seeder is the card's running turn while it prepares the test data, and Stop ends it.
    if (lane === "tryit") ids.push(this.db.getSessionFor(cardId, "tryit", SEEDER));
    return ids.filter((s): s is SessionRow => !!s);
  }

  /** A turn is running on the card, or its developer is being started (bringing in main comes first). */
  private anyTurnRunning(cardId: string): boolean {
    if (this.starting.has(cardId) || this.cardSessions(cardId).some((s) => this.turns.has(s.id))) return true;
    // The tester's run, turn or no turn, and a tester waiting for the setup, count as the tester working.
    if (this.testerRuns.has(cardId) || this.testerWaitsForSetup.has(cardId)) return true;
    // A turn the restart cut off waits for the card's local data to be put back.
    if (this.waitsForPutBack.has(cardId)) return true;
    // Build waiting for a setup that is still listing files, before its turn starts.
    const card = this.db.getCard(cardId);
    if (card?.lane === "build" && card.setup?.status === "running") return true;
    // The seeder, turn or no turn: from its start until its end has written the seed
    // (docs/specs/2026-12-03-test-data-for-try-it.md, While it runs). In Check a seeder waiting for Claude's API isn't
    // running, so Stop ends its wait (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md).
    return card?.seed?.state === "running" &&
      (card.lane === "tryit" || (card.lane === "check" && !this.isWaiting(card)));
  }

  /**
   * Nothing runs on the card and the hive isn't moving it on: it waits for you. The one rule for a card going idle
   * after a turn, a turn that couldn't start, or a developer's start (docs/specs/2026-11-29-card-popping-in-and-out-of-for-you.md).
   */
  private settle(cardId: string): void {
    if (this.gone(cardId) || this.anyTurnRunning(cardId) || this.handingOff.has(cardId)) return;
    // A card that waits for Claude's API stays ▶ working: nothing runs, but it carries on by itself.
    const card = this.db.getCard(cardId);
    // Nor does a setup that ends inside a landing: the landing goes on to its tests, and settles the card itself.
    if (card?.lane === "ship" && this.landingProjects.get(card.projectId) === cardId) return;
    if (!card || !this.isWaiting(card)) this.setState(cardId, "needs-you");
    this.deps.hub.emit({ type: "turn.ended", cardId });
  }

  /**
   * A move the hive makes on its own: the card reads ▶ working until it ends, then waits for you if nothing runs. It's
   * marked in the same tick, before `work` reaches its first await, so a turn-end handler that started it doesn't
   * settle the card half way; and it settles only after `work`, so a failure's error line comes first. A move a
   * turn-end handler starts is either awaited by it or goes through here.
   */
  private async handOff(cardId: string, work: () => Promise<void>): Promise<void> {
    if (this.binning.has(cardId)) return;
    this.handingOff.add(cardId);
    try {
      const card = this.db.getCard(cardId);
      if (card && card.state !== "working") this.setState(cardId, "working");
      await work();
    } catch (error) {
      // `work` reports its own failures; this only keeps a `void this.handOff(…)` from becoming an unhandled rejection.
      this.log(`Moving card ${cardId} on by itself failed: ${String(error)}`);
    } finally {
      this.handingOff.delete(cardId);
      this.settle(cardId);
    }
  }

  /** The session of the card's current lane's role. */
  private requireLaneSession(cardId: string): SessionRow {
    const card = this.requireCard(cardId);
    const role = LANE_ROLE[card.lane];
    const session = role ? this.db.getSessionFor(cardId, card.lane, role) : undefined;
    if (!session) throw new HttpError(409, "This card has no conversation yet. Drag it to Refine first.");
    return session;
  }
}

/**
 * What sign-off puts at the end of the `.gitignore` of a mockup you didn't keep, to hold it off the branch: it ignores
 * the whole folder, itself included.
 */
const IGNORE_ALL = "# Added by the hive at sign-off: this mockup isn't kept.\n*\n";

/** What the spec writer may do with the files of a mockup you didn't keep. */
const UNKEPT_FOR_THE_SPEC =
  "its files stay in this worktree until the card lands, and never reach main. Describe the look in the spec's own " +
  "words. The spec may name a file there only as something the build is made from, such as an image to copy or code to " +
  "render, and then says it isn't committed.";

/** Has git ignore a mockup folder, after whatever the designer's own `.gitignore` there says. */
function ignoreMockup(folder: string): void {
  const path = join(folder, ".gitignore");
  const own = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (own.endsWith(IGNORE_ALL)) return;
  writeFileSync(path, `${own}${own === "" || own.endsWith("\n") ? "" : "\n"}${IGNORE_ALL}`);
}

/** Undoes `ignoreMockup`, so Keep it after all can commit the folder. The designer's own lines stay. */
function unignoreMockup(folder: string): void {
  const path = join(folder, ".gitignore");
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  const own = text.replaceAll(IGNORE_ALL, "");
  if (own === text) return;
  if (own === "") rmSync(path);
  else writeFileSync(path, own);
}

/** How many of a mockup folder's files the page lists. */
const MOCKUP_FILES = 200;

/**
 * A mockup folder's files, relative to it, sorted and cut at MOCKUP_FILES. Dot entries are skipped, and symlinks are
 * neither listed nor followed. [] when the folder is missing.
 */
export function listMockupFiles(folder: string): string[] {
  const files: string[] = [];
  const walk = (dir: string, prefix: string) => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (name.startsWith(".") || files.length >= 10_000) continue;
      const path = join(dir, name);
      let stat;
      try {
        stat = lstatSync(path);
      } catch {
        continue;
      }
      if (stat.isDirectory()) walk(path, `${prefix}${name}/`);
      else if (stat.isFile()) files.push(`${prefix}${name}`);
    }
  };
  walk(folder, "");
  return files.sort().slice(0, MOCKUP_FILES);
}

/**
 * A kept Claude Design mockup's README.md: the card's title and its link, or the link line added to a README that's
 * already there, unless the link is already in it.
 */
function writeMockupReadme(folder: string, title: string, url: string): void {
  const line = `The mockup for this card, made in Claude Design: ${url}`;
  const path = join(folder, "README.md");
  mkdirSync(folder, { recursive: true });
  if (!existsSync(path)) {
    writeFileSync(path, `# ${title}\n\n${line}\n\nAny files exported from it sit beside this README.\n`);
    return;
  }
  const text = readFileSync(path, "utf8");
  if (text.includes(url)) return;
  appendFileSync(path, `${text.endsWith("\n") || text === "" ? "" : "\n"}\n${line}\n`);
}

/**
 * A card as the page's tiles see it. `limit` is the limit the hive holds for, which names a `limit` wait; without one, a
 * limit wait reads as the usage limit with no reset.
 */
export function cardSummary(
  c: CardRow, queuePlace: number | null, limit: { type: string; resetsAt: string | null } | null = null,
  link: WaitLink | null = null, parkCount = 0,
): CardSummary {
  return {
    id: c.id, projectId: c.projectId, title: c.title, lane: c.lane, state: c.state, moveError: c.moveError, queuePlace,
    waiting: pageWaiting(c.waiting, limit), turnStatus: c.turnStatus, waitsFor: link, parkCount, paused: c.paused,
    pauseBeforePlanner: c.pauseBeforePlanner, skippedTryIt: c.skippedTryIt,
  };
}

/**
 * The card's link as the page sees it, from the named card as it is now: title and lane null once it's deleted, which
 * only a card on main can be without its waiting ideas. Null when the card names none.
 */
export function waitLink(card: CardRow, lookup: (id: string) => CardRow | undefined): WaitLink | null {
  if (!card.waitsFor) return null;
  const named = lookup(card.waitsFor);
  return { id: card.waitsFor, title: named?.title ?? null, lane: named?.lane ?? null };
}

/** What the page shows of a card's wait: an `api` wait whose retried turn runs shows as an ordinary running turn. */
export function pageWaiting(wait: CardWait | null, limit: { type: string; resetsAt: string | null } | null): CardWaiting {
  if (!wait) return null;
  if (wait.kind === "limit") return { kind: "limit", name: limitWords(limit?.type), resetsAt: limit?.resetsAt ?? null };
  if (wait.running) return null;
  return { kind: "api", attempt: wait.attempt, of: 3, at: wait.at };
}

/**
 * Each queued card's place in its project's Land on main queue: 1 plus the number of the project's queued cards with a
 * lower ticket (docs/specs/2026-11-29-queue-land-on-main.md). Worked out from the tickets every time, so it can't go stale.
 */
export function queuePlaces(cards: CardRow[]): Map<string, number> {
  const places = new Map<string, number>();
  for (const card of cards) {
    if (card.queueTicket === null) continue;
    const ahead = cards.filter((c) => c.projectId === card.projectId && c.queueTicket !== null && c.queueTicket < card.queueTicket!);
    places.set(card.id, ahead.length + 1);
  }
  return places;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What landing's checks found: the card may land, or why it may not. */
type LandingCheck =
  | { kind: "ok"; origin: boolean }
  | { kind: "uncommitted" }
  | { kind: "unpushed"; unpushed: number }
  | { kind: "checkout" };

/** A card doesn't land while its setup runs: it would have no test command yet, and land untested. */
function refuseWhileSettingUp(card: CardRow): void {
  if (card.setup?.status === "running") {
    throw new HttpError(409, "The worktree is being set up. Land the card once that's done.");
  }
}

/**
 * Commit them and land's one commit message and Ship's note, whatever left the files: the setup, a tool, the app
 * (docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md). The commit is squashed away on landing.
 */
const UNCOMMITTED_COMMIT_MESSAGE = "Uncommitted files, committed before landing";
const COMMITTED_NOTE = "Committed the uncommitted files in the card's worktree to the card's branch.";

/**
 * A failed check at the press: a 409 that names the button to press again. Uncommitted work names both ways on: Land
 * on main's the two buttons, Accept & land on main's its own question on the next press
 * (docs/specs/2026-12-08-accept-land-on-main-in-try-it.md, Refusal words;
 * docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md).
 */
function pressRefusal(check: Exclude<LandingCheck, { kind: "ok" }>, button: "Land on main" | "Accept & land on main"): string {
  if (check.kind === "uncommitted") {
    return button === "Land on main"
      ? "The card's worktree has uncommitted work that wouldn't land. Commit them and land or Discard them and land, " +
        "or send the card back."
      : "The card's worktree has uncommitted work that wouldn't land. Press Accept & land on main again to commit them " +
        "or discard them, or send the card back.";
  }
  if (check.kind === "unpushed") {
    return `Your local main has ${count(check.unpushed, "commit", "commits")} that ${check.unpushed === 1 ? "isn't" : "aren't"} ` +
      `on origin. Push them first, then press ${button}.`;
  }
  return "Your checkout has main checked out with uncommitted changes, and without a remote main can only move through " +
    `it. Commit or stash them, then press ${button} again.`;
}

/** A failed check when the card's turn came: its error line in Ship, with Retry. */
function turnRefusal(check: Exclude<LandingCheck, { kind: "ok" }>): string {
  if (check.kind === "uncommitted") {
    return "Landing didn't start: the card's worktree has uncommitted work that wouldn't land. Commit them and land or " +
      "Discard them and land, or send the card back.";
  }
  if (check.kind === "unpushed") {
    return `Landing didn't start: your local main has ${count(check.unpushed, "commit", "commits")} that ` +
      `${check.unpushed === 1 ? "isn't" : "aren't"} on origin. Push them first, then press Retry.`;
  }
  return "Landing didn't start: your checkout has main checked out with uncommitted changes, and without a remote main " +
    "can only move through it. Commit or stash them, then press Retry.";
}

/** git's reason as a sentence, so the hive's next sentence doesn't run on from it. */
const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/**
 * How Check's line ends when the card goes to Ship: back, for a card Ship sent back, or on, for one that skips Try it
 * (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md, Entering Ship by the skip).
 */
const shipEnding = (bySkip: boolean) => (bySkip ? " On to Ship: the spec says there's nothing to try." : " Back to Ship.");

/** Where Move on takes the card: Ship for one that skips Try it, since Move on clears `shipAfterCheck` first. */
const movesOnTo = (past: { skipped: string | null }) => (past.skipped !== null ? "Ship" : "Try it");

/**
 * Whether a chat line is the seeder's own Retry line for a run that didn't finish: written once the run ended, and
 * opening with the seed's reason, as every such line `endSeeder` and the restart write does. A failed Send back pick's
 * line, which also offers Retry, never does.
 */
export function isSeederLine(seed: SeedRun | null, line: ChatItem | null): boolean {
  return !!seed && seed.state === "didnt-finish" && !!seed.reason && !!seed.endedAt && line?.kind === "error" &&
    line.at >= seed.endedAt && line.message.startsWith(seed.reason);
}

export function toQuestions(raw: unknown): Question[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((q: any) => ({
    question: String(q?.question ?? ""),
    header: String(q?.header ?? ""),
    options: Array.isArray(q?.options)
      ? q.options.map((o: any) => ({ label: String(o?.label ?? ""), description: String(o?.description ?? "") }))
      : [],
    multiSelect: !!q?.multiSelect,
  }));
}

function isAnswers(body: AnswerBody): body is { answers: Record<string, string>; signoff?: boolean } {
  if (isChat(body)) return false;
  const answers = (body as { answers?: unknown }).answers;
  return typeof answers === "object" && answers !== null && !Array.isArray(answers)
    && Object.values(answers).every((v) => typeof v === "string");
}

/** Chat about this: the body carries a `chat` key, whatever else it holds. Hive.answer checks it's a real message. */
function isChat(body: AnswerBody): body is { chat: string } {
  return typeof body === "object" && body !== null && "chat" in body;
}

export function summarizeAnswers(answers: Record<string, string>): string {
  return Object.values(answers).join("\n");
}

/**
 * Your words for a question's tool result, which can only be text: each image is left for the message that follows,
 * "(with 2 images, in my next message)" (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, To the session).
 */
export function imagesLater(text: string): string {
  const { words, ids, files } = splitImages(text);
  if (ids.length === 0 && files.length === 0) return text;
  const count = (n: number, one: string, many: string) => (n === 0 ? null : n === 1 ? one : `${n} ${many}`);
  const what = [count(ids.length, "an image", "images"), count(files.length, "a file", "files")].filter(Boolean).join(" and ");
  const note = `(with ${what}, in my next message)`;
  return words ? `${words} ${note}` : note;
}

/** Every answer with its images left for the message that follows. */
export function answersWithImagesLater(answers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(answers).map(([q, a]) => [q, imagesLater(a)]));
}

/**
 * The message that brings an answer's images, or Chat about this's, to the turn that asked, right after its result:
 * "The images with my answer to “…”:" and their markers, each image once. Null when the words hold none; options
 * alone never do.
 */
export function imagesFollowUp(
  questions: readonly Question[], reply: { answers: Record<string, string> } | { chat: string },
): string | null {
  const sent = new Set<string>();
  const parts: string[] = [];
  const add = (head: (what: string) => string, text: string) => {
    const split = splitImages(text);
    const ids = split.ids.filter((id) => !sent.has(id));
    const files = split.files.filter((f) => !sent.has(f.id));
    if (ids.length === 0 && files.length === 0) return;
    ids.forEach((id) => sent.add(id));
    files.forEach((f) => sent.add(f.id));
    const what = files.length === 0 ? "images" : ids.length === 0 ? "files" : "images and files";
    parts.push(`${head(what)}\n${[...ids.map(imageMarker), ...files.map(fileMarker)].join("\n")}`);
  };
  if ("chat" in reply) add((what) => `The ${what} with my message about “${questions[0]?.question ?? "your question"}”:`, reply.chat);
  else for (const [question, answer] of Object.entries(reply.answers)) add((what) => `The ${what} with my answer to “${question}”:`, answer);
  return parts.length ? parts.join("\n\n") : null;
}

/**
 * What a session is told when you chat about its question (docs/specs/2026-11-29-chat-about-this.md, and
 * docs/specs/2026-11-30-chat-about-this-works-like-claude-code-s.md for `talk`). `talk` where it can wait for your reply
 * in the chat (Refine, Mockup, Spec, project chats): it replies to your words in plain words, ends its turn and waits
 * for you, and asks again, reformulated, once the talk has settled things. `ask-again` where you can't answer its text
 * and often see only its next question (Plan, Build, Check, an amendment's own turn).
 */
export type ChatWording = "talk" | "ask-again";

/**
 * What a card's talk lane adds to Chat about this's talk text: its session says it waits, so Home shows it
 * (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The role files). Project chats have no set_status, and
 * share chatResult, so it isn't part of it. Reaches sessions started before their role file said so, and puts the reply
 * after set_status, since text before a tool call can reach the chat only as the API's summary
 * (docs/changelog/2026-12-02-narration-in-the-chat.md).
 */
export function sayWaiting(wording: ChatWording): string {
  return wording === "talk"
    ? " Your reply comes last in the turn, after every tool call: what you write before a tool call can reach them " +
      "only as a short summary. So once you've done what their words settle, call set_status with waiting and, in " +
      "waitingFor, what you're waiting for, and then write your reply."
    : "";
}

/**
 * The deny message a chatted-about question returns to the session: your words and what to do with them. The talk
 * wording follows Claude Code's own: no "Questions asked:" list, since the result follows the tool call that holds them.
 */
export function chatResult(text: string, wording: ChatWording): string {
  if (wording === "talk") {
    return "The person wants to clarify these questions, so they didn't answer them. This means they may have " +
      `additional information, context or questions for you. They wrote:\n\n${text}\n\n` +
      "Take their response into account. Start by replying to what they wrote, in plain words in your reply. " +
      "Answering them in prose is right here: your instructions to ask questions only with AskUserQuestion are about " +
      "asking, and they read your reply in the chat. You may act on anything their words settle. Then end your turn " +
      "and wait for them to write back. Don't use AskUserQuestion in this turn. The talk can go on for as many " +
      "messages as they like. Once it has settled things, reformulate the questions if appropriate and ask again " +
      "with AskUserQuestion, leaving out what is already decided.";
  }
  const said = `The person didn't answer. They want to talk it over first, and wrote:\n\n${text}\n\n`;
  return said + "They can't answer your text here, and they often see only your next question, on Home. So ask " +
    "again with AskUserQuestion and put your reply to what they wrote into the question itself, in its text or its " +
    "options' descriptions, with options that fit what you've learned. Or carry on if their message settles it. " +
    "Don't end your turn to wait for them.";
}

/**
 * The deny message for Chat about this's press in a talk lane, before any words: the person will write in the chat, so
 * the session says it's listening, waits (a card's adds `sayWaiting("talk")`, so it calls set_status first), and asks again only once the talk has settled things
 * (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md).
 */
export function talkResult(): string {
  return "The person chose to talk these questions over instead of answering them, so they didn't answer. They'll " +
    "write in the chat. Write one short line saying you're listening, and end your turn to wait for them. " +
    "Replying in prose is right here: your instructions to " +
    "ask questions only with AskUserQuestion are about asking, and they read your reply in the chat. Don't use " +
    "AskUserQuestion until the talk has settled things; then reformulate the questions if appropriate and ask again " +
    "with AskUserQuestion, leaving out what is already decided.";
}

/** Chat about this on a question whose turn is gone: sent as a new turn with the question and options it asked. */
export function chatAsMessage(questions: Question[], text: string, wording: ChatWording): string {
  const parts = questions.map((q) => `${q.question}\n${q.options.map((o) => `- ${o.label}`).join("\n")}`);
  return `Earlier you asked this, but your turn ended before the person answered, and they haven't answered yet:\n\n` +
    `${parts.join("\n\n")}\n\n${chatResult(text, wording)}`;
}

/** The chat's note for a question you chatted about, so the history keeps what was asked and that it wasn't answered. */
export function chatNote(questions: Question[]): string {
  return ["Not answered, to talk it over:", ...questions.map((q) => q.question)].join("\n");
}

/** An answer whose turn is gone, sent as a new turn with the question and options it asked (spec: Questions). */
export function answerAsMessage(questions: Question[], answers: Record<string, string>): string {
  const parts = questions.map((q) => {
    const options = q.options.map((o) => `- ${o.label}`).join("\n");
    return `${q.question}\n${options}\nMy answer: ${answers[q.question] ?? "(no answer)"}`;
  });
  return `Earlier you asked me this, but your turn ended before I answered:\n\n${parts.join("\n\n")}`;
}
