// Starts the hive. Its page can start sessions that run commands on your machine, so it answers the Mac's own page on
// http://localhost, and other devices only over HTTPS, on Tailscale's own addresses only, never the local network or a
// public address (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md; docs/ARCHITECTURE.md, Tech Stack).
// A device that opens the Mac's Tailscale name gets Tailscale's certificate while HTTPS Certificates are on for the
// tailnet, and the hive's own certificate otherwise, as one opening an IP address always does
// (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md).
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_COMMIT, APP_VERSION, machineWords } from "@hive/shared";
import { createApp } from "./app";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { ImageStore } from "./images/store";
import { claimDatabase, lockPath } from "./db/lock";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { Notifier, Presence, PushDevices } from "./notifications";
import { killRunsToEnd, processApps } from "./preview/apps";
import { BackendName } from "./backendName";
import { hostOs, ownLabel } from "./machine";
import { missingNeeds, needLine } from "./needs";
import { lsofPorts } from "./preview/ports";
import { withDeviceProxies } from "./preview/proxy";
import { AddressSet } from "./net/addresses";
import { listenOn, type Listening } from "./net/listener";
import { Certificates } from "./tls";
import { DeviceTls } from "./tls/deviceTls";
import { TailscaleCert } from "./tls/tailscaleCert";
import { Rulebooks } from "./rulebook";
import { listRoles, loadRole } from "./sessions/roles";
import { SdkCommandLists } from "./sessions/commands";
import { SdkRunner } from "./sessions/sdkRunner";
import { SdkTranscripts } from "./sessions/sdkTranscripts";
import { SdkSpecSummary } from "./sessions/specSummary";
import { SdkTrustProbe } from "./sessions/trustProbe";
import { catchStrayRejections } from "./strayRejections";
import { refreshUsageAfterTurns, SdkUsageSource, UsageService } from "./usage";
import { SubscriptionStore } from "./usage/subscriptions";
import { LimitHold } from "./usage/limitHold";
import { FIXED_USAGE_FILE } from "./usage/fixed";
import { countRunningTurns, HiveUpdate, takeRunEnv } from "./update";
import { LoadSampler } from "./load";

// `npm run hive`'s two variables, taken out before anything starts, so no session, setup or Try it app inherits them
// (docs/specs/2026-12-20-update-a-hive-from-settings.md). A new startedAt in /api/health says the hive is back.
const runEnv = takeRunEnv(process.env);
const startedAt = new Date().toISOString();

// A stray promise rejection costs one stderr line and the hive keeps running. A startup step awaited at the top
// level that fails still ends the process with code 1, since Node never sends that to the listener; synchronous
// exceptions keep Node's default (docs/specs/2026-12-15-a-turn-s-late-stop-crashes-the-hive.md).
catchStrayRejections(console.error);

