// Lane actions: what you can do to a card in a lane (docs/specs/2026-11-28-for-you-actions.md). One definition that
// the card page and For you both read, so the two can't disagree. It decides only what the page offers: the server's
// own guards stay as they are and have the last word.
import type { ChatItem, Lane, MockupInfo, ReviewState, ShipPlan, TurnStatus } from "./index";
import { parkQuestion, parkWaitCard } from "./park";
import { startWaitReason, stillWaits, type WaitLink } from "./waits";

export type LaneActionId =
  | "start" | "good" | "skip-mockup" | "keep" | "dont-keep" | "review" | "review-signoff" | "signoff" | "retry" | "back-to-spec" | "back-to-build" | "move-on"
  | "send-back" | "accept-land" | "accept" | "land" | "prepare-and-land" | "commit-and-land" | "discard-and-land" | "leave-queue" | "back-to-tryit" | "stop" | "park"
  | "resume" | "back-to-refine" | "back-to-mockup";

/**
 * Each lane's actions, in display order. Every action an error line can carry is in its lane's list: an action left
 * out would drop off the error line (backend errorActions.test.ts checks every addError against it).
 */
export const LANE_ACTIONS = {
  ideas: ["start"],
  refine: ["good", "skip-mockup", "retry", "stop"],
  // Mockup's Good is two buttons: keep the mockup in docs/mockups, or don't (docs/specs/2026-11-28-mockup-lane-and-designer-role.md)
  // Back to Refine and Back to Mockup move a card that hasn't been signed off one step back, keeping its brief, chats and
  // mockup (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md)
  mockup: ["keep", "dont-keep", "back-to-refine", "retry", "stop"],
  // Review & sign off starts the same review, then signs off by itself if it asks you nothing
  // (docs/specs/2026-11-29-review-sign-off.md). Pause before the planner isn't a lane action: it's a switch on the card
  // that every sign-off reads (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md).
  spec: ["review", "review-signoff", "signoff", "back-to-mockup", "back-to-refine", "retry", "stop"],
  // Park is a card control in the card's ☰ (docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md), and a lane action
  // only on the line that carries it: a plan that has to wait, where it's the main button
  // (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, The actions). Resume shows only on a paused card,
  // as its main button (docs/specs/2026-12-03-pause-before-build.md).
  plan: ["resume", "park", "retry", "back-to-spec", "stop"],
  build: ["retry", "back-to-spec", "stop"],
  check: ["retry", "back-to-build", "move-on", "back-to-spec", "stop"],
  // A Send back whose pick failed offers both lanes on its error line (docs/specs/2026-11-28-try-it-send-back.md)
  // Stop ends only the seeder while it prepares the test data (docs/specs/2026-12-03-test-data-for-try-it.md)
  // Accept & land on main accepts and starts Land on main's landing in one press, and is the main button while the
  // feedback box is empty; Send back is while it has text (docs/specs/2026-12-08-accept-land-on-main-in-try-it.md)
  tryit: ["send-back", "accept-land", "accept", "retry", "back-to-build", "back-to-spec", "stop"],
  // Leave the queue shows while the card waits its turn to land (docs/specs/2026-11-29-queue-land-on-main.md)
  // Prepare again & land and Commit them and land come only with the line that carries them: a test run that was cut
  // short, and a setup that left files (docs/changelog/2026-12-24-prepare-again-in-ship.md)
  ship: ["land", "prepare-and-land", "commit-and-land", "discard-and-land", "leave-queue", "back-to-tryit", "retry", "back-to-build", "stop"],
  done: [],
} as const satisfies Record<Lane, readonly LaneActionId[]>;

