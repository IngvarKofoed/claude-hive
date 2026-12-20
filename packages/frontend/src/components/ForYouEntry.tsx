import { Fragment, useCallback, useState } from "react";
import { Link } from "react-router";
import {
  LANES, type ForYouApp, type ForYouItem, type ForYouKind, type ForYouWhatYouGet, type LaneActionState,
} from "@hive/shared";
import { BACKENDS } from "../api/backend";
import { ago } from "./ago";
import { appLink } from "./appLink";
import { useBackend } from "./backendScope";
import { useClient } from "./device";
import { Button } from "./ui/Button";
import { useForYou } from "./forYou";
import { FROM_FOR_YOU } from "./fromForYou";
import { laneActionCalls, useStillAsking, type LaneActionCall } from "./laneActions";
import { ConfirmRow } from "./ConfirmRow";
import { LandConfirm } from "./LandConfirm";
import { OPEN_MOCKUP, openMockupHref } from "./mockupLink";
import { PauseSwitch } from "./PauseSwitch";
import { usePhone } from "./phone";
import { PendingCard } from "./PendingCard";
import { hiveCommandsOf } from "./hiveCommands";
import { Markdown } from "./ui/Markdown";
import { ProjectMark } from "./ui/ProjectMark";
import { YourWords } from "./YourWords";
import styles from "./ForYouEntry.module.css";

const KIND_LABEL: Partial<Record<ForYouKind, string>> = {
  question: "question",
  permission: "permission",
  stuck: "stuck",
  "your-turn": "your turn",
  ready: "ready",
  "sign-off": "sign off",
  "review-again": "review again",
  land: "land on main",
  "plan-waits": "waits",
  paused: "paused",
};

const TALK_LANES: readonly string[] = ["refine", "mockup", "spec"];

export function tagText(item: ForYouItem): string {
  const lane = LANES.find((l) => l.id === item.card.lane)?.name ?? item.card.lane;
  const label = KIND_LABEL[item.kind];
  return label ? `${lane} · ${label}` : lane;
}

function linkLabel(item: ForYouItem): string {
  const { kind } = item;
  // A ready idea has no chat: the link opens its card.
  if (item.card.lane === "ideas") return "Open the card";
  if (kind === "your-turn" || kind === "ready" || kind === "sign-off" || kind === "review-again") return "Open the chat";
  return "Open the card";
}

/** A Try it entry's link to the running app, or the line that says why there's none; nothing for other entries. */
function AppLine({ app }: { app: ForYouApp | null }) {
  const client = useClient();
  const { backend } = useBackend();
  if (!app) return null;
  if ("url" in app) {
    const { href, reason } = appLink(app, client.kind, backend.name);
    if (reason) return <p className={styles.appLine}>{reason}</p>;
    if (!href) return null;
    return (
      <p className={styles.app}>
        <a href={href} target="_blank" rel="noreferrer">
          {href}
        </a>
      </p>
    );
  }
  return <p className={styles.appLine}>{app.line}</p>;
}

/**
 * A Mockup entry's link to the designer's current mockup, built as the card page's Mockup panel builds it, or the line
 * that says there's none yet (docs/specs/2026-11-30-mockup-entry-on-for-you-links-to-the-moc.md).
 */
function MockupLine({ cardId, mockup }: { cardId: string; mockup: ForYouItem["mockup"] }) {
  const { api } = useBackend();
  const href = openMockupHref(api, cardId, mockup);
  if (!href) return <p className={styles.appLine}>No mockup yet</p>;
  return (
    <p className={styles.app}>
      <a href={href} target="_blank" rel="noopener">
        {OPEN_MOCKUP}
      </a>
    </p>
  );
}

/**
 * What a Refine or Spec card will deliver, open in a grey panel: the spec's What you get, drawn as the Spec view draws
 * its Outcome, or the brief's What done looks like, listed as the brief does; or the muted line that says there's none
 * yet. Nothing for other entries (docs/specs/2026-12-01-what-you-get-on-home-s-refine-and-spec-e.md).
 */