const port = Number(process.env.HIVE_PORT ?? 4317);
const devPagePort = Number(process.env.HIVE_DEV_PAGE_PORT ?? 5173);
const dbPath = process.env.HIVE_DB ?? join(homedir(), ".claude-hive", "hive.db");
// Shortens how long a hands-off turn's background work may go with no news, only for checking it
// (docs/specs/2026-12-25-hands-off-turns-wait-for-their-backgroun.md, The cap).
const backgroundWaitMs = Number(process.env.HIVE_BACKGROUND_WAIT_MS);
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
const log = (message: string) => console.log(message);
// Other devices: Tailscale's addresses and name for this Mac, and the hive's own certificate for them
// (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md). The certificate is made for the set's names at
// startup, and again whenever the set gains a name; a test hive with its own database has its own root.
const certificates = new Certificates({ dir: join(dirname(dbPath), "tls"), log });
// The hive's name (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md): the hive's own sentences say it
// before the Tailscale label. Built once the database, hub and addresses exist; until then it reads as no name.
let backendName: BackendName | null = null;
const givenName = () => backendName?.get() ?? null;
// Tailscale's certificate for the Mac's Tailscale name, from Let's Encrypt through tailscaled, held in memory only
// (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md). Asked for at startup without waiting, since a
// first issue can take minutes; again whenever the set changes (its name, or CertDomains as HTTPS Certificates are
// turned on or off); and every 12 hours, which tailscaled answers from its own copy until 30 days are left.
const tailscaleCert = new TailscaleCert({ log, name: givenName });
// Every device listener picks by SNI: the Tailscale name gets Tailscale's certificate while one is held, and anything
// else the hive's own.
const deviceTls = new DeviceTls({ own: certificates, tailscale: tailscaleCert, log });
const addresses = new AddressSet({ log, name: givenName });
backendName = new BackendName({ db, hub, label: () => ownLabel(addresses.snapshot().tailscaleName) });
await addresses.start();
const tailscaleReady = tailscaleCert.ensure(addresses.snapshot());
await certificates.ensure(addresses.snapshot().names);
let listening: Listening | null = null;
addresses.subscribe((snapshot) => {
  void certificates.ensure(snapshot.names).then(() => listening?.reconcile()).then(() => hub.emit({ type: "devices.updated" }));
  void tailscaleCert.ensure(snapshot);
});
certificates.subscribe(() => hub.emit({ type: "devices.updated" }));
tailscaleCert.subscribe(() => hub.emit({ type: "devices.updated" }));
// Less than 30 days left also makes it again, so a hive that runs for months keeps a good certificate.
setInterval(() => void certificates.ensure(addresses.snapshot().names), 6 * 60 * 60_000).unref();
setInterval(() => void tailscaleCert.ensure(addresses.snapshot()), 12 * 60 * 60_000).unref();
const specFormatDir = process.env.HIVE_SPEC_FORMAT_DIR ?? join(homedir(), ".claude", "skills", "spec-format");
// A card's app in Try it, and for phones an HTTPS proxy at each process's port + 1000, on the same Tailscale addresses
// as the hive's own port (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Try it apps from a device).
const machineName = () => backendName!.get() ?? ownLabel(addresses.snapshot().tailscaleName);
const apps = withDeviceProxies(processApps(), {
  addresses, certificates: deviceTls, log,
  machine: () => machineWords(hostOs(), machineName()).the,
});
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
const usage = new UsageService({
  source: new SdkUsageSource(),
  hub,
  hold: limit,
  waitingCount: () => hiveRef?.limitWaiting() ?? 0,
  // Every subscription's last known usage (docs/specs/2026-12-06-last-known-usage-per-subscription.md).
  subscriptions: new SubscriptionStore(db),
  // A fixed-usage.json beside the database stands in for /usage, for checking (docs/specs/2026-12-06-usage-on-the-phone.md).
  fixedPath: join(dirname(dbPath), FIXED_USAGE_FILE),
  log: (message) => console.log(message),
});
// Pasted images, beside hive.db (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md): the runner reads them as it
// hands a message to Claude Code, and the hive and the chats claim, clone and delete them. Swept at startup and hourly.
const images = new ImageStore({ db, dir: join(dirname(dbPath), "images"), filesDir: join(dirname(dbPath), "files"), log });
images.start();
// Counted, so Update can say how many turns an exit would cut off.
const runner = countRunningTurns(refreshUsageAfterTurns(new SdkRunner({ image: images.read, file: images.readFile, imagePath: images.readPath }, log, backgroundWaitMs > 0 ? { backgroundWaitMs } : {}), usage));
const role = (name: string) => loadRole(name);
// Each project's rulebook, `docs/hive/rulebook.md` on its base, held in memory so turn starts read it at once
// (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md). The role order is Role prompts', read when a Save
// writes the file.
const rulebooks = new Rulebooks({
  db, hub, git, roleOrder: () => hiveRef?.roles().roles.map((r) => r.name) ?? [], log: (message) => console.log(message),
});
// Project chats run beside the hive, on the same database, event stream, session runner and limit hold: a chat turn that
// hits the limit sets it quietly and runs again once it lifts (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md).
// A chat turn's idea tools are the hive's, read lazily since the hive is made below
// (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md).
const chats = new ProjectChats({
  db, hub, runner, role, rulebook: (projectId) => rulebooks.get(projectId), limit, images,
  tools: (chatId) => hiveRef!.chatTools(chatId),
  // Each chat's scratch folder lives beside hive.db, as chats/<chatId>/ (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md).
  dataDir: dirname(dbPath),
});
const hive = new Hive({
  db, hub, git, runner, probe: new SdkTrustProbe(), summary: new SdkSpecSummary(), role,
  listRoles: () => listRoles(), specFormatDir,
  ports: lsofPorts,
  apps,
  chats,
  transcripts: new SdkTranscripts(),
  limit,
  rulebooks,
  // The tester's set-aside copies of a card's local data live beside hive.db, and its mockup links use the hive's own
  // address (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
  dataDir: dirname(dbPath),
  hiveUrl: `http://localhost:${port}`,
  images,
  commands: new SdkCommandLists(),
});
hiveRef = hive;
// Update from Settings: the checkout this backend runs from, and the exit Ctrl+C already takes, with code 75 for
// `npm run hive` to update and start it again (docs/specs/2026-12-20-update-a-hive-from-settings.md).
const update = new HiveUpdate({
  root: fileURLToPath(new URL("../../..", import.meta.url)),
  commit: APP_COMMIT,
  byScript: runEnv.byScript,
  last: runEnv.last,
  startedAt,
  running: () => runner.running(),
  landings: () => hive.landingCount(),
  hub,
  exit: (code) => process.exit(code),
});
// Built before either recovers after the restart: what was already waiting is seeded as seen, while a turn the
// restart cut off still notifies (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, The notifier).
// Stay quiet: each page says whether it's in front, and which device it is
// (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Stay quiet and presence).
const presence = new Presence();
// Web Push to every device that lists this backend, with the key pair every backend shares
// (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Sending).
const push = new PushDevices({ db, log });
const notifier = new Notifier({
  hive, db, hub, presence, push,
  // A device that opens the card gets `/on/<this machine>/…`, so a page at another machine's name opens it here.
  label: () => ownLabel(addresses.snapshot().tailscaleName),
  name: givenName,
  limit: { notice: () => hive.limitNotice() },
});
// Read before any work resumes, so a turn the restart cut off starts with its project's rules.
await rulebooks.refreshAll();
// The chats first: the hive's recovery ends with the limit hold's start, whose lift may retry a chat, which the chats'
// own sweep would then mark cut off. A chat's pending retry with no hold standing runs last
// (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, Restarts).
chats.recoverAfterRestart();
hive.recoverAfterRestart();
// After recovery has cleared cut-off turns, before any retry starts one: idle chats and those past 10 go.
chats.startCleanup();
chats.retryPendingIfNoHold();
usage.start();
rulebooks.start();

