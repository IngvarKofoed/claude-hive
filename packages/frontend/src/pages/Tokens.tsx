import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import {
  LANES,
  PRICES,
  PRICES_UPDATED,
  PRICING_URL,
  cardTotals,
  laneTotals,
  modelTotals,
  roundTotals,
  rowTally,
  type CardDetail,
  type CardTokens,
  type TokensLane,
  type TokensRound,
  type TokensRow,
  type TokensSubagent,
  type TokensTotals,
} from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents } from "../api/events";
import { Header } from "../components/Header";
import { Badge } from "../components/ui/Badge";
import { Chip } from "../components/ui/Chip";
import { Panel } from "../components/ui/Panel";
import { ProjectDot } from "../components/ui/ProjectDot";
import { roleName, turnsText } from "../components/sessionWords";
import {
  approxDollars,
  byModel,
  dayText,
  dollarsCell,
  exactTokens,
  modelCell,
  NO_FIGURE,
  notRecordedNote,
  priceText,
  roundWhen,
  roundWord,
  runningNote,
  tokenCount,
  turnWord,
  unpricedNote,
} from "../components/tokenWords";
import styles from "./Tokens.module.css";

/** What a card's sessions and subagents used, live: refetched when a turn starts or its tokens are written. */
function useCardTokens(id: string | undefined) {
  const [tokens, setTokens] = useState<CardTokens | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const again = useRef(false);

  const load = useCallback(() => {
    if (!id) return;
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    api.tokens(id).then(
      (t) => {
        setTokens(t);
        setError(null);
      },
      (err: unknown) => setError(err instanceof Error ? err.message : "Could not read the tokens."),
    ).finally(() => {
      busy.current = false;
      if (again.current) {
        again.current = false;
        load();
      }
    });
  }, [id]);

  useEffect(() => {
    setTokens(null);
    setError(null);
    load();
  }, [load]);

  useHiveEvents((event) => {
    if ((event.type === "tokens.updated" || event.type === "turn.started") && event.cardId === id) load();
    else if (event.type === "card.updated" && event.card.id === id) load();
  });
  return { tokens, error };
}

const GONE = /404|not found|no such card/i;

/** A card's tokens and what they'd cost, by lane and round (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md). */
export function Tokens() {
  const { id } = useParams();
  const { tokens, error } = useCardTokens(id);
  const [card, setCard] = useState<Pick<CardDetail, "title" | "projectColor"> | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    setCard(null);
    api.card(id).then(
      (detail) => alive && setCard({ title: detail.title, projectColor: detail.projectColor }),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [id]);
  useEffect(() => {
    document.title = "Tokens · Claude Hive";
  }, []);

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>
        <Link className={styles.back} to={`/cards/${id}`}>
          <span aria-hidden="true">←</span>
          {card ? <ProjectDot color={card.projectColor} /> : null}
          <span className={styles.backTitle}>{card?.title ?? "Back to the card"}</span>
        </Link>
        <div>
          <h1 className={styles.title}>Tokens</h1>
          <p className={styles.subtitle}>
            What every session and subagent of this card used, by lane and round, counted as each turn ends. Dollars are an
            estimate at API list prices.
          </p>
        </div>
        {error ? (
          <p className={styles.error} role="alert">
            {GONE.test(error) ? "This card is gone." : error}
          </p>
        ) : null}
        {!tokens && !error ? <p className={styles.muted}>Loading the tokens…</p> : null}
        {id && tokens ? (
          <>
            <CardTotal card={tokens} />
            {tokens.lanes.length === 0 ? <p className={styles.muted}>This card has run no session yet.</p> : null}
            {tokens.lanes.map((lane) => (
              <LanePanel key={lane.lane} cardId={id} lane={lane} />
            ))}
          </>
        ) : null}
        <PricesFold />
      </main>
    </div>
  );
}

