// Starts the hive on 127.0.0.1 only: the page can start sessions that run commands on your machine, so it must
// never be reachable from the network (docs/ARCHITECTURE.md, Tech Stack).
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_VERSION } from "@hive/shared";
import { createApp } from "./app";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { claimDatabase, lockPath } from "./db/lock";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { MacSystemSounds, Notifier, Presence, TerminalNotifierSender } from "./notifications";
import { killRunsToEnd, processApps } from "./preview/apps";
import { lsofPorts } from "./preview/ports";
import { Rulebooks } from "./rulebook";
import { listRoles, loadRole } from "./sessions/roles";
import { SdkRunner } from "./sessions/sdkRunner";
import { SdkTranscripts } from "./sessions/sdkTranscripts";
import { SdkTrustProbe } from "./sessions/trustProbe";
import { refreshUsageAfterTurns, SdkUsageSource, UsageService } from "./usage";
import { LimitHold } from "./usage/limitHold";

const port = Number(process.env.HIVE_PORT ?? 4317);
const devPagePort = Number(process.env.HIVE_DEV_PAGE_PORT ?? 5173);
const dbPath = process.env.HIVE_DB ?? join(homedir(), ".claude-hive", "hive.db");
const pageDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../frontend/dist");

// One hive per database, claimed before the database is opened: a second hive would run the startup recovery against
// the first one's live cards (docs/changelog/2026-12-02-one-hive-per-database.md). The claim lets go when the process
// ends, however it ends.
mkdirSync(dirname(dbPath), { recursive: true });
const claim = claimDatabase(dbPath);
if (!claim) {
  console.error(
    `Another hive is already using ${dbPath} (it holds ${lockPath(dbPath)}). Stop that one first, or give this one a ` +
      "database of its own with HIVE_DB.",
  );
  process.exit(1);
}
// A taken port ends the hive before the startup recovery runs: recovered turns would otherwise start, then die with
// the process, spending the one resume each cut-off turn gets. The listen callback below still catches a port taken
// in between.
const portError = await new Promise<Error | null>((done) => {
  const probe = createServer();
  probe.once("error", done);
  probe.listen(port, "127.0.0.1", () => probe.close(() => done(null)));
});
if (portError) {
  console.error(`Claude Hive couldn't listen on 127.0.0.1:${port}: ${portError.message}`);
  process.exit(1);
}
const db = new HiveDb(dbPath);
const hub = new EventHub();
const specFormatDir = process.env.HIVE_SPEC_FORMAT_DIR ?? join(homedir(), ".claude", "skills", "spec-format");
const apps = processApps();
// The card apps the hive started end with it; startup starts them again (docs/specs/2026-11-27-try-it-runs-the-app.md).
// So does a landing's test run, which the restart's recovery undoes. A signal listener replaces Node's default exit,
// so the handler exits by itself.
process.on("exit", () => {
  apps.killAll();
  killRunsToEnd();
  claim.release();
});
process.on("SIGINT", () => process.exit(130));
process.on("SIGTERM", () => process.exit(143));
// The plan's usage limit, while it holds: one for the whole hive, shared by the usage service, which reads every minute
// while it stands, and the hive, whose waiting cards carry on when it lifts
// (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md).
const limit = new LimitHold({ db, log: (message) => console.log(message) });
// Plan usage: read at startup, every 5 minutes, and shortly after each session turn ends
// (docs/specs/2026-11-29-usage-status.md). The wrapped runner tells it when turns end, so Hive and ProjectChats don't.
// The hive is made below; the count is read only once reads begin.
let hiveRef: Hive | null = null;
const usage = new UsageService({ source: new SdkUsageSource(), hub, hold: limit, waitingCount: () => hiveRef?.limitWaiting() ?? 0 });
const runner = refreshUsageAfterTurns(new SdkRunner(), usage);
const role = (name: string) => loadRole(name);
// Each project's rulebook, `docs/hive/rulebook.md` on its base, held in memory so turn starts read it at once
// (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md). The role order is Role prompts', read when a Save
// writes the file.
const rulebooks = new Rulebooks({
  db, hub, git, roleOrder: () => hiveRef?.roles().roles.map((r) => r.name) ?? [], log: (message) => console.log(message),
});
// Project chats run beside the hive, on the same database, event stream, session runner and limit hold: a chat turn that
// hits the limit sets it quietly and runs again once it lifts (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md).
const chats = new ProjectChats({ db, hub, runner, role, rulebook: (projectId) => rulebooks.get(projectId), limit });
const hive = new Hive({
  db, hub, git, runner, probe: new SdkTrustProbe(), role,
  listRoles: () => listRoles(), specFormatDir,
  ports: lsofPorts,
  apps,
  chats,
  transcripts: new SdkTranscripts(),
  limit,
  rulebooks,
});
hiveRef = hive;
// Built before either recovers after the restart: what was already waiting is seeded as seen, while a turn the
// restart cut off still notifies (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, The notifier).
const presence = new Presence();
const notifier = new Notifier({
  hive, chats, db, hub, presence, sender: new TerminalNotifierSender(), sounds: new MacSystemSounds(),
  ports: [port, devPagePort], hivePort: port,
  limit: { notice: () => hive.limitNotice() },
});
// Read before any work resumes, so a turn the restart cut off starts with its project's rules.
await rulebooks.refreshAll();
// The chats first: the hive's recovery ends with the limit hold's start, whose lift may retry a chat, which the chats'
// own sweep would then mark cut off. A chat's pending retry with no hold standing runs last
// (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, Restarts).
chats.recoverAfterRestart();
hive.recoverAfterRestart();
chats.retryPendingIfNoHold();
usage.start();
rulebooks.start();

// Express 5 hands a listen error to this callback instead of throwing it, so a port taken since the probe above has to
// end the process here.
createApp(hive, hub, { ports: [port, devPagePort], pageDir, chats, usage, notifier, presence, rulebooks }).listen(port, "127.0.0.1", (error) => {
  if (error) {
    console.error(`Claude Hive couldn't listen on 127.0.0.1:${port}: ${error.message}`);
    process.exit(1);
  }
  console.log(`Claude Hive ${APP_VERSION} on http://127.0.0.1:${port} (data: ${dbPath})`);
});