/** Each action's one label, on the card page and For you alike. */
export const LANE_ACTION_LABEL: Record<LaneActionId, string> = {
  start: "Start",
  good: "Good · on to Mockup",
  "skip-mockup": "Good · skip to Spec",
  keep: "Good · keep in docs/mockups",
  "dont-keep": "Good · don't keep",
  review: "Review",
  "review-signoff": "Review & sign off",
  signoff: "Sign off",
  resume: "Resume",
  retry: "Retry",
  "back-to-spec": "Back to Spec",
  "back-to-build": "Back to Build",
  "back-to-refine": "Back to Refine",
  "back-to-mockup": "Back to Mockup",
  "move-on": "Move on",
  "send-back": "Send back",
  "accept-land": "Accept & land on main",
  accept: "Accept",
  land: "Land on main",
  "prepare-and-land": "Prepare again & land",
  "commit-and-land": "Commit them and land",
  "discard-and-land": "Discard them and land",
  "leave-queue": "Leave the queue",
  "back-to-tryit": "Back to Try it",
  stop: "Stop",
  park: "Park",
};

/**
 * The page's main button for its lane. Try it's depends on the feedback box, and a plan's wait makes Park the main
 * button: `laneActions` decides those.
 */
const PRIMARY: ReadonlySet<LaneActionId> = new Set<LaneActionId>(["start", "good", "keep", "signoff", "land", "resume"]);

/** One action on offer, as a button shows it: greyed with its reason when it isn't enabled. */
export interface LaneActionState {
  id: LaneActionId;
  label: string;
  primary: boolean;
  enabled: boolean;
  /** Why it's greyed, in the card page's words; null when enabled, or when greyed for want of input (an empty box). */
  reason: string | null;
  /**
   * Pressing it asks first, with this line, because the lane's session says it waits for your reply
   * (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The confirmation). Left out when it doesn't ask.
   */
  confirm?: string;
  /** The files that question is about, as `git status --porcelain` lines: what Prepare again & land would discard. */
  files?: string[];
  /**
   * The answers the question offers in place of the action's own label, each pressing that way: Accept & land on main
   * asks Commit them and land or Discard them and land when the worktree has uncommitted files
   * (docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md).
   */
  choices?: LaneActionId[];
}

/** The session you talk to in each talk lane, as the status lines name it. */
export const TALK_SESSION: Partial<Record<Lane, string>> = {
  refine: "product owner",
  mockup: "designer",
  spec: "spec writer",
};

/** What a talk lane's `ready` calls its work: "Brief ready". */
const READY_WORK: Partial<Record<Lane, string>> = { refine: "Brief", mockup: "Mockup", spec: "Spec" };

/**
 * The status line a talk lane shows while its card waits: "Brief ready", or "Waiting for your reply: …". Null outside
 * Refine, Mockup and Spec, and when the session said neither.
 */
export function turnStatusLine(lane: Lane, status: TurnStatus | null | undefined): string | null {
  const work = READY_WORK[lane];
  if (!work || !status) return null;
  if (status.status === "ready") return `${work} ready`;
  return status.waitingFor ? `Waiting for your reply: ${status.waitingFor}` : "Waiting for your reply";
}

/** The actions that move the card on, or start the review that does: they ask first while the session waits. */
const ASKS_WHILE_WAITING: ReadonlySet<LaneActionId> = new Set<LaneActionId>([
  "good", "skip-mockup", "keep", "dont-keep", "review", "review-signoff", "signoff",
]);

/**
 * Uncommitted files in the worktree, which Prepare again & land discards: tests that were cut short can leave their own
 * (docs/changelog/2026-12-24-prepare-again-discards-files.md).
 */
const filesToDiscard = (input: LaneActionInput): string[] => input.shipPlan?.uncommitted ?? [];

/** Back from Spec drops the draft spec, so it asks first; back from Mockup loses nothing and goes at once. */
export const DROP_SPEC_QUESTION =
  "This drops the draft spec. The next time the card enters Spec, a new spec writer writes it again.";

/** Accept & land on main's question when the worktree has uncommitted files. */
export const ACCEPT_LAND_FILES_QUESTION =
  "The card's worktree has uncommitted files that wouldn't land. They can include what the app and its test data wrote "
  + "while you tried it, so read the list before you choose. Commit them to the card's branch and land, or discard "
  + "them and land:";

