// The mockup's data, views and controls. Nothing here is part of the app.
// One page with three views, switched by the address's #, so state carries between them in this sandboxed tab:
//   #/                          Home, with the In progress column's new project headings
//   #/projects/<id>/ideas       the new Ideas page
//   #/projects/<id>/chat[/<c>]  today's chat page, unchanged: where Chat lands

const LANES = ["ideas", "refine", "mockup", "spec", "plan", "build", "check", "tryit", "ship", "done"];
const LANE_NAME = {
  ideas: "Ideas", refine: "Refine", mockup: "Mockup", spec: "Spec", plan: "Plan", build: "Build", check: "Check",
  tryit: "Try it", ship: "Ship", done: "Done",
};

// Board order.
const PROJECTS = [
  { id: "hive", name: "claude-hive", color: "blue" },
  { id: "flux", name: "flux", color: "orange" },
  { id: "atlas", name: "atlas", color: "green" },
  { id: "notes", name: "notes", color: "purple" },
];
const SOME = ["hive", "flux"];

let seq = 100;
const state = {
  theme: "light",
  filter: "all",
  look: "rule", // the project heading's look: "rule" or "band"
  started: null, // the idea last started on the Ideas page, for its "where it went" line
  editing: null, // { id, title, text }
  confirming: null, // id
  flash: null, // a selector to flash once after the next render
  cards: [
    // In progress
    { id: "k1", project: "hive", title: "Archive sessions at Done", lane: "build", state: "working" },
    { id: "k2", project: "hive", title: "Pause hands-off lanes near the limit", lane: "spec", state: "needs-you" },
    { id: "k3", project: "flux", title: "Adjustable printer font size", lane: "mockup", state: "needs-you" },
    { id: "k4", project: "flux", title: "Label templates per printer", lane: "plan", state: "working" },
    // Ideas, oldest first
    {
      id: "i1", project: "hive", lane: "ideas", chat: "c1", title: "Search Done cards by commit",
      text: "Find a landed card from a commit: paste a hash or its Hive-Card trailer and land on the card's page. Today I scroll the Done column.",
    },
    {
      id: "i2", project: "hive", lane: "ideas", chat: null, title: "Lane history page",
      text: "Show each lane's history across all cards, every plan next to what was built. Start with the Plan lane.",
    },
    {
      id: "i3", project: "hive", lane: "ideas", chat: "c2", title: "Suggest rules from my answers",
      text: "When I answer a question the manager forwarded, suggest a rule from my answer.\nI accept or drop it in the rulebook view.",
    },
    {
      id: "i4", project: "flux", lane: "ideas", chat: "c3", title: "Printer status in the menu bar",
      text: "Show each printer's status in the menu bar, with paper and ink levels. A click opens its queue.",
    },
    {
      id: "i5", project: "atlas", lane: "ideas", chat: null, title: "Export the map as PNG",
      text: "Save the current map view as a PNG, at screen size or print size.",
    },
    {
      id: "i6", project: "atlas", lane: "ideas", chat: "c5", title: "Dark map tiles",
      text: "Use dark map tiles while the app is in dark mode, so the map doesn't glare at night.",
    },
  ],
  chats: [
    { id: "c1", project: "hive", title: "Finding old cards", ago: "2 h ago", asks: false },
    { id: "c2", project: "hive", title: "Rulebook", ago: "1 d ago", asks: false },
    { id: "c6", project: "hive", title: "Usage limits", ago: "3 d ago", asks: false },
    { id: "c3", project: "flux", title: "Printer drivers", ago: "20 min ago", asks: false },
    { id: "c4", project: "flux", title: "Release notes", ago: "2 d ago", asks: false },
    { id: "c5", project: "atlas", title: "Theme", ago: "4 d ago", asks: false },
  ],
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const project = (id) => PROJECTS.find((p) => p.id === id);
const shown = () => PROJECTS.filter((p) => state.filter === "all" || SOME.includes(p.id));
const ideasOf = (pid) => state.cards.filter((c) => c.project === pid && c.lane === "ideas");
const inProgress = (pid) =>
  state.cards
    .filter((c) => c.project === pid && c.lane !== "ideas" && c.lane !== "done")
    .sort((a, b) => LANES.indexOf(a.lane) - LANES.indexOf(b.lane));
const chatsOf = (pid) => state.chats.filter((c) => c.project === pid);

function route() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "projects" && project(parts[1])) {
    if (parts[2] === "ideas") return { view: "ideas", pid: parts[1] };
    if (parts[2] === "chat") return { view: "chat", pid: parts[1], chatId: parts[3] ?? null };
  }
  return { view: "home" };
}