function CardTotal({ card }: { card: CardTokens }) {
  const totals = cardTotals(card);
  const recordedOnly = totals.notRecordedIn.length > 0;
  const notes = [runningNote(totals), notRecordedNote(card, totals), unpricedNote(card)];
  // Nothing recorded yet: say so, never 0 (the rows below say why).
  const none = totals.turns.recorded === 0;
  const kinds: [string, number][] = [
    ["Input", totals.counts.input],
    ["Cache write", totals.counts.cacheWrite],
    ["Cache read", totals.counts.cacheRead],
    ["Output", totals.counts.output],
  ];
  return (
    <Panel aria-label="This card">
      <div className={styles.total}>
        <div className={styles.totalMain}>
          <span className={styles.totalLabel}>
            This card{recordedOnly ? ", what was recorded" : totals.runningIn.length > 0 ? ", so far" : ""}
          </span>
          <span className={styles.totalFigure}>
            {none ? (totals.turns.running > 0 ? "Counted when the turns end" : "Not recorded") : approxDollars(totals.dollars)}
          </span>
          <span className={styles.totalSub} title={none ? undefined : exactTokens(totals.tokens)}>
            {none ? "" : `${tokenCount(totals.tokens)} tokens · `}
            {totals.sessions} {totals.sessions === 1 ? "session" : "sessions"} ·{" "}
            {totals.subagents} {totals.subagents === 1 ? "subagent" : "subagents"}
          </span>
        </div>
        <div className={styles.kinds}>
          {kinds.map(([label, n]) => (
            <div key={label} className={styles.kind} title={none ? undefined : exactTokens(n)}>
              <span className={styles.kindLabel}>{label}</span>
              <span className={styles.kindValue}>{none ? NO_FIGURE : tokenCount(n)}</span>
            </div>
          ))}
        </div>
        {notes.map((note, i) =>
          note ? (
            <p key={i} className={styles.totalNote} data-tone={i === 0 ? "working" : undefined}>
              {note}
            </p>
          ) : null,
        )}
      </div>
      {Object.keys(totals.models).length > 0 ? (
        <p className={styles.models}>
          <span className={styles.modelsLabel}>By model</span>
          {byModel(totals.models).map((m) => (
            <span key={m.model} className={styles.modelShare} title={exactTokens(m.tokens)}>
              <strong>{m.label}</strong> {m.dollars} · {tokenCount(m.tokens)}
            </span>
          ))}
        </p>
      ) : null}
    </Panel>
  );
}

function laneHeading(lane: TokensLane, t: TokensTotals) {
  const gaps = t.turns.notRecorded + t.turns.cutOff > 0;
  if (t.turns.recorded === 0 && t.turns.running === 0) return <span className={styles.laneTotal} data-none>Not recorded</span>;
  const running = t.turns.running > 0 ? ` · ${turnWord(t.turns.running)} running` : "";
  if (t.turns.recorded === 0) return <span className={styles.laneTotal}>{turnWord(t.turns.running)} running</span>;
  return (
    <span className={styles.laneTotal}>
      <strong>{approxDollars(t.dollars)}</strong> · {tokenCount(t.tokens)} tokens · {roundWord(lane.rounds.length)}
      {running}
      {gaps ? " · some not recorded" : ""}
    </span>
  );
}

function LanePanel({ cardId, lane }: { cardId: string; lane: TokensLane }) {
  const name = LANES.find((l) => l.id === lane.lane)?.name ?? lane.lane;
  return (
    <Panel aria-label={name}>
        <div className={styles.laneHead}>
          <h2 className={styles.laneTitle}>{name}</h2>
          {laneHeading(lane, laneTotals(lane))}
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.usage}>
            <colgroup>
              <col className={styles.colWho} />
              <col className={styles.colModel} />
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <col key={i} className={styles.colNum} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th>Round, session or subagent</th>
                <th>Model</th>
                <th>Input</th>
                <th>Cache write</th>
                <th>Cache read</th>
                <th>Output</th>
                <th>Total</th>
                <th title="Estimated at API list prices">≈ Dollars</th>
              </tr>
            </thead>
            {lane.rounds.map((round, i) => (
              <RoundBody key={i} cardId={cardId} round={round} />
            ))}
          </table>
        </div>
    </Panel>
  );
}

/** The six number cells of a row: input, cache write, cache read, output, total and dollars. */
function Numbers({ t, dash }: { t: TokensTotals; dash?: boolean }) {
  if (dash) {
    return (
      <>
        {[0, 1, 2, 3, 4].map((i) => (
          <td key={i}>{NO_FIGURE}</td>
        ))}
        <td className={styles.dollars}>{NO_FIGURE}</td>
      </>
    );
  }
  const cell = (n: number) => <td title={exactTokens(n)}>{tokenCount(n)}</td>;
  return (
    <>
      {cell(t.counts.input)}
      {cell(t.counts.cacheWrite)}
      {cell(t.counts.cacheRead)}
      {cell(t.counts.output)}
      {cell(t.tokens)}
      <td className={styles.dollars}>{dollarsCell(t)}</td>
    </>
  );
}

function RoundBody({ cardId, round }: { cardId: string; round: TokensRound }) {
  const t = roundTotals(round);
  const dash = round.rows.length === 0 || t.turns.recorded === 0;
  return (
    <tbody>
      <tr className={styles.roundRow}>
        <td>
          <span className={styles.roundName}>
            {round.n === null ? "Before rounds were recorded" : `Round ${round.n}`}
            {round.amendment ? <Chip>Amendment {round.amendment}</Chip> : null}
            <span className={styles.roundWhen}>{roundWhen(round, Date.now())}</span>
          </span>
        </td>
        <td />
        <Numbers t={t} dash={dash} />
      </tr>
      {round.rows.length === 0 ? (
        <tr className={styles.roundEmpty}>
          <td colSpan={8}>No session ran in this round.</td>
        </tr>
      ) : null}
      {round.rows.map((row, i) => (
        <Fragment key={i}>
          <SessionRow cardId={cardId} row={row} />
          {row.subagents.map((sub) => (
            <SubagentRow key={sub.id} cardId={cardId} row={row} sub={sub} />
          ))}
        </Fragment>
      ))}
    </tbody>
  );
}