/** The ways Accept & land on main asks to land a worktree with uncommitted files. */
export const ACCEPT_LAND_CHOICES: LaneActionId[] = ["commit-and-land", "discard-and-land"];

const DISCARD_AND_PREPARE_QUESTION =
  "This discards the uncommitted files in the card's worktree, prepares it again and lands the card:";

/**
 * The confirm line for an action, or null when it moves on without asking. Park always asks, as the card's ☰ does: on a
 * plan's wait that names a card, its question says what the idea will wait for.
 */
function confirmLine(id: LaneActionId, input: LaneActionInput): string | null {
  if (id === "park") return parkQuestion(input.branch ?? null, parkWaitCard(input));
  if (id === "prepare-and-land") return filesToDiscard(input).length ? DISCARD_AND_PREPARE_QUESTION : null;
  if (id === "accept-land" && input.lane === "tryit") return filesToDiscard(input).length ? ACCEPT_LAND_FILES_QUESTION : null;
  if ((id === "back-to-refine" || id === "back-to-mockup") && input.lane === "spec") return DROP_SPEC_QUESTION;
  const status = input.turnStatus;
  const session = TALK_SESSION[input.lane];
  if (status?.status !== "waiting" || !session || !ASKS_WHILE_WAITING.has(id)) return null;
  const what = status.waitingFor ? `: ${status.waitingFor}` : ".";
  return `The ${session} is waiting for your reply${what}`;
}

/**
 * What an error line offers: retry the failed turn, run the review again, send a blocked plan or build back to Spec,
 * or, for a card that Check stopped, send it back to Build for one more round or move it on to Try it. In Try it, a
 * Send back whose pick failed offers Back to Build and Back to Spec, which send your stored words there. A Review & sign
 * off review the restart cut off offers Review & sign off again. A plan that has to wait offers Park first
 * (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md). Offered only while the line is its lane's last chat
 * line, and only the ones its lane lists.
 */
export type ErrorAction = Extract<
  LaneActionId, "retry" | "review" | "review-signoff" | "back-to-spec" | "back-to-build" | "move-on" | "park"
  | "prepare-and-land" | "commit-and-land" | "discard-and-land"
>;

/** The error actions a lane lists: what an error line written to lane `L` may carry. */
export type LaneErrorAction<L extends Lane> = Extract<(typeof LANE_ACTIONS)[L][number], ErrorAction>;

