// The card page's and For you's side of the lane actions (docs/specs/2026-11-28-for-you-actions.md): the definition in
// packages/shared, read from the live CardDetail, the api call behind each action that takes no body, and the context
// a card-page component reports a pressed action through.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  laneActions, type CardDetail, type LandBody, type LaneActionId, type LaneActionState, type ShipPlan, type WaitLink,
} from "@hive/shared";
import { type Api } from "../api/client";
import { useBackend } from "./backendScope";
import { WAIT_FOR_IMAGES } from "./useImageTray";

/** What the card page knows that the card doesn't carry: Ship's plan, once read, Try it's feedback box, and Ideas' fields. */
export interface LaneActionExtras {
  shipPlan?: ShipPlan | null;
  hasFeedback?: boolean;
  /** Ideas' title and text are both filled; left out, it reads as filled. */
  ideaFilled?: boolean;
  /**
   * The Idea panel's unsaved Waits for pick, which greys Start before you save
   * (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md). Left out, the card's own link is read.
   */
  waitsFor?: WaitLink | null;
  /**
   * An image in the box Send back (or Ideas' Start) sends still uploads: the action greys with "Wait for the images to
   * finish." (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md).
   */
  imagesBusy?: boolean;
  /**
   * The card's backend answers; false greys every action as "Can't reach <machine>."
   * (docs/specs/2026-12-19-several-backends-in-one-page.md). Left out, it reads as reachable.
   */
  reachable?: boolean;
  machine?: string;
}

/**
 * Whether the card is landing now. `landing` comes only with a full load; the live card.updated event carries `state`,
 * which is working in Ship while it lands, or while it waits in the queue (it has a `queuePlace` then).
 */
export function isLanding(detail: CardDetail): boolean {
  return detail.landing || (detail.lane === "ship" && detail.state === "working" && detail.queuePlace == null);
}

/**
 * `laneActionsFor` with the enclosing scope's reach: while its backend can't be reached every action greys as
 * "Can't reach studio." (docs/specs/2026-12-19-several-backends-in-one-page.md, The backend scope).
 */
export function useLaneActionsFor(): (detail: CardDetail, extras?: LaneActionExtras) => LaneActionState[] {
  const { reach, machine } = useBackend();
  return useCallback(
    (detail, extras = {}) => laneActionsFor(detail, { ...extras, reachable: reach !== "unreachable", machine }),
    [reach, machine],
  );
}

/** The card's lane actions as they stand now, from the live card. */
export function laneActionsFor(detail: CardDetail, extras: LaneActionExtras = {}): LaneActionState[] {
  const actions = laneActions({
    lane: detail.lane,
    turnRunning: detail.turnRunning,
    pending: detail.pending !== null,
    lastChat: detail.chat.at(-1) ?? null,
    spec: detail.spec ? { review: detail.spec.review, hasText: detail.spec.text !== null } : null,
    landing: isLanding(detail),
    queuePlace: detail.queuePlace,
    shipPlan: extras.shipPlan ?? null,
    hasFeedback: extras.hasFeedback ?? false,
    ideaFilled: extras.ideaFilled,
    mockup: detail.mockup,
    sendBack: detail.sendBack !== null,
    waiting: detail.waiting !== null,
    seeding: detail.seed?.state === "running",
    turnStatus: detail.turnStatus,
    waitsFor: extras.waitsFor !== undefined ? extras.waitsFor : detail.waitsFor,
    branch: detail.branch,
    paused: detail.paused,
    signedOff: detail.signedOff,
    reachable: extras.reachable,
    machine: extras.machine,
  });
  if (!extras.imagesBusy) return actions;
  // The shared definition doesn't know about uploads: the actions that send a box's words wait for them here.
  return actions.map((action) =>
    (action.id === "send-back" || action.id === "start") && action.enabled
      ? { ...action, enabled: false, reason: WAIT_FOR_IMAGES }
      : action,
  );
}

/**
 * A held confirmation as the live list has it now: the action, while it's still enabled and still asks; null once a
 * live update greyed it or the session stopped waiting, so a stale row never stays up.
 */
export function stillAsking(actions: readonly LaneActionState[], held: LaneActionState | null): LaneActionState | null {
  if (!held) return null;
  const now = actions.find((action) => action.id === held.id);
  return now?.enabled && now.confirm ? now : null;
}

