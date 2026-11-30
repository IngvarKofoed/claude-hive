// The mockup's data and controls. Nothing here is part of the app.
// Click the header's links, "Claude Hive", or "Open a bookmark" to move between the addresses.

const LANES = [
  ["ideas", "Ideas", "you", true],
  ["refine", "Refine", "you ⇄ product owner", true],
  ["mockup", "Mockup", "you ⇄ designer", true],
  ["spec", "Spec", "spec writer, then you", true],
  ["plan", "Plan", "planner", false],
  ["build", "Build", "developer", false],
  ["check", "Check", "reviewer, tester", false],
  ["tryit", "Try it", "you", true],
  ["ship", "Ship", "the hive", false],
  ["done", "Done", "", false],
];
const laneIndex = (lane) => LANES.findIndex((l) => l[0] === lane);
const laneName = (lane) => LANES[laneIndex(lane)][1];

const PROJECTS = [
  { id: "hive", name: "claude-hive", color: "blue", path: "~/work/claude-hive" },
  { id: "flux", name: "flux", color: "orange", path: "~/work/flux", asking: true },
  { id: "atlas", name: "atlas", color: "green", path: "~/work/atlas" },
  { id: "notes", name: "notes", color: "purple", path: "~/work/notes" },
];
const projectOf = (id) => PROJECTS.find((p) => p.id === id);

// What each waiting card's For you entry shows. Tags, texts, actions and links as the app's forYou.ts and
// laneActions.ts word them.
const KEEPER_QUESTION = {
  header: "Hidden columns",
  question: "The spec says the CSV export includes hidden columns; the build leaves them out. Which is right?",
  options: [
    ["Keep it as built", "Recommended. Hidden columns stay out, and the spec is changed to say so."],
    ["Change the code", "Export every column, hidden or not, as the spec says."],
  ],
};

// [id, project, title, lane, state, entry]. entry: { tag, text, actions: [[label, primary]], link, since, ... }
const CARDS = [
  ["c1", "hive", "For you page should be main page", "mockup", "needs-you", {
    tag: "Mockup · your turn", text: "Reply to the designer, or say Good.", since: 4,
    actions: [["Good · keep in docs/mockups", true], ["Good · don't keep", false]], link: "Open the chat",
  }],
  ["c2", "hive", "Search Done cards by commit", "spec", "needs-you", {
    tag: "Spec · sign off", text: "Reviewed. Sign off, or reply to the spec writer.", since: 62,
    actions: [["Review", false], ["Review & sign off", false], ["Sign off", true]], link: "Open the chat",
  }],
  ["c3", "hive", "Archive sessions at Done", "build", "working"],
  ["c4", "hive", "Rulebook suggestions from answers", "check", "working"],
  ["f1", "flux", "Offline print queue", "refine", "needs-you", {
    tag: "Refine · your turn", text: "Reply to the product owner, or say Good.", since: 185,
    actions: [["Good · on to Mockup", true], ["Good · skip to Spec", false]], link: "Open the chat",
  }],
  ["f2", "flux", "Label templates per printer", "plan", "working"],
  ["f3", "flux", "Adjustable printer font size", "tryit", "needs-you", {
    tag: "Try it", text: "Ready to test.", since: 25, app: "http://localhost:5213",
    actions: [["Accept", false]], link: "Open the card",
  }],
  ["f4", "flux", "Retry failed print jobs", "ship", "working", null, 2],
  ["a1", "atlas", "Dark mode for the reader", "refine", "working"],
  ["a2", "atlas", "Export the report as CSV", "check", "needs-you", {
    tag: "Check · question", since: 128, question: KEEPER_QUESTION, actions: [], link: "Open the card",
  }],
  ["n1", "notes", "Tag colors", "check", "working"],
].map(([id, project, title, lane, state, entry = null, queue = null]) => ({ id, project, title, lane, state, entry, queue }));

// Board only: ideas and landed cards, which For you's column never shows.
const BOARD_ONLY = [
  { id: "i1", project: "hive", title: "Cards that depend on each other", lane: "ideas" },
  { id: "i2", project: "atlas", title: "Audit log export", lane: "ideas" },
  { id: "d1", project: "hive", title: "Tokens page", lane: "done" },
  { id: "d2", project: "hive", title: "Sessions page", lane: "done" },
  { id: "d3", project: "notes", title: "Markdown tables", lane: "done" },
];

