// The mockup's data and controls. Nothing here is part of the app.

const LANES = [
  { id: "ideas", name: "Ideas" },
  { id: "refine", name: "Refine" },
  { id: "mockup", name: "Mockup" },
  { id: "spec", name: "Spec" },
  { id: "plan", name: "Plan" },
  { id: "build", name: "Build" },
  { id: "check", name: "Check" },
  { id: "tryit", name: "Try it" },
  { id: "ship", name: "Ship" },
  { id: "done", name: "Done" },
];
const laneIndex = (lane) => LANES.findIndex((l) => l.id === lane);
const laneName = (lane) => LANES[laneIndex(lane)].name;

const PROJECTS = [
  { id: "hive", name: "claude-hive", color: "blue" },
  { id: "flux", name: "flux", color: "orange" },
  { id: "atlas", name: "atlas", color: "green" },
  { id: "notes", name: "notes", color: "purple" },
];

// What a waiting card's For you entry shows, by kind. Copied from the app's whatItWants() and lane actions.
const ENTRY = {
  "refine-turn": {
    tag: "Refine · your turn",
    text: "Reply to the product owner, or say Good.",
    actions: [["Good · on to Mockup", true], ["Good · skip to Spec", false]],
    link: "Open the chat",
  },
  "mockup-turn": {
    tag: "Mockup · your turn",
    text: "Reply to the designer, or say Good.",
    actions: [["Good · keep in docs/mockups", true], ["Good · don't keep", false]],
    link: "Open the chat",
  },
  "spec-turn": {
    tag: "Spec · your turn",
    text: "Reply to the spec writer, or press Review when the spec is ready.",
    actions: [["Review", false], ["Review & sign off", false]],
    link: "Open the chat",
  },
  "sign-off": {
    tag: "Spec · sign off",
    text: "Reviewed. Sign off, or reply to the spec writer.",
    actions: [["Review", false], ["Review & sign off", false], ["Sign off", true]],
    link: "Open the chat",
  },
  question: { tag: "Check · question", actions: [], link: "Open the card" },
  "try-it": { tag: "Try it", text: "Ready to test.", actions: [], link: "Try it" },
  land: {
    tag: "Ship · land on main",
    text: "Ready to land on main.",
    actions: [["Land on main", true], ["Back to Try it", false]],
    link: "Open the card",
  },
};

const KEEPER_QUESTION = {
  header: "Hidden columns",
  question: "The spec says the CSV export includes hidden columns; the build leaves them out. Which is right?",
  options: [
    ["Keep it as built", "Recommended. Hidden columns stay out, and the spec is changed to say so."],
    ["Change the code", "Export every column, hidden or not, as the spec says."],
  ],
};

const RULEBOOK_QUESTION = {
  header: "Suggested rules",
  question: "The build shows a suggested rule only after you answer twice the same way; the spec says after the first answer. Which is right?",
  options: [
    ["Keep it as built", "Recommended. One answer is too little to make a rule from, so the spec is changed."],
    ["Change the code", "Suggest a rule after the first answer, as the spec says."],
  ],
};

// Each card: [id, project, title, lane, state, extra]. extra: { entry, since (minutes ago), queue, question }.
const BUSY = [
  ["c1", "hive", "Cards in progress beside For you", "mockup", "needs-you", { entry: "mockup-turn", since: 4 }],
  ["c2", "hive", "Search Done cards by commit", "spec", "needs-you", { entry: "sign-off", since: 62 }],
  ["c3", "hive", "Archive sessions at Done", "build", "working"],
  ["c4", "hive", "Rulebook suggestions from answers", "check", "working"],
  ["c5", "hive", "Pace the hands-off lanes near usage limits", "ship", "working"],
  ["c6", "hive", "Usage status in the header", "ship", "working", { queue: 1 }],
  ["f1", "flux", "Offline print queue", "refine", "needs-you", { entry: "refine-turn", since: 185 }],
  ["f2", "flux", "Label templates per printer", "plan", "working"],
  ["f3", "flux", "Printer status in the sidebar", "build", "working"],
  ["f4", "flux", "Adjustable printer font size", "tryit", "needs-you", { entry: "try-it", since: 25 }],
  ["a1", "atlas", "Export the report as CSV", "check", "needs-you", { entry: "question", since: 128, question: KEEPER_QUESTION }],
  ["a2", "atlas", "Dark mode for the reader", "refine", "working"],
];