/**
 * `stillAsking`, and once it finds nothing the held confirmation is dropped with `drop`, so a row a live update took
 * down doesn't come back by itself when the session waits again: only a new press asks again.
 */
export function useStillAsking(
  actions: readonly LaneActionState[], held: LaneActionState | null, drop: () => void,
): LaneActionState | null {
  const asking = stillAsking(actions, held);
  const stale = held !== null && asking === null;
  useEffect(() => {
    if (stale) drop();
  }, [stale, drop]);
  return asking;
}

/** The action with this id, if it's on offer. */
export function actionOf(actions: readonly LaneActionState[], id: LaneActionId): LaneActionState | undefined {
  return actions.find((action) => action.id === id);
}

/**
 * The one line under a place's lane-action buttons (docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md,
 * The reason line): empty while the primary action is enabled; its reason while it's greyed, or, when it's greyed only
 * for an empty box, the first other greyed action's reason; with no primary on offer, the first greyed action's reason.
 */
export function greyedReason(actions: readonly LaneActionState[]): string | null {
  const primary = actions.find((action) => action.primary);
  if (primary?.enabled) return null;
  if (primary?.reason) return primary.reason;
  return actions.find((action) => action !== primary && !action.enabled && action.reason)?.reason ?? null;
}

/**
 * The ways to land a Ship card that isn't landing: Land on main, Discard them and land when the plan lists uncommitted
 * work, and what the card's last line offers, as the plan says it.
 */
export function landActions(plan: ShipPlan): LaneActionState[] {
  return laneActions({
    lane: "ship",
    turnRunning: false,
    pending: false,
    lastChat: null,
    spec: null,
    landing: false,
    shipPlan: plan,
    hasFeedback: false,
  }).filter((action) => action.id in LAND_FIRST);
}

/** Each way to land, and what the server does first. */
export const LAND_FIRST: Partial<Record<LaneActionId, LandBody | undefined>> = {
  land: undefined,
  "prepare-and-land": { prepare: true },
  "commit-and-land": { commit: true },
  "discard-and-land": { discard: true },
};

/** The actions you press without filling anything in. Start and Send back keep their forms. */
export type LaneActionCall = Exclude<LaneActionId, "start" | "send-back">;

/**
 * Each such action's api call on one backend's api, the same route on the card page and For you. Wrapped, so a test's
 * spy on `api` holds. `confirmed` is true when you pressed it in its confirm row: only then may Prepare again & land
 * discard files, the ones that row listed.
 */
export const laneActionCalls = (api: Api): Record<LaneActionCall, (cardId: string, confirmed?: boolean, choice?: LaneActionId) => Promise<unknown>> => ({
  good: (id) => api.good(id, { skipMockup: false }),
  "skip-mockup": (id) => api.good(id, { skipMockup: true }),
  keep: (id) => api.good(id, { keep: true }),
  "dont-keep": (id) => api.good(id, { keep: false }),
  review: (id) => api.review(id),
  "review-signoff": (id) => api.review(id, { signoff: true }),
  signoff: (id) => api.signoff(id),
  resume: (id) => api.resume(id),
  retry: (id) => api.retry(id),
  "back-to-spec": (id) => api.backToSpec(id),
  "back-to-refine": (id) => api.backToRefine(id),
  "back-to-mockup": (id) => api.backToMockup(id),
  "back-to-build": (id) => api.backToBuild(id),
  "move-on": (id) => api.moveOn(id),
  accept: (id) => api.accept(id),
  "accept-land": (id, _confirmed, choice) =>
    api.accept(
      id,
      choice === "commit-and-land" ? { land: true, commit: true }
        : choice === "discard-and-land" ? { land: true, discard: true }
        : { land: true },
    ),
  land: (id) => api.land(id),
  "prepare-and-land": (id, confirmed) => api.land(id, confirmed ? { discard: true, prepare: true } : { prepare: true }),
  "commit-and-land": (id) => api.land(id, { commit: true }),
  "discard-and-land": (id) => api.land(id, { discard: true }),
  "back-to-tryit": (id) => api.backToTryIt(id),
  "leave-queue": (id) => api.leaveQueue(id),
  stop: (id) => api.stop(id),
  // Only a plan's wait line offers Park as a lane action; the ☰'s Park asks in the band (ParkCard).
  park: (id) => api.park(id),
});

/** A place's own calls for actions that need what you typed (Start, Send back), or that do more than their api call. */
export type LaneActionCalls = Partial<Record<LaneActionId, () => Promise<unknown>>>;