const WIDTHS = [
  ["yours", "Your window"],
  ["1440", "1440"],
  ["900", "900"],
];

const state = { version: "new", items: "some", width: "yours", theme: "light", path: "/", flash: false, said: "" };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const ago = (m) => (m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`);
const ordinal = (n) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

// With "Nothing waiting", every card is running on its own.
function cards() {
  return state.items === "none" ? CARDS.map((c) => ({ ...c, state: "working", entry: null })) : CARDS;
}
const waiting = () => (state.items === "some" ? cards().filter((c) => c.entry).sort((a, b) => b.entry.since - a.entry.since) : []);

// ---------- Routes ----------
// New: For you at /, the Board at /board, and an old /for-you link replaced by /.
// Today: the Board at /, For you at /for-you.
function route(path) {
  if (state.version === "new") {
    if (path === "/for-you") return { page: "for-you", replaceWith: "/" };
    if (path === "/board") return { page: "board" };
    return { page: "for-you" };
  }
  if (path === "/for-you") return { page: "for-you" };
  return { page: "board" };
}

function go(path, said = "") {
  const r = route(path);
  state.flash = Boolean(r.replaceWith);
  state.path = r.replaceWith ?? path;
  state.said = said;
  render();
}

// ---------- Header, as Header.tsx draws it ----------
function header(page) {
  const count = state.items === "some" ? waiting().length : 0;
  const forYouPath = state.version === "new" ? "/" : "/for-you";
  const boardPath = state.version === "new" ? "/board" : "/";
  const forYou = `<a href="#" class="nav-link" data-go="${forYouPath}"${page === "for-you" ? ' aria-current="page"' : ""}${
    count > 0 ? ` aria-label="For you, ${count} waiting"` : ""
  }>For you${count > 0 ? ` <span class="pill">${count}</span>` : ""}</a>`;
  const board = `<a href="#" class="nav-link" data-go="${boardPath}"${page === "board" ? ' aria-current="page"' : ""}>Board</a>`;
  const bar = (percent, severity) =>
    `<svg class="usage-bar" data-severity="${severity}" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><rect class="track" width="100" height="4" /><rect class="fill" width="${percent}" height="4" /></svg>`;
  $("header").innerHTML = `
    <a href="#" class="header-name" data-go="/">Claude Hive</a>
    <nav aria-label="Main" class="nav">${state.version === "new" ? forYou + board : board + forYou}</nav>
    <button type="button" class="button filter" data-inert>All projects
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg></button>
    <span class="header-version">v0.1.0-74-gb8b2ad1</span>
    <a href="#" class="meter" data-inert aria-label="Usage: session 34% used, week 61% used">
      <span class="meter-window" data-severity="normal"><span class="meter-label">Session</span>${bar(34, "normal")}<span class="meter-percent">34%</span><span class="meter-reset">· 2 h 10 min</span></span>
      <span class="meter-window" data-severity="normal"><span class="meter-label">Week</span>${bar(61, "normal")}<span class="meter-percent">61%</span><span class="meter-reset">· 3 d 4 h</span></span>
    </a>
    <button type="button" class="button" data-variant="primary" data-inert>New idea</button>
    <div class="menu-wrap"><button type="button" class="menu-button" aria-label="Menu" data-inert>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" /></svg>
    </button></div>`;
}

// ---------- For you ----------
function strip(lane) {
  const current = laneIndex(lane);
  return `<ol class="strip" aria-hidden="true">${LANES.map((_, i) => {
    const status = i < current ? "past" : i === current ? "current" : "future";
    return `<li class="segment" data-status="${status}"></li>`;
  }).join("")}</ol>`;
}

function miniTile(c) {
  const badge =
    c.state === "working"
      ? `<span class="badge" data-tone="working">▶ working</span>`
      : `<span class="badge" data-tone="needs-you">● needs you</span>`;
  return `<li><a href="#" class="mini" data-card="${c.id}" data-project-color="${projectOf(c.project).color}">
    <span class="mini-title" title="${esc(c.title)}">${esc(c.title)}</span>
    <span class="mini-meta"><span class="mini-lane">${laneName(c.lane)}</span>${strip(c.lane)}${badge}</span>
    ${c.queue ? `<span class="mini-queued">Queued · ${ordinal(c.queue)}</span>` : ""}
  </a></li>`;
}

function progressColumn() {
  const going = cards();
  const body =
    state.items === "error"
      ? `<p class="progress-empty">Couldn't load the cards in progress.</p>`
      : PROJECTS.map((p) => ({ p, list: going.filter((c) => c.project === p.id).sort((a, b) => laneIndex(a.lane) - laneIndex(b.lane)) }))
          .filter((g) => g.list.length > 0)
          .map(
            (g) => `<section class="progress-project" data-project-color="${g.p.color}" aria-label="${esc(g.p.name)}">
              <h3 class="progress-project-name"><span class="dot" aria-hidden="true"></span>${esc(g.p.name)}</h3>
              <ul class="progress-tiles">${g.list.map(miniTile).join("")}</ul>
            </section>`,
          )
          .join("");
  return `<aside class="progress" aria-labelledby="progress-title">
    <div class="progress-heading">
      <h2 class="progress-title" id="progress-title">In progress</h2>
      ${state.items === "error" ? "" : `<span class="progress-count">${going.length}</span>`}
    </div>
    ${body}
  </aside>`;
}