const feedHref = (cardId: string, sessionId: string) =>
  `/cards/${encodeURIComponent(cardId)}/sessions/${encodeURIComponent(sessionId)}`;

function ModelCell({ models }: { models: TokensSubagent["models"] }) {
  const cell = modelCell(models);
  return (
    <td title={cell.title ?? undefined}>
      {cell.main}
      {cell.more.length > 0 ? <span className={styles.modelMore}>+ {cell.more.join(", ")}</span> : null}
    </td>
  );
}

function SessionRow({ cardId, row }: { cardId: string; row: TokensRow }) {
  const tally = rowTally(row);
  const gaps = [
    tally.recorded > 0 && tally.notRecorded > 0 ? `${tally.notRecorded} not recorded` : null,
    tally.recorded > 0 && tally.cutOff > 0 ? `${tally.cutOff} cut off` : null,
  ].filter(Boolean);
  const meta =
    [
      row.turns === null ? null : `${turnsText(row.turns)}${gaps.length ? `, ${gaps.join(", ")}` : ""}`,
      row.ride ? "in the spec writer's session" : null,
    ]
      .filter(Boolean)
      .join(", ") + (row.sessionLabel ? ` · ${row.sessionLabel}` : "");
  let cells;
  if (tally.recorded === 0 && tally.running > 0) {
    cells = <td colSpan={6} className={styles.cellNote}>Counted when the turn ends</td>;
  } else if (tally.recorded === 0) {
    const lost = tally.cutOff > 0 && tally.notRecorded === 0 && row.turns !== null;
    cells = (
      <td colSpan={6} className={styles.cellNote}>
        {lost ? "Not recorded: cut off by a restart" : "Not recorded: ran before the hive counted tokens"}
      </td>
    );
  } else {
    cells = <Numbers t={modelTotals(row.models)} />;
  }
  return (
    <tr className={styles.sessionRow} data-running={tally.running > 0 || undefined}>
      <td>
        <div className={styles.who}>
          <span className={styles.whoTop}>
            <Link className={styles.whoName} to={feedHref(cardId, row.sessionId)}>
              {row.ride ?? roleName(row.role)}
            </Link>
            {row.running > 0 ? <Badge tone="working">▶ running</Badge> : null}
          </span>
          {meta ? <span className={styles.whoMeta}>{meta}</span> : null}
        </div>
      </td>
      <ModelCell models={row.models} />
      {cells}
    </tr>
  );
}

function SubagentRow({ cardId, row, sub }: { cardId: string; row: TokensRow; sub: TokensSubagent }) {
  return (
    <tr className={styles.sessionRow} data-sub>
      <td>
        <div className={styles.who}>
          <span className={styles.whoTop}>
            <span className={styles.subMark} aria-hidden="true">↳</span>
            <Link className={styles.whoName} to={feedHref(cardId, row.sessionId)}>
              {sub.label}
            </Link>
          </span>
          <span className={styles.whoMeta}>Subagent{sub.type ? ` · ${sub.type}` : ""}</span>
        </div>
      </td>
      <ModelCell models={sub.models} />
      <Numbers t={modelTotals(sub.models)} />
    </tr>
  );
}

function PricesFold() {
  return (
    <Panel>
      <details className={styles.prices}>
        <summary>How dollars are estimated</summary>
        <p>
          The hive works out dollars from each turn&apos;s tokens and its own table of API list prices, per million tokens.
          Your subscription isn&apos;t billed per token: this is what the same work would cost on the API. The table lives in
          the hive&apos;s code and was last updated on {dayText(PRICES_UPDATED)}.
        </p>
        <table className={styles.priceTable}>
          <thead>
            <tr>
              <th>Model</th>
              <th>Input</th>
              <th>Cache write 5 min</th>
              <th>Cache write 1 h</th>
              <th>Cache read</th>
              <th>Output</th>
            </tr>
          </thead>
          <tbody>
            {PRICES.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.name} <span className={styles.muted}>{p.id}</span>
                </td>
                <td>{priceText(p.input)}</td>
                <td>{priceText(p.cacheWrite5m)}</td>
                <td>{priceText(p.cacheWrite1h)}</td>
                <td>{priceText(p.cacheRead)}</td>
                <td>{priceText(p.output)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Claude Code&apos;s calls outside the conversation, such as compaction summaries, session titles and auto mode&apos;s
          checks, aren&apos;t counted, so the figures can come out slightly low. A subagent&apos;s output tokens come out low
          too: Claude Code passes on only the start of each of its responses, so its output is counted as it stood then.
          Every Haiku call is priced at the lower of the pricing page&apos;s two Haiku rates: the higher one is for prompts
          over 100K tokens.
        </p>
        <p>
          <a href={PRICING_URL} target="_blank" rel="noreferrer">
            Copied from the pricing page
          </a>
        </p>
      </details>
    </Panel>
  );
}
