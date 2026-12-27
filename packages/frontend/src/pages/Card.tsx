import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, useLocation } from "react-router";
import { useBackend } from "../components/backendScope";
import {
  LANES, joinImages, lanesBefore, type CardDetail, type CheckRound, type Lane, type LaneActionId, type LaneActionState, type WaitLink,
} from "@hive/shared";
import { AmendmentBand, AmendmentView } from "../components/AmendmentView";
import { BriefPanel } from "../components/BriefPanel";
import { BuildView } from "../components/BuildView";
import { BuildRoundView } from "../components/BuildRoundView";
import { Rounds, roundNumber } from "../components/Rounds";
import { BugList, CheckView } from "../components/CheckView";
import { ChecklistView } from "../components/ChecklistView";
import { DockPortal, useCardDock } from "../components/cardDock";
import { useCardFrame } from "../components/cardFrame";
import { useBackToHome } from "../components/fromForYou";
import { trayHolds, useImageTray } from "../components/useImageTray";
import {
  greyedReason,
  LaneActionDoneProvider,
  useLaneActionsFor,
  useStillAsking,
  useLaneActionPress,
  type LaneActionCalls, type PressHooks, PressHooksProvider,
} from "../components/laneActions";
import { LaneActionButtons, LaneActionNote } from "../components/LaneActionButtons";
import laneBarStyles from "../components/LaneBar.module.css";
import { ConfirmRow } from "../components/ConfirmRow";
import { LaneBar, ReviewStateLine, TurnStatusLine, turnStatusText } from "../components/LaneBar";
import { Chat, isAtBottom, PastChat } from "../components/Chat";
import { YourWords } from "../components/YourWords";
import { IdeaPanel, ideaChanged, ideaFilled, waitsForChanged } from "../components/IdeaPanel";
import { IdeaView } from "../components/IdeaView";
import { WaitsForLine } from "../components/WaitsForLine";
import { KeepMockupLine } from "../components/KeepMockupLine";
import { MockupLookBack, MockupPanel } from "../components/MockupPanel";
import { DonePanel, ShipPanel } from "../components/ShipPanel";
import { TestGuide, TryItPanel } from "../components/TryItPanel";
import { EarlierFeedback, TryItFeedback } from "../components/TryItFeedback";
import { usePhone } from "../components/phone";
import { useShipPlan } from "../components/useShipPlan";
import { PauseSwitch } from "../components/PauseSwitch";
import { PlanView } from "../components/PlanView";
import { SpecView } from "../components/SpecView";
import { Panel } from "../components/ui/Panel";
import { onlyCommandWord } from "../components/ui/commandWord";
import { hiveCommandsOf } from "../components/hiveCommands";
import type { CardLive } from "../components/cardState";
import styles from "./Card.module.css";

/**
 * What the plan's chat says it waits for, when its last line is a wait. A named card that has landed is on main now,
 * and Retry plans it (docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md).
 */
function planWaitLine(detail: CardDetail): string | null {
  const last = detail.chat.at(-1);
  if (detail.lane !== "plan" || last?.kind !== "error" || !last.wait) return null;
  const card = last.wait.card;
  if (!card?.title) return "No plan yet: it waits for code that isn't in this card's worktree.";
  return card.lane === "done"
    ? `No plan yet: “${card.title}” is on main now, so Retry plans it.`
    : `No plan yet: it waits for “${card.title}” to land.`;
}

function PlanPanel({ detail }: { detail: CardDetail }) {
  // A sign-off with Pause before the planner on leaves the card in Plan with no planner started; a plan from an earlier
  // sign-off stays on the card (docs/specs/2026-12-03-pause-before-build.md, While it's paused).
  const paused = detail.lane === "plan" && detail.paused;
  return (
    <Panel title="Plan">
      {detail.plan ? (
        <>
          {paused && <p className={styles.muted}>Paused before the planner. This is the plan from before the spec changed.</p>}
          <PlanView plan={detail.plan} />
        </>
      ) : (
        <p className={styles.muted}>
          {paused
            ? "No plan yet: the card is paused before the planner."
            : detail.lane === "plan" && detail.turnRunning
            ? "The planner is writing the plan…"
            : planWaitLine(detail) ?? "The plan appears here once the planner has written it."}
        </p>
      )}
    </Panel>
  );
}

function BuildPanel({ detail }: { detail: CardDetail }) {
  if (!detail.build && detail.issues.length === 0 && detail.decisions.length === 0) return null;
  return (
    <Panel title="Build">
      <BuildView build={detail.build} issues={detail.issues} decisions={detail.decisions} lane={detail.lane} />
    </Panel>
  );
}

const laneName = (lane: Lane) => LANES.find((l) => l.id === lane)?.name ?? lane;

/**
 * The lanes a card can be looked back at: the ones before its own, except a lane it skipped
 * (docs/specs/2026-11-27-card-lane-artifacts.md).
 */
export function lookBackLanes(current: Lane, skipped: Lane[] = []): Lane[] {
  return lanesBefore(current).filter((lane) => !skipped.includes(lane));
}

/** Who a finished lane's chat was with, as the left panel's title. */
export const PAST_CHAT_TITLE: Partial<Record<Lane, string>> = {
  ideas: "Project chat",
  refine: "Product owner",
  mockup: "Designer",
  spec: "Spec writer",
  plan: "Planner",
  build: "Developer",
  check: "Reviewer and tester",
  tryit: "Your call",
  ship: "Landing",
};