function questionCard(q) {
  return `<div class="question-card">
    <fieldset class="question">
      <legend class="question-legend"><span class="chip">${esc(q.header)}</span><span class="question-text">${esc(q.question)}</span></legend>
      <div class="question-options">${q.options
        .map(([label, d], i) => `<button type="button" class="button${i === 0 ? " recommended" : ""}" data-compact aria-pressed="false" title="${esc(d)}" data-inert>${esc(label)}</button>`)
        .join("")}</div>
      <ul class="question-descriptions">${q.options.map(([label, d]) => `<li><strong>${esc(label)}:</strong> ${esc(d)}</li>`).join("")}</ul>
      <input class="question-free" type="text" placeholder="Or answer in your own words" />
    </fieldset>
    <button type="button" class="button" data-variant="primary" disabled>Send</button>
  </div>`;
}

function entry(c) {
  const e = c.entry;
  const project = projectOf(c.project);
  const secondary = Boolean(e.question) || e.actions.length > 0;
  return `<article class="entry" data-project-color="${project.color}">
    <div class="entry-top">
      <span class="entry-tag">${esc(e.tag)}</span>
      <span class="entry-title">${esc(project.name)} · <a href="#" data-card="${c.id}">${esc(c.title)}</a></span>
      <span class="entry-ago">${ago(e.since)}</span>
    </div>
    ${e.question ? questionCard(e.question) : `<p class="entry-text">${esc(e.text)}</p>`}
    ${e.app ? `<p class="app-line"><a href="#" data-inert>${e.app}</a></p>` : ""}
    <div class="entry-actions">
      ${e.actions
        .map(([label, primary]) => `<button type="button" class="button" data-compact${primary ? ' data-variant="primary"' : ""} data-inert>${esc(label)}</button>`)
        .join("")}
      <a href="#" class="entry-link"${secondary ? " data-secondary" : ""} data-card="${c.id}">${esc(e.link)}</a>
    </div>
  </article>`;
}

function forYouPage() {
  const list = waiting();
  const count = list.length;
  // Today's heading and count line. New: gone, and the list starts with the first entry.
  const heading =
    state.version === "today"
      ? `<div><h1 class="title">For you</h1>${
          count > 0
            ? `<p class="subtitle">${count === 1 ? "1 thing is" : `${count} things are`} holding up a card, oldest first. Everything else is running on its own.</p>`
            : ""
        }</div>`
      : "";
  const error = state.items === "error" ? `<p class="error" role="alert">Could not load what is waiting for you.</p>` : "";
  const empty = state.items === "none" ? `<p class="empty">Nothing is waiting for you. Everything is running on its own.</p>` : "";
  return `<main class="for-you" data-version="${state.version}">
    ${progressColumn()}
    <div class="list">${heading}${error}${empty}${list.map(entry).join("")}</div>
  </main>`;
}