const MANY = [
  ...BUSY,
  ["c7", "hive", "Lane history page", "plan", "working"],
  ["c8", "hive", "Search Done cards by a word", "refine", "working"],
  ["c9", "hive", "Show what each role is told, with a diff between sessions", "spec", "working"],
  ["c10", "hive", "Drop a card and keep its branch for a while", "build", "working"],
  ["f5", "flux", "Paper size presets", "mockup", "working"],
  ["f6", "flux", "Print preview zoom", "spec", "needs-you", { entry: "spec-turn", since: 47 }],
  ["f7", "flux", "Retry failed print jobs on their own", "check", "working"],
  ["a3", "atlas", "Keyboard shortcuts for the reader", "plan", "working"],
  ["a4", "atlas", "Highlights sync between devices", "build", "working"],
  ["a5", "atlas", "Footnotes as popovers", "tryit", "needs-you", { entry: "try-it", since: 9 }],
  ["n1", "notes", "Tag colors", "build", "working"],
  ["n2", "notes", "Markdown tables", "check", "working"],
  ["n3", "notes", "Pin a note to the top", "ship", "needs-you", { entry: "land", since: 33 }],
];

// Ideas and Done cards exist too, but never get a tile.
const NONE = [
  ["i1", "hive", "Cards that depend on each other", "ideas", "working"],
  ["d1", "flux", "Printer settings in Preferences", "done", "working"],
];

const SETS = { busy: BUSY, many: MANY, none: NONE };

// The live steps, on the Busy cards. Each changes the cards, then says what happened.
const STEPS = [
  {
    say: "<strong>Archive sessions at Done</strong> moved from Build to Check. Its tile's lane and strip change; it keeps its place.",
    run: (cards) => [move(cards, "c3", { lane: "check" }), "c3"],
  },
  {
    say: "<strong>Rulebook suggestions from answers</strong> now needs you: the spec keeper asks in Check. Its badge turns ● needs you, and a For you entry joins the list.",
    run: (cards) => [move(cards, "c4", { state: "needs-you", entry: "question", since: 0, question: RULEBOOK_QUESTION }), "c4"],
  },
  {
    say: "<strong>Pace the hands-off lanes near usage limits</strong> landed on main and left the column. <strong>Usage status in the header</strong> is landing now, so its Queued · 1st goes.",
    run: (cards) => [move(move(cards, "c5", { lane: "done" }), "c6", { queue: null }), "c6"],
  },
  {
    say: "<strong>Label templates per printer</strong> moved from Plan to Build.",
    run: (cards) => [move(cards, "f2", { lane: "build" }), "f2"],
  },
  {
    say: "You said Good on <strong>Offline print queue</strong>: its For you entry goes, and its tile moves to Mockup, ▶ working.",
    run: (cards) => [move(cards, "f1", { lane: "mockup", state: "working", entry: null }), "f1"],
  },
  {
    say: "You pressed Start on an idea in atlas: <strong>Keyboard shortcuts for the reader</strong> enters Refine and gets a tile, in lane order.",
    run: (cards) => [[...cards, card(["a9", "atlas", "Keyboard shortcuts for the reader", "refine", "working"])], "a9"],
  },
];

function card([id, project, title, lane, state, extra = {}]) {
  return { id, project, title, lane, state, entry: null, since: 0, queue: null, question: null, ...extra };
}

function move(cards, id, change) {
  return cards.map((c) => (c.id === id ? { ...c, ...change } : c));
}

const FILTERS = {
  all: { label: "All projects", shows: () => true, filtered: false },
  hive: { label: "claude-hive", shows: (p) => p === "hive", filtered: true },
  others: { label: "2 projects", shows: (p) => p === "flux" || p === "atlas", filtered: true },
};

const WIDTHS = [
  ["yours", "Your window"],
  ["1440", "1440"],
  ["1280", "1280"],
  ["1024", "1024"],
  ["900", "900"],
];

