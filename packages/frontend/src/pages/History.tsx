import { useEffect, useRef, type ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router";
import {
  LANES,
  ordinal,
  roundTotals,
  visitRoundAnchor,
  type CardDetail,
  type CardTokens,
  type Lane,
  type VisitArtifact,
  type VisitCause,
  type VisitEntry,
  type VisitJudgment,
} from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents } from "../api/events";
import { AmendmentView } from "../components/AmendmentView";
import { BriefPanel } from "../components/BriefPanel";
import { BuildRoundView } from "../components/BuildRoundView";
import { cardBadge } from "../components/cardBadge";
import { PastChat } from "../components/Chat";
import { CheckView } from "../components/CheckView";
import { Header } from "../components/Header";
import { IdeaView } from "../components/IdeaView";
import { MockupLookBack } from "../components/MockupPanel";
import { PlanView } from "../components/PlanView";
import { Rounds } from "../components/Rounds";
import { roleName } from "../components/sessionWords";
import { DonePanel } from "../components/ShipPanel";
import { SpecView } from "../components/SpecView";
import { dollarsCell, minutesText } from "../components/tokenWords";
import { useOneAtATime } from "../components/useOneAtATime";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { Panel } from "../components/ui/Panel";
import { ProjectDot } from "../components/ui/ProjectDot";
import { PAST_CHAT_TITLE } from "./Card";
import styles from "./History.module.css";

// ---------- Times, in the viewer's own time zone ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");
/** "09:12" */
const hm = (t: Date) => `${pad(t.getHours())}:${pad(t.getMinutes())}`;
/** "30 Nov" */
const dayShort = (t: Date) => `${t.getDate()} ${MONTHS[t.getMonth()]}`;
/** "Mon 30 Nov" */
const dayLong = (t: Date) => `${WEEKDAYS[t.getDay()]} ${dayShort(t)}`;
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

const laneName = (lane: Lane) => LANES.find((l) => l.id === lane)?.name ?? lane;

// ---------- What a visit says about its times ----------

function whenLine(entry: VisitEntry, now: number): string {
  const times = entry.times;
  if (times.kind === "unrecorded") return "Times not recorded";
  const from = new Date(times.enteredAt);
  const to = times.leftAt ? new Date(times.leftAt) : null;
  if (times.kind === "since-recording") {
    return to ? `In before ${hm(from)} · left ${hm(to)}` : `In before ${hm(from)} · here ${minutesText(now - from.getTime())} so far`;
  }
  if (!to) return `Since ${hm(from)} · ${minutesText(now - from.getTime())} so far`;
  return `${hm(from)} – ${sameDay(from, to) ? "" : `${dayShort(to)} `}${hm(to)} · ${minutesText(to.getTime() - from.getTime())}`;
}

/** The day a visit is listed under, or null for an entry from before visits were recorded. */
function dayOf(entry: VisitEntry): Date | null {
  return entry.times.kind === "unrecorded" ? null : new Date(entry.times.enteredAt);
}

/** "15 visits · since Mon 30 Nov 08:50 · sent back 3 times · in Try it now" */
function summaryLine(visits: VisitEntry[], detail: CardDetail | null): string {
  const parts = [`${visits.length} ${visits.length === 1 ? "visit" : "visits"}`];
  const unrecorded = visits.filter((v) => v.times.kind === "unrecorded").length;
  const first = visits.find((v) => v.times.kind === "recorded");
  if (unrecorded > 0) parts.push(`the first ${unrecorded} from before the hive recorded visits`);
  else if (first && first.times.kind === "recorded") {
    const at = new Date(first.times.enteredAt);
    parts.push(`since ${dayLong(at)} ${hm(at)}`);
  }
  const sentBack = visits.filter((v) => v.cause).length;
  parts.push(sentBack === 0 ? "never sent back" : sentBack === 1 ? "sent back once" : `sent back ${sentBack} times`);
  const landed = visits.flatMap((v) => (v.artifact?.lane === "ship" || v.artifact?.lane === "done" ? [v.artifact.landed] : []))[0];
  if (landed) {
    const at = landed.at ? new Date(landed.at) : null;
    parts.push(at ? `landed ${dayLong(at)} ${hm(at)}` : "landed");
  } else if (detail?.landed) parts.push("landed");
  else {
    const lane = visits.find((v) => v.current)?.lane ?? detail?.lane;
    if (lane) parts.push(`in ${laneName(lane)} now`);
  }
  return parts.join(" · ");
}

