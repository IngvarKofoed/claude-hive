// The mockup's board: made-up projects and cards, the layout rule from the brief, and the mockup controls.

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
const laneIndex = (id) => LANES.findIndex(([lane]) => lane === id);

// Made-up example projects, in board order. Each card in progress: [title, lane, state].
const PROJECTS = [
  {
    id: "p1", name: "flux", path: "~/work/flux", color: "blue",
    going: [
      ["Paper size presets", "refine", "needs-you"],
      ["Retry failed print jobs", "spec", "needs-you"],
      ["Printer list sorts by last used", "build", "working"],
      ["Driver update banner", "check", "working"],
      ["Adjustable printer font size", "tryit", "needs-you"],
    ],
    ideas: ["Dark mode for the print dialog", "Show ink levels"],
    landed: 6,
  },
  {
    id: "p2", name: "atlas", path: "~/work/atlas", color: "orange",
    going: [
      ["Search by coordinates", "mockup", "needs-you"],
      ["Route export as GPX", "plan", "working"],
      ["Offline map tiles", "build", "working"],
    ],
    ideas: ["Elevation profile"],
    landed: 3,
  },
  {
    id: "p3", name: "ledger", path: "~/work/ledger", color: "green",
    going: [
      ["CSV import with column mapping", "check", "working"],
      ["Monthly budget view", "tryit", "needs-you"],
    ],
    ideas: ["Recurring transactions", "Several currencies in one account"],
    landed: 11,
  },
  {
    id: "p4", name: "notes-app", path: "~/work/notes-app", color: "purple",
    going: [["Markdown tables", "refine", "needs-you"]],
    ideas: [],
    landed: 2,
  },
  {
    id: "p5", name: "harbor", path: "~/work/harbor", color: "pink",
    going: [
      ["Port conflict warning", "mockup", "needs-you"],
      ["Restart policy per service", "spec", "working"],
      ["Container logs stream live", "build", "working"],
      ["Health check badges", "ship", "needs-you"],
    ],
    ideas: ["Import a compose file"],
    landed: 0,
  },
  {
    id: "p6", name: "orbit", path: "~/work/orbit", color: "teal",
    going: [["Calendar sync over CalDAV", "plan", "working"]],
    ideas: ["Week numbers", "Time zone picker", "Meeting templates"],
    landed: 5,
  },
  {
    id: "p7", name: "quill", path: "~/work/quill", color: "amber",
    going: [],
    ideas: ["Spell check in more languages"],
    landed: 8,
  },
  {
    id: "p8", name: "pixel", path: "~/work/pixel", color: "slate",
    going: [
      ["Keep EXIF data on export", "check", "working"],
      ["Batch resize", "tryit", "needs-you"],
    ],
    ideas: [],
    landed: 1,
  },
];

const LANDED_TITLES = [
  "First run setup", "Settings page", "Keyboard shortcuts", "Export to PDF", "Undo for deletes",
  "Faster startup", "Error page wording", "Sort by name", "Search box", "Empty state text", "Window title",
];

// The layout's numbers, from tokens.css: panel minimum, gaps, the main area's padding and the panel's own.
const PANEL_MIN = 400;
const PANEL_GAP = 16;
const MAIN_PAD = 24;
const PANEL_INNER = 2 * 16 + 2 * 1;
const CARD_GAP = 8;
const TILE_MIN = (PANEL_MIN - PANEL_INNER - CARD_GAP) / 2;

const WIDTHS = [
  { label: "Your window", value: "live" },
  { label: "600", value: 600 },
  { label: "1000", value: 1000 },
  { label: '13" Air · 1470', value: 1470 },
  { label: "1920", value: 1920 },
  { label: "2560", value: 2560 },
];

const state = { count: 5, width: "live", mode: "new" };
const landedOpen = new Set();

const $ = (id) => document.getElementById(id);

/**
 * The rule from the brief. Today: as many columns as fit, whatever the count. New: as few rows as the width allows,
 * then as few columns as fill them; never more columns than projects.
 */
