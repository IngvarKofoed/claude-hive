// The mockup's data and controls. Nothing here is part of the app.
// Every page reads its settings from the address (?state=…&theme=…&card=…), and every link between the
// pages carries them along, so a state you pick stays picked from page to page.

const PAGE = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const S = {
  state: params.get("state") || "session",
  theme: params.get("theme") || "light",
  card: params.get("card") || "check",
  mark: params.get("mark") !== "0",
  via: params.get("via") || "retry",
  retried: params.get("retried") === "1",
};

document.documentElement.dataset.theme = S.theme;
if (S.mark) document.body.dataset.markNew = "";

function href(page, changes = {}) {
  const next = { ...S, ...changes };
  const q = new URLSearchParams();
  q.set("state", next.state);
  q.set("theme", next.theme);
  q.set("card", next.card);
  if (!next.mark) q.set("mark", "0");
  if (next.state === "lifted") q.set("via", next.via);
  if (next.retried) q.set("retried", "1");
  return `${page}?${q.toString()}`;
}

function go(changes) {
  location.href = href(`${PAGE}.html`, { retried: false, ...changes });
}

// ---------------------------------------------------------------------------------------------------------------------
// The states

const STATES = [
  { id: "today", label: "Today" },
  { id: "session", label: "5-hour limit" },
  { id: "weekly", label: "Weekly limit" },
  { id: "lifted", label: "Carried on" },
  { id: "api-retry", label: "API: trying again" },
  { id: "api-gave-up", label: "API: gave up" },
];

const LIMIT = {
  session: {
    name: "5-hour limit",
    Name: "5-hour limit",
    resets: "15:50",
    resetsAt: "at 15:50",
    long: "today 15:50 · in 1h 12m",
    countdown: "1h 12m",
  },
  weekly: {
    name: "weekly limit",
    Name: "Weekly limit",
    resets: "Sat 6 Dec 03:00",
    resetsAt: "on Sat 6 Dec at 03:00",
    long: "Sat 6 Dec 03:00 · in 5d 12h",
    countdown: "5d 12h",
  },
};

const holding = S.state === "session" || S.state === "weekly";
const limit = LIMIT[S.state] || LIMIT.session;
const apiState = S.state === "api-retry" || S.state === "api-gave-up";
const CC_LIMIT = "You've hit your 5-hour limit · resets 3:50pm (Europe/Copenhagen)";

// ---------------------------------------------------------------------------------------------------------------------
// The data

const LANES = [
  ["ideas", "Ideas"],
  ["refine", "Refine"],
  ["mockup", "Mockup"],
  ["spec", "Spec"],
  ["plan", "Plan"],
  ["build", "Build"],
  ["check", "Check"],
  ["tryit", "Try it"],
  ["ship", "Ship"],
  ["done", "Done"],
];
const laneIndex = (id) => LANES.findIndex(([l]) => l === id);
const laneName = (id) => LANES[laneIndex(id)][1];

const PROJECTS = [
  { id: "hive", name: "claude-hive", color: "blue", path: "~/work/claude-hive" },
  { id: "flux", name: "flux", color: "orange", path: "~/work/flux" },
  { id: "atlas", name: "atlas", color: "green", path: "~/work/atlas" },
];
const project = (id) => PROJECTS.find((p) => p.id === id);