function WhatYouGet({ value }: { value: ForYouWhatYouGet | null }) {
  if (!value) return null;
  if ("line" in value) return <p className={styles.appLine}>{value.line}</p>;
  const label = value.from === "spec" ? "What you get" : "What done looks like";
  return (
    <section className={styles.whatYouGet} aria-label={label}>
      <h3 className={styles.whatYouGetLabel}>{label}</h3>
      {/* The page look, as SpecView: the chat variant's line breaks would cut a hard-wrapped bullet. */}
      {value.from === "spec" ? (
        <>
          <Markdown>{value.markdown}</Markdown>
          {value.nothingToTry ? <p className={styles.appLine}>Nothing to try: {value.nothingToTry}</p> : null}
        </>
      ) : (
        <ul className={styles.whatYouGetList}>
          {value.bullets.map((bullet, i) => (
            <li key={i}>{bullet}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A ready idea's text, in the same grey panel: the entry is where you decide to Start it. */
function TheIdea({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <section className={styles.whatYouGet} aria-label="The idea">
      <h3 className={styles.whatYouGetLabel}>The idea</h3>
      <YourWords text={text} caption={{ who: "You", lane: "ideas" }}>
        {(words) => <p className={styles.ideaText}>{words}</p>}
      </YourWords>
    </section>
  );
}

export function ForYouEntry({ item, nowMs }: { item: ForYouItem; nowMs: number }) {
  const { api, path, backend, machine } = useBackend();
  // The entry is keyed by card, so it outlives one question: an error counts only for the item it was about.
  const about = item.pending?.id ?? item.kind;
  const [failed, setFailed] = useState<{ about: string; message: string } | null>(null);
  const error = failed?.about === about ? failed.message : null;
  const setError = (message: string) => setFailed({ about, message });
  const { reload } = useForYou();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<"land" | "accept-land" | null>(null);
  // An action whose session says to wait asks first, in the same row the card page draws.
  const [asking, setAsking] = useState<LaneActionState | null>(null);
  const dropAsking = useCallback(() => setAsking(null), []);
  const actions = item.actions;
  const asked = useStillAsking(actions, asking, dropAsking);

  async function press(action: LaneActionState, confirmed = false) {
    if (action.id === "land" || action.id === "accept-land") {
      setConfirming(action.id);
      return;
    }
    if (action.confirm && !confirmed) {
      setAsking(action);
      return;
    }
    setAsking(null);
    setBusy(true);
    try {
      // Start has no lane-action call of its own: it's the idea's move to Refine, as on the Ideas page.
      if (action.id === "start") await api.moveCard(item.card.id, { lane: "refine" });
      else await laneActionCalls(api)[action.id as LaneActionCall](item.card.id);
      void reload(backend);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not ${action.label.toLowerCase()}.`);
    } finally {
      setBusy(false);
    }
  }

  const phone = usePhone();
  const hasSignoff = actions.some((action) => action.id === "signoff");
  const pauseSwitch = hasSignoff ? (
    <PauseSwitch
      compact={!phone}
      cardId={item.card.id}
      on={item.card.pauseBeforePlanner}
      className={phone ? undefined : styles.inlinePause}
    />
  ) : null;
  const cardPath = path(`/cards/${item.card.id}`);
  const answered = item.kind === "question" || item.kind === "permission";
  return (
    <article className={styles.entry} data-kind={item.kind} data-project-color={item.projectColor}>
      <div className={styles.top}>
        <span className={styles.tag}>{tagText(item)}</span>
        <span className={styles.title}>
          {item.projectIcon ? (
            <ProjectMark color={item.projectColor} icon={item.projectIcon} size="sm" className={styles.projectIcon} />
          ) : null}
          {item.projectName}
          {BACKENDS.length > 1 && backend.label ? (
            <>
              {" "}
              <span className={styles.machine}>{machine}</span>
            </>
          ) : null}{" "}
          ·{" "}
          {/* The card page reads the state, and takes you back here after a lane action. */}
          <Link to={cardPath} state={FROM_FOR_YOU} className={styles.titleLink}>
            {item.card.title}
          </Link>
        </span>
        <span className={styles.ago}>{ago(item.since, nowMs)}</span>
      </div>
      {/* The form asks the question itself, so the line would only repeat it. */}
      {answered && item.pending ? (
        <PendingCard
          item={item.pending}
          files={{ cardId: item.card.id }}
          // Chat about this's `/` list: the entry's own buttons, pressed as they press (Land on main asks in the same
          // row), and Claude Code's commands only where Chat about this talks the question over.
          commands={{
            hive: hiveCommandsOf(
              actions.filter((action) => action.id !== "stop").map((action) => (busy ? { ...action, enabled: false } : action)),
              (action) => void press(action),
            ),
            claude: TALK_LANES.includes(item.card.lane) ? { cardId: item.card.id } : null,
            cards: { cardId: item.card.id },
          }}
          onError={setError}
        />
      ) : (
        <p className={styles.text}>{item.text}</p>
      )}
      <AppLine app={item.app} />
      {/* Decided on the lane, so a Mockup card with no stored mockup still says there's none yet. */}
      {item.card.lane === "mockup" ? <MockupLine cardId={item.card.id} mockup={item.mockup} /> : null}
      <WhatYouGet value={item.whatYouGet} />
      <TheIdea text={item.idea ?? null} />
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {confirming ? (
        <LandConfirm
          card={item.card}
          mode={confirming}
          onClose={() => setConfirming(null)}
          onLanded={() => {
            setConfirming(null);
            void reload(backend);
          }}
        />
      ) : (
        <>
          <div className={styles.actions}>
            {actions.map((action) => (
              <Fragment key={action.id}>
                <Button
                  compact
                  variant={action.primary ? "primary" : "secondary"}
                  disabled={busy || !action.enabled}
                  title={action.reason ?? undefined}
                  onClick={() => void press(action)}
                >
                  {action.label}
                </Button>
                {action.id === "signoff" && !phone ? pauseSwitch : null}
              </Fragment>
            ))}
            <Link
              to={cardPath}
              // The card page reads this, and takes you back here after a lane action.
              state={FROM_FOR_YOU}
              className={styles.link}
              data-secondary={answered || actions.length > 0 || undefined}
            >
              {linkLabel(item)}
            </Link>
          </div>
          {phone && hasSignoff ? <div className={styles.pauseRow}>{pauseSwitch}</div> : null}
          {asked ? (
            <ConfirmRow action={asked} busy={busy} onConfirm={() => void press(asked, true)} onCancel={() => setAsking(null)} />
          ) : null}
          {actions
            .filter((action) => !action.enabled && action.reason)
            .map((action) => (
              <p key={action.id} className={styles.reason}>
                {action.label}: {action.reason}
              </p>
            ))}
        </>
      )}
    </article>
  );
}
