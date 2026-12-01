import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { api } from "../api/client";
import {
  LANES, lanesBefore, type CardDetail, type Lane, type LaneActionId, type LaneActionState, type WaitLink,
} from "@hive/shared";
import { AmendmentBand, AmendmentView } from "../components/AmendmentView";
import { BriefPanel } from "../components/BriefPanel";
import { BuildView } from "../components/BuildView";
import { BuildRoundView } from "../components/BuildRoundView";
import { Rounds, roundNumber } from "../components/Rounds";
import { CheckView } from "../components/CheckView";
import { ChecklistView } from "../components/ChecklistView";
import { CardTitle } from "../components/CardTitle";
import { CardMenu } from "../components/CardMenu";
import { DeleteCard } from "../components/DeleteCard";
import { useForYou } from "../components/forYou";
import { cameFromForYou } from "../components/fromForYou";
import {
  greyedReason,
  LaneActionDoneProvider,
  laneActionsFor,
  useStillAsking,
  useLaneActionPress,
  type LaneActionCalls,
} from "../components/laneActions";
import { LaneActionButtons, LaneActionNote } from "../components/LaneActionButtons";
import laneBarStyles from "../components/LaneBar.module.css";
import { ConfirmRow } from "../components/ConfirmRow";
import { LaneBar, ReviewStateLine, TurnStatusLine, turnStatusText } from "../components/LaneBar";
import { queueLabel } from "../components/cardBadge";
import { Chat, PastChat } from "../components/Chat";
import { Header } from "../components/Header";
import { IdeaPanel, ideaChanged, ideaFilled, waitsForChanged } from "../components/IdeaPanel";
import { IdeaView } from "../components/IdeaView";
import { LaneSteps } from "../components/LaneSteps";
import { WaitsForLine } from "../components/WaitsForLine";
import { KeepMockupLine } from "../components/KeepMockupLine";
import { MockupLookBack, MockupPanel } from "../components/MockupPanel";
import { skippedLanes } from "../components/skippedLanes";
import { DonePanel, ShipPanel } from "../components/ShipPanel";
import { TestGuide, TryItPanel } from "../components/TryItPanel";
import { TryItFeedback } from "../components/TryItFeedback";
import { useShipPlan } from "../components/useShipPlan";
import { PlanView } from "../components/PlanView";
import { SpecView } from "../components/SpecView";
import { useCardLive } from "../components/useCardLive";
import { Badge } from "../components/ui/Badge";
import { Panel } from "../components/ui/Panel";
import { ProjectDot } from "../components/ui/ProjectDot";
import type { CardLive } from "../components/cardState";
import styles from "./Card.module.css";

function PlanPanel({ detail }: { detail: CardDetail }) {
  return (
    <Panel title="Plan">
      {detail.plan ? (
        <PlanView plan={detail.plan} />
      ) : (
        <p className={styles.muted}>
          {detail.lane === "plan" && detail.turnRunning
            ? "The planner is writing the plan…"
            : "The plan appears here once the planner has written it."}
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
  check: "Reviewer",
  tryit: "Your call",
  ship: "Landing",
};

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
            <TestGuide specText={detail.spec?.text ?? null} unreadable={specMissing(detail, "The test guide")} />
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
          content: <p className={styles.feedbackText}>{round.amendment.words}</p>,
        }
      : {
          heading: `Feedback ${roundNumber(feedbackTotal, feedbackSeen++)}`,
          content: <p className={styles.feedbackText}>{round.text}</p>,
        },
  );
  return (
    <Panel title={PAST_CHAT_TITLE.tryit}>
      <div className={styles.stack}>
        <PastChat items={chat} />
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
          <PastChat items={chat} />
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
}: {
  cardId: string;
  actions: LaneActionState[];
  calls?: LaneActionCalls;
  onMoved: () => void;
  state?: ReactNode;
}) {
  if (actions.length === 0 && !state) return null;
  return (
    <div className={styles.laneBar}>
      <LaneBar cardId={cardId} actions={actions} calls={calls} onMoved={onMoved} state={state} />
    </div>
  );
}