function layout(count, contentWidth, mode) {
  const fit = Math.max(1, Math.floor((contentWidth + PANEL_GAP) / (PANEL_MIN + PANEL_GAP)));
  let cols;
  if (mode === "today") cols = fit;
  else if (count <= fit) cols = Math.max(1, count);
  else cols = Math.ceil(count / Math.ceil(count / fit));
  const rows = [];
  for (let left = count; left > 0; left -= cols) rows.push(Math.min(cols, left));
  const panelWidth = (contentWidth - (cols - 1) * PANEL_GAP) / cols;
  const inner = panelWidth - PANEL_INNER;
  const cardCols = mode === "today" ? 2 : Math.max(2, Math.floor((inner + CARD_GAP) / (TILE_MIN + CARD_GAP)));
  return { fit, cols, rows, panelWidth, cardCols };
}

function strip(current) {
  const at = laneIndex(current);
  return LANES.map((_, i) => {
    const status = i < at ? "past" : i === at ? "current" : "future";
    return `<li class="segment" data-status="${status}"></li>`;
  }).join("");
}

function tile(project, title, { lane, badge, start } = {}) {
  const laneLine = lane
    ? `<div class="tile-lane"><span class="tile-lane-name">${LANES[laneIndex(lane)][1]}</span>` +
      `<ol class="strip" aria-hidden="true">${strip(lane)}</ol></div>`
    : "";
  const startButton = start ? `<button class="button" data-variant="primary" data-compact data-inert>Start</button>` : "";
  const badgeHtml = badge
    ? `<span class="badge" data-tone="${badge}">${badge === "working" ? "▶ working" : "● needs you"}</span>`
    : "";
  return `<article class="tile" data-project-color="${project.color}">
      <button type="button" class="tile-title" data-inert>${title}</button>
      ${laneLine}
      <div class="tile-meta">${startButton}${badgeHtml}<button type="button" class="tile-delete" data-inert>Delete</button></div>
    </article>`;
}

function panel(project) {
  const going = project.going
    .slice()
    .sort((a, b) => laneIndex(a[1]) - laneIndex(b[1]))
    .map(([title, lane, s]) => tile(project, title, { lane, badge: s }))
    .join("");
  const ideas = project.ideas.map((title) => tile(project, title, { start: true })).join("");
  const open = landedOpen.has(project.id);
  const landed = LANDED_TITLES.slice(0, project.landed).map((title) => tile(project, title)).join("");
  return `<section class="panel" aria-label="${project.name}">
      <div class="project-heading">
        <div class="project-top">
          <h2 class="project-name" data-project-color="${project.color}">
            <span class="dot"></span><span class="project-name-text">${project.name}</span>
          </h2>
          <button class="button" data-variant="ghost" data-compact data-inert>Chat</button>
        </div>
        <p class="project-path">${project.path}</p>
      </div>
      ${going ? `<div class="cards">${going}</div>` : ""}
      <div class="section">
        <h3 class="section-name">Ideas</h3>
        <form class="add-idea" data-inert-form>
          <input class="add-idea-input" type="text" placeholder="Add an idea" aria-label="Add an idea to ${project.name}" />
        </form>
        ${ideas ? `<div class="cards">${ideas}</div>` : ""}
      </div>
      ${
        project.landed > 0
          ? `<div class="landed">
              <button type="button" class="landed-toggle" aria-expanded="${open}" data-landed="${project.id}">
                ${project.landed} landed <span aria-hidden="true">${open ? "▾" : "▸"}</span>
              </button>
              ${open ? `<div class="cards">${landed}</div>` : ""}
            </div>`
          : ""
      }
    </section>`;
}

function shownProjects() {
  return PROJECTS.slice(0, state.count);
}

function renderPanels() {
  const projects = shownProjects();
  $("panels").innerHTML = projects.map(panel).join("");
  $("panels").dataset.mode = state.mode;
  $("empty").hidden = projects.length > 0;

  const going = projects.flatMap((p) => p.going);
  const waiting = going.filter(([, , s]) => s === "needs-you").length;
  const n = projects.length;
  $("summary").textContent =
    n === 0
      ? ""
      : `${n === 1 ? "1 project" : `${n} projects`} · ${going.length === 1 ? "1 card" : `${going.length} cards`} in progress · ` +
        (waiting === 0 ? "nothing waiting for you" : `${waiting} waiting for you`);
  $("waiting-pill").textContent = String(waiting);
  $("waiting-pill").hidden = waiting === 0;
}

