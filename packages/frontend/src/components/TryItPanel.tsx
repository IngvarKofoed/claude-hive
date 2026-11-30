import { useState } from "react";
import type { CardDetail, LaneActionId } from "@hive/shared";
import { api } from "../api/client";
import { actionOf, LANE_ACTION_CALLS, laneActionsFor, useLaneActionDone } from "./laneActions";
import { outcomeSection } from "./outcome";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { Markdown } from "./ui/Markdown";
import { Panel } from "./ui/Panel";
import { TextBox } from "./ui/TextBox";
import styles from "./TryItPanel.module.css";

interface Props {
  detail: CardDetail;
  /** Called after Send back, Accept or a move succeeds, so the page can load the card in its new lane. */
  onMoved: () => void;
}

const stateLabel = {
  starting: "Starting…",
  running: "Running",
  stopped: "Stopped",
} as const;
const stateTone = {
  starting: "working",
  running: "done",
  stopped: "stopped",
} as const;

function TheApp({
  detail,
  onError,
}: {
  detail: CardDetail;
  onError: (message: string) => void;
}) {
  const setup = detail.setup;
  const apps = detail.apps;
  const setupDone = setup?.status === "done";
  const canStart =
    apps.some((a) => a.state === "stopped") || (apps.length === 0 && setupDone);
  const canStop = apps.some(
    (a) => a.state === "starting" || a.state === "running",
  );

  async function call(action: (id: string) => Promise<unknown>) {
    try {
      await action(detail.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Something went wrong.");
    }
  }

  return (
    <div className={styles.section}>
      <h3 className={styles.heading}>The app</h3>
      {setup?.status === "running" ? (
        <p className={styles.muted}>Preparing…</p>
      ) : null}
      {setupDone ? (
        <div className={styles.actions}>
          {canStart ? (
            <Button compact onClick={() => call(api.appStart)}>
              Start
            </Button>
          ) : null}
          {canStop ? (
            <Button compact onClick={() => call(api.appStop)}>
              Stop
            </Button>
          ) : null}
          <Button compact onClick={() => call(api.appRestart)}>
            Restart
          </Button>
        </div>
      ) : null}
      {apps.map((app, i) => (
        <div key={`${i}:${app.what}`} className={styles.command}>
          <div className={styles.appHead}>
            <span className={styles.what}>{app.what}</span>
            <Badge tone={stateTone[app.state]}>{stateLabel[app.state]}</Badge>
          </div>
          {app.url ? (
            app.state === "running" ? (
              <a href={app.url} target="_blank" rel="noreferrer">
                {app.url}
              </a>
            ) : (
              <span className={styles.muted}>{app.url}</span>
            )
          ) : null}
          {app.state === "stopped" && app.reason ? (
            <p className={styles.reason}>{app.reason}</p>
          ) : null}
          {app.output.length > 0 ? (
            <details>
              <summary>Output</summary>
              <pre className={styles.output}>{app.output.join("\n")}</pre>
            </details>
          ) : null}
        </div>
      ))}
      {setupDone && apps.length === 0
        ? setup.start.map((item) => (
            <div
              key={`${item.what}:${item.command}`}
              className={styles.command}
            >
              <span className={styles.what}>{item.what}</span>
              <code className={styles.mono}>{item.command}</code>
              {item.url ? (
                <a href={item.url} target="_blank" rel="noreferrer">
                  {item.url}
                </a>
              ) : null}
            </div>
          ))
        : null}
      {detail.worktreePath ? (
        <p className={styles.mono}>{detail.worktreePath}</p>
      ) : null}
      {setupDone && setup.test ? (
        <div className={styles.command}>
          <span className={styles.what}>Tests</span>
          <code className={styles.mono}>{setup.test}</code>
        </div>
      ) : null}
      {setupDone && setup.shared.length > 0 ? (
        <div className={styles.warning} role="note">
          Shared with your checkout
          <ul>
            {setup.shared.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {!setup || setup.status === "failed" ? (
        <>
          <p className={styles.muted}>
            This worktree has no local files from your checkout yet, and no
            command to start it on the card&apos;s ports.
          </p>
          {setup?.reason ? (
            <p className={styles.reason}>{setup.reason}</p>
          ) : null}
        </>
      ) : null}
      {setup?.status !== "running" ? (
        <div className={styles.actions}>
          <Button compact onClick={() => call(api.setup)}>
            {setupDone ? "Prepare it again" : "Prepare it"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function TryItPanel({ detail, onMoved }: Props) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const laneActionDone = useLaneActionDone();
  const guide = outcomeSection(detail.spec?.text ?? null);
  const actions = laneActionsFor(detail, { hasFeedback: text.trim() !== "" });
  const sendBack = actionOf(actions, "send-back");
  const backToBuild = actionOf(actions, "back-to-build");
  const backToSpec = actionOf(actions, "back-to-spec");
  const accept = actionOf(actions, "accept");
  const retry = actionOf(actions, "retry");
  const lastChat = detail.chat[detail.chat.length - 1];
  const failed = retry && lastChat?.kind === "error" ? lastChat : null;
  const whyDisabled = sendBack?.reason ?? accept?.reason ?? null;
  const reading = detail.turnRunning && detail.sendBack !== null;
  // Feedback that started an amendment is still feedback you sent: its words are listed too.
  const earlier = detail.history.tryit.flatMap((round) =>
    round.kind === "feedback" ? [round.text] : round.kind === "amendment" ? [round.amendment.words] : []);

  async function run(id: LaneActionId, action: () => Promise<unknown>, after?: () => void) {
    setError(null);
    setBusy(true);
    try {
      await action();
      after?.();
      onMoved();
      laneActionDone(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  // Enter in the feedback box presses Send back through the same run, so it reports the lane action as a click does.
  const canSendBack = !busy && !!sendBack?.enabled;
  const sendBackNow = () => run("send-back", () => api.feedback(detail.id, text.trim()), () => setText(""));

  // Edit is a form control, not a lane action: it reports nothing to the page but reloads the card.
  async function edit() {
    const words = detail.sendBack?.text ?? "";
    setError(null);
    setBusy(true);
    try {
      await api.editSendBack(detail.id);
      // Words typed into the box since the failed pick are kept, not replaced by the old ones.
      setText((typed) => (typed.trim() ? typed : words));
      onMoved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Try it">
      <div className={styles.panel}>
        {failed ? (
          <div className={styles.section}>
            <p className={styles.error} role="alert">
              {failed.message}
            </p>
            {detail.sendBack && !reading ? <p className={styles.feedbackText}>{detail.sendBack.text}</p> : null}
            <div className={styles.actions}>
              <Button
                compact
                disabled={!retry?.enabled}
                title={retry?.reason ?? undefined}
                onClick={() => run("retry", () => api.retry(detail.id))}
              >
                {retry?.label}
              </Button>
              {[backToBuild, backToSpec].map((action) =>
                action ? (
                  <Button
                    key={action.id}
                    compact
                    disabled={busy || !action.enabled}
                    title={action.reason ?? undefined}
                    onClick={() => run(action.id, () => LANE_ACTION_CALLS[action.id as "back-to-build" | "back-to-spec"](detail.id))}
                  >
                    {action.label}
                  </Button>
                ) : null,
              )}
              {detail.sendBack ? (
                <Button
                  compact
                  disabled={busy}
                  onClick={edit}
                >
                  Edit
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
        <TheApp detail={detail} onError={setError} />
        <div className={styles.section}>
          <h3 className={styles.heading}>Test guide</h3>
          {guide ? (
            <Markdown>{guide}</Markdown>
          ) : (
            <p className={styles.muted}>The spec has no Outcome section.</p>
          )}
        </div>
        <div className={styles.section}>
          <h3 className={styles.heading}>Your call</h3>
          {reading ? (
            <>
              <p className={styles.feedbackText}>{detail.sendBack?.text}</p>
              <p className={styles.muted} role="status">
                The spec keeper is reading your feedback…
              </p>
            </>
          ) : (
            <TextBox
              className={styles.feedback}
              aria-label="What you found"
              placeholder="What you found, if anything"
              value={text}
              onSend={() => void sendBackNow()}
              canSend={canSendBack}
              onChange={(e) => setText(e.target.value)}
            />
          )}
          <div className={styles.actions}>
            <Button
              variant="primary"
              disabled={!canSendBack}
              title={sendBack?.reason ?? undefined}
              onClick={() => void sendBackNow()}
            >
              {sendBack?.label}
            </Button>
            <Button
              disabled={busy || !accept?.enabled}
              title={accept?.reason ?? undefined}
              onClick={() => run("accept", () => api.accept(detail.id))}
            >
              {accept?.label}
            </Button>
          </div>
          {whyDisabled ? <p className={styles.muted}>{whyDisabled}</p> : null}
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          {earlier.length > 0 ? (
            <details>
              <summary>Your earlier feedback</summary>
              <div className={styles.earlier}>
                {earlier.map((text, index) => (
                  <div key={earlier.length - index}>
                    <h4 className={styles.heading}>Feedback {earlier.length - index}</h4>
                    <p className={styles.feedbackText}>{text}</p>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