/**
 * The lane's actions next to Send: all but Stop, which Chat draws beside Send, at the row's end; then the reason line
 * and the row's own error under it. The row presses through its own hook, so its error and wait are its own.
 */
function useSendRow(cardId: string, actions: LaneActionState[], onMoved: () => void) {
  const { press, busy, error, confirming, confirm, cancel } = useLaneActionPress(cardId, { onMoved });
  const row = actions.filter((action) => action.id !== "stop");
  const asking = useStillAsking(actions, confirming, cancel);
  return {
    sendRowEnd: row.length > 0 ? <LaneActionButtons actions={row} press={press} busy={busy} /> : undefined,
    sendRowNote: (
      <>
        {asking ? <ConfirmRow action={asking} busy={busy} onConfirm={() => void confirm()} onCancel={cancel} /> : null}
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
  rightClassName = styles.rightStack,
  children,
}: ViewProps & {
  chatTitle: string;
  actions: LaneActionState[];
  shown?: LaneActionState[];
  state?: ReactNode;
  rightClassName?: string;
  children: ReactNode;
}) {
  const { detail } = live;
  const sendRow = useSendRow(detail.id, shown, onMoved);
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
        <LaneBarSlot cardId={detail.id} actions={shown} onMoved={onMoved} state={state} />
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
  const { detail } = live;
  const [title, setTitle] = useState(detail.ideaTitle);
  const [text, setText] = useState(detail.ideaText);
  const [picked, setWaitsFor] = useState<WaitLink | null>(detail.waitsFor);
  // The saved pick is read from the live card, whose link follows the named card's lane: a copy taken at mount would
  // keep Start greyed after that card lands. An unsaved pick is the option as it was picked.
  const waitsFor = picked !== null && picked.id === detail.waitsFor?.id ? detail.waitsFor : picked;
  // Start's greyed reason reads the pick, saved or not.
  const actions = laneActionsFor(detail, { ideaFilled: ideaFilled(title, text), waitsFor });
  const calls: LaneActionCalls = {
    // A failed save throws here, so the card doesn't move and the bar shows why.
    start: async () => {
      if (ideaChanged(detail, title, text) || waitsForChanged(detail, waitsFor)) {
        await api.updateIdea(detail.id, { title: title.trim(), text: text.trim(), waitsFor: waitsFor?.id ?? null });
      }
      await api.moveCard(detail.id, { lane: "refine" });
    },
  };
  return (
    <div className={styles.columns}>
      {detail.chat.length > 0 ? (
        <Panel title={PAST_CHAT_TITLE.ideas}>
          <div className={styles.stack}>
            <PastChat items={detail.chat} />
            {detail.fromChat ? (
              <Link to={`/projects/${detail.projectId}/chat/${detail.fromChat.id}`}>Open the chat</Link>
            ) : null}
          </div>
        </Panel>
      ) : null}
      <div className={`${styles.right} ${styles.rightStack}`}>
        <LaneBarSlot cardId={detail.id} actions={actions} calls={calls} onMoved={onMoved} />
        <IdeaPanel detail={detail} title={title} text={text} onTitle={setTitle}
          onText={setText}
          waitsFor={waitsFor}
          onWaitsFor={setWaitsFor}
          onChanged={onMoved}
        />
      </div>
    </div>
  );
}

/**
 * The quiet line under the title (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Where a waiting
 * idea shows it): what an idea in Ideas waits for, what a started card waited for, or the ideas that wait for it.
 */
function WaitsLine({ detail }: { detail: CardDetail }) {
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
            <Link to={`/cards/${entry.id}`}>{entry.title}</Link>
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
  const actions = laneActionsFor(live.detail);
  return (
    <ChatLane live={live} onMoved={onMoved} chatTitle="Product owner" actions={actions} state={turnStatusText(live.detail) ? <TurnStatusLine detail={live.detail} /> : undefined}>
      <Panel title="Brief">
        <BriefPanel brief={live.detail.brief} />
      </Panel>
    </ChatLane>
  );
}

function MockupView({ live, onMoved }: ViewProps) {
  const { detail } = live;
  const actions = laneActionsFor(detail);
  return (
    <ChatLane live={live} onMoved={onMoved} chatTitle="Designer" actions={actions} state={turnStatusText(detail) ? <TurnStatusLine detail={detail} /> : undefined}>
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
 * offer only Stop and Retry.
 */
function SpecLaneView({ live, onMoved }: ViewProps) {
  const { detail } = live;
  const actions = laneActionsFor(detail);
  // A Spec card has its spec's path from the start; "a spec" here is one the spec writer has written.
  const written = detail.spec?.text != null;
  const shown = written ? actions : actions.filter((action) => action.id === "stop" || action.id === "retry");
  return (
    <ChatLane
      live={live}
      onMoved={onMoved}
      chatTitle="Spec writer"
      actions={actions}
      shown={shown}
      state={
        turnStatusText(detail) || written ? (
          <div className={laneBarStyles.states}>
            <TurnStatusLine detail={detail} />
            {written ? <ReviewStateLine detail={detail} /> : null}
          </div>
        ) : undefined
      }
      rightClassName={styles.specColumn}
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
  return (
    <ChatLane live={live} onMoved={onMoved} chatTitle="Planner" actions={laneActionsFor(live.detail)}>
      <PlanPanel detail={live.detail} />
    </ChatLane>
  );
}

function BuildLaneView({ live, onMoved }: ViewProps) {
  const { detail } = live;
  return (
    <ChatLane live={live} onMoved={onMoved} chatTitle="Developer" actions={laneActionsFor(detail)}>
      {detail.feedback ? (
        <Panel title={detail.shipAfterCheck ? "Sent back from Ship" : "Sent back from Try it"}>
          <p className={styles.feedbackText}>{detail.feedback}</p>
        </Panel>
      ) : null}
      {detail.check && detail.check.bugs.length > 0 ? (
        <Panel title="Check found">
          <CheckView check={detail.check} />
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

function CheckLaneView({ live, onMoved }: ViewProps) {
  const { detail } = live;
  return (
    <ChatLane live={live} onMoved={onMoved} chatTitle="Reviewer" actions={laneActionsFor(detail)}>
      {detail.check ? (
        <Panel title="Check">
          <CheckView check={detail.check} />
        </Panel>
      ) : null}
      <BuildPanel detail={detail} />
    </ChatLane>
  );
}

/** Check, Build and Plan, under Try it's and Ship's own panel. */
function EarlierWork({ detail }: { detail: CardDetail }) {
  return (
    <>
      {detail.check ? (
        <Panel title="Check">
          <CheckView check={detail.check} />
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
  const { detail } = live;
  const [text, setText] = useState("");
  const actions = laneActionsFor(detail, { hasFeedback: text.trim() !== "" });
  const calls: LaneActionCalls = {
    "send-back": async () => {
      await api.feedback(detail.id, text.trim());
      setText("");
    },
  };
  return (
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
            <TryItFeedback detail={detail} text={text} setText={setText} actions={actions} calls={calls} onMoved={onMoved} />
          }
        />
      </Panel>
      <div className={styles.rightStack}>
        <LaneBarSlot cardId={detail.id} actions={actions} calls={calls} onMoved={onMoved} />
        <TryItPanel detail={detail} />
        <EarlierWork detail={detail} />
      </div>
    </div>
  );
}

/** Ship: the Landing chat on the left; the bar and what Land on main will do on the right. */
function ShipView({ live, onMoved }: ViewProps) {
  const { detail } = live;
  const { plan, error } = useShipPlan(detail);
  const actions = laneActionsFor(detail, { shipPlan: plan });
  return (
    <div className={styles.columns}>
      <Panel title="Landing" className={styles.chatPanel}>
        <Chat key={detail.lane} framed detail={detail} streaming={live.streaming} activity={live.activity} activityWait={live.activityWait} actions={actions} />
      </Panel>
      <div className={styles.rightStack}>
        <LaneBarSlot cardId={detail.id} actions={actions} onMoved={onMoved} />
        <ShipPanel plan={plan} error={error} />
        <EarlierWork detail={detail} />
      </div>
    </div>
  );
}

/** Done: the exception to the rule, with the landed commit on the left. */
function DoneView({ detail }: { detail: CardDetail }) {
  return (
    <div className={styles.columns}>
      <DonePanel landed={detail.landed} />
      <div className={styles.stack}>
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
      </div>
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

export function Card() {
  const { id } = useParams();
  const { live, error, reload, gone } = useCardLive(id);
  const location = useLocation();
  const navigate = useNavigate();
  // The delete confirm row, opened by the ☰ menu's Delete card.
  const [confirming, setConfirming] = useState(false);
  const closeConfirm = useCallback(() => setConfirming(false), []);
  const { reload: reloadForYou } = useForYou();
  // The card the page shows, cleared when it goes: an answer that arrives after you moved on mustn't pull you away.
  const shownRef = useRef<string | null>(null);
  useEffect(() => {
    shownRef.current = id ?? null;
    return () => {
      shownRef.current = null;
    };
  }, [id]);
  const fromForYou = cameFromForYou(location.state);
  const pressedId = live?.detail.id ?? null;
  // A lane action the server accepted, reported by the component that pressed it. Opened from For you, anything but
  // Stop takes you back there, once the list has caught up (docs/specs/2026-11-28-back-to-for-you-after-a-lane-action.md).
  const laneActionDone = useCallback(
    (actionId: LaneActionId) => {
      if (!fromForYou || actionId === "stop" || pressedId === null || shownRef.current !== pressedId) return;
      void reloadForYou().then(() => {
        if (shownRef.current === pressedId) void navigate("/");
      });
    },
    [fromForYou, pressedId, reloadForYou, navigate],
  );
  const [params] = useSearchParams();
  const asked = params.get("lane");
  const skipped = live ? skippedLanes(live.detail) : [];
  // Anything that isn't a lane the card has finished (its own lane, a later one, a skipped one, Done, a typo, or a lane
  // that stopped being past since the link was made) shows the card's current lane.
  const viewing = live ? (lookBackLanes(live.detail.lane, skipped).find((lane) => lane === asked) ?? null) : null;

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        {!live && !error ? <p className={styles.loading}>Loading the card…</p> : null}
        {live ? (
          <>
            <div className={styles.top}>
              <div className={styles.titleGroup}>
                <span className={styles.project} title={live.detail.projectName}>
                  <ProjectDot color={live.detail.projectColor} />
                  <span className={styles.projectName}>{live.detail.projectName}</span>
                </span>
                <CardTitle
                  title={live.detail.title}
                  projectName={live.detail.projectName}
                  branch={live.detail.branch}
                  worktreePath={live.detail.worktreePath}
                />
                {/* An idea waits for Start, and a landed card needs nothing from you: no badge, as on the board. */}
                {live.detail.lane === "ideas" || live.detail.lane === "done" ? null : live.detail.state === "working" ? (
                  <>
                    <Badge tone="working">▶ working</Badge>
                    {queueLabel(live.detail) ? <span className={styles.queued}>{queueLabel(live.detail)}</span> : null}
                  </>
                ) : (
                  <Badge tone="needs-you">● needs you</Badge>
                )}
              </div>
              <div className={styles.endGroup}>
                <LaneSteps
                  current={live.detail.lane}
                  viewing={viewing}
                  navigable
                  skipped={skipped}
                  linkState={location.state}
                />
                <CardMenu cardId={live.detail.id} sessionCount={live.detail.sessionCount} onDelete={() => setConfirming(true)} />
                <DeleteCard
                  detail={live.detail} gone={gone} confirming={confirming} onClose={closeConfirm}
                  onRefresh={() => void reload()}
                />
              </div>
            </div>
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
        ) : null}
      </main>
    </div>
  );
}