function fitWindow() {
  const stage = $("mock-stage");
  const win = $("mock-window");
  let windowWidth;
  if (state.width === "live") {
    delete stage.dataset.framed;
    win.style.width = "";
    win.style.zoom = "";
    windowWidth = win.clientWidth;
  } else {
    stage.dataset.framed = "";
    windowWidth = state.width;
    const room = stage.clientWidth - 2 * MAIN_PAD;
    const scale = Math.min(1, room / windowWidth);
    // The frame's 1px border sits outside the simulated window's width.
    win.style.width = `${windowWidth + 2}px`;
    win.style.zoom = scale < 1 ? String(scale) : "";
    $("mock-chrome-label").textContent =
      `${windowWidth} px wide` + (scale < 1 ? ` · zoomed out to ${Math.round(scale * 100)}% to fit your screen` : "");
  }

  const n = shownProjects().length;
  const contentWidth = windowWidth - 2 * MAIN_PAD;
  const l = layout(n, contentWidth, state.mode);
  $("panels").style.setProperty("--panel-cols", String(l.cols));

  const split = l.rows.join(" + ");
  const unused = state.mode === "today" && n < l.cols ? ` · ${l.cols - n} empty column${l.cols - n === 1 ? "" : "s"} at the right` : "";
  $("mock-readout").innerHTML =
    n === 0
      ? `Window <strong>${windowWidth} px</strong> · no projects`
      : `Window <strong>${windowWidth} px</strong> · ${l.fit === 1 ? "1 panel fits" : `${l.fit} panels fit`} across · ` +
        `<strong>${n} project${n === 1 ? "" : "s"} → ${split}</strong>${unused} · ` +
        `each panel <strong>${Math.round(l.panelWidth)} px</strong> · ` +
        `<strong>${l.cardCols} card columns</strong> inside` +
        (state.mode === "today" ? " · <strong>today's layout</strong>" : "");
}

function render() {
  renderPanels();
  fitWindow();
  renderControls();
}

function segment(el, items, current, onPick) {
  el.innerHTML = items
    .map((item, i) => `<button type="button" data-i="${i}" aria-pressed="${item.value === current}">${item.label}</button>`)
    .join("");
  el.onclick = (event) => {
    const button = event.target.closest("button[data-i]");
    if (button) onPick(items[Number(button.dataset.i)].value);
  };
}

function renderControls() {
  segment(
    $("mock-count"),
    PROJECTS.map((_, i) => ({ label: String(i + 1), value: i + 1 })),
    state.count,
    (value) => { state.count = value; render(); },
  );
  segment($("mock-width"), WIDTHS, state.width, (value) => { state.width = value; render(); });
  segment(
    $("mock-mode"),
    [{ label: "New", value: "new" }, { label: "Today", value: "today" }],
    state.mode,
    (value) => { state.mode = value; render(); },
  );
}

let toastTimer;
function toast(text) {
  const el = $("mock-toast");
  el.textContent = text;
  el.dataset.show = "";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => delete el.dataset.show, 1600);
}

document.addEventListener("click", (event) => {
  const landed = event.target.closest("[data-landed]");
  if (landed) {
    const id = landed.dataset.landed;
    if (landedOpen.has(id)) landedOpen.delete(id);
    else landedOpen.add(id);
    renderPanels();
    return;
  }
  if (event.target.closest("[data-inert]")) {
    event.preventDefault();
    toast("Not part of this mockup: only the panel layout changes.");
  }
});

document.addEventListener("submit", (event) => {
  if (event.target.closest("[data-inert-form]")) {
    event.preventDefault();
    toast("Not part of this mockup: only the panel layout changes.");
  }
});

window.addEventListener("resize", fitWindow);
render();