/** What Chat opens, as the Board's does: the chat that asks, or else a new chat. */
function chatHref(pid) {
  const asking = chatsOf(pid).find((c) => c.asks);
  return asking ? `#/projects/${pid}/chat/${asking.id}` : `#/projects/${pid}/chat`;
}

function strip(lane) {
  const current = LANES.indexOf(lane);
  return `<ol class="strip" aria-hidden="true">${LANES.map((_, i) => {
    const status = i < current ? "past" : i === current ? "current" : "future";
    return `<li class="segment" data-status="${status}"></li>`;
  }).join("")}</ol>`;
}

function badge(card) {
  return card.state === "working"
    ? `<span class="badge" data-tone="working">▶ working</span>`
    : `<span class="badge" data-tone="needs-you">● needs you</span>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Home

function projectHeading(p) {
  const asking = chatsOf(p.id).some((c) => c.asks);
  const ideas = ideasOf(p.id).length;
  const chatLabel = asking ? ' aria-label="Chat, a question waits" title="Chat, a question waits"' : "";
  return `<div class="progress-project-head" id="head-${p.id}">
    <h3 class="progress-project-name"><span class="dot"></span>${esc(p.name)}</h3>
    <a class="head-link" href="${chatHref(p.id)}"${chatLabel}${asking ? " data-asks" : ""} id="chat-${p.id}">Chat${asking ? '<span aria-hidden="true">●</span>' : ""}</a>
    <a class="head-link" href="#/projects/${p.id}/ideas" id="ideas-${p.id}"${ideas ? ` aria-label="Ideas, ${ideas}"` : ""}>Ideas${ideas ? `<span class="head-link-count">${ideas}</span>` : ""}</a>
  </div>`;
}

function progressColumn() {
  const projects = shown();
  const count = projects.reduce((n, p) => n + inProgress(p.id).length, 0);
  const sections = projects
    .map((p) => {
      const cards = inProgress(p.id);
      const body = cards.length
        ? `<ul class="progress-tiles">${cards
            .map((c) => `<li><a href="#" class="mini" data-project-color="${p.color}" data-inert id="tile-${c.id}">
              <span class="mini-title">${esc(c.title)}</span>
              <span class="mini-meta"><span class="mini-lane">${LANE_NAME[c.lane]}</span>${strip(c.lane)}${badge(c)}</span>
            </a></li>`)
            .join("")}</ul>`
        : `<p class="progress-project-none">Nothing in progress.</p>`;
      return `<section class="progress-project" data-project-color="${p.color}" aria-label="${esc(p.name)}">${projectHeading(p)}${body}</section>`;
    })
    .join("");
  return `<aside class="progress" data-look="${state.look}" aria-labelledby="progress-title">
    <div class="progress-heading"><h2 class="progress-title" id="progress-title">In progress</h2>${count ? `<span class="progress-count">${count}</span>` : ""}</div>
    ${sections}
  </aside>`;
}

function button(label, { primary = false } = {}) {
  return `<button type="button" class="button" data-compact${primary ? ' data-variant="primary"' : ""} data-action="${esc(label)}">${esc(label)}</button>`;
}

function entry({ pid, tag, title, ago, body, actions, link }) {
  const p = project(pid);
  return `<article class="entry" data-project-color="${p.color}">
    <div class="entry-top">
      <span class="entry-tag">${esc(tag)}</span>
      <span class="entry-title">${esc(p.name)} · <a href="#" data-inert>${esc(title)}</a></span>
      <span class="entry-ago">${ago}</span>
    </div>
    ${body}
    <div class="entry-actions">${actions.join("")}<a href="#" class="entry-link" data-secondary data-inert>${link}</a></div>
  </article>`;
}

function homeView() {
  const entries = [
    state.filter === "all" || SOME.includes("flux")
      ? entry({
          pid: "flux", tag: "Mockup · your turn", title: "Adjustable printer font size", ago: "1 h ago",
          body: `<p class="entry-text">Reply to the designer, or say Good.</p><p class="entry-mockup"><a href="#" data-inert>Open the mockup ↗</a></p>`,
          actions: [button("Good · keep in docs/mockups", { primary: true }), button("Good · don't keep")],
          link: "Open the chat",
        })
      : "",
    entry({
      pid: "hive", tag: "Spec · sign off", title: "Pause hands-off lanes near the limit", ago: "12 min ago",
      body: `<p class="entry-text">Reviewed. Sign off, or reply to the spec writer.</p>`,
      actions: [button("Review"), button("Review & sign off"), button("Sign off", { primary: true })],
      link: "Open the chat",
    }),
  ].join("");
  return `<main class="for-you">${progressColumn()}<div class="list">${entries}</div></main>`;
}

// ---------------------------------------------------------------------------------------------------------------
// The Ideas page

function ideaCard(card, p) {
  const chat = card.chat ? state.chats.find((c) => c.id === card.chat) : null;
  if (state.editing?.id === card.id) {
    const e = state.editing;
    const changed = e.title.trim() !== card.title || e.text.trim() !== card.text;
    const filled = e.title.trim() !== "" && e.text.trim() !== "";
    return `<li class="idea" data-project-color="${p.color}" id="idea-${card.id}">
      <form class="idea-form" data-save="${card.id}">
        <label class="field">Title<input type="text" class="control" data-edit-title value="${esc(e.title)}" /></label>
        <label class="field">Idea<textarea class="control" rows="4" data-edit-text>${esc(e.text)}</textarea></label>
        <div class="row-actions">
          <button type="submit" class="button" data-variant="primary" data-compact data-save-button${changed && filled ? "" : " disabled"}>Save</button>
          <button type="button" class="button" data-compact data-cancel-edit>Cancel</button>
        </div>
      </form>
    </li>`;
  }
  const actions = state.confirming === card.id
    ? `<div class="confirm" role="group" aria-label="Delete this idea">
        <p class="confirm-question">Delete this idea?</p>
        <div class="row-actions">
          <button type="button" class="button" data-variant="primary" data-compact data-delete-yes="${card.id}">Delete</button>
          <button type="button" class="button" data-compact data-delete-no>Cancel</button>
        </div>
      </div>`
    : `<div class="idea-actions">
        <button type="button" class="button" data-variant="primary" data-compact data-start="${card.id}">Start</button>
        <button type="button" class="button" data-compact data-edit="${card.id}">Edit</button>
        <button type="button" class="idea-delete" data-delete="${card.id}">Delete</button>
      </div>`;
  return `<li class="idea" data-project-color="${p.color}" id="idea-${card.id}">
    <a href="#" class="idea-title" data-open-card>${esc(card.title)}</a>
    <p class="idea-text">${esc(card.text)}</p>
    ${chat ? `<p class="idea-from">From the chat <a href="#/projects/${p.id}/chat/${chat.id}">${esc(chat.title)}</a></p>` : ""}
    ${actions}
  </li>`;
}

function ideasView(pid) {
  const p = project(pid);
  const ideas = ideasOf(pid);
  const started = state.started ? state.cards.find((c) => c.id === state.started && c.project === pid) : null;
  return `<main class="ideas-main" data-project-color="${p.color}">
    <div class="ideas-head">
      <p class="ideas-project"><span class="dot"></span>${esc(p.name)}</p>
      <div class="ideas-title-line"><h1 class="title">Ideas</h1>${ideas.length ? `<span class="ideas-count">${ideas.length}</span>` : ""}</div>
    </div>
    <form data-add-idea="${pid}"><input type="text" class="add-idea-input" placeholder="Add an idea" aria-label="Add an idea to ${esc(p.name)}" /></form>
    ${started ? `<p class="ideas-started" id="started" role="status">“${esc(started.title)}” is in Refine now. <a href="#" data-open-card>Open the card</a></p>` : ""}
    ${ideas.length
      ? `<ul class="ideas-list">${ideas.map((c) => ideaCard(c, p)).join("")}</ul>`
      : `<p class="ideas-empty">No ideas yet.</p>`}
  </main>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Today's chat page, unchanged

function chatView(pid, chatId) {
  const p = project(pid);
  const chats = chatsOf(pid);
  const open = chatId ? chats.find((c) => c.id === chatId) : null;
  const rows = chats.length
    ? `<ul class="chat-rows">${chats
        .map((c) => `<li class="chat-row"${open?.id === c.id ? " data-current" : ""}>
          <a class="chat-row-link" href="#/projects/${pid}/chat/${c.id}"><span class="chat-row-title">${esc(c.title)}</span><span class="chat-row-ago">${c.ago}</span></a>
          ${c.asks ? '<span class="chat-row-dot" role="img" aria-label="A question waits" title="A question waits">●</span>' : ""}
          <button type="button" class="chat-row-delete" data-inert>Delete</button>
        </li>`)
        .join("")}</ul>`
    : `<p class="chat-empty">No chats yet.</p>`;
  let log;
  if (!open) {
    log = `<p class="chat-empty"><em>Ask about the project's code, docs or history.</em></p>`;
  } else {
    log = `<div class="bubble-row" data-from="you"><span class="bubble-label">You</span><div class="bubble" data-from="you">Which of ${esc(p.name)}'s parts would ${esc(open.title.toLowerCase())} touch?</div></div>
      <div class="bubble-row"><span class="bubble-label">Claude</span><div class="bubble">I read the code and the docs. Here is what I found, and where it would go.</div></div>
      ${open.asks ? `<div class="question-card">
        <fieldset class="question">
          <legend class="question-legend"><span class="chip">Scope</span><span class="question-text">Should this cover the USB printers too, or only the network ones?</span></legend>
          <div class="question-options">
            <button type="button" class="button" data-compact aria-pressed="false" data-pick>Network only</button>
            <button type="button" class="button" data-compact aria-pressed="false" data-pick>Both</button>
          </div>
          <input class="question-free" type="text" placeholder="Or answer in your own words" />
        </fieldset>
        <div class="row-actions"><button type="button" class="button" data-variant="primary" disabled>Send</button><button type="button" class="button" data-inert>Chat about this</button></div>
      </div>` : ""}`;
  }
  return `<main class="chat-main">
    <h1 class="title">${esc(p.name)}</h1>
    <div class="chat-columns">
      <section class="panel chat-list">
        <div class="chat-list-head"><h2 class="chat-list-heading">Chats</h2><a class="button chat-new" data-variant="primary" data-compact href="#/projects/${pid}/chat">New chat</a></div>
        ${rows}
      </section>
      <section class="panel chat-pane">
        <h2 class="panel-title">Chat</h2>
        <div class="chat-log">${log}</div>
        <form class="chat-reply" data-inert-form>
          <label class="chat-reply-label" for="chat-reply">Your message</label>
          <textarea id="chat-reply" class="chat-reply-input" rows="3"></textarea>
          <div class="row-actions">
            <button type="button" class="button" data-variant="primary" disabled>Send</button>
            <div class="end"><button type="button" class="button"${open ? " data-inert" : " disabled"}>Make it an idea</button></div>
          </div>
        </form>
      </section>
    </div>
  </main>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Rendering and the readout

function readout(r) {
  if (r.view === "home") {
    const asks = state.chats.some((c) => c.asks);
    return `Home's In progress column has a heading for every project the Projects filter shows, in board order, also <strong>atlas</strong> and <strong>notes</strong>, which have nothing in progress. Each has <strong>Chat</strong> and <strong>Ideas</strong> on the right of its name.${
      asks ? " flux's chat asks: <strong>Chat ●</strong>. The Home count stays 2: a chat's question is never a Home entry." : ""
    }`;
  }
  if (r.view === "ideas") {
    return `The new Ideas page for <strong>${esc(project(r.pid).name)}</strong>, opened from its Ideas link on Home. Start, Edit and Delete work here; Enter in “Add an idea” opens New idea with the project chosen and the title filled. The title opens the card, as on the Board.`;
  }
  return `Today's chat page, <strong>unchanged</strong>: Chat on a Home heading lands here, on the chat that asks, or else on a new chat in <strong>${esc(project(r.pid).name)}</strong>.`;
}