/** The visit that opens: the URL's, else the newest the card has left (an unrecorded entry counts as left), else the only one. */
function pickVisit(visits: VisitEntry[], visitId: string | undefined): VisitEntry | null {
  const named = visits.find((v) => v.id === visitId);
  if (named) return named;
  const left = visits.filter((v) => !v.current);
  return left[left.length - 1] ?? visits[0] ?? null;
}

/**
 * The visit's own number in words, "· 1st time", "· 2nd time", when its lane has more than one recorded visit, as the
 * spec's Design and the mockup word it. A lane visited once reads as its name alone.
 */
const timeWord = (entry: VisitEntry, visits: VisitEntry[]) =>
  entry.n !== null && visits.filter((v) => v.lane === entry.lane && v.n !== null).length > 1 ? `· ${ordinal(entry.n)} time` : null;

const GONE = /404|not found|no such card/i;

/** A card's lane history: the visits on the left, the open visit on the right (docs/specs/2026-12-01-a-card-s-lane-history-with-times.md). */
export function History() {
  const { id, visitId } = useParams();
  const card = useOneAtATime(id, api.card, "Could not read the card.");
  const visits = useOneAtATime(id, api.visits, "Could not read the history.");
  const tokens = useOneAtATime(id, api.tokens, "Could not read the tokens.");
  useHiveEvents((event) => {
    const mine =
      ((event.type === "chat.message" || event.type === "turn.started" || event.type === "turn.ended" || event.type === "tokens.updated") &&
        event.cardId === id) ||
      (event.type === "card.updated" && event.card.id === id);
    if (!mine) return;
    card.load();
    visits.load();
    tokens.load();
  });
  useEffect(() => {
    document.title = "History · Claude Hive";
  }, []);

  const list = visits.data?.visits ?? null;
  const open = list ? pickVisit(list, visitId) : null;
  if (id && open && open.id !== visitId) {
    return <Navigate replace to={`/cards/${encodeURIComponent(id)}/history/${encodeURIComponent(open.id)}`} />;
  }
  const detail = card.data;
  const error = visits.error;
  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>
        <Link className={styles.back} to={`/cards/${id}`}>
          <span aria-hidden="true">←</span>
          {detail ? <ProjectDot color={detail.projectColor} /> : null}
          <span className={styles.backTitle}>{detail?.title ?? "Back to the card"}</span>
        </Link>
        <div>
          <h1 className={styles.title}>History</h1>
          <p className={styles.subtitle}>
            Every lane this card has been in, oldest first: when it came in, when it left, and what sent it back. A visit shows
            only what was written while the card was there, read-only.
          </p>
        </div>
        {error ? (
          <p className={styles.error} role="alert">
            {GONE.test(error) ? "This card is gone." : error}
          </p>
        ) : null}
        {!list && !error ? <p className={styles.muted}>Loading the history…</p> : null}
        {list && list.length === 0 ? <p className={styles.muted}>This card has no visits yet.</p> : null}
        {id && list && list.length > 0 && open ? (
          <>
            <p className={styles.summary}>{summaryLine(list, detail)}</p>
            <div className={styles.layout}>
              <VisitList visits={list} open={open} cardId={id} detail={detail} />
              <div className={styles.pane}>
                <VisitPane cardId={id} visits={list} open={open} detail={detail} tokens={tokens.data} />
              </div>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}

function CardBadge({ detail }: { detail: CardDetail | null }) {
  const badge = detail ? cardBadge(detail) : null;
  return badge ? <Badge tone={badge.tone} compact>{badge.label}</Badge> : null;
}

const visitHref = (cardId: string, visitId: string) =>
  `/cards/${encodeURIComponent(cardId)}/history/${encodeURIComponent(visitId)}`;

function VisitList({ visits, open, cardId, detail }: { visits: VisitEntry[]; open: VisitEntry; cardId: string; detail: CardDetail | null }) {
  const currentRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    currentRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [open.id]);
  const now = Date.now();
  let lastDay: string | null = null;
  return (
    <nav className={styles.visits} aria-label="Visits">
      {visits.map((entry, i) => {
        const day = dayOf(entry);
        const key = day ? dayLong(day) : "unrecorded";
        const heading =
          key !== lastDay ? <p className={styles.day}>{day ? key : "Before visits were recorded"}</p> : null;
        lastDay = key;
        const unrecorded = entry.times.kind === "unrecorded";
        const again = timeWord(entry, visits);
        return (
          <div key={entry.id} className={styles.row}>
            {heading}
            <Link
              ref={entry.id === open.id ? currentRef : undefined}
              className={styles.visit}
              to={visitHref(cardId, entry.id)}
              aria-current={entry.id === open.id ? "page" : undefined}
              data-first={i === 0 || undefined}
              data-last={i === visits.length - 1 || undefined}
              data-now={entry.current || undefined}
              data-unrecorded={unrecorded || undefined}
            >
              <span className={styles.rail}>
                <span className={styles.dot} />
              </span>
              <span className={styles.body}>
                <span className={styles.top}>
                  <span className={styles.lane}>{laneName(entry.lane)}</span>
                  {again ? <span className={styles.when}>{again}</span> : null}
                  {entry.amendment ? <Chip>{`Amendment ${entry.amendment}`}</Chip> : null}
                  {entry.current ? <CardBadge detail={detail} /> : null}
                </span>
                {entry.cause ? <span className={styles.cause}>{`↩ ${entry.cause.short}`}</span> : null}
                <span className={styles.when} data-unrecorded={unrecorded || undefined}>
                  {whenLine(entry, now)}
                </span>
              </span>
            </Link>
          </div>
        );
      })}
    </nav>
  );
}

function VisitPane({
  cardId,
  visits,
  open,
  detail,
  tokens,
}: {
  cardId: string;
  visits: VisitEntry[];
  open: VisitEntry;
  detail: CardDetail | null;
  tokens: CardTokens | null;
}) {
  const index = visits.indexOf(open);
  const earlier = visits[index - 1];
  const later = visits[index + 1];
  const name = laneName(open.lane);
  const again = timeWord(open, visits);
  const recordedFrom = visits.find((v) => v.times.kind === "since-recording")?.times;
  return (
    <>
      <Panel aria-label="Visit" className={styles.head}>
        <div className={styles.heading}>
          <h2>
            {name}
            {again ? ` ${again}` : ""}
          </h2>
          {open.current ? <CardBadge detail={detail} /> : null}
          <span className={styles.steps}>
            {earlier ? (
              <Link className={styles.step} to={visitHref(cardId, earlier.id)}>
                ← Earlier
              </Link>
            ) : (
              <Button compact disabled>
                ← Earlier
              </Button>
            )}
            {later ? (
              <Link className={styles.step} to={visitHref(cardId, later.id)}>
                Later →
              </Link>
            ) : (
              <Button compact disabled>
                Later →
              </Button>
            )}
          </span>
        </div>
        <div className={styles.facts}>
          <Facts entry={open} recordedFrom={recordedFrom?.kind === "since-recording" ? recordedFrom.enteredAt : null} />
        </div>
        <SessionsAndTokens cardId={cardId} entry={open} tokens={tokens} />
        {open.current ? (
          <p className={styles.note}>
            The card is in {name} now. This is what it has written so far, read-only. <Link to={`/cards/${cardId}`}>Open the card</Link>
          </p>
        ) : open.times.kind === "unrecorded" ? (
          <p className={styles.note}>
            Visits weren&apos;t recorded yet when the card was here, so this shows everything {name} wrote, from every visit.
          </p>
        ) : null}
      </Panel>
      {open.cause ? <SentBack cause={open.cause} amendment={open.amendment} /> : null}
      <div className={styles.columns}>
        <Panel title={PAST_CHAT_TITLE[open.lane] ?? name}>
          {open.chat.length > 0 ? <PastChat items={open.chat} /> : <p className={styles.empty}>Nothing was said in this visit.</p>}
        </Panel>
        <Artifact cardId={cardId} entry={open} detail={detail} />
      </div>
    </>
  );
}

function Facts({ entry, recordedFrom }: { entry: VisitEntry; recordedFrom: string | null }) {
  const times = entry.times;
  const chips: { key: string; text: string; unrecorded?: boolean }[] = [];
  if (times.kind === "unrecorded") {
    const since = recordedFrom ? new Date(recordedFrom) : null;
    chips.push({
      key: "none",
      unrecorded: true,
      text: since ? `Times not recorded: the hive started recording lane visits on ${dayLong(since)}` : "Times not recorded",
    });
  } else {
    const from = new Date(times.enteredAt);
    const to = times.leftAt ? new Date(times.leftAt) : null;
    if (times.kind === "recorded") {
      chips.push({ key: "in", text: `Came in ${dayLong(from)} ${hm(from)}` });
      if (to) {
        chips.push({ key: "out", text: `Left ${sameDay(from, to) ? "" : `${dayLong(to)} `}${hm(to)}` });
        chips.push({ key: "stayed", text: `Stayed ${minutesText(to.getTime() - from.getTime())}` });
      } else if (entry.lane === "done") chips.push({ key: "here", text: `Landed ${minutesText(Date.now() - from.getTime())} ago` });
      else chips.push({ key: "here", text: `Here ${minutesText(Date.now() - from.getTime())} so far` });
    } else {
      chips.push({
        key: "in",
        unrecorded: true,
        text: `Came in before ${dayLong(from)} ${hm(from)}, when the hive started recording visits`,
      });
      if (to) {
        chips.push({ key: "out", text: `Left ${sameDay(from, to) ? "" : `${dayLong(to)} `}${hm(to)}` });
        chips.push({ key: "stayed", unrecorded: true, text: `Stayed at least ${minutesText(to.getTime() - from.getTime())}` });
      }
    }
  }
  if (entry.amendment) chips.push({ key: "amendment", text: `Amendment ${entry.amendment}` });
  return (
    <>
      {chips.map((chip) => (
        <span key={chip.key} className={chip.unrecorded ? styles.unrecorded : undefined}>
          <Chip>{chip.text}</Chip>
        </span>
      ))}
    </>
  );
}

function SessionsAndTokens({ cardId, entry, tokens }: { cardId: string; entry: VisitEntry; tokens: CardTokens | null }) {
  const sessions =
    entry.sessions.length > 0 ? (
      entry.sessions.map((s) => (
        <span key={`${s.sessionId}-${s.ride ?? ""}-${s.firstTurn}`}>
          <Link to={`/cards/${encodeURIComponent(cardId)}/sessions/${encodeURIComponent(s.sessionId)}`}>
            {s.ride ?? `${roleName(s.role)}${s.sessionLabel ? ` · ${s.sessionLabel}` : ""}`}
          </Link>{" "}
          {s.firstTurn === null || s.lastTurn === null ? null : (
            <span className={styles.muted}>
              {s.firstTurn === s.lastTurn ? `turn ${s.firstTurn}` : `turns ${s.firstTurn}–${s.lastTurn}`}
            </span>
          )}
        </span>
      ))
    ) : (
      <span className={styles.muted}>
        {entry.lane === "ideas" ? "An idea runs no session." : entry.current ? "None yet." : "No session ran in this visit."}
      </span>
    );

  let tokensCell;
  if (entry.lane === "ideas" || entry.lane === "done") tokensCell = <span className={styles.muted}>Nothing used</span>;
  else {
    const round = tokens?.lanes.find((l) => l.lane === entry.lane)?.rounds.find((r) => r.n === entry.n);
    const totals = round && round.rows.length > 0 ? roundTotals(round) : null;
    const what = entry.n === null ? "Before rounds were recorded" : `${laneName(entry.lane)}, round ${entry.n}`;
    const figure =
      totals && totals.turns.recorded > 0 ? `· ${dollarsCell(totals)}`
        : entry.current || (totals && totals.turns.running > 0) ? "· counted as turns end"
          : totals ? "· Not recorded"
            : "· nothing used";
    tokensCell = (
      <span>
        <Link to={`/cards/${encodeURIComponent(cardId)}/tokens#${visitRoundAnchor(entry)}`}>{what}</Link>{" "}
        <span className={styles.muted}>{figure}</span>
      </span>
    );
  }
  return (
    <div className={styles.links}>
      <span className={styles.linksLabel}>Sessions</span>
      <span className={styles.linksValue}>{sessions}</span>
      <span className={styles.linksLabel}>Tokens</span>
      <span className={styles.linksValue}>{tokensCell}</span>
    </div>
  );
}

function SentBack({ cause, amendment }: { cause: VisitCause; amendment: number | null }) {
  const title = (
    <span className={styles.sentTitle}>
      Sent back from {laneName(cause.from)}
      {amendment ? <Chip>{`Amendment ${amendment}`}</Chip> : null}
    </span>
  );
  let detail = null;
  if (cause.kind === "bugs") {
    detail = (
      <>
        <p>Round {cause.detail.round}</p>
        <ul className={styles.bugs}>
          {cause.detail.bugs.map((bug, i) => (
            <li key={i} className={styles.bug}>
              <Chip mono>{bug.where}</Chip>
              <p>{bug.problem}</p>
            </li>
          ))}
        </ul>
      </>
    );
  } else if (cause.kind === "feedback") {
    detail = (
      <>
        <p className={styles.words}>{cause.detail.words}</p>
        {cause.detail.amendment ? <AmendmentView amendment={cause.detail.amendment} heading={false} words={false} /> : null}
      </>
    );
  } else if (cause.detail.line) {
    const line = cause.detail.line;
    detail = <p>{line.kind === "message" ? line.text : line.message}</p>;
  }
  return (
    <Panel title={title} className={styles.sentBack}>
      {detail ? <div className={styles.sentBody}>{detail}</div> : null}
    </Panel>
  );
}

/** A judgment's verdict and level in words, as CONCEPT.md names them. */
const VERDICT_WORDS: Record<VisitJudgment["verdict"], string> = {
  "spec-wrong": "The spec was wrong",
  "code-wrong": "The code was wrong",
  "no-change": "Neither changes",
};
const LEVEL_WORDS: Record<VisitJudgment["level"], string> = {
  minor: "Minor",
  "changes-signoff": "Changes what you signed off",
  severe: "Severe",
};

/** One item shown as it is, or several as rounds, newest open. */
function OneOrRounds({ items, heading }: { items: ReactNode[]; heading: (n: number) => string }) {
  if (items.length === 1) return <>{items[0]}</>;
  return <Rounds rounds={items.map((content, i) => ({ heading: heading(i + 1), content })).reverse()} />;
}

function JudgmentList({ heading, judged }: { heading: string; judged: VisitJudgment[] }) {
  if (judged.length === 0) return null;
  return (
    <section className={styles.section}>
      <h4 className={styles.sectionHeading}>{heading}</h4>
      <ul className={styles.judged}>
        {judged.map((j, i) => (
          <li key={`${j.issueId}-${i}`} className={styles.judgment}>
            {j.where ? <strong>{j.where}</strong> : null}
            {j.problem ? <p>{j.problem}</p> : null}
            <span className={styles.verdict}>
              <Chip>{VERDICT_WORDS[j.verdict] ?? j.verdict}</Chip>
              <Chip>{LEVEL_WORDS[j.level] ?? j.level}</Chip>
            </span>
            <p className={styles.muted}>{j.reason}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SpecSource({ artifact, landed }: { artifact: Extract<VisitArtifact, { lane: "spec" }>; landed: boolean }) {
  const spec = artifact.spec;
  const at = spec.at ? new Date(spec.at) : null;
  if (spec.source === "copy") {
    return (
      <p className={styles.source}>
        <Chip>The hive&apos;s copy</Chip>
        <span>
          {at ? `The spec as it stood when this visit ended, at ${dayLong(at)} ${hm(at)}.` : "The spec as it stood when this visit ended."}
          {landed ? " The card's branch went when it landed, so this copy is the only one." : ""}
        </span>
      </p>
    );
  }
  if (spec.source === "git") {
    return (
      <p className={styles.source}>
        <Chip>From git</Chip>
        <span>
          <code>{(spec.commit ?? "").slice(0, 7)}</code>, the spec as committed {at ? `${dayShort(at)} ${hm(at)}` : "then"}.
        </span>
      </p>
    );
  }
  // Only a landed card's spec is on main. A card that hasn't landed lost this version some other way (its branch is
  // missing, no commit is that old, or git failed), so it says only that.
  return (
    <div className={styles.gone}>
      <strong>This version of the spec is gone.</strong>
      {landed ? (
        <>
          <p>The hive kept no copy yet when the card was in Spec, and the card&apos;s branch went when it landed.</p>
          <p>
            The spec as it landed is on main: <code>{spec.path}</code>
          </p>
        </>
      ) : (
        <p>
          The hive kept no copy yet when the card was in Spec, and this version couldn&apos;t be read from the
          card&apos;s branch.
        </p>
      )}
    </div>
  );
}

/** What the visit produced, on the right, drawn only with display components. */
function Artifact({ cardId, entry, detail }: { cardId: string; entry: VisitEntry; detail: CardDetail | null }) {
  const art = entry.artifact;
  const name = laneName(entry.lane);
  if (!art) {
    return (
      <Panel title={name}>
        {entry.current ? (
          <p className={styles.empty}>
            Nothing finished yet. What {name} is producing shows on the card. <Link to={`/cards/${cardId}`}>Open the card</Link>
          </p>
        ) : (
          <p className={styles.empty}>Nothing was kept from this visit.</p>
        )}
      </Panel>
    );
  }
  switch (art.lane) {
    case "ideas":
      return (
        <Panel title="Idea">
          <IdeaView title={art.title} text={art.text} />
        </Panel>
      );
    case "refine":
      return (
        <Panel title="Brief">
          <BriefPanel brief={art.brief} />
        </Panel>
      );
    case "mockup":
      return (
        <Panel title="Mockup">
          <MockupLookBack cardId={cardId} mockup={art.mockup} hasWorktree={art.hasWorktree} />
        </Panel>
      );
    case "spec":
      return (
        <Panel title="Spec, as this visit left it">
          <SpecSource artifact={art} landed={detail?.landed != null} />
          {art.spec.source === "gone" ? null : <SpecView spec={{ path: art.spec.path, text: art.spec.text }} />}
        </Panel>
      );
    case "plan":
      return (
        <Panel title="Plan">
          <OneOrRounds items={art.plans.map((plan, i) => <PlanView key={i} plan={plan} />)} heading={(n) => `Plan ${n}`} />
        </Panel>
      );
    case "build":
      return (
        <Panel title="Build">
          <div className={styles.artifact}>
            <OneOrRounds
              items={art.rounds.map((round, i) => (
                <BuildRoundView key={i} round={round} files={i === art.rounds.length - 1 ? (art.files ?? undefined) : undefined} />
              ))}
              heading={(n) => `Round ${n}`}
            />
            <JudgmentList heading="The spec keeper's judgment of the blocked build" judged={art.blocking} />
          </div>
        </Panel>
      );
    case "check":
      return (
        <Panel title="Check">
          <div className={styles.artifact}>
            <Rounds
              rounds={art.rounds
                .map((record) => ({
                  heading: `Round ${record.round}`,
                  content: <CheckView check={record} round={record.round} issues={record.issues} heading={false} />,
                }))
                .reverse()}
            />
            <JudgmentList heading="Judged by the spec keeper" judged={art.judged} />
          </div>
        </Panel>
      );
    case "tryit":
      return (
        <Panel title="Try it">
          <div className={styles.artifact}>
            {art.feedback.map((f, i) => (
              <section key={i} className={styles.section}>
                <p className={styles.words}>{f.text}</p>
                {f.amendment ? <AmendmentView amendment={f.amendment} words={false} /> : null}
              </section>
            ))}
            {art.accepted ? <p>Accepted</p> : null}
          </div>
        </Panel>
      );
    case "ship":
    case "done":
      return <DonePanel landed={art.landed} />;
  }
}