const state = { width: "yours", set: "busy", filter: "all", step: 0, cards: SETS.busy.map(card), flash: null };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const ago = (minutes) => (minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`);
const ordinal = (n) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);
const inProgress = (c) => c.lane !== "ideas" && c.lane !== "done";
const projectOf = (id) => PROJECTS.find((p) => p.id === id);

function strip(lane) {
  const current = laneIndex(lane);
  return `<ol class="strip" aria-hidden="true">${LANES.map((_, i) => {
    const status = i < current ? "past" : i === current ? "current" : "future";
    return `<li class="segment" data-status="${status}"></li>`;
  }).join("")}</ol>`;
}

function miniTile(c) {
  const project = projectOf(c.project);
  const badge =
    c.state === "working"
      ? `<span class="badge" data-tone="working">▶ working</span>`
      : `<span class="badge" data-tone="needs-you">● needs you</span>`;
  const label = `${c.title}, ${laneName(c.lane)}, ${c.state === "working" ? "working" : "needs you"}${c.queue ? `, queued ${ordinal(c.queue)}` : ""}`;
  return `<li><a href="#" class="mini" data-card="${c.id}" data-project-color="${project.color}" aria-label="${esc(label)}"${state.flash === c.id ? " data-mock-flash" : ""}>
    <span class="mini-title" title="${esc(c.title)}">${esc(c.title)}</span>
    <span class="mini-meta"><span class="mini-lane">${laneName(c.lane)}</span>${strip(c.lane)}${badge}</span>
    ${c.queue ? `<span class="mini-queued">Queued · ${ordinal(c.queue)}</span>` : ""}
  </a></li>`;
}

function renderProgress(shown) {
  const going = shown.filter(inProgress);
  const groups = PROJECTS.map((p) => ({
    project: p,
    // A stable sort: cards in one lane keep the board's order, oldest first.
    cards: going.filter((c) => c.project === p.id).sort((a, b) => laneIndex(a.lane) - laneIndex(b.lane)),
  })).filter((g) => g.cards.length > 0);

  $("progress").innerHTML = `
    <div class="progress-heading">
      <h2 class="progress-title" id="progress-title">In progress</h2>
      ${going.length > 0 ? `<span class="progress-count">${going.length}</span>` : ""}
    </div>
    ${
      going.length === 0
        ? `<p class="progress-empty">No cards in progress.</p>`
        : groups
            .map(
              (g) => `<section class="progress-project" data-project-color="${g.project.color}" aria-label="${esc(g.project.name)}">
                <h3 class="progress-project-name"><span class="dot" aria-hidden="true"></span>${esc(g.project.name)}</h3>
                <ul class="progress-tiles">${g.cards.map(miniTile).join("")}</ul>
              </section>`,
            )
            .join("")
    }`;
  return going.length;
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

function entry(c) {
  const project = projectOf(c.project);
  const kind = ENTRY[c.entry];
  const answered = c.entry === "question";
  const secondary = answered || kind.actions.length > 0;
  return `<article class="entry" data-project-color="${project.color}"${state.flash === c.id ? " data-mock-flash" : ""}>
    <div class="entry-top">
      <span class="entry-tag">${esc(kind.tag)}</span>
      <span class="entry-title">${esc(project.name)} · <a href="#" data-entry-link>${esc(c.title)}</a></span>
      <span class="entry-ago">${ago(c.since)}</span>
    </div>
    ${answered ? questionCard(c.question) : `<p class="entry-text">${esc(kind.text)}</p>`}
    <div class="entry-actions">
      ${kind.actions
        .map(([label, primary]) => `<button type="button" class="button" data-compact${primary ? ' data-variant="primary"' : ""} data-entry-action>${esc(label)}</button>`)
        .join("")}
      <a href="#" class="entry-link"${secondary ? " data-secondary" : ""} data-entry-link>${esc(kind.link)}</a>
    </div>
  </article>`;
}

function renderList(shown) {
  // Oldest first.
  const waiting = shown.filter((c) => inProgress(c) && c.state === "needs-you" && c.entry).sort((a, b) => b.since - a.since);
  const count = waiting.length;
  $("list").innerHTML = `
    <div>
      <h1 class="title">For you</h1>
      ${
        count > 0
          ? `<p class="subtitle">${count === 1 ? "1 thing is" : `${count} things are`} holding up a card, oldest first. Everything else is running on its own.</p>`
          : ""
      }
    </div>
    ${count === 0 ? `<p class="empty">Nothing is waiting for you. Everything is running on its own.</p>` : ""}
    ${waiting.map(entry).join("")}`;
  return count;
}

function render() {
  const filter = FILTERS[state.filter];
  const shown = state.cards.filter((c) => filter.shows(c.project));
  const going = renderProgress(shown);
  const waiting = renderList(shown);

  // The header's For you count follows the filter too.
  $("waiting-pill").textContent = waiting;
  $("waiting-pill").hidden = waiting === 0;
  $("header-filter-label").textContent = filter.label;
  $("header-filter").toggleAttribute("data-filtered", filter.filtered);

  renderControls();
  frame();
  readout(going, waiting);
  state.flash = null;
}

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

function renderControls() {
  seg("mock-width", WIDTHS, state.width, (v) => {
    state.width = v;
    render();
  });
  seg("mock-cards", [["busy", "Busy"], ["many", "Many"], ["none", "None in progress"]], state.set, (v) => {
    state.set = v;
    state.step = 0;
    state.cards = SETS[v].map(card);
    render();
  });
  seg("mock-filter", [["all", "All projects"], ["hive", "claude-hive"], ["others", "flux + atlas"]], state.filter, (v) => {
    state.filter = v;
    render();
  });
  const step = $("mock-step");
  step.disabled = state.set !== "busy";
  step.title = state.set !== "busy" ? "Live steps run on the Busy cards" : "";
  step.textContent = state.step >= STEPS.length ? "Back to the start ↺" : `Something happens ▸ (${state.step + 1}/${STEPS.length})`;
}

function frame() {
  const stage = $("mock-stage");
  const win = $("mock-window");
  if (state.width === "yours") {
    stage.removeAttribute("data-framed");
    win.style.width = "";
    win.style.zoom = "";
    return;
  }
  stage.setAttribute("data-framed", "");
  const width = Number(state.width);
  win.style.width = `${width}px`;
  const room = stage.clientWidth - 64;
  win.style.zoom = width > room ? String(room / width) : "";
  $("mock-chrome-label").textContent = `localhost:5173/for-you · ${width} px wide${width > room ? " (zoomed out to fit)" : ""}`;
}

let lastSay = "";
function readout(going, waiting) {
  const win = $("mock-window");
  const width = state.width === "yours" ? Math.round(win.getBoundingClientRect().width) : Number(state.width);
  const hidden = width < 960;
  const where = hidden
    ? `<strong>${width} px: the column is hidden</strong> (below 960 px), and For you is today's single list.`
    : `${width} px: the column shows <strong>${going} card${going === 1 ? "" : "s"} in progress</strong>, and For you lists <strong>${waiting}</strong>.`;
  $("mock-readout").innerHTML = lastSay ? `${lastSay}<br />${where}` : `${where} Click a mini tile to see what it does.`;
}

$("mock-step").addEventListener("click", () => {
  if (state.step >= STEPS.length) {
    state.step = 0;
    state.cards = SETS.busy.map(card);
    lastSay = "Back to the start.";
    render();
    return;
  }
  const step = STEPS[state.step];
  const [cards, changed] = step.run(state.cards);
  state.cards = cards;
  state.flash = changed;
  state.step += 1;
  lastSay = `Live: ${step.say}`;
  render();
});

let toastTimer;
function toast(text) {
  const el = $("mock-toast");
  el.textContent = text;
  el.setAttribute("data-show", "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.removeAttribute("data-show"), 3200);
}

document.addEventListener("click", (event) => {
  const mini = event.target.closest(".mini");
  if (mini) {
    event.preventDefault();
    const c = state.cards.find((x) => x.id === mini.dataset.card);
    toast(`Opens “${c.title}” on its ${laneName(c.lane)} page, as from For you: a lane action there brings you back here.`);
    return;
  }
  if (event.target.closest("[data-entry-link], [data-entry-action], [data-pick], [data-inert]")) {
    event.preventDefault();
    toast("The For you entries and the header work as they do today: this card doesn't change them.");
  }
});

window.addEventListener("resize", () => render());
render();