function render() {
  const r = route();
  document.documentElement.dataset.theme = state.theme;
  $("nav-home").toggleAttribute("aria-current", r.view === "home");
  if (r.view === "home") $("nav-home").setAttribute("aria-current", "page");
  const label = state.filter === "all" ? "All projects" : `${SOME.length} projects`;
  $("header-filter-label").textContent = label;
  $("header-filter").toggleAttribute("data-filtered", state.filter !== "all");
  $("view").innerHTML = r.view === "ideas" ? ideasView(r.pid) : r.view === "chat" ? chatView(r.pid, r.chatId) : homeView();
  $("mock-readout").innerHTML = readout(r);
  seg("mock-filter", [["all", "All projects"], ["some", "claude-hive and flux"]], state.filter, (v) => { state.filter = v; render(); });
  seg("mock-look", [["rule", "Line between projects"], ["band", "Band in the project's color"]], state.look, (v) => { state.look = v; render(); });
  seg("mock-theme", [["light", "Light"], ["dark", "Dark"]], state.theme, (v) => { state.theme = v; render(); });
  $("mock-ask").textContent = state.chats.find((c) => c.id === "c3").asks ? "flux's chat is answered ▸" : "A flux chat asks ▸";
  if (state.flash) {
    document.querySelectorAll(state.flash).forEach((el) => {
      el.removeAttribute("data-mock-flash");
      void el.offsetWidth;
      el.setAttribute("data-mock-flash", "");
    });
    state.flash = null;
  }
}