/** What a lane is about, the right column's name, as the phone's second tab. */
export const RIGHT_TITLE: Record<Lane, string> = {
  ideas: "Idea",
  refine: "Brief",
  mockup: "Mockup",
  spec: "Spec",
  plan: "Plan",
  build: "Build",
  check: "Check",
  tryit: "Try it",
  ship: "Ship",
  done: "Spec",
};

/**
 * Keeps the phone's chat at its newest line: it opens there, and follows new lines while you're at the bottom, as a
 * framed chat log does on a wide window. The page scrolls, not the log.
 */
function useFollowChat(scroller: HTMLElement | null, content: RefObject<HTMLDivElement | null>, active: boolean) {
  const atBottom = useRef(true);
  useEffect(() => {
    if (!scroller) return;
    const onScroll = () => {
      atBottom.current = isAtBottom(scroller);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [scroller]);
  useLayoutEffect(() => {
    if (!active || !scroller) return;
    scroller.scrollTop = scroller.scrollHeight;
    atBottom.current = true;
  }, [active, scroller]);
  useEffect(() => {
    const box = content.current;
    if (!active || !scroller || !box || typeof ResizeObserver === "undefined") return;
    // The chat growing, or the page shrinking as the keyboard opens: the newest line stays in view.
    const observer = new ResizeObserver(() => {
      if (atBottom.current) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(box);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [active, scroller, content]);
}

/**
 * The card page's two halves as tabs on the phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md,
 * Card page): named for the left panel and the right column, sticking at the top while the band scrolls away. It opens
 * on the chat tab; the caller keys it by lane, so a lane change goes back to it. Both panes stay mounted, the other one
 * hidden, so the chat keeps its place and its dock. A dot on the chat tab says a question waits there. With nothing on
 * the left (a typed idea), there are no tabs. The dock's content portals to the frame's slot, whichever tab shows.
 */
function PhoneColumns({
  leftTitle, rightTitle, left, right, chatDot = false, dock = null,
}: {
  leftTitle: string;
  rightTitle: string;
  left: ReactNode | null;
  right: ReactNode;
  chatDot?: boolean;
  dock?: ReactNode;
}) {
  const [tab, setTab] = useState<"chat" | "lane">(left ? "chat" : "lane");
  const { scroller } = useCardDock();
  const id = useId();
  const markRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  useFollowChat(scroller, chatRef, left !== null && tab === "chat");

  // A new tab starts at the tabs, not wherever the other one was scrolled to.
  function pick(next: "chat" | "lane") {
    if (next === tab) return;
    const mark = markRef.current;
    if (scroller && mark) {
      const at = mark.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      if (scroller.scrollTop > at) scroller.scrollTop = at;
    }
    setTab(next);
  }

  if (!left) {
    return (
      <>
        <div className={styles.phonePane}>{right}</div>
        {dock}
      </>
    );
  }
  return (
    <>
      <div ref={markRef} />
      <div className={styles.tabsBar}>
        <div className={styles.tabs} role="tablist" aria-label="The card's two halves">
          <button
            type="button"
            role="tab"
            id={`${id}-chat`}
            className={styles.tab}
            aria-selected={tab === "chat"}
            aria-controls={`${id}-chat-pane`}
            onClick={() => pick("chat")}
          >
            {leftTitle}
            {chatDot && tab !== "chat" ? <span className={styles.tabDot} role="img" aria-label="A question waits" /> : null}
          </button>
          <button
            type="button"
            role="tab"
            id={`${id}-lane`}
            className={styles.tab}
            aria-selected={tab === "lane"}
            aria-controls={`${id}-lane-pane`}
            onClick={() => pick("lane")}
          >
            {rightTitle}
          </button>
        </div>
      </div>
      <div
        ref={chatRef}
        role="tabpanel"
        id={`${id}-chat-pane`}
        aria-labelledby={`${id}-chat`}
        className={styles.phonePane}
        hidden={tab !== "chat"}
      >
        {left}
      </div>
      <div
        role="tabpanel"
        id={`${id}-lane-pane`}
        aria-labelledby={`${id}-lane`}
        className={styles.phonePane}
        hidden={tab !== "lane"}
      >
        {right}
      </div>
      {dock}
    </>
  );
}

/** The lane bar's actions in the phone's dock: not drawn when there are none. */
function DockedLaneBar({
  cardId, actions, calls, onMoved,
}: { cardId: string; actions: LaneActionState[]; calls?: LaneActionCalls; onMoved: () => void }) {
  if (actions.length === 0) return null;
  return (
    <DockPortal>
      <LaneBar cardId={cardId} actions={actions} calls={calls} onMoved={onMoved} docked />
    </DockPortal>
  );
}

/** What a finished lane produced, for the right-hand column. */
function PastArtifact({ detail, lane }: { detail: CardDetail; lane: Lane }) {
  const none = (text: string) => <p className={styles.muted}>{text}</p>;
  const history = detail.history;
  switch (lane) {
    case "ideas":
      return (
        <Panel title="Idea">
          <IdeaView title={detail.ideaTitle} text={detail.ideaText} />
        </Panel>
      );
    case "refine":
      return (
        <Panel title="Brief">
          <BriefPanel brief={detail.brief} />
        </Panel>
      );
    case "mockup":
      return (
        <Panel title="Mockup">
          <MockupLookBack cardId={detail.id} mockup={detail.mockup} hasWorktree={detail.worktreePath !== null} />
        </Panel>
      );
    case "spec":
      return (
        <Panel title="Spec">
          {detail.spec?.text != null ? <SpecView spec={detail.spec} /> : none(specMissing(detail, "The spec"))}
        </Panel>
      );
    case "plan":
      if (history.plans.length > 0) {
        return (
          <Panel title="Plan">
            <Rounds
              rounds={history.plans.map((plan, i) => ({
                heading: `Plan ${roundNumber(history.plans.length, i)}`,
                content: <PlanView plan={plan} />,
              }))}
            />
          </Panel>
        );
      }
      return <Panel title="Plan">{detail.plan ? <PlanView plan={detail.plan} /> : none("No plan is kept.")}</Panel>;
    case "build":
      if (history.builds.length > 0) {
        return (
          <Panel title="Build">
            <Rounds
              rounds={history.builds.map((round, i) => ({
                heading: `Round ${roundNumber(history.builds.length, i)}`,
                content: <BuildRoundView round={round} files={i === 0 ? detail.build?.files : undefined} />,
              }))}
            />
          </Panel>
        );
      }
      return (
        <Panel title="Build">
          {detail.build || detail.issues.length > 0 || detail.decisions.length > 0
            ? <BuildView build={detail.build} issues={detail.issues} decisions={detail.decisions} lane={detail.lane} />
            : none("No build report is kept.")}
        </Panel>
      );
    case "check":
      if (history.checks.length > 0) {
        return (
          <Panel title="Check">
            <Rounds
              rounds={history.checks.map((record, i) => {
                const n = roundNumber(history.checks.length, i);
                return {
                  heading: `Round ${n}`,
                  content: <CheckView check={record} round={n} issues={record.issues} heading={false} />,
                };
              })}
            />
          </Panel>
        );
      }
      return <Panel title="Check">{detail.check ? <CheckView check={detail.check} /> : none("No Check round is kept.")}</Panel>;
    case "tryit":
      return (
        <Panel title="Try it">
          <div className={styles.stack}>
            <TestGuide specText={detail.spec?.text ?? null} check={detail.check} unreadable={specMissing(detail, "The test guide")} />
            {detail.history.tryit.flatMap((round) =>
              round.kind === "amendment" ? [<AmendmentView key={round.amendment.n} amendment={round.amendment} words={false} />] : [],
            )}
          </div>
        </Panel>
      );
    case "ship":
      return <DonePanel landed={detail.landed} />;
    default:
      return null;
  }
}

/** Why the spec, or what's read from it, can't be shown: only a landed card's spec is on main, any other's should be in its worktree. */
function specMissing(detail: CardDetail, what: string): string {
  return detail.specPath && detail.landed
    ? `${what} can't be shown here: it's on main at ${detail.specPath}.`
    : `${what} can't be shown here.`;
}

/** Try it's look-back, left: what was said in the lane, then whether you accepted, and every Send back's words. */
function PastTryItTalk({ detail, chat }: { detail: CardDetail; chat: CardDetail["chat"] }) {
  const history = detail.history.tryit;
  const accepted = history[0]?.kind === "accepted";
  const feedback = history.flatMap((round) => (round.kind === "accepted" ? [] : [round]));
  const feedbackTotal = feedback.filter((round) => round.kind === "feedback").length;
  let feedbackSeen = 0;
  const rounds = feedback.map((round) =>
    round.kind === "amendment"
      ? {
          heading: `Amendment ${round.amendment.n}`,
          content: (
            <YourWords text={round.amendment.words} caption={{ who: "You", lane: "tryit" }}>
              {(words) => <p className={styles.feedbackText}>{words}</p>}
            </YourWords>
          ),
        }
      : {
          heading: `Feedback ${roundNumber(feedbackTotal, feedbackSeen++)}`,
          content: (
            <YourWords text={round.text} caption={{ who: "You", lane: "tryit" }}>
              {(words) => <p className={styles.feedbackText}>{words}</p>}
            </YourWords>
          ),
        },
  );
  return (
    <Panel title={PAST_CHAT_TITLE.tryit}>
      <div className={styles.stack}>
        <PastChat items={chat} lane="tryit" />
        {accepted ? <p>Accepted</p> : null}
        {rounds.length > 0 ? <Rounds rounds={rounds} /> : null}
        {!accepted && rounds.length === 0 ? <p className={styles.muted}>No feedback or acceptance is kept.</p> : null}
      </div>
    </Panel>
  );
}

/**
 * A finished lane, looked back at: its chat on the left and what it produced on the right. It is built only from
 * display components, never the live lane's bars and panels, so there is nothing here to press
 * (docs/specs/2026-11-27-card-lane-artifacts.md).
 */
export function PastLaneView({ detail, lane }: { detail: CardDetail; lane: Lane }) {
  const chat = detail.pastChats[lane] ?? [];
  const phone = usePhone();
  // A look-back on the phone has the tabs and no dock: there's nothing to press.
  if (phone) {
    const typedIdea = lane === "ideas" && chat.length === 0;
    return (
      <PhoneColumns
        key={lane}
        leftTitle={PAST_CHAT_TITLE[lane] ?? laneName(lane)}
        rightTitle={RIGHT_TITLE[lane]}
        left={typedIdea ? null : lane === "tryit" ? <PastTryItTalk detail={detail} chat={chat} /> : <PastChat items={chat} lane={lane} />}
        right={<PastArtifact detail={detail} lane={lane} />}
      />
    );
  }
  // A typed idea never had a chat: its look-back is the idea alone, on the right, as the live Ideas view lays it out.
  // Only an idea made from a project chat has a copy to show on the left
  // (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md, The card page).
  if (lane === "ideas" && chat.length === 0) {
    return (
      <div className={styles.columns}>
        <div className={styles.right}>
          <PastArtifact detail={detail} lane={lane} />
        </div>
      </div>
    );
  }
  return (
    <div className={styles.columns}>
      {/* Try it's talk is your feedback, so it goes on the left with the lane's chat. */}
      {lane === "tryit" ? (
        <PastTryItTalk detail={detail} chat={chat} />
      ) : (
        <Panel title={PAST_CHAT_TITLE[lane] ?? laneName(lane)}>
          <PastChat items={chat} lane={lane} />
        </Panel>
      )}
      <PastArtifact detail={detail} lane={lane} />
    </div>
  );
}

interface ViewProps {
  live: CardLive;
  onMoved: () => void;
}

/**
 * The lane bar at the top of a right column, in a wrapper that sticks while the column scrolls. Not drawn while it has
 * nothing to show (docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md, Where lane actions show).
 */
function LaneBarSlot({
  cardId,
  actions,
  calls,
  onMoved,
  state,
  control,
}: {
  cardId: string;
  actions: LaneActionState[];
  calls?: LaneActionCalls;
  onMoved: () => void;
  state?: ReactNode;
  control?: ReactNode;
}) {
  if (actions.length === 0 && !state) return null;
  return (
    <div className={styles.laneBar}>
      <LaneBar cardId={cardId} actions={actions} calls={calls} onMoved={onMoved} state={state} control={control} />
    </div>
  );
}

/**
 * The lane's actions next to Send: all but Stop, which Chat draws beside Send, at the row's end; then the reason line
 * and the row's own error under it. The row presses through its own hook, so its error and wait are its own.
 */
function useSendRow(cardId: string, actions: LaneActionState[], onMoved: () => void, pauseBeforePlanner: boolean) {
  const { press, busy, error, confirming, confirm, cancel } = useLaneActionPress(cardId, { onMoved });
  const row = actions.filter((action) => action.id !== "stop");
  const phone = usePhone();
  const asking = useStillAsking(actions, confirming, cancel);
  return {
    // The reply box's `/` list: the same buttons as `hive:` entries, pressed through this row's own press.
    hiveCommands: hiveCommandsOf(
      row.map((action) => (busy ? { ...action, enabled: false } : action)),
      (action) => void press(action),
    ),
    // Wherever Sign off shows, the pause switch does (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md).
    sendRowSwitch: row.some((action) => action.id === "signoff") ? (
      <PauseSwitch cardId={cardId} on={pauseBeforePlanner} compact={!phone} />
    ) : undefined,
    sendRowEnd: row.length > 0 ? <LaneActionButtons actions={row} press={press} busy={busy} /> : undefined,
    sendRowNote: (
      <>
        {asking ? <ConfirmRow action={asking} busy={busy} onConfirm={(choice) => void confirm(choice)} onCancel={cancel} /> : null}
        <LaneActionNote reason={greyedReason(actions)} error={error} align="end" />
      </>
    ),
  };
}

/**
 * A lane where you talk with its session: the chat on the left, and on the right the lane bar, then what the lane is
 * about. `actions` is the view's one list, for Chat's Stop and error line; `shown` is what the bar and the Send row
 * offer, the same list but in Spec before there's a spec.
 */
function ChatLane({
  live,
  onMoved,
  chatTitle,
  actions,
  shown = actions,
  state,
  control,
  rightClassName = styles.rightStack,
  phoneLead,
  phoneTop,
  children,
}: ViewProps & {
  chatTitle: string;
  actions: LaneActionState[];
  shown?: LaneActionState[];
  state?: ReactNode;
  /** Under the lane bar's buttons: Spec's pause switch. */
  control?: ReactNode;
  rightClassName?: string;
  /** On the phone, first in the dock: the turn status line. */
  phoneLead?: ReactNode;
  /** On the phone, at the top of the lane's tab: Spec's review state. */
  phoneTop?: ReactNode;
  children: ReactNode;
}) {
  const { detail } = live;
  const sendRow = useSendRow(detail.id, shown, onMoved, detail.pauseBeforePlanner);
  const phone = usePhone();
  if (phone) {
    // Refine, Mockup and Spec dock the chat's footer; Plan, Build and Check, which have no reply box, the lane bar's actions.
    const talk = detail.lane === "refine" || detail.lane === "mockup" || detail.lane === "spec";
    return (
      <PhoneColumns
        key={detail.lane}
        leftTitle={chatTitle}
        rightTitle={RIGHT_TITLE[detail.lane]}
        chatDot={detail.pending !== null}
        left={
          <Chat
            key={detail.lane}
            detail={detail}
            streaming={live.streaming}
            activity={live.activity}
            activityWait={live.activityWait}
            actions={actions}
            docked
            dockLead={phoneLead}
            {...sendRow}
          />
        }
        right={
          <>
            {phoneTop}
            {children}
          </>
        }
        dock={talk ? null : <DockedLaneBar cardId={detail.id} actions={shown} onMoved={onMoved} />}
      />
    );
  }
  return (
    <div className={styles.columns}>
      <Panel title={chatTitle} className={styles.chatPanel}>
        <Chat
          key={detail.lane}
          framed
          detail={detail}
          streaming={live.streaming}
          activity={live.activity}
          activityWait={live.activityWait}
          actions={actions}
          {...sendRow}
        />
      </Panel>
      <div className={rightClassName}>
        <LaneBarSlot cardId={detail.id} actions={shown} onMoved={onMoved} state={state} control={control} />
        {children}
      </div>
    </div>
  );
}

/**
 * Ideas: the idea is the lane's artifact, so it sits on the right like every lane's, under the bar with Start. The left
 * stays empty unless the idea came from a project chat: then it holds the copy of that chat. The view holds the title
 * and text, so Start can save them before it moves the card.
 */
function IdeasView({ live, onMoved }: ViewProps) {
  const actionsFor = useLaneActionsFor();
  const { api, path } = useBackend();
  const { detail } = live;
  const phone = usePhone();
  const [title, setTitle] = useState(detail.ideaTitle);
  const [text, setText] = useState(detail.ideaText);
  const [picked, setWaitsFor] = useState<WaitLink | null>(detail.waitsFor);
  // The saved pick is read from the live card, whose link follows the named card's lane: a copy taken at mount would
  // keep Start greyed after that card lands. An unsaved pick is the option as it was picked.
  const waitsFor = picked !== null && picked.id === detail.waitsFor?.id ? detail.waitsFor : picked;
  // Start's greyed reason reads the pick, saved or not.
  const [imagesBusy, setImagesBusy] = useState(false);
  const actions = actionsFor(detail, { ideaFilled: ideaFilled(title, text), waitsFor, imagesBusy });
  const calls: LaneActionCalls = {
    // A failed save throws here, so the card doesn't move and the bar shows why.
    start: async () => {
      if (ideaChanged(detail, title, text) || waitsForChanged(detail, waitsFor)) {
        await api.updateIdea(detail.id, { title: title.trim(), text: text.trim(), waitsFor: waitsFor?.id ?? null });
      }
      await api.moveCard(detail.id, { lane: "refine" });
    },
  };
  const lastPark = detail.parks.at(-1);
  const ideaPanel = (
    <>
      {lastPark ? (
        <p className={styles.parkedLine}>
          Parked from {laneName(lastPark.lane)} on{" "}
          {new Date(lastPark.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}. The work is kept on{" "}
          {lastPark.branch}. Its brief and spec are in <Link to={path(`/cards/${detail.id}/history`)}>History</Link>.
        </p>
      ) : null}
      <IdeaPanel detail={detail} title={title} text={text} onTitle={setTitle}
        onText={setText}
        waitsFor={waitsFor}
        onWaitsFor={setWaitsFor}
        onChanged={onMoved}
        onBusy={setImagesBusy}
      />
    </>
  );
  if (phone) {
    return (
      <PhoneColumns
        key={detail.lane}
        leftTitle={PAST_CHAT_TITLE.ideas!}
        rightTitle={RIGHT_TITLE.ideas}
        left={
          detail.chat.length > 0 ? (
            <div className={styles.stack}>
              <PastChat items={detail.chat} lane="ideas" />
              {detail.fromChat ? (
                <Link to={path(`/projects/${detail.projectId}/chat/${detail.fromChat.id}`)}>Open the chat</Link>
              ) : null}
            </div>
          ) : null
        }
        right={ideaPanel}
        dock={<DockedLaneBar cardId={detail.id} actions={actions} calls={calls} onMoved={onMoved} />}
      />
    );
  }
  return (
    <div className={styles.columns}>
      {detail.chat.length > 0 ? (
        <Panel title={PAST_CHAT_TITLE.ideas}>
          <div className={styles.stack}>
            <PastChat items={detail.chat} lane="ideas" />
            {detail.fromChat ? (
              <Link to={path(`/projects/${detail.projectId}/chat/${detail.fromChat.id}`)}>Open the chat</Link>
            ) : null}
          </div>
        </Panel>
      ) : null}
      <div className={`${styles.right} ${styles.rightStack}`}>
        <LaneBarSlot cardId={detail.id} actions={actions} calls={calls} onMoved={onMoved} />
        {ideaPanel}
      </div>
    </div>
  );
}

/**
 * The quiet line under the title (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Where a waiting
 * idea shows it): what an idea in Ideas waits for, what a started card waited for, or the ideas that wait for it.
 */
function WaitsLine({ detail }: { detail: CardDetail }) {
  const { path } = useBackend();
  const { waitsFor, waitedBy } = detail;
  if (detail.lane === "ideas" && waitsFor) return <WaitsForLine link={waitsFor} />;
  const direct = waitedBy.filter((entry) => entry.through === null);
  if (detail.lane !== "done" && waitedBy.length > 0) {
    const more = waitedBy.length - direct.length;
    return (
      <p className={styles.waitsLine}>
        Waiting for this card:{" "}
        {direct.map((entry, i) => (
          <span key={entry.id}>
            {i > 0 ? ", " : ""}
            <Link to={path(`/cards/${entry.id}`)}>{entry.title}</Link>
          </span>
        ))}
        {more > 0 ? ` · ${more} more after them` : ""}
      </p>
    );
  }
  if (detail.lane !== "ideas" && waitsFor && waitsFor.title !== null) return <WaitsForLine link={waitsFor} waited />;
  return null;
}

function RefineView({ live, onMoved }: ViewProps) {
  const actionsFor = useLaneActionsFor();
  const actions = actionsFor(live.detail);
  return (
    <ChatLane
      live={live}
      onMoved={onMoved}
      chatTitle="Product owner"
      actions={actions}
      state={turnStatusText(live.detail) ? <TurnStatusLine detail={live.detail} /> : undefined}
      phoneLead={<TurnStatusLine detail={live.detail} />}
    >
      <Panel title="Brief">
        <BriefPanel brief={live.detail.brief} />
      </Panel>
    </ChatLane>
  );
}

function MockupView({ live, onMoved }: ViewProps) {
  const actionsFor = useLaneActionsFor();
  const { detail } = live;
  const actions = actionsFor(detail);
  return (
    <ChatLane
      live={live}
      onMoved={onMoved}
      chatTitle="Designer"
      actions={actions}
      state={turnStatusText(detail) ? <TurnStatusLine detail={detail} /> : undefined}
      phoneLead={<TurnStatusLine detail={detail} />}
    >
      <Panel title="Mockup">
        <MockupPanel cardId={detail.id} mockup={detail.mockup} />
      </Panel>
      <Panel title="Brief">
        <BriefPanel brief={detail.brief} />
      </Panel>
    </ChatLane>
  );
}

/**
 * Spec: the right column doesn't scroll. The bar, with the review state, sits above the Spec panel, whose head stays put
 * and whose body scrolls the spec. Before the spec is written, the review means nothing yet: the bar and the Send row
 * offer only Stop and Retry, and Back to Refine and Back to Mockup.
 */
function SpecLaneView({ live, onMoved }: ViewProps) {
  const actionsFor = useLaneActionsFor();
  const { detail } = live;
  const actions = actionsFor(detail);
  // A Spec card has its spec's path from the start; "a spec" here is one the spec writer has written.
  const written = detail.spec?.text != null;
  // Back to Refine and Back to Mockup undo a mis-pressed Good with Stop, then Back
  // (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md).
  const early: ReadonlySet<string> = new Set(["stop", "retry", "back-to-refine", "back-to-mockup"]);
  const shown = written ? actions : actions.filter((action) => early.has(action.id));
  return (
    <ChatLane
      live={live}
      onMoved={onMoved}
      chatTitle="Spec writer"
      actions={actions}
      shown={shown}
      control={
        shown.some((action) => action.id === "signoff") ? (
          <PauseSwitch compact cardId={detail.id} on={detail.pauseBeforePlanner} />
        ) : undefined
      }
      state={
        turnStatusText(detail) || written ? (
          <div className={laneBarStyles.states}>
            <TurnStatusLine detail={detail} />
            {written ? <ReviewStateLine detail={detail} /> : null}
          </div>
        ) : undefined
      }
      rightClassName={styles.specColumn}
      phoneLead={<TurnStatusLine detail={detail} />}
      phoneTop={
        written ? (
          <div className={styles.reviewState}>
            <ReviewStateLine detail={detail} />
          </div>
        ) : undefined
      }
    >
      <Panel title="Spec" className={styles.specPanel}>
        <div className={styles.specHead}>
          <KeepMockupLine detail={detail} />
          <AmendmentBand amendment={detail.amendment} />
        </div>
        <div className={styles.specBody}>
          {detail.spec ? <SpecView spec={detail.spec} /> : <p className={styles.muted}>The spec writer is writing the spec…</p>}
        </div>
      </Panel>
    </ChatLane>
  );
}

function PlanLaneView({ live, onMoved }: ViewProps) {
  const actionsFor = useLaneActionsFor();
  return (
    <ChatLane live={live} onMoved={onMoved} chatTitle="Planner" actions={actionsFor(live.detail)}>
      <PlanPanel detail={live.detail} />
    </ChatLane>
  );
}

function BuildLaneView({ live, onMoved }: ViewProps) {
  const actionsFor = useLaneActionsFor();
  const { detail } = live;
  return (
    <ChatLane live={live} onMoved={onMoved} chatTitle="Developer" actions={actionsFor(detail)}>
      {detail.feedback ? (
        <Panel title={detail.shipAfterCheck ? "Sent back from Ship" : "Sent back from Try it"}>
          <YourWords text={detail.feedback} caption={{ who: "You", lane: detail.shipAfterCheck ? "ship" : "tryit" }}>
            {(words) => <p className={styles.feedbackText}>{words}</p>}
          </YourWords>
        </Panel>
      ) : null}
      {detail.check && checkFound(detail.check) ? (
        <Panel title="Check found">
          <CheckView check={detail.check} />
        </Panel>
      ) : detail.smallBugsSent.length > 0 ? (
        // Every trip but Check's own bugs clears Card.check, so what rides along comes from the card
        // (docs/changelog/2026-12-03-small-bugs-in-check.md).
        <Panel title="Small bugs from Check">
          <BugList bugs={detail.smallBugsSent} />
        </Panel>
      ) : null}
      <Panel title="Checklist">
        {detail.checklist && detail.checklist.length > 0 ? (
          <ChecklistView items={detail.checklist} />
        ) : (
          <p className={styles.muted}>The developer's checklist shows here once it starts one.</p>
        )}
      </Panel>
    </ChatLane>
  );
}

/** A round that sends the card back: the reviewer's bugs, a tester's fail, or an app process that didn't come up. */
function checkFound(check: CheckRound): boolean {
  const tester = check.tester;
  return (
    check.bugs.length > 0 ||
    (tester?.bullets.some((b) => b.result === "fail") ?? false) ||
    (tester?.app.length ?? 0) > 0
  );
}

function CheckLaneView({ live, onMoved }: ViewProps) {
  const actionsFor = useLaneActionsFor();
  const { detail } = live;
  return (
    <ChatLane live={live} onMoved={onMoved} chatTitle="Reviewer and tester" actions={actionsFor(detail)}>
      {detail.checkRun?.reviewer ? (
        <Panel title="Check">
          <CheckView
            check={null}
            run={detail.checkRun}
            runState={{ working: detail.state === "working", waiting: detail.waiting }}
          />
        </Panel>
      ) : detail.check ? (
        <Panel title="Check">
          <CheckView check={detail.check} />
        </Panel>
      ) : null}
      <BuildPanel detail={detail} />
    </ChatLane>
  );
}

/** Check, Build and Plan, under Try it's and Ship's own panel. */
function EarlierWork({ detail, bulletsInGuide = false }: { detail: CardDetail; bulletsInGuide?: boolean }) {
  return (
    <>
      {detail.check ? (
        <Panel title="Check">
          <CheckView check={detail.check} bulletsInGuide={bulletsInGuide} />
        </Panel>
      ) : null}
      <BuildPanel detail={detail} />
      <PlanPanel detail={detail} />
    </>
  );
}

/**
 * Try it: your call on the left, Try it's chat lines with your feedback form where the reply box would be; the bar,
 * the app and the test guide on the right. The view holds the feedback words, so the bar's Send back sends them too.
 */
function TryItView({ live, onMoved }: ViewProps) {
  const actionsFor = useLaneActionsFor();
  const { api } = useBackend();
  const { detail } = live;
  const [text, setText] = useState("");
  // The feedback box's images live here with its words, so the lane bar's Send back sends both.
  const tray = useImageTray();
  // A box that holds only a `/` word has no feedback: `/acc` leaves Accept & land on main as it was.
  const { plan: shipPlan, reload } = useShipPlan(detail);
  const hasFeedback = (text.trim() !== "" && !onlyCommandWord(text)) || trayHolds(tray);
  const actions = actionsFor(detail, { hasFeedback, imagesBusy: tray.busy, shipPlan });
  // A plan read before the press is never trusted alone: the app may have written files since. Accept & land on main
  // reads it again, and asks with what it finds (docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md).
  const pressHooks: PressHooks = {
    prepare: async (action) => {
      if (action.id !== "accept-land") return action;
      const fresh = await reload();
      if (!fresh) throw new Error("Could not read what landing will do. Press Accept & land on main again.");
      const now = actionsFor(detail, { hasFeedback: false, imagesBusy: tray.busy, shipPlan: fresh }).find((a) => a.id === "accept-land");
      return now ?? action;
    },
    onRefused: (message) => {
      if (/uncommitted/i.test(message)) void reload();
    },
  };
  const calls: LaneActionCalls = {
    "send-back": async () => {
      await api.feedback(detail.id, joinImages(text, tray.ids, tray.files));
      setText("");
      tray.clear();
    },
  };
  const phone = usePhone();
  if (phone) {
    return (
      <PressHooksProvider value={pressHooks}>
      <PhoneColumns
        key={detail.lane}
        leftTitle={PAST_CHAT_TITLE.tryit!}
        rightTitle={RIGHT_TITLE.tryit}
        chatDot={detail.pending !== null}
        left={
          <div className={styles.stack}>
            <Chat
              key={detail.lane}
              detail={detail}
              streaming={live.streaming}
              activity={live.activity}
              activityWait={live.activityWait}
              actions={actions}
              docked
              footer={
                <TryItFeedback detail={detail} text={text} setText={setText} tray={tray} actions={actions} calls={calls} onMoved={onMoved} docked />
              }
            />
            <EarlierFeedback detail={detail} />
          </div>
        }
        right={
          <>
            <TryItPanel detail={detail} />
            <EarlierWork detail={detail} />
          </>
        }
      />
      </PressHooksProvider>
    );
  }
  return (
    <PressHooksProvider value={pressHooks}>
    <div className={styles.columns}>
      <Panel title={PAST_CHAT_TITLE.tryit} className={styles.chatPanel}>
        <Chat
          key={detail.lane}
          framed
          detail={detail}
          streaming={live.streaming}
          activity={live.activity}
          activityWait={live.activityWait}
          actions={actions}
          footer={
            <TryItFeedback detail={detail} text={text} setText={setText} tray={tray} actions={actions} calls={calls} onMoved={onMoved} />
          }
        />
      </Panel>
      <div className={styles.rightStack}>
        <LaneBarSlot cardId={detail.id} actions={actions} calls={calls} onMoved={onMoved} />
        <TryItPanel detail={detail} />
        <EarlierWork detail={detail} bulletsInGuide />
      </div>
    </div>
    </PressHooksProvider>
  );
}

/** Ship: the Landing chat on the left; the bar and what Land on main will do on the right. */
function ShipView({ live, onMoved }: ViewProps) {
  const actionsFor = useLaneActionsFor();
  const { detail } = live;
  const { plan, error } = useShipPlan(detail);
  const actions = actionsFor(detail, { shipPlan: plan });
  const phone = usePhone();
  if (phone) {
    return (
      <PhoneColumns
        key={detail.lane}
        leftTitle={PAST_CHAT_TITLE.ship!}
        rightTitle={RIGHT_TITLE.ship}
        chatDot={detail.pending !== null}
        left={<Chat key={detail.lane} detail={detail} streaming={live.streaming} activity={live.activity} activityWait={live.activityWait} actions={actions} docked />}
        right={
          <>
            <ShipPanel plan={plan} error={error} detail={detail} />
            <EarlierWork detail={detail} bulletsInGuide={detail.skippedTryIt !== null} />
          </>
        }
        dock={<DockedLaneBar cardId={detail.id} actions={actions} onMoved={onMoved} />}
      />
    );
  }
  return (
    <div className={styles.columns}>
      <Panel title="Landing" className={styles.chatPanel}>
        <Chat key={detail.lane} framed detail={detail} streaming={live.streaming} activity={live.activity} activityWait={live.activityWait} actions={actions} />
      </Panel>
      <div className={styles.rightStack}>
        <LaneBarSlot cardId={detail.id} actions={actions} onMoved={onMoved} />
        <ShipPanel plan={plan} error={error} detail={detail} />
        <EarlierWork detail={detail} bulletsInGuide={detail.skippedTryIt !== null} />
      </div>
    </div>
  );
}

/** Done: the exception to the rule, with the landed commit on the left. */
function DoneView({ detail }: { detail: CardDetail }) {
  const phone = usePhone();
  const right = (
    <>
      {detail.spec ? (
        <Panel title="Spec">
          <SpecView spec={detail.spec} />
        </Panel>
      ) : null}
      {detail.check ? (
        <Panel title="Check">
          <CheckView check={detail.check} />
        </Panel>
      ) : null}
      <BuildPanel detail={detail} />
      {detail.plan ? <PlanPanel detail={detail} /> : null}
    </>
  );
  if (phone) {
    return <PhoneColumns key="done" leftTitle="Done" rightTitle={RIGHT_TITLE.done} left={<DonePanel landed={detail.landed} />} right={right} />;
  }
  return (
    <div className={styles.columns}>
      <DonePanel landed={detail.landed} />
      <div className={styles.stack}>{right}</div>
    </div>
  );
}

/**
 * The card's current lane. Left is where you talk, right is what the lane is about, under the lane bar
 * (docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md).
 */
export function LaneView({ live, onMoved }: ViewProps) {
  switch (live.detail.lane) {
    case "ideas":
      return <IdeasView live={live} onMoved={onMoved} />;
    case "refine":
      return <RefineView live={live} onMoved={onMoved} />;
    case "mockup":
      return <MockupView live={live} onMoved={onMoved} />;
    case "spec":
      return <SpecLaneView live={live} onMoved={onMoved} />;
    case "plan":
      return <PlanLaneView live={live} onMoved={onMoved} />;
    case "build":
      return <BuildLaneView live={live} onMoved={onMoved} />;
    case "check":
      return <CheckLaneView live={live} onMoved={onMoved} />;
    case "tryit":
      return <TryItView live={live} onMoved={onMoved} />;
    case "ship":
      return <ShipView live={live} onMoved={onMoved} />;
    case "done":
      return <DoneView detail={live.detail} />;
  }
}

/**
 * The card's lane view, below the band its frame draws: what the card waits for, then its current lane, or a finished
 * lane looked back at (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md).
 */
export function Card() {
  const { live, reload, viewing, fromForYou } = useCardFrame();
  const location = useLocation();
  // A lane action the server accepted, reported by the component that pressed it. Opened from For you, anything but
  // Stop takes you back there, once the list has caught up (docs/specs/2026-11-28-back-to-for-you-after-a-lane-action.md).
  // The frame remembers where the card was opened from, so a detour through History, Sessions or Tokens keeps it.
  const back = useBackToHome(live.detail.id, fromForYou);
  const laneActionDone = useCallback(
    (actionId: LaneActionId) => {
      if (actionId !== "stop") back();
    },
    [back],
  );

  return (
    <>
      <WaitsLine detail={live.detail} />
      {viewing ? (
        <>
          <p className={styles.lookingBack} role="status">
            Looking back at {laneName(viewing)}. It&apos;s finished, so nothing here can be changed.{" "}
            <Link to={{ search: "" }} state={location.state}>
              Back to {laneName(live.detail.lane)}
            </Link>
          </p>
          {/* Keyed by lane: Build and Check both fold "Round N", and a fold you opened in one mustn't open in the other. */}
          <PastLaneView key={viewing} detail={live.detail} lane={viewing} />
        </>
      ) : (
        <LaneActionDoneProvider value={laneActionDone}>
          <LaneView live={live} onMoved={() => void reload()} />
        </LaneActionDoneProvider>
      )}
    </>
  );
}