// One port, two protocols: plain HTTP for the Mac's page and HTTPS for devices, at loopback and at each Tailscale address
// in the set, listened on again as the set changes. An address that can't be listened on is logged and named in
// Settings; only a port taken on 127.0.0.1 since the probe above ends the process.
const app = createApp(hive, hub, {
  ports: [port, devPagePort], hivePort: port, pageDir, chats, usage, notifier, presence, rulebooks,
  addresses, certificates, tailscaleCert, backendName, listenProblems: () => listening?.problems() ?? [], images, update,
  load: new LoadSampler(),
});
listening = listenOn({ port, loopback: true, addresses, tls: deviceTls, handlers: { http: app, https: app }, log });
await listening.ready;
const loopbackProblem = listening.failed("127.0.0.1");
if (loopbackProblem) {
  console.error(`Claude Hive ${loopbackProblem.charAt(0).toLowerCase()}${loopbackProblem.slice(1)}`);
  process.exit(1);
}
hub.emit({ type: "devices.updated" });
console.log(`Claude Hive ${APP_VERSION} on http://127.0.0.1:${port} (data: ${dbPath})`);
// One line for each thing the backend needs and can't find, with how to install it; it starts all the same
// (docs/specs/2026-12-19-run-a-backend-on-linux.md, What the backend needs, at startup).
for (const need of missingNeeds({ os: hostOs(), specFormatDir })) console.log(needLine(need));
const snapshot = addresses.snapshot();
if (snapshot.names.length > 0) {
  const first = snapshot.tailscaleName ?? snapshot.addresses[0];
  // Which certificate the address has: Tailscale's for the name once its first run is in (waited for up to 10 s here;
  // a later one says so in its own log line), else the hive's own.
  const settled = await Promise.race([
    tailscaleReady.then(() => true, () => true),
    new Promise<boolean>((done) => setTimeout(() => done(false), 10_000).unref()),
  ]);
  const notes = snapshot.tailscaleName && tailscaleCert.name() === snapshot.tailscaleName
    ? [`Tailscale's certificate, valid until ${tailscaleCert.info()?.validUntil}`]
    : ["the hive's own certificate"];
  if (!settled && snapshot.tailscaleName) notes.push("Tailscale's is still being fetched");
  else if (snapshot.tailscaleName && tailscaleCert.problem()) notes.push(tailscaleCert.problem()!);
  if (certificates.problem()) notes.push(certificates.problem()!);
  console.log(`Other devices over Tailscale: https://${first?.includes(":") ? `[${first}]` : first}:${port} (${notes.join("; ")})`);
} else {
  console.log(`Tailscale isn't running, so the hive answers only ${machineWords(hostOs(), machineName()).this}.`);
}
