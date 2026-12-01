import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FeedEntry, SessionFeed as SessionFeedData } from "@hive/shared";
import { ActivityLine } from "./ActivityLine";
import { WORKING } from "./ChatLog";
import { FeedEntryList } from "./FeedEntryList";
import { FeedEntryStreaming } from "./FeedEntryText";
import { FeedTogglesProvider } from "./FeedEntryToggles";
import { Button } from "./ui/Button";
import { roleName } from "./sessionWords";
import styles from "./SessionFeed.module.css";

/** How far short of the bottom still counts as the bottom, in pixels. */
const BOTTOM_SLACK = 8;

const atBottom = () =>
  window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - BOTTOM_SLACK;

const scrollToBottom = (behavior?: ScrollBehavior) =>
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior });

/**
 * What the feed holds, as one string that changes whenever it grows: entries at every depth, so an Agent call's steps
 * count while its subagent works, and the tool calls that have their result, so a result arriving counts too.
 */
export function feedSignature(entries: FeedEntry[]): string {
  let count = 0;
  let settled = 0;
  const walk = (list: FeedEntry[]) => {
    for (const e of list) {
      count++;
      if ((e.kind === "tool" || e.kind === "agent") && e.status !== "running") settled++;
      if (e.kind === "agent") walk(e.children);
    }
  };
  walk(entries);
  return `${count}/${settled}`;
}

/**
 * The line while a turn runs: what it's doing, or the idle word (`WORKING`); nothing once the turn is over, or while
 * text streams.
 */
export function activityLine(running: boolean, activity: string | null, streaming: string): string | null {
  if (!running) return null;
  return activity ?? (streaming ? null : WORKING);
}

/**
 * A session's feed: its entries, the text being written, and the passing activity line. The page scrolls, and the
 * feed opens at its top. New entries scroll into view only while you're at the bottom; otherwise `↓ New activity`
 * says there's more.
 */
export function SessionFeed({
  feed,
  streaming,
  activity,
}: {
  feed: SessionFeedData;
  streaming: string;
  activity: string | null;
}) {
  const { session, entries } = feed;
  const who = roleName(session.role);
  const line = activityLine(session.running, activity, streaming);
  const [unseen, setUnseen] = useState(false);
  // Whether you were at the bottom before the latest content arrived; kept by the scroll listener.
  const followRef = useRef(true);
  const seenRef = useRef<string | null>(null);

  useEffect(() => {
    followRef.current = atBottom();
    const onScroll = () => {
      followRef.current = atBottom();
      if (followRef.current) setUnseen(false);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // After a render that changed what the feed shows: follow it from the bottom, or flag what arrived while you read.
  const signature = `${feedSignature(entries)}|${streaming}|${line ?? ""}`;
  useLayoutEffect(() => {
    const before = seenRef.current;
    seenRef.current = signature;
    if (before === null || before === signature) return;
    if (followRef.current) scrollToBottom();
    else setUnseen(true);
  }, [signature]);

  const body =
    session.transcript === "gone" ? (
      <div className={styles.gone}>
        <p className={styles.goneTitle}>This session&apos;s transcript is gone</p>
        <p>
          Claude Code deleted the session file, so there&apos;s no feed to show. The card page still has what the hive
          kept of it: its chat lines and its report.
        </p>
      </div>
    ) : session.transcript === "never-written" ? (
      <div className={styles.gone}>
        <p className={styles.goneTitle}>This session&apos;s transcript was never written</p>
        <p>Its first turn ended before Claude Code wrote anything, so there&apos;s no feed to show.</p>
      </div>
    ) : (
      <div className={styles.body}>
        <FeedEntryList entries={entries} who={who} parentRole={who} />
        {streaming ? <FeedEntryStreaming text={streaming} label={who} /> : null}
        {line ? <ActivityLine text={line} working={!session.asking} /> : null}
      </div>
    );

  return (
    <FeedTogglesProvider>
      {body}
      {unseen ? (
        <Button
          compact
          className={styles.newActivity}
          onClick={() => {
            scrollToBottom("smooth");
            setUnseen(false);
          }}
        >
          ↓ New activity
        </Button>
      ) : null}
    </FeedTogglesProvider>
  );
}
