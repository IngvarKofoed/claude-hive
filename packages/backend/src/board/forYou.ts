// For you: which cards wait for you, and what each one wants (docs/specs/2026-11-27-for-you.md). Plain code from what
// the card already stores; the one line is the hive's own sentence, never a reading of a session's prose.
import { laneActions, nothingToTry, planWaitNow, stillWaits, turnStatusLine, whatYouGet } from "@hive/shared";
import type {
  AppProcess, Brief, CardState, ChatItem, ForYouApp, ForYouKind, ForYouWhatYouGet, Lane, LaneActionId, LaneActionInput,
  LaneActionState, PendingItem, Question, ReviewState, SetupReport, SkippedTryIt, StartCommand, TurnStatus, WaitLink,
} from "@hive/shared";
import { portFromUrl } from "../preview/apps";

/**
 * A card waits for you when nothing runs on it and it's under way (Refine through Ship). So does an idea whose link is
 * set and no longer waits: the card it waited for is on main, and it's ready to start
 * (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Ready, on Home).
 */
export function waitsForYou(card: { lane: Lane; state: CardState }, link?: WaitLink | null): boolean {
  if (card.state !== "needs-you" || card.lane === "done") return false;
  if (card.lane === "ideas") return !!link && !stillWaits(link);
  return true;
}

export interface WaitInput {
  lane: Lane;
  /** The card's open question or permission. */
  pending: PendingItem | null;
  /** The last line of the current lane's chat, from this visit to the lane (spec: an earlier visit's doesn't count). */
  lastChat: ChatItem | undefined;
  /** The spec's review state, for a card in Spec. */
  review: ReviewState | null;
  /**
   * What the talk lane's session said as its turn ended (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md). Its
   * `waitingFor` is the session's own words, but a tool field, as a question's text is: never a reading of chat prose.
   * Missing reads as none.
   */
  turnStatus?: TurnStatus | null;
  /** What an idea waits for, read in Ideas: a ready idea names the card that landed. Missing reads as none. */
  waitsFor?: WaitLink | null;
  /** Signed off with Pause before the planner on (docs/specs/2026-12-03-pause-before-build.md). Missing reads as not paused. */
  paused?: boolean;
  /**
   * Why the card skipped Try it, read in Ship: its land line says so
   * (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md). Missing reads as none.
   */
  skippedTryIt?: SkippedTryIt | null;
}

/** A talk lane's Home line when its session said ready: what's ready, then the next step. */
const READY_TEXT: Partial<Record<Lane, string>> = {
  refine: "Brief ready. Say Good, or reply to the product owner.",
  mockup: "Mockup ready. Say Good, or reply to the designer.",
  spec: "Spec ready. Press Review, or reply to the spec writer.",
};

/**
 * A talk lane's own line: `ready` for a session that said so, its words for one that waits, and today's line when it
 * said neither.
 */
function talkLine(lane: Lane, status: TurnStatus | null | undefined, fallback: string): { kind: ForYouKind; text: string } {
  if (status?.status === "ready") return { kind: "ready", text: READY_TEXT[lane] ?? fallback };
  return { kind: "your-turn", text: (status && turnStatusLine(lane, status)) ?? fallback };
}

/**
 * The one line an open question gets: its first question, then "(and N more)". For you's entries and a project chat's
 * notification both use it (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md).
 */
export function questionLine(questions: Question[]): string {
  const first = questions[0]?.question ?? "A question is waiting.";
  const more = questions.length - 1;
  return more > 0 ? `${first} (and ${more} more)` : first;
}

/** What a waiting card wants: the first match of the spec's table wins. */
export function whatItWants(input: WaitInput): { kind: ForYouKind; text: string } {
  const { lane, pending, lastChat, review, turnStatus } = input;
  // A question you chose to talk over in an ask-again lane stays open, so the entry keeps its place, saying so
  // (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md, The page).
  if (pending?.kind === "question" && pending.talking) {
    return { kind: "question", text: `Not answered, to talk it over: ${questionLine(pending.questions)}` };
  }
  if (pending?.kind === "question") return { kind: "question", text: questionLine(pending.questions) };
  if (pending?.kind === "permission") return { kind: "permission", text: `Allow ${pending.toolName}?` };
  // A paused card has no error line, since nothing ran (docs/specs/2026-12-03-pause-before-build.md, While it's paused).
  if (input.paused) return { kind: "paused", text: "Paused before the planner. Resume when you want it planned and built." };
  // A plan that has to wait says so in its own words, ahead of a plain stuck line, as they read now: a card it names that
  // landed since reads as on main (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, On Home).
  if (lastChat?.kind === "error" && lastChat.wait) return { kind: "plan-waits", text: planWaitNow(lastChat.message, lastChat.wait) };
  if (lastChat?.kind === "error") return { kind: "stuck", text: lastChat.message };
  switch (lane) {
    case "refine":
      return talkLine(lane, turnStatus, "Reply to the product owner, or say Good.");
    case "mockup":
      return talkLine(lane, turnStatus, "Reply to the designer, or say Good.");
    case "spec":
      // The review's state says more than the writer's status does, so its two lines stay as they are.
      if (review === "fresh") return { kind: "sign-off", text: "Reviewed. Sign off, or reply to the spec writer." };
      if (review === "stale") {
        return { kind: "review-again", text: "The spec changed since its review. Press Review again, or reply." };
      }
      return talkLine(lane, turnStatus, "Reply to the spec writer, or press Review when the spec is ready.");
    case "tryit":
      return { kind: "try-it", text: "Ready to test." };
    case "ship": {
      const skipped = input.skippedTryIt;
      if (!skipped) return { kind: "land", text: "Ready to land on main." };
      return {
        kind: "land",
        text: skipped.movedOn === null
          ? `Ready to land on main. Try it was skipped: ${skipped.reason}`
          : `Check didn't pass, and you moved it on. Try it was skipped: ${skipped.reason}`,
      };
    }
    case "ideas": {
      const title = input.waitsFor?.title ?? null;
      return {
        kind: "ready",
        text: title === null
          ? "The card it waited for is on main. Start it when you're ready."
          : `“${title}” is on main. Start it when you're ready.`,
      };
    }
    default:
      return { kind: "waiting", text: "Nothing is running. Open the card to carry on." };
  }
}