/** What the rules read. All of it is on CardDetail, or ShipPlan, today. */
export interface LaneActionInput {
  lane: Lane;
  turnRunning: boolean;
  /** A question or permission is open on the card. */
  pending: boolean;
  /** The last line of the current lane's chat. */
  lastChat: ChatItem | null;
  /** The spec's review state and whether it has text; null when there's no spec, which reads as no review and no text. */
  spec: { review: ReviewState; hasText: boolean } | null;
  /** Land on main is running for the card. */
  landing: boolean;
  /** What Land on main would do now; null until it's read. */
  shipPlan: ShipPlan | null;
  /** The card's place in its project's Land on main queue. Missing or null reads as not queued. */
  queuePlace?: number | null;
  /** Try it's feedback box has text. */
  hasFeedback: boolean;
  /** Ideas' title and text are both filled. Missing reads as filled, so only the card page's own fields grey Start. */
  ideaFilled?: boolean;
  /** Your Send back words are stored: the spec keeper is reading them, or its pick failed. Missing reads as none. */
  sendBack?: boolean;
  /** The card's mockup, read in Mockup: Keep needs a named one, and pages in its folder. Missing reads as none. */
  mockup?: MockupInfo | null;
  /**
   * The card waits for Claude's API: the plan's usage limit, or a passing failure tried again
   * (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md). Only Stop is offered, in a lane that lists it.
   * Missing reads as not waiting.
   */
  waiting?: boolean;
  /** What the lane's session said as its last turn ended. A `waiting` makes the actions that move on ask first. */
  turnStatus?: TurnStatus | null;
  /**
   * The card the idea waits for: Start is greyed with `startWaitReason` while it still waits
   * (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md). Missing or null reads as waiting for nothing.
   */
  waitsFor?: WaitLink | null;
  /** The card's branch, which Park's question names on a plan's wait line. Missing or null reads as "its branch". */
  branch?: string | null;
  /**
   * The seeder is preparing Try it's test data (`CardDetail.seed.state === "running"`,
   * docs/specs/2026-12-03-test-data-for-try-it.md). Missing reads as not seeding.
   */
  seeding?: boolean;
  /**
   * The card was signed off with Pause before the planner on and waits in Plan for Resume (`CardSummary.paused`,
   * docs/specs/2026-12-03-pause-before-build.md): Resume and Back to Spec are offered. Missing reads as not paused.
   */
  paused?: boolean;
  /**
   * The card's backend answers (docs/specs/2026-12-19-several-backends-in-one-page.md, The backend scope). False greys
   * every action on offer as "Can't reach <machine>.". Missing reads as reachable.
   */
  reachable?: boolean;
  /** The machine `reachable` names; missing reads as "this backend". */
  machine?: string;
  /**
   * The card has a sign-off in its current start: Back to Refine and Back to Mockup aren't offered
   * (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md). Missing reads as not signed off.
   */
  signedOff?: boolean;
}

/** Why Back to Refine or Back to Mockup is greyed, first match winning, or null when it's enabled. */
function goBackReason(input: LaneActionInput): string | null {
  // The review first: its own turn, and the writer's applying it, count as running turns too.
  const review = input.spec?.review;
  if (input.lane === "spec" && (review === "running" || review === "applying")) return "Wait for the review";
  if (input.turnRunning || input.pending) {
    return input.lane === "mockup" ? "Wait for the designer to finish" : "Wait for the spec writer to finish";
  }
  return null;
}

/** Why Keep is greyed, first match winning, or null when it's enabled: the server's own refusals, said first. */
function keepReason(input: LaneActionInput): string | null {
  if (input.turnRunning || input.pending) return "Wait for the designer to finish";
  const mockup = input.mockup ?? null;
  if (!mockup?.current) return "Keep needs a mockup: the designer hasn't named one yet.";
  if (mockup.current.kind === "pages" && mockup.files.length === 0) return "There's nothing to keep: the mockup's folder is empty.";
  return null;
}

/** Why Sign off is greyed, or null when it is enabled. */
function signOffReason(review: ReviewState, turnRunning: boolean): string | null {
  if (review === "fresh" || review === "skipped") return turnRunning ? "Wait for the spec writer to finish" : null;
  if (review === "none") return "Run the review first";
  if (review === "stale") return "Review the changed spec again first";
  if (review === "unfinished") return "Finish the review first";
  return "Wait for the review";
}

function reviewReason(input: LaneActionInput): string | null {
  const review = input.spec?.review ?? "none";
  if (input.turnRunning) return "Wait for the spec writer to finish";
  if (!input.spec?.hasText) return "Wait for the spec writer to write the spec";
  if (review === "running" || review === "applying") return "Wait for the review";
  if (review === "unfinished") return "Finish the review first";
  if (review === "fresh") return "Already reviewed";
  return null;
}

/**
 * Whether Ship's last line offers the action. Home's confirm row has no line, so the ship plan says it there; where
 * there is one, the line decides, since the plan may be older.
 */
function shipOffers(id: "prepare-and-land" | "commit-and-land", input: LaneActionInput): boolean {
  const last = input.lastChat;
  if (last) return last.kind === "error" && last.actions.includes(id);
  return input.shipPlan?.offers?.includes(id) ?? false;
}