/** The call behind an action: the place's own, or the shared one. Start and Send back have none of their own. */
function callFor(
  api: Api, id: LaneActionId, cardId: string, calls: LaneActionCalls | undefined, confirmed: boolean, choice?: LaneActionId,
): () => Promise<unknown> {
  const own = calls?.[id];
  if (own) return own;
  if (id === "start" || id === "send-back") {
    return () => Promise.reject(new Error(`${id} needs its call from the page.`));
  }
  return () => laneActionCalls(api)[id](cardId, confirmed, choice);
}

/**
 * Press a lane action in one place (the lane bar, the Send row, Try it's feedback form): run its call, then reload the
 * card and report it to the page, only once the call succeeded. A refusal shows as `error` and reports nothing. `busy`
 * is true while a call pressed here runs, and the place greys all its buttons meanwhile.
 *
 * An action with `confirm` set isn't called by `press`: it's held as `confirming` (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md,
 * The confirmation). The place draws a `ConfirmRow` for it; `confirm` runs the call, `cancel` drops it.
 */
export function useLaneActionPress(
  cardId: string,
  { calls, onMoved, prepare: ownPrepare, onRefused: ownRefused }: {
    calls?: LaneActionCalls;
    onMoved: () => void;
    /**
     * Read before a press that asks or sends: returns the action as it stands now, with its question if it has one.
     * Try it's Accept & land on main reads the ship plan again here, since a plan read earlier is never trusted alone.
     */
    prepare?: (action: LaneActionState) => Promise<LaneActionState>;
    /** A call was refused: the message, for a place that reads something again. */
    onRefused?: (message: string) => void;
  },
): {
  press: (action: LaneActionState | LaneActionId) => Promise<void>;
  busy: boolean;
  error: string | null;
  confirming: LaneActionState | null;
  confirm: (choice?: LaneActionId) => Promise<void>;
  cancel: () => void;
} {
  const { api } = useBackend();
  const page = useContext(PressHooks);
  const prepare = ownPrepare ?? page.prepare;
  const onRefused = ownRefused ?? page.onRefused;
  const [busy, setBusy] = useState(false);
  // A ref as well as state: a second click lands before the re-render that greys the button, and must send nothing.
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<LaneActionState | null>(null);
  const laneActionDone = useLaneActionDone();

  async function run(id: LaneActionId, confirmed = false, choice?: LaneActionId) {
    if (busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setBusy(true);
    try {
      await callFor(api, id, cardId, calls, confirmed, choice)();
      onMoved();
      laneActionDone(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong.";
      setError(message);
      onRefused?.(message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function press(given: LaneActionState | LaneActionId) {
    if (busyRef.current) return;
    let action = given;
    if (prepare && typeof given !== "string") {
      busyRef.current = true;
      setBusy(true);
      setError(null);
      try {
        action = await prepare(given);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong.");
        return;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    }
    if (typeof action !== "string" && action.confirm) {
      setError(null);
      setConfirming(action);
      return;
    }
    await run(typeof action === "string" ? action : action.id);
  }

  async function confirm(choice?: LaneActionId) {
    const action = confirming;
    if (!action) return;
    setConfirming(null);
    await run(action.id, true, choice);
  }

  const cancel = useCallback(() => setConfirming(null), []);
  return { press, busy, error, confirming, confirm, cancel };
}

/**
 * What a lane view gives every place that presses its actions (the bar, the Send row, the dock): Try it reads the ship
 * plan again before Accept & land on main goes out, and after a refusal for files.
 */
export interface PressHooks {
  prepare?: (action: LaneActionState) => Promise<LaneActionState>;
  onRefused?: (message: string) => void;
}
const PressHooks = createContext<PressHooks>({});
export const PressHooksProvider = PressHooks.Provider;

/**
 * What a component calls after a lane action's call resolved, Stop included, and never after a refusal
 * (docs/specs/2026-11-28-back-to-for-you-after-a-lane-action.md). The Card page provides it and decides what follows;
 * outside it, as on For you and in a component's own tests, it does nothing.
 */
const LaneActionDone = createContext<(id: LaneActionId) => void>(() => {});
export const LaneActionDoneProvider = LaneActionDone.Provider;

/** The page's handler for a lane action that succeeded. */
export function useLaneActionDone(): (id: LaneActionId) => void {
  return useContext(LaneActionDone);
}
