import { useEffect, useRef, useState } from "react";
import type { SessionFeed } from "@hive/shared";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { kindText, lowerFirst, modelName, resumeCommand, sessionName, startedText, turnsLine } from "./sessionWords";
import styles from "./SessionHeading.module.css";

/** A Copy button that says "Copied" or "Couldn't copy" for two seconds. */
function CopyButton({ text, disabled = false, label }: { text: string; disabled?: boolean; label: string }) {
  const [said, setSaid] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  function say(words: string) {
    setSaid(words);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaid(null), 2000);
  }
  function copy() {
    if (!navigator.clipboard) return say("Couldn't copy");
    navigator.clipboard.writeText(text).then(
      () => say("Copied"),
      () => say("Couldn't copy"),
    );
  }
  return (
    <Button compact disabled={disabled} onClick={copy} title={`Copy the ${label}`}>
      {said ?? "Copy"}
    </Button>
  );
}

/** The session's name, state, Claude Code's title, chips, and its id and resume line, each with Copy. */
export function SessionHeading({ feed }: { feed: SessionFeed }) {
  const { session } = feed;
  const model = modelName(feed.model);
  const turns = turnsLine({ turns: session.turns, rides: [] });
  const resume = resumeCommand(feed.cwd, session.id);
  return (
    <div className={styles.head}>
      <div className={styles.heading}>
        <h2 className={styles.role}>{sessionName(session)}</h2>
        {session.running ? <Badge tone="working">▶ turn running</Badge> : null}
      </div>
      {session.title ? <p className={styles.title}>{session.title}</p> : null}
      <div className={styles.chips}>
        {model ? <Chip>{model}</Chip> : null}
        <Chip>{kindText(session.kind)}</Chip>
        <Chip>Started {startedText(session.startedAt)}</Chip>
        {turns ? <Chip>{turns}</Chip> : null}
      </div>
      <div className={styles.ids}>
        <span className={styles.idLabel}>Session id</span>
        <code className={styles.idValue}>{session.id}</code>
        <CopyButton text={session.id} label="session id" />
        <span className={styles.idLabel}>Resume a copy</span>
        <code className={styles.idValue} data-unavailable={!feed.resumable || undefined}>
          {resume}
        </code>
        <CopyButton text={resume} disabled={!feed.resumable} label="resume command" />
        {!feed.resumable && feed.notResumable ? (
          <p className={styles.note}>Can&apos;t be resumed: {lowerFirst(feed.notResumable)}</p>
        ) : null}
      </div>
    </div>
  );
}