// hit: a running turn the limit stops. role: who was running. failActions: the error line's buttons today.
const CARDS = [
  { id: "c1", p: "hive", title: "Search Done cards by commit", lane: "check", hit: true, role: "reviewer", failActions: ["Retry", "Move on"], since: "4 min" },
  { id: "c2", p: "hive", title: "Archive sessions at Done", lane: "build", hit: true, role: "developer", failActions: ["Retry", "Back to Spec"], since: "4 min" },
  { id: "c3", p: "hive", title: "Lane history page", lane: "plan", hit: true, role: "planner", failActions: ["Retry", "Back to Spec"], since: "2 min" },
  {
    id: "c4", p: "hive", title: "Rulebook suggestions from answers", lane: "spec", state: "needs-you", since: "38 min",
    entry: { tag: "Spec · sign off", text: "Reviewed. Sign off, or reply to the spec writer.", actions: [["Review"], ["Review & sign off"], ["Sign off", true]], link: "Open the chat" },
  },
  { id: "f1", p: "flux", title: "Label templates per printer", lane: "build", hit: true, role: "developer", failActions: ["Retry", "Back to Spec"], since: "4 min" },
  { id: "f2", p: "flux", title: "Printer status in the sidebar", lane: "ship", hit: true, role: "committer", failActions: ["Retry", "Back to Try it"], since: "3 min" },
  {
    id: "f3", p: "flux", title: "Adjustable printer font size", lane: "tryit", state: "needs-you", since: "1 h",
    entry: { tag: "Try it", text: "Ready to test.", app: "http://localhost:5213", link: "Try it", primaryLink: true },
  },
  {
    id: "a1", p: "atlas", title: "Dark mode for the reader", lane: "refine", state: "needs-you", since: "12 min",
    entry: { tag: "Refine · your turn", text: "Reply to the product owner, or say Good.", actions: [["Good · on to Mockup", true], ["Good · skip to Spec"]], link: "Open the chat" },
  },
];

const ROLE = { reviewer: "reviewer", developer: "developer", planner: "planner", committer: "committer" };

// What each card looks like in the picked state.
function view(card) {
  if (!card.hit) return { state: card.state || "working" };
  if (S.state === "today") {
    // Today a committer's failure doesn't stop the card: Ship lands it with a fallback message.
    if (card.role === "committer") return { state: "working" };
    return { state: "needs-you", error: `The ${card.role} failed: Claude Code returned an error result: ${CC_LIMIT}` };
  }
  if (holding) return { state: "working", waiting: true };
  if (S.state === "api-gave-up" && card.id === "c1")
    return { state: "needs-you", error: "The reviewer failed 4 times in 8 min: Claude's API is overloaded." };
  return { state: "working" };
}

const waitingCards = () => CARDS.filter((c) => view(c).waiting);
const homeCards = () => CARDS.filter((c) => view(c).state === "needs-you");

// ---------------------------------------------------------------------------------------------------------------------
// Small pieces

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const HIVE_MARK = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true">
  <polygon class="accent" points="16.00,2.63 22.06,6.13 22.06,13.13 16.00,16.63 9.94,13.13 9.94,6.13" stroke-width="1.5" stroke-linejoin="round"/>
  <polygon class="cell" points="8.64,15.38 14.70,18.88 14.70,25.88 8.64,29.38 2.58,25.88 2.58,18.88" stroke-width="1.5" stroke-linejoin="round"/>
  <polygon class="cell" points="23.36,15.38 29.42,18.88 29.42,25.88 23.36,29.38 17.30,25.88 17.30,18.88" stroke-width="1.5" stroke-linejoin="round"/>
</svg>`;

const MENU_ICON = `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14"/></svg>`;

function badge(state) {
  return state === "working"
    ? `<span class="badge" data-tone="working">▶ working</span>`
    : `<span class="badge" data-tone="needs-you">● needs you</span>`;
}

const waitLine = () => `Waiting for the limit · <span class="nowrap">resets ${limit.resets}</span>`;

function strip(lane) {
  const i = laneIndex(lane);
  return `<ol class="strip" aria-hidden="true">${LANES.map(([, ], n) => `<li class="segment" data-status="${n < i ? "past" : n === i ? "current" : "future"}"></li>`).join("")}</ol>`;
}

function steps(lane) {
  const i = laneIndex(lane);
  return `<ol class="steps" aria-label="Lanes">${LANES.map(([, name], n) => {
    const status = n < i ? "past" : n === i ? "current" : "future";
    const mark = status === "past" ? "✓ " : status === "current" ? "● " : "";
    return `<li class="step" data-status="${status}">${mark}${name}</li>`;
  }).join("")}</ol>`;
}

const plural = (n, one, many) => (n === 1 ? one : many);

// ---------------------------------------------------------------------------------------------------------------------
// The header and its usage meter