/** Land on main's reasons, first match winning; `uncommitted` false leaves out the last, for the actions that discard or commit it. */
function landReason(input: LaneActionInput, uncommitted: boolean): string | null {
  const plan = input.shipPlan;
  if (input.landing) return "Landing…";
  if (input.queuePlace != null) return "Queued to land on main.";
  if (!plan) return "Reading what landing will do…";
  if (plan.unpushed > 0) return `Your local main has ${plan.unpushed} commits that aren't on origin. Push them first.`;
  if (plan.checkoutBlocks) return "Your checkout has main checked out with uncommitted changes. Commit or stash them first.";
  if (uncommitted && plan.uncommitted.length > 0) return "Uncommitted work in the card's worktree won't land.";
  return null;
}

/**
 * Try it's first reason, shared by Send back, Accept & land on main and Accept. The spec keeper's questions are asked in Check, so none waits
 * here (docs/specs/2026-11-28-keeper-questions-in-check.md).
 */
function tryItReason(input: LaneActionInput): string | null {
  if (input.seeding) return "The seeder is preparing the test data. Wait for it, or Stop it to try the app as it is.";
  if (input.turnRunning) return "The spec keeper is working. Wait for it to finish.";
  return null;
}

type Rule = { offered: boolean; enabled: boolean; reason: string | null };

const greyed = (reason: string | null): Rule => ({ offered: true, enabled: reason === null, reason });

function rule(id: LaneActionId, input: LaneActionInput): Rule {
  const last = input.lastChat;
  switch (id) {
    case "start":
      if (stillWaits(input.waitsFor)) return greyed(startWaitReason(input.waitsFor!.title!));
      return greyed(input.ideaFilled === false ? "The idea needs a title and a text." : null);
    case "good":
    case "skip-mockup":
      return greyed(input.turnRunning || input.pending ? "Wait for the product owner to finish" : null);
    case "keep":
      return greyed(keepReason(input));
    case "dont-keep":
      return greyed(input.turnRunning || input.pending ? "Wait for the designer to finish" : null);
    case "review":
    case "review-signoff":
      return greyed(reviewReason(input));
    case "signoff":
      return greyed(signOffReason(input.spec?.review ?? "none", input.turnRunning));
    case "back-to-refine":
      return { ...greyed(goBackReason(input)), offered: !input.signedOff };
    case "back-to-mockup":
      return { ...greyed(goBackReason(input)), offered: !input.signedOff && !!input.mockup };
    case "resume":
      // Nothing runs on a paused card, so Resume is never greyed.
      return { offered: !!input.paused, enabled: true, reason: null };
    case "back-to-spec":
      // A paused card offers it with nothing to wait for; otherwise only on the error line that carries it.
      if (input.paused) return { offered: true, enabled: true, reason: null };
      return { ...greyed(input.turnRunning ? "Wait for the running turn to finish" : null), offered: last?.kind === "error" && last.actions.includes(id) };
    case "retry":
    case "back-to-build":
    case "move-on":
    case "park": {
      const listed = last?.kind === "error" && last.actions.includes(id);
      return { ...greyed(input.turnRunning ? "Wait for the running turn to finish" : null), offered: listed };
    }
    case "send-back": {
      const reason = tryItReason(input);
      if (reason) return greyed(reason);
      return { offered: true, enabled: input.hasFeedback, reason: null };
    }
    case "accept":
      return greyed(tryItReason(input) ?? (input.sendBack ? "Send your feedback, or edit it away first." : null));
    case "accept-land":
      // Accept's reasons first, then the box's own: one press lands on main with no way back, so a mis-click mustn't
      // also drop the words you meant to send. Home passes no feedback, so it never greys there
      // (docs/specs/2026-12-08-accept-land-on-main-in-try-it.md, The lane action).
      return greyed(
        tryItReason(input)
          ?? (input.sendBack ? "Send your feedback, or edit it away first." : null)
          ?? (input.hasFeedback ? "Send your feedback, or clear it first." : null),
      );
    case "land":
      return greyed(landReason(input, true));
    case "prepare-and-land":
      return { ...greyed(landReason(input, false)), offered: shipOffers(id, input) };
    case "commit-and-land":
      // Offered on any uncommitted files, as Discard them and land is; the main button only when Ship's line offers it
      // (docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md).
      return {
        ...greyed(landReason(input, false)),
        offered: shipOffers(id, input) || (input.shipPlan?.uncommitted.length ?? 0) > 0,
      };
    case "discard-and-land":
      return { ...greyed(landReason(input, false)), offered: (input.shipPlan?.uncommitted.length ?? 0) > 0 };
    case "leave-queue":
      return { offered: input.queuePlace != null, enabled: true, reason: null };
    case "back-to-tryit":
      return greyed(input.landing ? "The card is landing." : null);
    case "stop":
      // Try it's Stop ends the seeder only: the feedback reader's pick has none, and a waiting Try it card offers none
      // (docs/specs/2026-12-03-test-data-for-try-it.md, While it runs).
      if (input.lane === "tryit") return { offered: !!input.seeding && !input.waiting, enabled: true, reason: null };
      return { offered: input.turnRunning || !!input.waiting, enabled: true, reason: null };
  }
}

