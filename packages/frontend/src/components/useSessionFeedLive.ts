import { useCallback, useEffect, useRef, useState } from "react";
import type { FeedEntry, SessionFeed, SessionSummary } from "@hive/shared";
import { useBackend } from "./backendScope";
import { onStreamOpen, subscribe } from "../api/events";

/** The shortest time between two refetches of the feed, and the one for a feed over `BIG_FEED` entries. */
export const REFETCH_MS = 1000;
export const BIG_REFETCH_MS = 3000;
/** Entries, counted at every depth (an Agent call's steps included). */
export const BIG_FEED = 500;

export function countEntries(entries: FeedEntry[]): number {
  let n = 0;
  for (const e of entries) n += 1 + (e.kind === "agent" ? countEntries(e.children) : 0);
  return n;
}

/** At least this much of a block's end must match the bubble's start before it counts as the same text. */
const OVERLAP = 20;

/**
 * What's left of the streaming bubble once a refetch holds `landed`, the session's new text blocks in order. The
 * bubble stands in for the block being written, and the deltas of the next block may already follow it, so only the
 * part a landed block holds goes: the whole block when the bubble starts with it, or its end when the bubble began
 * partway through it (the page opened mid-block). A landed block the bubble never showed leaves it as it is.
 */
export function remainingStream(stream: string, landed: string[]): string {
  let rest = stream;
  for (const text of landed) {
    const lead = rest.length - rest.trimStart().length;
    if (text && rest.slice(lead).startsWith(text.trimStart())) {
      rest = rest.slice(lead + text.trimStart().length);
      continue;
    }
    for (let k = Math.min(text.length, rest.length); k >= OVERLAP || (k > 0 && k === rest.length); k--) {
      if (rest[k - 1] === text[text.length - 1] && text.endsWith(rest.slice(0, k))) {
        rest = rest.slice(k);
        break;
      }
    }
  }
  return rest;
}

/** The session's own text entries (a subagent's text never streams). */
const textsOf = (feed: SessionFeed | null) =>
  (feed?.entries ?? []).filter((e): e is Extract<FeedEntry, { kind: "text" }> => e.kind === "text");

export interface SessionFeedLive {
  feed: SessionFeed | null;
  error: string | null;
  /** The text block being written, until a refetch holds it. */
  streaming: string;
  /** The passing activity line, or null. */
  activity: string | null;
}

/**
 * One session's feed, live. It refetches when the session says its transcript grew, at most once a second (every 3 s
 * once the feed is big), and when a turn starts or ends, the reconnecting stream, so a pending refetch always runs at
 * the end of a turn. Text being written and the activity line come from the stream and are not stored anywhere else.
 */