function meterBars(session, week) {
  const w = (label, pct, sev, reset) =>
    `<span class="meter-window" data-severity="${sev}"><span class="meter-label">${label}</span><span class="meter-bar"><i style="width:${pct}%"></i></span><span class="meter-percent">${pct}%</span><span class="meter-reset">· ${reset}</span></span>`;
  return w("Session", ...session) + w("Week", ...week);
}

function meter() {
  const n = waitingCards().length;
  const usageHref = "#usage";
  if (holding) {
    const cards = `${n} ${plural(n, "card waits", "cards wait")}`;
    const title = [
      `${limit.Name} hit · resets ${limit.long}`,
      `${cards} for it. They carry on by themselves then, or as soon as a usage read shows the limit has lifted.`,
      "Usage is read every minute while cards wait. Updated 20 s ago.",
    ].join("\n");
    const retryTitle = "Start every waiting card's turn now, for example after you switch account. A card that hits the limit again waits again.";
    const retry = `<button type="button" class="button" data-compact id="retry-all" title="${esc(retryTitle)}">Retry all</button>`;
    return `<div class="limit" data-new>
      <a href="${usageHref}" class="limit-meter" data-inert title="${esc(title)}" aria-label="${esc(`${limit.Name} hit, ${cards}, resets ${limit.resets}`)}">
        <span class="limit-what">${limit.Name} hit</span><span class="limit-sep">·</span><span class="limit-count">${cards}</span><span class="limit-sep">·</span><span>resets ${limit.resets}</span>
      </a>${retry}</div>`;
  }
  if (S.state === "today") return `<a href="${usageHref}" class="meter" data-inert>${meterBars([100, "critical", "1h 12m"], [61, "normal", "3d 09h"])}</a>`;
  if (S.state === "lifted") return `<a href="${usageHref}" class="meter" data-inert>${meterBars([2, "normal", "4h 58m"], [61, "normal", "3d 09h"])}</a>`;
  return `<a href="${usageHref}" class="meter" data-inert>${meterBars([34, "normal", "2h 10m"], [61, "normal", "3d 09h"])}</a>`;
}