function seg(id, options, current, onPick) {
  $(id).innerHTML = options
    .map(([value, text]) => `<button type="button" aria-pressed="${value === current}" data-value="${value}">${esc(text)}</button>`)
    .join("");
  $(id).onclick = (event) => {
    const b = event.target.closest("button");
    if (b) onPick(b.dataset.value);
  };
}

function toast(text) {
  const t = $("mock-toast");
  t.textContent = text;
  t.dataset.show = "";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => delete t.dataset.show, 3600);
}

// ---------------------------------------------------------------------------------------------------------------
// New idea, the header's popover, as today

function openNewIdea(pid, title) {
  const form = $("newidea");
  $("newidea-project").innerHTML = `<option value="">Choose a project</option>${shown()
    .map((p) => `<option value="${p.id}">${esc(p.name)}</option>`)
    .join("")}`;
  $("newidea-project").value = pid ?? "";
  $("newidea-title").value = title ?? "";
  $("newidea-text").value = "";
  form.hidden = false;
  checkNewIdea();
  (pid ? (title ? $("newidea-text") : $("newidea-title")) : $("newidea-project")).focus();
}

function checkNewIdea() {
  $("newidea-add").disabled = !($("newidea-project").value && $("newidea-title").value.trim() && $("newidea-text").value.trim());
}