export function useSessionFeedLive(cardId: string | undefined, sessionId: string | undefined): SessionFeedLive {
  const { api, backend } = useBackend();
  const [feed, setFeed] = useState<SessionFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [streaming, setStreaming] = useState("");
  const [activity, setActivity] = useState<string | null>(null);
  const feedRef = useRef<SessionFeed | null>(null);

  useEffect(() => {
    feedRef.current = null;
    setFeed(null);
    setError(null);
    setStreaming("");
    setActivity(null);
    if (!cardId || !sessionId) return;
    let alive = true;
    let inFlight = false;
    let again = false;
    let lastStart = -Infinity;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const run = async () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (inFlight) {
        again = true;
        return;
      }
      inFlight = true;
      lastStart = Date.now();
      try {
        const next = await api.sessionFeed(cardId, sessionId);
        if (!alive) return;
        const known = new Set(textsOf(feedRef.current).map((e) => e.id));
        const landed = textsOf(next).filter((e) => !known.has(e.id)).map((e) => e.text);
        feedRef.current = next;
        setFeed(next);
        setError(null);
        // A refetch for an earlier block (a finished thinking block, a tool result) doesn't hold the one being
        // written: the bubble keeps it. Once the turn is over, every block is in the feed.
        setStreaming((current) => (next.session.running ? remainingStream(current, landed) : ""));
        if (!next.session.running) setActivity(null);
      } catch (err) {
        if (alive && !feedRef.current) setError(err instanceof Error ? err.message : "Could not load the session.");
      } finally {
        inFlight = false;
        if (alive && again) {
          again = false;
          schedule();
        }
      }
    };

    const schedule = () => {
      if (timer) return;
      const every = feedRef.current && countEntries(feedRef.current.entries) > BIG_FEED ? BIG_REFETCH_MS : REFETCH_MS;
      const wait = Math.max(0, lastStart + every - Date.now());
      if (wait === 0) void run();
      else timer = setTimeout(() => void run(), wait);
    };

    const unsubscribe = subscribe((event) => {
      if (event.type === "session.updated" && event.cardId === cardId && event.sessionId === sessionId) {
        schedule();
      } else if (event.type === "session.delta" && event.cardId === cardId && event.sessionId === sessionId) {
        setStreaming((s) => s + event.text);
      } else if (event.type === "pending.updated" && event.cardId === cardId) {
        // A question opening or closing changes the session's `asking`, which the feed's line follows.
        void run();
      } else if (event.type === "session.activity" && event.cardId === cardId && event.sessionId === sessionId) {
        setActivity(event.text);
      } else if (
        (event.type === "turn.started" || event.type === "turn.ended") &&
        event.cardId === cardId &&
        (timer !== null || feedRef.current?.session.running || event.type === "turn.started")
      ) {
        // A pending refetch runs now instead of waiting out its second.
        void run();
      }
    }, backend);
    const unsubscribeOpen = onStreamOpen(() => void run(), backend);
    void run();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      unsubscribe();
      unsubscribeOpen();
    };
  }, [cardId, sessionId, api, backend]);

  return { feed, error, streaming, activity };
}

/**
 * The card's sessions, oldest first. It refetches when a turn starts or ends on the card, when a session it doesn't
 * know sends an update, when a session it shows as running sends one (background setup and the committer start and end
 * no turn on the card, so that's how their end shows), and when the stream reconnects. Refetches that pile up while one
 * is in flight run once after it.
 */
export function useSessionList(cardId: string | undefined) {
  const { api, backend } = useBackend();
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const knownRef = useRef<Set<string>>(new Set());
  const runningRef = useRef<Set<string>>(new Set());
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!cardId) return;
    const mine = ++latest.current;
    try {
      const list = await api.sessions(cardId);
      if (mine !== latest.current) return;
      knownRef.current = new Set(list.map((s) => s.id));
      runningRef.current = new Set(list.filter((s) => s.running).map((s) => s.id));
      setSessions(list);
      setError(null);
    } catch (err) {
      if (mine !== latest.current) return;
      setError(err instanceof Error ? err.message : "Could not load the sessions.");
    }
  }, [cardId, api]);

  useEffect(() => {
    knownRef.current = new Set();
    runningRef.current = new Set();
    setSessions(null);
    setError(null);
    let inFlight = false;
    let again = false;
    const run = () => {
      if (inFlight) {
        again = true;
        return;
      }
      inFlight = true;
      void load().finally(() => {
        inFlight = false;
        if (again) {
          again = false;
          run();
        }
      });
    };
    const unsubscribe = subscribe((event) => {
      if ((event.type === "turn.started" || event.type === "turn.ended") && event.cardId === cardId) run();
      else if (
        event.type === "session.updated" && event.cardId === cardId &&
        (!knownRef.current.has(event.sessionId) || runningRef.current.has(event.sessionId))
      ) {
        run();
      }
    }, backend);
    const unsubscribeOpen = onStreamOpen(run, backend);
    run();
    return () => {
      latest.current++;
      unsubscribe();
      unsubscribeOpen();
    };
  }, [cardId, load, backend]);

  return { sessions, error, reload: load };
}