// ---------- Board, By lane, as Board.tsx draws it: unchanged by this card ----------
const BADGE = { "needs-you": "● needs you", working: "▶ working" };

function boardPage() {
  const all = [...cards(), ...BOARD_ONLY];
  const going = cards().length;
  const you = state.items === "some" ? waiting().length : 0;
  const summary = `${PROJECTS.length} projects · ${going} cards in progress · ${you === 0 ? "nothing waiting for you" : `${you} waiting for you`}`;
  const head =
    `<div class="head-cell">Projects</div>` +
    LANES.map(([, name, who, withYou]) => `<div class="head-cell"${withYou ? "" : " data-hands-off"}><span class="lane-name">${name}</span>${who ? `<span class="who">${who}</span>` : ""}</div>`).join("");
  const rows = PROJECTS.map((p) => {
    const cells = LANES.map(([lane, , , withYou]) => {
      const tiles = all
        .filter((c) => c.project === p.id && c.lane === lane)
        .map((c) => {
          let meta = "";
          if (lane === "ideas") meta = `<button type="button" class="button" data-variant="primary" data-compact data-inert>Start</button>`;
          else if (c.state) meta = `<span class="badge" data-tone="${c.state}">${BADGE[c.state]}</span>`;
          if (c.queue) meta += `<span class="queued">Queued · ${ordinal(c.queue)}</span>`;
          return `<article class="tile" data-project-color="${p.color}"><a class="tile-title" href="#" data-card="${c.id}">${esc(c.title)}</a>${
            meta ? `<div class="tile-meta">${meta}</div>` : ""
          }</article>`;
        })
        .join("");
      const add = lane === "ideas" ? `<input class="add-idea" placeholder="Add an idea" aria-label="Add an idea" />` : "";
      return `<div class="cell"${withYou ? "" : " data-hands-off"}>${tiles}${add}</div>`;
    }).join("");
    return `<div class="row">
      <div class="row-project"><div class="project-heading"><div class="project-top">
        <h2 class="project-name" data-project-color="${p.color}"><span class="dot"></span><span>${p.name}</span></h2>
        <button type="button" class="button" data-variant="ghost" data-compact data-inert>Chat${p.asking ? '<span class="asking"> ●</span>' : ""}</button>
      </div><p class="project-path">${p.path}</p></div></div>${cells}</div>`;
  }).join("");
  return `<main class="board-main">
    <div class="toolbar">
      <div class="heading">
        <div><h1 class="title">Board</h1><p class="summary">${summary}</p></div>
        <div class="switches">
          <div class="seg" role="group" aria-label="Board layout">
            <button type="button" class="button" aria-pressed="true" data-inert>By lane</button>
            <button type="button" class="button" aria-pressed="false" data-inert>By project</button>
          </div>
          <button type="button" class="button" aria-pressed="false" data-inert>Compact</button>
        </div>
      </div>
      <form class="add-project" onsubmit="return false">
        <label class="field-label" for="project-path">Project path</label>
        <input id="project-path" class="text-input" placeholder="~/path/to/a/repo or an empty folder" />
        <button type="submit" class="button" data-variant="primary" disabled>Add project</button>
      </form>
    </div>
    <div class="scroll"><div class="grid">
      <div class="band-row">
        <div></div>
        <div class="band-cell" data-span="1"><span class="band" data-tone="you-plain">you</span></div>
        <div class="band-cell" data-span="3"><span class="band" data-tone="you">with you</span></div>
        <div class="band-cell" data-span="3"><span class="band" data-tone="hands-off">hands off</span></div>
        <div class="band-cell" data-span="1"><span class="band" data-tone="you">you</span></div>
        <div class="band-cell" data-span="1"><span class="band" data-tone="hands-off">hands off</span></div>
        <div class="band-cell" data-span="1"></div>
      </div>
      <div class="head-row">${head}</div>
      ${rows}
    </div></div>
  </main>`;
}