/**
 * The lane actions an entry offers outside Ship: those you press without the card page's forms or its Ship plan. Send
 * back is left off, since its feedback box is on the card page.
 */
const ENTRY_ACTIONS: ReadonlySet<LaneActionId> = new Set<LaneActionId>([
  "start", "good", "skip-mockup", "keep", "dont-keep", "review", "review-signoff", "signoff", "retry", "back-to-spec", "back-to-build",
  "move-on", "accept-land", "accept",
  // One step back before sign-off (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md).
  "back-to-refine", "back-to-mockup",
  // A paused card's Resume (docs/specs/2026-12-03-pause-before-build.md).
  "resume",
  // Park is a lane action only on a plan's wait line, where Home offers it first
  // (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md).
  "park",
]);

/**
 * A Ship entry's actions. Discard them and land comes with Land on main's confirm row, and Retry is left off: it lands
 * again without asking, while Land on main in the same entry confirms first. Prepare again & land and Commit them and
 * land come with that row too, so Land on main stays the entry's main button.
 */
const SHIP_ACTIONS: ReadonlySet<LaneActionId> = new Set<LaneActionId>(["land", "back-to-tryit", "back-to-build"]);

/**
 * The lane actions a For you entry offers (docs/specs/2026-11-28-for-you-actions.md, What For you offers). None for a
 * question or permission, since every action waits on the answer. A card in Try it offers Accept & land on main, its
 * main button (Home passes no feedback, so the box never greys it), and Accept, and a failed Send back pick its error
 * line's actions, but never Send back, whose feedback box is on the card page
 * (docs/specs/2026-11-29-accept-and-the-app-s-link-on-for-you.md, docs/specs/2026-12-08-accept-land-on-main-in-try-it.md).
 * Ship's Land on main is always enabled: the list never reads the plan, and the button only opens the confirm row that
 * does. Stop never shows: a listed card isn't working, apart from a question asked mid-turn.
 */
export function forYouActions(kind: ForYouKind, input: LaneActionInput): LaneActionState[] {
  if (kind === "question" || kind === "permission") return [];
  const actions = laneActions(input);
  if (input.lane === "ship") {
    return actions
      .filter((action) => SHIP_ACTIONS.has(action.id))
      .map((action) => (action.id === "land" ? { ...action, primary: true, enabled: true, reason: null } : action));
  }
  return actions.filter((action) => ENTRY_ACTIONS.has(action.id));
}

/**
 * The setup's entry a person opens to try the app: the first marked `open` that has an address, or else the last with an
 * address, which covers setups stored before the mark existed. Null when no entry has an address (a CLI, a worker).
 */
export function openStart(start: StartCommand[]): StartCommand | null {
  return start.find((s) => s.open && s.url !== null) ?? start.findLast((s) => s.url !== null) ?? null;
}

/**
 * A Try it entry's link to the running app, or the line that says why there's none
 * (docs/specs/2026-11-29-accept-and-the-app-s-link-on-for-you.md, The link or the line): the first match wins. The
 * setup's status comes before `openStart`, since a running, missing or failed setup is stored with no start entries.
 * The process is found by `what` and port, as the runner tells processes apart.
 */
export function entryApp(
  card: { appStopped: boolean; setup: SetupReport | null }, processes: AppProcess[],
): ForYouApp | null {
  if (card.appStopped) return { line: "App stopped" };
  if (card.setup?.status === "running") return { line: "App starting…" };
  if (!card.setup || card.setup.status === "failed") return { line: "App didn't start" };
  const open = openStart(card.setup.start);
  if (!open) return null;
  const port = open.port ?? portFromUrl(open.url);
  const proc = processes.find((p) => p.what === open.what && p.port === port);
  if (!proc || proc.state === "starting") return { line: "App starting…" };
  if (proc.state === "running") {
    return { url: proc.url ?? open.url!, devicePort: proc.devicePort ?? null, deviceReason: proc.deviceReason ?? null };
  }
  return { line: "App didn't start" };
}

/**
 * What a Refine or Spec entry shows the card will deliver, or the line that says there's none yet
 * (docs/specs/2026-12-01-what-you-get-on-home-s-refine-and-spec-e.md, The server): a Spec card's What you get from its
 * Outcome, cut out with the Spec view's own chapter reader, with its Nothing to try reason
 * (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md), and a Refine card's What done looks like from its
 * brief, blanks left out. Null in every other lane.
 */
export function entryWhatYouGet(
  lane: Lane, brief: Brief | null, spec: { text: string | null } | null,
): ForYouWhatYouGet | null {
  if (lane === "spec") {
    if (spec?.text == null) return { line: "No spec yet" };
    const markdown = whatYouGet(spec.text);
    return markdown === null
      ? { line: "Nothing under What you get yet" }
      : { from: "spec", markdown, nothingToTry: nothingToTry(spec.text) };
  }
  if (lane === "refine") {
    if (!brief) return { line: "No brief yet" };
    const bullets = brief.whatDoneLooksLike.filter((bullet) => bullet.trim() !== "");
    return bullets.length === 0 ? { line: "Nothing under What done looks like yet" } : { from: "brief", bullets };
  }
  return null;
}