$("newidea-open").onclick = () => ($("newidea").hidden ? openNewIdea(route().pid ?? null, "") : ($("newidea").hidden = true));
$("newidea-cancel").onclick = () => ($("newidea").hidden = true);
$("newidea").addEventListener("input", checkNewIdea);
$("newidea-text").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!$("newidea-add").disabled) $("newidea").requestSubmit();
  }
});
$("newidea").addEventListener("submit", (e) => {
  e.preventDefault();
  const card = {
    id: `i${++seq}`, project: $("newidea-project").value, lane: "ideas", chat: null,
    title: $("newidea-title").value.trim(), text: $("newidea-text").value.trim(),
  };
  state.cards.push(card);
  $("newidea").hidden = true;
  state.flash = `#idea-${card.id}, #ideas-${card.project}`;
  render();
  toast(`Added to ${project(card.project).name}'s Ideas.`);
});

// ---------------------------------------------------------------------------------------------------------------
// The page's own clicks

document.addEventListener("click", (event) => {
  const t = event.target;
  if (t.closest("[data-inert]")) {
    event.preventDefault();
    toast("Not part of this mockup: it works as it does today.");
    return;
  }
  if (t.closest("[data-open-card]")) {
    event.preventDefault();
    toast("Opens the card's page, as today.");
    return;
  }
  const action = t.closest("[data-action]");
  if (action) return toast(`${action.dataset.action}: works as it does today.`);
  const pick = t.closest("[data-pick]");
  if (pick) pick.parentElement.querySelectorAll("[data-pick]").forEach((b) => b.setAttribute("aria-pressed", String(b === pick)));

  const start = t.closest("[data-start]");
  if (start) {
    const card = state.cards.find((c) => c.id === start.dataset.start);
    Object.assign(card, { lane: "refine", state: "working" });
    state.started = card.id;
    state.confirming = null;
    state.flash = `#started, #ideas-${card.project}`;
    render();
    return;
  }
  const edit = t.closest("[data-edit]");
  if (edit) {
    const card = state.cards.find((c) => c.id === edit.dataset.edit);
    state.editing = { id: card.id, title: card.title, text: card.text };
    state.confirming = null;
    render();
    document.querySelector("[data-edit-title]").focus();
    return;
  }
  if (t.closest("[data-cancel-edit]")) {
    state.editing = null;
    render();
    return;
  }
  const del = t.closest("[data-delete]");
  if (del) {
    state.confirming = del.dataset.delete;
    state.editing = null;
    render();
    return;
  }
  if (t.closest("[data-delete-no]")) {
    state.confirming = null;
    render();
    return;
  }
  const yes = t.closest("[data-delete-yes]");
  if (yes) {
    const card = state.cards.find((c) => c.id === yes.dataset.deleteYes);
    state.cards = state.cards.filter((c) => c !== card);
    state.confirming = null;
    render();
    toast(`Deleted “${card.title}”.`);
  }
  if (!t.closest(".newidea-wrap") && !t.closest("[data-add-idea]")) $("newidea").hidden = true;
});

