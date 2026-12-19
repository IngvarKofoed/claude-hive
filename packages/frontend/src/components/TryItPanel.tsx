import { useState } from "react";
import type { AppProcess, CardDetail, CheckRound } from "@hive/shared";
import { appLink } from "./appLink";
import { useBackend } from "./backendScope";
import { useClient } from "./device";
import { outcomeSection } from "./outcome";
import { TestData } from "./TestData";
import { testGuide } from "./testGuide";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { Markdown } from "./ui/Markdown";
import { Panel } from "./ui/Panel";
import styles from "./TryItPanel.module.css";

interface Props {
  detail: CardDetail;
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

/** A process's address: its link while it runs, as the Mac or a device can open it, or why a device can't. */
function AppAddress({ app, client }: { app: AppProcess; client: ReturnType<typeof useClient>["kind"] }) {
  const { backend } = useBackend();
  const { href, reason } = appLink(app, client, backend.name);
  if (reason) return <p className={styles.reason}>{reason}</p>;
  if (!href) return null;
  if (app.state !== "running") return <span className={styles.muted}>{href}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {href}
    </a>
  );
}

function TheApp({
  detail,
  onError,
}: {
  detail: CardDetail;
  onError: (message: string | null) => void;
}) {
  const { api } = useBackend();
  const client = useClient();
  const setup = detail.setup;
  const apps = detail.apps;
  const setupDone = setup?.status === "done";
  const testerShared = detail.check?.tester?.shared ?? [];
  const canStart =
    apps.some((a) => a.state === "stopped") || (apps.length === 0 && setupDone);
  const seeding = detail.seed?.state === "running";
  const canStop = apps.some(
    (a) => a.state === "starting" || a.state === "running",
  );

  async function call(action: (id: string) => Promise<unknown>) {
    onError(null);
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
      {setupDone && seeding ? <p className={styles.muted}>Starts once the seeder is done.</p> : null}
      {setupDone && !seeding ? (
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
          <AppAddress app={app} client={client.kind} />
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
      {(setupDone && setup.shared.length > 0) || testerShared.length > 0 ? (
        <div className={styles.warning} role="note">
          Shared with your checkout
          <ul>
            {setupDone ? setup.shared.map((item) => <li key={item}>{item}</li>) : null}
            {testerShared.map((item, index) => (
              <li key={`tester:${index}`}>
                {item.what} · {item.undone ? "undone" : "still changed"}
              </li>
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

/**
 * The test guide: what you get and the spec's How-to-verify bullets, split into what the tester passed in the last
 * Check round and what's yours to try. A spec with no bullets shows its Outcome section instead. `unreadable` is said
 * in its place when there's no spec text to read it from (a look-back at a card whose spec is gone from its worktree).
 */
export function TestGuide({
  specText,
  check,
  unreadable,
}: {
  specText: string | null;
  check: CheckRound | null;
  unreadable?: string;
}) {
  const guide = testGuide(specText, check);
  if (guide.yours.length === 0 && guide.passed.length === 0) {
    const outcome = outcomeSection(specText);
    const missing = specText === null && unreadable ? unreadable : "The spec has no Outcome section.";
    return (
      <div className={styles.section}>
        <h3 className={styles.heading}>Test guide</h3>
        {outcome ? <Markdown>{outcome}</Markdown> : <p className={styles.muted}>{missing}</p>}
      </div>
    );
  }
  return (
    <div className={styles.section}>
      <h3 className={styles.heading}>Test guide</h3>
      {guide.whatYouGet ? (
        <>
          <h4 className={styles.subheading}>What you get</h4>
          <Markdown>{guide.whatYouGet}</Markdown>
        </>
      ) : null}
      <h4 className={styles.subheading}>How to verify</h4>
      {guide.why ? <p className={styles.muted}>{guide.why}</p> : null}
      {guide.yours.length > 0 ? (
        <>
          <h5 className={styles.subheading}>Yours to try</h5>
          <ul className={styles.bullets}>
            {guide.yours.map((bullet, index) => (
              <li key={index}>
                <Markdown>{bullet.text}</Markdown>
                {bullet.reason ? <p className={styles.muted}>{bullet.reason}</p> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {guide.passed.length > 0 ? (
        <>
          <h5 className={styles.subheading}>
            The tester passed {guide.passed.length}, in Check round {guide.round}
          </h5>
          <ul className={styles.bullets}>
            {guide.passed.map((text, index) => (
              <li key={index}>
                <Markdown>{text}</Markdown>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/**
 * Try it's panel, under the lane bar: the app and the test guide. Your feedback and the lane's buttons are in the
 * left column's form and the lane bar (docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md, Try it).
 */
export function TryItPanel({ detail }: Props) {
  const [error, setError] = useState<string | null>(null);
  return (
    <Panel title="Try it">
      <div className={styles.panel}>
        <TheApp detail={detail} onError={setError} />
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <TestData detail={detail} />
        <TestGuide specText={detail.spec?.text ?? null} check={detail.check} />
      </div>
    </Panel>
  );
}