// ---------- The mockup's controls ----------
function seg(id, options, current, onPick) {
  const el = $(id);
  el.innerHTML = options
    .map(([value, label]) => `<button type="button" data-value="${value}" aria-pressed="${value === current}">${label}</button>`)
    .join("");
  el.onclick = (event) => {
    const button = event.target.closest("button");
    if (button) onPick(button.dataset.value);
  };
}

function controls() {
  seg("mock-version", [["new", "New"], ["today", "Today"]], state.version, (v) => {
    state.version = v;
    go("/", v === "new" ? "" : "Today, for comparison: the Board opens at <code>/</code>, and For you is the second link.");
  });
  seg("mock-items", [["some", "5 waiting"], ["none", "Nothing waiting"], ["error", "Couldn't load"]], state.items, (v) => {
    state.items = v;
    render();
  });
  seg("mock-width", WIDTHS, state.width, (v) => {
    state.width = v;
    render();
  });
  seg("mock-theme", [["light", "Light"], ["dark", "Dark"]], state.theme, (v) => {
    state.theme = v;
    render();
  });
}

function frame() {
  const stage = $("mock-stage");
  const win = $("mock-window");
  if (state.width === "yours") {
    win.style.width = "";
    win.style.zoom = "";
  } else {
    const width = Number(state.width);
    win.style.width = `${width}px`;
    const room = stage.clientWidth - 64;
    win.style.zoom = width > room ? String(room / width) : "";
  }
  const shown = state.width === "yours" ? Math.round(win.getBoundingClientRect().width) : Number(state.width);
  $("mock-size").textContent = `${shown} px${shown < 960 ? " · In progress hidden" : ""}`;
}

function readout(page) {
  let where;
  if (state.version === "new") {
    where =
      page === "for-you"
        ? "<strong>For you at <code>/</code></strong>, where the hive opens. No heading or count line: the list starts with the first entry, and the header's For you link carries the count. <strong>Board</strong> is the second link."
        : "<strong>The Board at <code>/board</code></strong>, unchanged: its heading, layouts, Compact and summary stay. <strong>Claude Hive</strong> and <strong>For you</strong> take you back to <code>/</code>.";
  } else {
    where =
      page === "for-you"
        ? "Today: For you at <code>/for-you</code>, with its heading and count line."
        : "Today: the hive opens on the Board at <code>/</code>.";
  }
  $("mock-readout").innerHTML = state.said ? `${state.said}<br />${where}` : where;
}

function render() {
  document.documentElement.dataset.theme = state.theme;
  const { page } = route(state.path);
  header(page);
  $("page").innerHTML = page === "board" ? boardPage() : forYouPage();
  const address = $("mock-address");
  address.innerHTML = `localhost:5173<b>${state.path}</b>`;
  address.toggleAttribute("data-mock-flash", false);
  if (state.flash) {
    void address.offsetWidth;
    address.setAttribute("data-mock-flash", "");
  }
  controls();
  frame();
  readout(page);
}

// ---------- Clicks inside the page ----------
let toastTimer;
function toast(text) {
  const el = $("mock-toast");
  el.textContent = text;
  el.setAttribute("data-show", "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.removeAttribute("data-show"), 3200);
}

document.addEventListener("click", (event) => {
  const nav = event.target.closest("[data-go]");
  if (nav) {
    event.preventDefault();
    go(nav.dataset.go);
    return;
  }
  const card = event.target.closest("[data-card]");
  if (card) {
    event.preventDefault();
    const c = [...CARDS, ...BOARD_ONLY].find((x) => x.id === card.dataset.card);
    toast(`Opens “${c.title}”. Unchanged by this card: after a lane action, a card opened from For you goes back to For you, now at /.`);
    return;
  }
  if (event.target.closest("[data-inert]")) {
    event.preventDefault();
    toast("Works as it does today: this card doesn't change it.");
  }
});

$("mock-old-link").addEventListener("click", () => {
  if (state.version === "new") {
    go("/for-you", "You opened an old <code>localhost:5173/for-you</code> bookmark: For you opens, and the address bar is replaced by <code>/</code>.");
  } else {
    go("/for-you", "Today, the bookmark opens For you at <code>/for-you</code>.");
  }
});

window.addEventListener("resize", () => frame());
render();