/**
 * The actions on offer for a card, in LANE_ACTIONS order, each with its label, whether it's enabled, and why not. On a
 * plan's wait, Park comes first and is the main button, or Retry once the card the wait names is on main: the line, the
 * lane bar, the dock and Home all read this one order (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md,
 * The actions). In Try it the feedback box picks
 * the one main button: Send back while it has text, Accept & land on main while it's empty, and plain Accept never
 * (docs/specs/2026-12-08-accept-land-on-main-in-try-it.md).
 */
export function laneActions(input: LaneActionInput): LaneActionState[] {
  const last = input.lastChat;
  const all: readonly LaneActionId[] = LANE_ACTIONS[input.lane];
  // A waiting card offers only Stop: everything else waits for the turn it's waiting to run.
  const ids = input.waiting ? all.filter((id) => id === "stop") : all;
  return ids.flatMap((id) => {
    const ruled = rule(id, input);
    if (!ruled.offered) return [];
    // A backend that can't be reached takes nothing: every action greys with the same words.
    const { enabled, reason } =
      input.reachable === false
        ? { enabled: false, reason: `Can't reach ${input.machine ?? "this backend"}.` }
        : ruled;
    const confirm = confirmLine(id, input);
    // Park is the main button on a plan's wait, the one line that carries it, until the card it names is on main: then
    // Retry is, since every planner turn first brings in the latest main. Try it's follows the feedback box.
    const landed = last?.kind === "error" && last.wait?.card?.lane === "done";
    // Ship's is the way on its line offers: landing again without it would stop the same way.
    const shipWayOn = input.lane === "ship"
      ? (["prepare-and-land", "commit-and-land"] as const).find((way) => shipOffers(way, input)) : undefined;
    const primary = (PRIMARY.has(id) && !(id === "land" && shipWayOn))
      || id === shipWayOn
      || (id === "park" && last?.kind === "error" && !!last.wait && !landed)
      || (id === "retry" && landed)
      || (id === "send-back" && input.hasFeedback)
      || (id === "accept-land" && !input.hasFeedback);
    // Named for the discard too while there's something to discard: Home's row has no second question.
    const asksFiles = id === "prepare-and-land" || (id === "accept-land" && input.lane === "tryit");
    const files = asksFiles ? filesToDiscard(input) : [];
    const label = id === "prepare-and-land" && files.length ? "Discard them, prepare again & land" : LANE_ACTION_LABEL[id];
    const choices = id === "accept-land" && files.length ? { choices: ACCEPT_LAND_CHOICES } : {};
    return [{
      id, label, primary, enabled, reason,
      ...(confirm ? { confirm } : {}), ...(files.length ? { files } : {}), ...choices,
    }];
  });
}
