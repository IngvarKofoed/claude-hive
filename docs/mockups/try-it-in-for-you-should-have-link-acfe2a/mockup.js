// The mockup's data and controls. Nothing here is part of the app.

const LANES = ["ideas", "refine", "mockup", "spec", "plan", "build", "check", "tryit", "ship", "done"];
const LANE_NAME = {
  ideas: "Ideas", refine: "Refine", mockup: "Mockup", spec: "Spec", plan: "Plan", build: "Build", check: "Check",
  tryit: "Try it", ship: "Ship", done: "Done",
};

const PROJECTS = {
  hive: { name: "claude-hive", color: "blue" },
  flux: { name: "flux", color: "orange" },
  atlas: { name: "atlas", color: "green" },
};

// The In progress column: unchanged by this card, here so the page looks like the real one.
const TILES = [
  ["hive", "Dark theme chosen in Settings", "tryit", "needs-you"],
  ["hive", "Archive sessions at Done", "build", "working"],
  ["flux", "Adjustable printer font size", "mockup", "needs-you"],
  ["flux", "Label templates per printer", "plan", "working"],
  ["atlas", "Export the report as CSV", "spec", "needs-you"],
];

const CARD_ID = "adjustable-printer-font-size-3f9c2a";
const DESIGN_URL = "https://claude.ai/design/p/3f9c2a7e-printer-font-size";

// What the designer last named with set_mockup, as the live step calls it, one after another.
const CALLS = [
  { kind: "pages", page: "index.html" },
  { kind: "pages", page: "print-dialog.html" },
  { kind: "link", url: DESIGN_URL },
];

const QUESTION = {
  header: "Where",
  question: "Should the font size sit in each printer's settings, or in the print dialog?",
  options: [
    ["In the printer's settings", "Recommended. Set once per printer, as the brief says."],
    ["In the print dialog", "Picked again on every print."],
  ],
};

const STATES = [
  ["pages", "Pages"],
  ["link", "Claude Design link"],
  ["none", "No mockup yet"],
  ["asks", "The designer asks"],
];

const state = { current: CALLS[0], asks: false, theme: "light", flash: false };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);

function picked() {
  if (state.asks) return "asks";
  if (!state.current) return "none";
  return state.current.kind === "link" ? "link" : "pages";
}

/** Where the link goes in the app, and where it goes here (a stand-in page, so the mockup's link really opens). */
function target(current) {
  if (current.kind === "link") return { app: current.url, here: `stand-in.html?link=${encodeURIComponent(current.url)}` };
  const app = `/api/cards/${CARD_ID}/mockup/${current.page}`;
  return { app, here: `stand-in.html?page=${encodeURIComponent(current.page)}&route=${encodeURIComponent(app)}` };
}

function strip(lane) {
  const current = LANES.indexOf(lane);
  return `<ol class="strip" aria-hidden="true">${LANES.map((_, i) => {
    const status = i < current ? "past" : i === current ? "current" : "future";
    return `<li class="segment" data-status="${status}"></li>`;
  }).join("")}</ol>`;
}

function renderProgress() {
  const groups = Object.keys(PROJECTS)
    .map((id) => {
      const tiles = TILES.filter((t) => t[0] === id);
      const project = PROJECTS[id];
      return `<section class="progress-project" data-project-color="${project.color}">
        <h3 class="progress-project-name"><span class="dot"></span>${esc(project.name)}</h3>
        <ul class="progress-tiles">${tiles
          .map(([, title, lane, s]) => {
            const badge = s === "working"
              ? `<span class="badge" data-tone="working">▶ working</span>`
              : `<span class="badge" data-tone="needs-you">● needs you</span>`;
            return `<li><a href="#" class="mini" data-project-color="${project.color}" data-inert>
              <span class="mini-title">${esc(title)}</span>
              <span class="mini-meta"><span class="mini-lane">${LANE_NAME[lane]}</span>${strip(lane)}${badge}</span>
            </a></li>`;
          })
          .join("")}</ul>
      </section>`;
    })
    .join("");
  $("progress").innerHTML = `<div class="progress-heading"><h2 class="progress-title" id="progress-title">In progress</h2><span class="progress-count">${TILES.length}</span></div>${groups}`;
}

function questionCard(q) {
  return `<div class="question-card">
    <fieldset class="question">
      <legend class="question-legend"><span class="chip">${esc(q.header)}</span><span class="question-text">${esc(q.question)}</span></legend>
      <div class="question-options">${q.options
        .map(([label, description]) => `<button type="button" class="button" data-compact aria-pressed="false" title="${esc(description)}" data-pick>${esc(label)}</button>`)
        .join("")}</div>
      <ul class="question-descriptions">${q.options.map(([label, description]) => `<li><strong>${esc(label)}:</strong> ${esc(description)}</li>`).join("")}</ul>
      <input class="question-free" type="text" placeholder="Or answer in your own words" />
    </fieldset>
    <button type="button" class="button" data-variant="primary" disabled>Send</button>
  </div>`;
}

function button(label, { primary = false, enabled = true, reason = null } = {}) {
  return `<button type="button" class="button" data-compact${primary ? ' data-variant="primary"' : ""}${enabled ? "" : " disabled"}${reason ? ` title="${esc(reason)}"` : ""} data-action="${esc(label)}">${esc(label)}</button>`;
}