document.addEventListener("input", (event) => {
  if (!state.editing) return;
  if (event.target.matches("[data-edit-title]")) state.editing.title = event.target.value;
  else if (event.target.matches("[data-edit-text]")) state.editing.text = event.target.value;
  else return;
  const card = state.cards.find((c) => c.id === state.editing.id);
  const e = state.editing;
  const ok = e.title.trim() && e.text.trim() && (e.title.trim() !== card.title || e.text.trim() !== card.text);
  document.querySelector("[data-save-button]").disabled = !ok;
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!$("newidea").hidden) $("newidea").hidden = true;
    else if (state.confirming) { state.confirming = null; render(); }
    else if (state.editing) { state.editing = null; render(); }
    return;
  }
  // The edit box is a TextBox: Enter presses Save, Shift+Enter makes a new line.
  if (event.target.matches("[data-edit-text]") && event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    const save = document.querySelector("[data-save-button]");
    if (!save.disabled) save.closest("form").requestSubmit();
  }
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (form.matches("[data-add-idea]")) {
    event.preventDefault();
    const input = form.querySelector("input");
    openNewIdea(form.dataset.addIdea, input.value.trim());
    input.value = "";
    return;
  }
  if (form.matches("[data-save]")) {
    event.preventDefault();
    const card = state.cards.find((c) => c.id === form.dataset.save);
    card.title = state.editing.title.trim();
    card.text = state.editing.text.trim();
    state.editing = null;
    state.flash = `#idea-${card.id}`;
    render();
    return;
  }
  if (form.matches("[data-inert-form]")) {
    event.preventDefault();
    toast("Not part of this mockup: it works as it does today.");
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The live controls

$("mock-ask").onclick = () => {
  const chat = state.chats.find((c) => c.id === "c3");
  chat.asks = !chat.asks;
  state.flash = "#chat-flux, .chat-row-dot";
  render();
  toast(chat.asks
    ? "flux's “Printer drivers” chat asks a question: Chat ● on flux's heading, with no reload. Chat now opens that chat."
    : "Answered: the ● goes.");
};

$("mock-add").onclick = () => {
  const card = {
    id: `i${++seq}`, project: "hive", lane: "ideas", chat: null,
    title: "Ideas from another tab", text: "Added with New idea in another tab, or made from a chat. The count and the list follow without a reload.",
  };
  state.cards.push(card);
  state.flash = `#ideas-hive, #idea-${card.id}`;
  render();
  toast("An idea was added to claude-hive elsewhere: “Ideas” counts it, and its Ideas page lists it, live.");
};

window.addEventListener("hashchange", () => {
  state.editing = null;
  state.confirming = null;
  state.started = null;
  $("newidea").hidden = true;
  render();
  window.scrollTo(0, 0);
});

render();