function header() {
  const waiting = homeCards().length;
  return `<header class="header">
    <a href="${href("index.html")}" class="header-name">${HIVE_MARK}<span>Claude Hive</span></a>
    <nav aria-label="Main" class="header-nav">
      <a href="${href("index.html")}" class="header-link" ${PAGE === "index" ? 'aria-current="page"' : ""}>Home ${waiting ? `<span class="header-pill">${waiting}</span>` : ""}</a>
      <a href="${href("board.html")}" class="header-link" ${PAGE === "board" ? 'aria-current="page"' : ""}>Board</a>
    </nav>
    <button type="button" class="button header-filter" data-inert><span>All projects</span><span aria-hidden="true">▾</span></button>
    <span class="header-version">v0.1.0-71-gf0a4e26</span>
    ${meter()}
    <button type="button" class="button" data-variant="primary" data-inert>New idea</button>
    <a href="${href("settings.html")}" class="header-menu" aria-label="Menu" title="☰ menu (opens Settings in this mockup)">${MENU_ICON}</a>
  </header>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Home

function miniTile(card) {
  const v = view(card);
  const p = project(card.p);
  return `<li><a class="mini" data-project-color="${p.color}" href="${href("card.html", { card: cardKey(card) })}">
    <span class="mini-title">${esc(card.title)}</span>
    <span class="mini-meta"><span class="mini-lane">${laneName(card.lane)}</span>${strip(card.lane)}<span class="badge" data-tone="${v.state === "working" ? "working" : "needs-you"}">${v.state === "working" ? "▶ working" : "● needs you"}</span></span>
    ${v.waiting ? `<span class="waiting" data-new>${waitLine()}</span>` : ""}
  </a></li>`;
}

function homePage() {
  const going = CARDS.slice().sort((a, b) => laneIndex(a.lane) - laneIndex(b.lane));
  const column = PROJECTS.map((p) => {
    const cards = going.filter((c) => c.p === p.id);
    return `<section class="progress-project" aria-label="${p.name}">
      <h3 class="progress-project-name" data-project-color="${p.color}"><span class="dot"></span>${p.name}</h3>
      <ul class="progress-tiles">${cards.map(miniTile).join("")}</ul></section>`;
  }).join("");

  const entries = homeCards().map((card) => {
    const v = view(card);
    const p = project(card.p);
    const title = `<a class="entry-title" href="${href("card.html", { card: cardKey(card) })}">${esc(card.title)}</a>`;
    if (v.error) {
      return `<article class="entry" data-project-color="${p.color}">
        <div class="entry-top"><span class="entry-tag">${laneName(card.lane)} · stuck</span>${title}<span class="entry-ago">${S.state === "today" ? card.since : "1 min"}</span></div>
        <p class="entry-error">${esc(v.error)}</p>
        <div class="entry-actions">${card.failActions.map((a, i) => `<button type="button" class="button" ${i === 0 ? 'data-variant="primary"' : ""} data-inert>${a}</button>`).join("")}
        <a class="entry-link" href="${href("card.html", { card: cardKey(card) })}">Open the card</a></div>
      </article>`;
    }
    const e = card.entry;
    return `<article class="entry" data-project-color="${p.color}">
      <div class="entry-top"><span class="entry-tag">${e.tag}</span>${title}<span class="entry-ago">${card.since}</span></div>
      <p class="entry-text">${e.text}</p>
      ${e.app ? `<p class="entry-text"><a href="#" data-inert>${e.app}</a></p>` : ""}
      <div class="entry-actions">${(e.actions || []).map(([a, primary]) => `<button type="button" class="button" ${primary ? 'data-variant="primary"' : ""} data-inert>${a}</button>`).join("")}
      <a class="entry-link" ${e.primaryLink ? "data-primary" : ""} href="#" data-inert>${e.link}</a></div>
    </article>`;
  }).join("");

  return `${header()}
  <main class="home">
    <aside class="progress" aria-labelledby="progress-title">
      <div class="progress-heading"><h2 class="progress-title" id="progress-title">In progress</h2><span class="progress-count">${CARDS.length}</span></div>
      ${column}
    </aside>
    <div class="home-list">${entries}</div>
  </main>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Board, By project

function tile(card) {
  const v = view(card);
  const p = project(card.p);
  return `<article class="tile" data-project-color="${p.color}" data-href="${href("card.html", { card: cardKey(card) })}">
    <button type="button" class="tile-title">${esc(card.title)}</button>
    <div class="tile-lane"><span class="tile-lane-name">${laneName(card.lane)}</span>${strip(card.lane)}</div>
    <div class="tile-meta">${badge(v.state)}</div>
    ${v.waiting ? `<p class="waiting" data-new>${waitLine()}</p>` : ""}
  </article>`;
}

function boardPage() {
  const waiting = homeCards().length;
  const panels = PROJECTS.map((p) => {
    const cards = CARDS.filter((c) => c.p === p.id).sort((a, b) => laneIndex(a.lane) - laneIndex(b.lane));
    return `<section class="panel project-panel">
      <div class="project-heading">
        <div class="project-heading-top"><h2 class="project-name"><span class="dot" data-project-color="${p.color}"></span>${p.name}</h2>
        <button type="button" class="button" data-compact data-inert>Chat</button></div>
        <span class="project-path">${p.path}</span>
      </div>
      <div class="cards">${cards.map(tile).join("")}</div>
    </section>`;
  }).join("");
  return `${header()}
  <main class="board">
    <div class="board-toolbar">
      <div><h1 class="board-title">Board</h1>
      <p class="board-summary">3 projects · ${CARDS.length} cards in progress · ${waiting} waiting for you</p></div>
      <div class="board-switches"><div class="board-switch">
        <button type="button" class="button" data-compact data-inert>By lane</button>
        <button type="button" class="button" data-compact aria-pressed="true" data-inert>By project</button>
      </div></div>
    </div>
    <div class="panels">${panels}</div>
  </main>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The card page

const CARD_PICK = { check: "c1", plan: "c3", ship: "f2", build: "c2" };
const cardKey = (card) => Object.keys(CARD_PICK).find((k) => CARD_PICK[k] === card.id) || "check";

const hive = (text, isNew = false) => ({ kind: "hive", text, isNew });
const said = (who, text) => ({ kind: "bubble", who, text });
const failed = (text, actions) => ({ kind: "error", text, actions });

function chatFor(card) {
  const role = card.role;
  const Role = role[0].toUpperCase() + role.slice(1);
  const who = { reviewer: "Reviewer", developer: "Developer", planner: "Planner", committer: null }[role];

  // What came before the limit, per lane.
  const before = {
    check: [hive("Round 1: the reviewer is reading the branch."), said(who, "Reading the branch against main first, then the spec's How-to-verify bullets.")],
    plan: [hive("Signed off. The planner writes the build plan.")],
    ship: [hive("You pressed Land on main. The committer is writing the commit message.")],
    build: [hive("Merged origin/main into hive/archive-sessions. The developer builds to the plan."), said(who, "Starting with chunk 1: the archive writer in history/archive.ts.")],
  }[card.lane];

  // A planner after sign-off never started: the limit already held.
  const neverStarted = card.lane === "plan";
  const lead = neverStarted ? [before[0]] : before;
  const limitLine = neverStarted
    ? `The ${limit.name} holds, so the planner doesn't start yet. It starts by itself ${limit.resetsAt}, or as soon as the limit lifts.`
    : card.lane === "ship"
      ? `The committer hit the ${limit.name}, so nothing has reached main. Landing carries on by itself ${limit.resetsAt}, or as soon as the limit lifts.`
      : `The ${role} hit the ${limit.name}. The card waits, and the ${role} carries on by itself ${limit.resetsAt}, or as soon as the limit lifts.`;

  switch (S.state) {
    case "today": {
      if (card.lane === "ship") {
        return {
          items: [
            ...before,
            hive(`The commit message was written from the card: Claude Code returned an error result: ${CC_LIMIT}.`),
            hive("Squashed onto origin/main as 3f9c2ab."),
            hive("Running the tests on it: npm test"),
            hive("The tests passed."),
            hive("Pushed to origin/main as 3f9c2ab."),
          ],
          activity: null,
        };
      }
      const items = [...before, said(who, CC_LIMIT), failed(`The ${role} failed: Claude Code returned an error result: ${CC_LIMIT}`, card.failActions)];
      if (S.retried) return { items: [...items, before[0]], activity: "thinking…", barError: "A turn is already running." };
      return { items, activity: null };
    }
    case "session":
    case "weekly":
      return { items: [...lead, hive(limitLine, true)], activity: waitLine(), waiting: true };
    case "lifted": {
      const why = S.via === "retry" ? "You pressed Retry all." : `Usage shows the 5-hour limit has lifted.`;
      const goOn = neverStarted ? `${why} The planner starts.` : card.lane === "ship" ? `${why} Landing carries on.` : `${why} The ${role} carries on.`;
      const after = card.lane === "check" ? [said(who, "Picking up where I stopped: the diff touches 6 files. Checking the How-to-verify bullets next.")] : [];
      return { items: [...lead, hive(limitLine, true), hive(goOn, true), ...after], activity: "thinking…" };
    }
    case "api-retry":
      return {
        items: [...before, hive(`Claude's API is overloaded. Trying the ${role} again in 30 s, retry 1 of 3.`, true)],
        activity: "Trying again in 24 s",
        retrying: true,
      };
    case "api-gave-up":
      return {
        items: [
          ...before,
          hive(`Claude's API is overloaded. Trying the ${role} again in 30 s, retry 1 of 3.`, true),
          hive("Still overloaded. Trying again in 2 min, retry 2 of 3.", true),
          hive("Still overloaded. Trying again in 5 min, retry 3 of 3.", true),
          failed(
            card.lane === "ship"
              ? "Landing didn't finish: the committer failed 4 times in 8 min, Claude's API is overloaded. Nothing reached main."
              : `The ${role} failed 4 times in 8 min: Claude's API is overloaded.`,
            card.failActions,
          ),
        ],
        activity: null,
      };
  }
  return { items: before, activity: "thinking…" };
}

function cardView(card) {
  // On the card page, the API states apply to the card shown.
  const base = view(card);
  if (apiState && card.hit) return S.state === "api-gave-up" ? { state: "needs-you" } : { state: "working" };
  return base;
}

function chatHtml(chat, stop) {
  const items = chat.items.map((item, i) => {
    if (item.kind === "hive")
      return `<p class="note" ${item.isNew ? "data-new" : ""}><span class="note-label">Hive:</span> ${esc(item.text)}</p>`;
    if (item.kind === "bubble")
      return `<div class="row"><span class="bubble-label">${item.who}</span><div class="bubble">${esc(item.text)}</div></div>`;
    const last = i === chat.items.length - 1;
    return `<div class="row"><div class="bubble" data-from="error"><p>${esc(item.text)}</p>
      ${last ? `<div class="chat-actions">${item.actions.map((a) => `<button type="button" class="button" data-compact data-action="${a}">${a}</button>`).join("")}</div>` : ""}</div></div>`;
  }).join("");
  // Under a chat with no reply box, Stop sits beside the turn it stops (DESIGN-PRINCIPLES, Card page).
  const activity = chat.activity
    ? `<div class="chat-actions"><p class="activity" ${chat.waiting || chat.retrying ? "data-new" : ""}>${chat.activity}</p>${stop ? `<button type="button" class="button" data-compact ${chat.waiting ? "data-new" : ""}>Stop</button>` : ""}</div>`
    : "";
  return `<div class="log" role="log">${items}${activity}</div>`;
}

function rightPanel(card) {
  if (card.lane === "check")
    return `<section class="panel"><h2 class="panel-title">Check</h2><p class="muted">Round 1 is under way. Its findings show here when the reviewer reports.</p></section>
      <section class="panel"><h2 class="panel-title">Build</h2><div class="facts"><p>Built to the plan in 2 chunks. 6 files changed against main.</p><p class="muted">No departures from the plan.</p></div></section>`;
  if (card.lane === "plan")
    return `<section class="panel"><h2 class="panel-title">Plan</h2><p class="muted">The planner writes the plan here once it starts.</p></section>`;
  if (card.lane === "ship") {
    const landed = S.state === "today";
    return `<section class="panel"><h2 class="panel-title">Ship</h2><div class="facts">
      ${landed
        ? `<p>Landed on main as <code>3f9c2ab</code>, with the commit message written from the card.</p>`
        : `<p>Land on main squashes 9 commits onto <code>origin/main</code> as one, runs <code>npm test</code> on it, and pushes it.</p>`}
      <p class="muted">Your checkout's main follows: it's clean.</p></div></section>`;
  }
  return `<section class="panel"><h2 class="panel-title">Checklist</h2><p class="muted">The developer's checklist shows here.</p></section>`;
}

const CHAT_TITLE = { check: "Reviewer", plan: "Planner", ship: "Landing", build: "Developer" };

function cardPage() {
  const card = CARDS.find((c) => c.id === CARD_PICK[S.card]);
  const p = project(card.p);
  const v = cardView(card);
  const chat = chatFor(card);
  const working = v.state === "working";
  const barButtons = working
    ? `<button type="button" class="button" data-compact ${chat.waiting ? "data-new" : ""} title="${chat.waiting ? "Stop waiting: the card stops, with Retry." : "Stop the running turn"}">Stop</button>`
    : (chat.items.at(-1)?.actions || card.failActions).map((a, i) => `<button type="button" class="button" data-compact ${i === 0 ? 'data-variant="primary"' : ""} data-action="${a}">${a}</button>`).join("");
  return `${header()}
  <main class="card-main">
    <div class="card-top">
      <div class="card-title-group">
        <span class="card-project" data-project-color="${p.color}"><span class="dot"></span>${p.name}</span>
        <h1 class="card-title">${esc(card.title)}</h1>
        ${badge(v.state)}
      </div>
      <div class="card-end">${steps(card.lane)}<button type="button" class="header-menu" aria-label="Card menu" data-inert>${MENU_ICON}</button></div>
    </div>
    <div class="columns">
      <section class="panel chat-panel"><h2 class="panel-title">${CHAT_TITLE[card.lane]}</h2>
        <div class="chat">${chatHtml(chat, working)}</div>
      </section>
      <div class="right-stack">
        <div class="lane-bar"><div class="lane-bar-row">${barButtons}</div>
          ${chat.barError ? `<p class="lane-bar-error">${chat.barError}</p>` : ""}</div>
        ${rightPanel(card)}
      </div>
    </div>
  </main>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Settings

const KINDS = [
  ["Questions", "A session asks you something, or asks to do something"],
  ["Stuck", "A turn failed or stopped, or nothing runs and the card needs you to carry on"],
  ["Usage limit", "The plan's usage limit stops your cards: once each time it's hit, with when it resets", true],
  ["Your turn in a chat", "Refine, Mockup or Spec waits for your reply"],
  ["Ready for you", "A spec to sign off or review again, an app to try, a card to land"],
  ["Project chat questions", "A project chat asks you something"],
];

function switchRow(label, description, isNew) {
  return `<label class="switch-row" ${isNew ? "data-new" : ""}>
    <input type="checkbox" role="switch" class="switch-input" checked />
    <span class="switch-track" aria-hidden="true"></span>
    <span class="switch-text"><span class="switch-label">${label}</span>${description ? `<span class="switch-description">${description}</span>` : ""}</span>
  </label>`;
}

function bannerHtml(title, subtitle, message, caption, isNew) {
  return `<figure class="example" ${isNew ? "data-new" : ""}><div class="banner">
    <div class="banner-title"><span>${esc(title)}</span><span class="banner-time">now</span></div>
    <div class="banner-subtitle">${esc(subtitle)}</div><div class="banner-message">${esc(message)}</div>
  </div><figcaption class="caption">${caption}</figcaption></figure>`;
}

function settingsPage() {
  const l = S.state === "weekly" ? LIMIT.weekly : LIMIT.session;
  return `${header()}
  <main class="settings">
    <div><h1 class="settings-title">Settings</h1><p class="settings-subtitle">How the hive looks, and which macOS notifications it sends.</p></div>
    <section class="panel settings-panel"><h2 class="panel-title">Notifications</h2>${switchRow("Send notifications")}</section>
    <section class="panel settings-panel"><h2 class="panel-title">What to notify about</h2>
      ${KINDS.map(([label, d, isNew]) => switchRow(label, d, isNew)).join("")}
    </section>
    <section class="panel settings-panel"><h2 class="panel-title">What a notification says</h2>
      <p class="settings-note">Title <code class="mono">{project}</code>, subtitle <code class="mono">{card}</code>, message <code class="mono">{what}</code>, as you set them. The fields are left out of this mockup: they don't change.</p>
      <div class="examples">
        ${bannerHtml("flux", "Adjustable printer font size", "Round the font size up or down?", "A card's question in Build")}
        ${bannerHtml("flux", "Chat: Printer settings cleanup", "Should the old print dialog stay for now?", "A project chat's question")}
        ${bannerHtml("claude-hive", "Search Done cards by commit", `${l.Name} hit · resets ${l.resets}`, "The usage limit stops a card. The first card it stops names the notification; nothing more while the limit holds.", true)}
      </div>
    </section>
  </main>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The mockup's own controls

function seg(items, current, key) {
  return `<div class="mock-seg">${items.map(([id, label]) => `<button type="button" data-set="${key}" data-value="${id}" aria-pressed="${id === current}">${label}</button>`).join("")}</div>`;
}

function mockBar() {
  const pages = [["index", "Home"], ["board", "Board"], ["card", "Card"], ["settings", "Settings"]];
  const pageLinks = `<div class="mock-seg">${pages.map(([id, label]) => `<a href="${href(`${id}.html`, { retried: false })}" ${id === PAGE ? 'aria-current="page"' : ""}>${label}</a>`).join("")}</div>`;
  const cardPick = PAGE === "card"
    ? `<div class="mock-group"><span class="mock-label">Card in</span>${seg([["check", "Check"], ["build", "Build"], ["plan", "Plan"], ["ship", "Ship"]], S.card, "card")}</div>`
    : "";
  const live = holding
    ? `<div class="mock-group"><span class="mock-label">Live</span><div class="mock-seg"><button type="button" id="mock-lift">A usage read finds the limit lifted ▸</button></div></div>`
    : "";
  return `<div class="mock-bar" role="group" aria-label="Mockup controls">
    <span class="mock-tag">Mockup controls</span>
    <div class="mock-group"><span class="mock-label">Page</span>${pageLinks}</div>
    <div class="mock-group"><span class="mock-label">State</span>${seg(STATES.map((s) => [s.id, s.label]), S.state, "state")}</div>
    ${cardPick}
    <div class="mock-group"><span class="mock-label">Theme</span>${seg([["light", "Light"], ["dark", "Dark"]], S.theme, "theme")}</div>
    <div class="mock-group"><span class="mock-label">Mark what's new</span>${seg([["1", "On"], ["0", "Off"]], S.mark ? "1" : "0", "mark")}</div>
    ${live}
  </div>`;
}

const READOUT = {
  today: "<strong>Today:</strong> every running turn fails as an ordinary error, and each card waits on Home with its own Retry. The committer's failure lands the Ship card with a fallback message. On the card page, Retry shows “A turn is already running.”",
  session: "<strong>5-hour limit hit at 14:38.</strong> Five running turns stopped. The cards stay ▶ working, off Home, each with its wait line, and carry on by themselves at 15:50 or when a usage read (every minute now) shows the limit lifted. One notification went out.",
  weekly: "<strong>Weekly limit hit.</strong> The same as the 5-hour limit, with the week's reset.",
  lifted: "<strong>Carried on:</strong> after Retry all, or a usage read that found the limit lifted (after you switched account, say). Usage is read every 5 minutes again.",
  "api-retry": "<strong>A passing API failure:</strong> the reviewer's turn got “overloaded”. The hive tries the turn again by itself, with a wait in between. The card stays ▶ working and off Home.",
  "api-gave-up": "<strong>Still failing after 3 retries:</strong> the card stops with Retry, as today, and shows on Home.",
};

function render() {
  const pages = { index: homePage, board: boardPage, card: cardPage, settings: settingsPage };
  document.body.innerHTML = `${mockBar()}<p class="mock-readout">${READOUT[S.state]}</p><div id="app">${pages[PAGE]()}</div><div class="mock-toast" id="mock-toast" role="status"></div>`;
}

function toast(text) {
  const t = document.getElementById("mock-toast");
  t.textContent = text;
  t.dataset.show = "";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => delete t.dataset.show, 3200);
}

render();

document.addEventListener("click", (event) => {
  const set = event.target.closest("[data-set]");
  if (set) {
    const key = set.dataset.set;
    const value = set.dataset.value;
    go({ [key]: key === "mark" ? value === "1" : value });
    return;
  }
  if (event.target.closest("#retry-all")) {
    go({ state: "lifted", via: "retry" });
    return;
  }
  if (event.target.closest("#mock-lift")) {
    go({ state: "lifted", via: "read" });
    return;
  }
  const tileEl = event.target.closest(".tile[data-href]");
  if (tileEl) {
    location.href = tileEl.dataset.href;
    return;
  }
  const action = event.target.closest("[data-action]");
  if (action) {
    if (S.state === "today" && action.dataset.action === "Retry" && PAGE === "card") {
      location.href = href("card.html", { retried: true });
      return;
    }
    toast(`${action.dataset.action}: not part of this mockup.`);
    return;
  }
  if (event.target.closest("[data-inert]")) {
    event.preventDefault();
    toast("Not part of this mockup.");
  }
});