function entryShell({ project, tag, title, ago, body, actions, link, reasons = [] }) {
  const p = PROJECTS[project];
  return `<article class="entry" data-project-color="${p.color}">
    <div class="entry-top">
      <span class="entry-tag">${esc(tag)}</span>
      <span class="entry-title">${esc(p.name)} · <a href="#" data-inert>${esc(title)}</a></span>
      <span class="entry-ago">${ago}</span>
    </div>
    ${body}
    <div class="entry-actions">${actions.join("")}<a href="#" class="entry-link"${actions.length || link.secondary ? " data-secondary" : ""} data-inert>${link.label}</a></div>
    ${reasons.map((r) => `<p class="entry-reason">${esc(r)}</p>`).join("")}
  </article>`;
}

// New: the Mockup entry's line, where a Try it entry has its app's link.
function mockupLine() {
  const flash = state.flash ? " data-mock-flash" : "";
  if (!state.current) return `<p class="entry-mockup-line"${flash}>No mockup yet</p>`;
  const t = target(state.current);
  return `<p class="entry-mockup"${flash}><a href="${esc(t.here)}" target="_blank" rel="noopener" title="${esc(t.app)}">Open the mockup ↗</a></p>`;
}

function mockupEntry() {
  if (state.asks) {
    return entryShell({
      project: "flux", tag: "Mockup · question", title: "Adjustable printer font size", ago: "1 h ago",
      body: questionCard(QUESTION) + mockupLine(),
      actions: [],
      link: { label: "Open the card", secondary: true },
    });
  }
  const canKeep = !!state.current;
  const reason = "Keep needs a mockup: the designer hasn't named one yet.";
  return entryShell({
    project: "flux", tag: "Mockup · your turn", title: "Adjustable printer font size", ago: "1 h ago",
    body: `<p class="entry-text">Reply to the designer, or say Good.</p>${mockupLine()}`,
    actions: [
      button("Good · keep in docs/mockups", { primary: true, enabled: canKeep, reason: canKeep ? null : reason }),
      button("Good · don't keep"),
    ],
    link: { label: "Open the chat" },
    reasons: canKeep ? [] : [`Good · keep in docs/mockups: ${reason}`],
  });
}

// Unchanged: a Try it entry and its app link, for comparison, and a Spec entry.
function tryItEntry() {
  return entryShell({
    project: "hive", tag: "Try it", title: "Dark theme chosen in Settings", ago: "41 min ago",
    body: `<p class="entry-text">Ready to test.</p><p class="entry-app"><a href="#" data-inert>http://localhost:5213/</a></p>`,
    actions: [button("Accept")],
    link: { label: "Open the card" },
  });
}

function specEntry() {
  return entryShell({
    project: "atlas", tag: "Spec · sign off", title: "Export the report as CSV", ago: "12 min ago",
    body: `<p class="entry-text">Reviewed. Sign off, or reply to the spec writer.</p>`,
    actions: [button("Review"), button("Review & sign off"), button("Sign off", { primary: true })],
    link: { label: "Open the chat" },
  });
}

function seg(id, options, current, onPick) {
  $(id).innerHTML = options
    .map(([value, label]) => `<button type="button" aria-pressed="${value === current}" data-value="${value}">${esc(label)}</button>`)
    .join("");
  $(id).onclick = (event) => {
    const b = event.target.closest("button");
    if (b) onPick(b.dataset.value);
  };
}

function readout() {
  let where;
  if (!state.current) {
    where = "Before the designer names a mockup with set_mockup, the entry says <strong>No mockup yet</strong>, muted, where the link goes, like Try it's “App starting…”.";
  } else if (state.current.kind === "link") {
    where = `<strong>Open the mockup ↗</strong> opens the Claude Design link as it is, in a new tab: <strong>${esc(state.current.url)}</strong>. Here it opens a stand-in page.`;
  } else {
    where = `<strong>Open the mockup ↗</strong> opens <strong>${esc(state.current.page)}</strong> in a new tab, through the hive's sandboxed mockup route: <strong>${esc(target(state.current).app)}</strong>. Here it opens a stand-in page.`;
  }
  const extra = state.asks ? " A question entry keeps the link, below the question, as a Try it question keeps its app's link." : "";
  $("mock-readout").innerHTML = where + extra;
}

function render() {
  document.documentElement.dataset.theme = state.theme;
  $("entries").innerHTML = mockupEntry() + tryItEntry() + specEntry();
  seg("mock-state", STATES, picked(), (value) => {
    state.asks = value === "asks";
    if (value === "none") state.current = null;
    else if (value === "link") state.current = CALLS[2];
    else if (!state.current || value === "pages") state.current = CALLS[0];
    state.flash = false;
    render();
  });
  seg("mock-theme", [["light", "Light"], ["dark", "Dark"]], state.theme, (value) => {
    state.theme = value;
    state.flash = false;
    render();
  });
  readout();
}

function toast(text) {
  const t = $("mock-toast");
  t.textContent = text;
  t.dataset.show = "";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => delete t.dataset.show, 3200);
}

$("mock-step").onclick = () => {
  const i = state.current ? CALLS.findIndex((c) => c === state.current) : -1;
  state.current = CALLS[(i + 1) % CALLS.length];
  state.flash = true;
  render();
  const named = state.current.kind === "link" ? "a Claude Design link" : state.current.page;
  toast(`set_mockup named ${named}. The entry's link follows at once, with no reload.`);
};

document.addEventListener("click", (event) => {
  if (event.target.closest("[data-inert]")) {
    event.preventDefault();
    toast("Not part of this mockup: it works as it does today.");
    return;
  }
  const action = event.target.closest("[data-action]");
  if (action) toast(`${action.dataset.action}: works as it does today.`);
  const pick = event.target.closest("[data-pick]");
  if (pick) {
    pick.parentElement.querySelectorAll("[data-pick]").forEach((b) => b.setAttribute("aria-pressed", String(b === pick)));
  }
});

renderProgress();
render();
