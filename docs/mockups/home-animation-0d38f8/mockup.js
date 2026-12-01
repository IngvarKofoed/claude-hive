// The mockup's data, Home's In progress column and list, and the controls. Nothing here is part of the app.
(function () {
  "use strict";

  const LANES = ["ideas", "refine", "mockup", "spec", "plan", "build", "check", "tryit", "ship", "done"];
  const LANE_NAME = {
    ideas: "Ideas", refine: "Refine", mockup: "Mockup", spec: "Spec", plan: "Plan", build: "Build", check: "Check",
    tryit: "Try it", ship: "Ship", done: "Done",
  };

  const PROJECTS = [
    { id: "hive", name: "claude-hive", color: "blue", ideas: 3 },
    { id: "flux", name: "flux", color: "orange", ideas: 1 },
    { id: "atlas", name: "atlas", color: "green", ideas: 2 },
  ];

  // Cards in progress, in lane order per project. `asks` is the waiting count at which the card needs you.
  const CARDS = [
    { id: "k1", project: "hive", title: "Pause hands-off lanes near the limit", lane: "refine", asks: 2 },
    { id: "k2", project: "hive", title: "Archive sessions at Done", lane: "build" },
    { id: "k3", project: "hive", title: "Search Done cards by commit", lane: "check" },
    { id: "k4", project: "flux", title: "Adjustable printer font size", lane: "mockup", asks: 1 },
    { id: "k5", project: "flux", title: "Label templates per printer", lane: "plan" },
  ];

  // Home's entries, newest waiting last: the first arrives at "One", both show at "Two".
  const ENTRIES = [
    {
      card: "k4", tag: "Mockup · ready", ago: "just now",
      text: "Mockup ready. Say Good, or reply to the designer.",
      mockupLink: true,
      actions: [{ label: "Good · keep in docs/mockups", primary: true }, { label: "Good · don't keep" }],
    },
    {
      card: "k1", tag: "Refine · ready", ago: "just now",
      text: "Brief ready. Say Good, or reply to the product owner.",
      actions: [{ label: "Good · on to Mockup", primary: true }, { label: "Good · skip to Spec" }],
    },
  ];

  const EMPTY_LINE = "Nothing is waiting for you. Everything is running on its own.";

  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const prefersStill = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const state = {
    waiting: 0,
    greys: "faint",
    header: "clear",
    theme: prefersDark ? "dark" : "light",
    animation: true,
    reduce: prefersStill,
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const projectOf = (card) => PROJECTS.find((p) => p.id === card.project);
  const needsYou = (card) => card.asks !== undefined && state.waiting >= card.asks;

  // ── Home ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  function strip(lane) {
    const at = LANES.indexOf(lane);
    return `<ol class="strip" aria-hidden="true">${LANES.map((l, i) => {
      const status = i < at ? "past" : i === at ? "current" : "future";
      return `<li class="segment" data-status="${status}"></li>`;
    }).join("")}</ol>`;
  }

  function miniTile(card) {
    const project = projectOf(card);
    const badge = needsYou(card)
      ? `<span class="badge" data-tone="needs-you">● needs you</span>`
      : `<span class="badge" data-tone="working">▶ working</span>`;
    return `<li><a href="#" class="mini" data-project-color="${project.color}" data-what="Opens the card">
      <span class="mini-title">${esc(card.title)}</span>
      <span class="mini-meta"><span class="mini-lane">${LANE_NAME[card.lane]}</span>${strip(card.lane)}${badge}</span>
    </a></li>`;
  }

  function renderProgress() {
    const count = CARDS.length;
    $("progress").innerHTML = `
      <div class="progress-heading">
        <h2 class="progress-title" id="progress-title">In progress</h2>
        <span class="progress-count">${count}</span>
      </div>
      ${PROJECTS.map((project) => {
        const cards = CARDS.filter((c) => c.project === project.id);
        return `<section class="progress-project" aria-label="${esc(project.name)}">
          <div class="ph">
            <h3 class="ph-name"><span class="dot" data-project-color="${project.color}"></span><span>${esc(project.name)}</span></h3>
            <a href="#" class="ph-link" data-what="Opens the project's chats">Chat</a>
            <a href="#" class="ph-link" data-what="Opens the project's Ideas page">Ideas<span class="ph-count">${project.ideas}</span></a>
          </div>
          ${cards.length === 0
            ? `<p class="progress-none">Nothing in progress.</p>`
            : `<ul class="progress-tiles">${cards.map(miniTile).join("")}</ul>`}
        </section>`;
      }).join("")}`;
  }

  function entry(e) {
    const card = CARDS.find((c) => c.id === e.card);
    const project = projectOf(card);
    return `<article class="entry" data-project-color="${project.color}">
      <div class="entry-top">
        <span class="entry-tag">${esc(e.tag)}</span>
        <span class="entry-title"><a href="#" data-what="Opens the card">${esc(card.title)}</a></span>
        <span class="entry-ago">${esc(e.ago)}</span>
      </div>
      <p class="entry-text">${esc(e.text)}</p>
      ${e.mockupLink ? `<p class="entry-app"><a href="#" data-what="Opens the mockup">Open the mockup ↗</a></p>` : ""}
      <div class="entry-actions">
        ${e.actions.map((a) => `<button type="button" class="button" data-compact ${a.primary ? 'data-variant="primary"' : ""} data-what="${esc(a.label)}">${esc(a.label)}</button>`).join("")}
        <a href="#" class="entry-link" data-secondary data-what="Opens the chat">Open the chat</a>
      </div>
    </article>`;
  }

  function renderList() {
    const shown = ENTRIES.slice(0, state.waiting).reverse();
    $("list").innerHTML = state.waiting === 0 ? `<p class="empty">${EMPTY_LINE}</p>` : shown.map(entry).join("");
    const pill = $("home-pill");
    pill.hidden = state.waiting === 0;
    pill.textContent = String(state.waiting);
  }

  // ── The comb ──────────────────────────────────────────────────────────────────────────────────────────────────────

  const host = $("comb");
  const page = $("page");
  let comb = null;
  let leaveTimer = null;

  const wantComb = () => state.waiting === 0 && state.animation;
  const leaveMs = () => window.HiveComb.parseTime(getComputedStyle(host).getPropertyValue("--comb-leave"));

  function dropComb() {
    if (leaveTimer !== null) clearTimeout(leaveTimer);
    leaveTimer = null;
    if (comb) comb.destroy();
    comb = null;
    host.hidden = true;
    host.removeAttribute("data-leaving");
  }

  function startComb() {
    dropComb();
    host.hidden = false;
    comb = window.HiveComb.createComb(host, $("comb-empty"), $("comb-live"), { still: state.reduce });
    page.setAttribute("data-comb", "");
  }

  /** Shows a new comb, or lets the current one go: faded out under the entries, or at once under Reduce motion. */
  function syncComb() {
    const showing = comb !== null && leaveTimer === null;
    if (wantComb() && !showing) {
      startComb();
    } else if (!wantComb() && showing) {
      page.removeAttribute("data-comb");
      if (state.reduce) {
        dropComb();
        return;
      }
      comb.setLeaving(true);
      host.setAttribute("data-leaving", "");
      leaveTimer = setTimeout(dropComb, leaveMs());
    }
  }

  // A click on bare background wakes a small cluster; a click on a tile, link, button or heading does its own thing.
  const OWN_CLICK = "a, button, input, select, textarea, label, h1, h2, h3, .mini, .entry, .mock-panel";
  document.addEventListener("click", (event) => {
    const own = event.target.closest(OWN_CLICK);
    if (own) {
      if (own.closest(".mock-panel")) return;
      event.preventDefault();
      const what = own.closest("[data-what]")?.getAttribute("data-what");
      toast(`${what ?? "Does what it does today"}. No cells.`);
      return;
    }
    if (!comb || leaveTimer !== null) return;
    if (!window.getSelection().isCollapsed) return;
    comb.click(event.clientX, event.clientY);
  });

  // ── Controls ──────────────────────────────────────────────────────────────────────────────────────────────────────

  let toastTimer = null;
  function toast(text) {
    const el = $("mock-toast");
    el.textContent = text;
    el.setAttribute("data-show", "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.removeAttribute("data-show"), 1600);
  }

  function seg(id, options, key, onChange) {
    const el = $(id);
    el.innerHTML = options.map(([value, label]) => `<button type="button" data-value="${value}">${label}</button>`).join("");
    const paint = () => el.querySelectorAll("button").forEach((b) => {
      b.setAttribute("aria-pressed", String(String(state[key]) === b.dataset.value));
    });
    el.addEventListener("click", (event) => {
      const b = event.target.closest("button");
      if (!b) return;
      const raw = b.dataset.value;
      state[key] = raw === "true" ? true : raw === "false" ? false : /^\d+$/.test(raw) ? Number(raw) : raw;
      paint();
      onChange();
      note();
    });
    paint();
  }

  function note() {
    const lines = [];
    if (state.waiting > 0) lines.push("Entries wait: no comb, and the header is solid as today.");
    else if (!state.animation) lines.push("Animation is off: no comb, and the header is solid.");
    else if (state.reduce) lines.push("Reduce motion: one still picture, no clicks.");
    else lines.push("Click bare background to wake a small cluster.");
    $("mock-note").textContent = lines.join(" ");
  }

  seg("mock-waiting", [["0", "None"], ["1", "One"], ["2", "Two"]], "waiting", () => {
    renderProgress();
    renderList();
    syncComb();
  });
  seg("mock-greys", [["fainter", "Fainter"], ["faint", "Faint"], ["today", "Today's"]], "greys", () => {
    document.documentElement.setAttribute("data-greys", state.greys);
    if (comb) comb.recolor();
  });
  seg("mock-header", [["clear", "Clear"], ["veil", "Veil"]], "header", () => {
    page.setAttribute("data-header", state.header);
  });
  seg("mock-theme", [["light", "Light"], ["dark", "Dark"]], "theme", () => {
    document.documentElement.setAttribute("data-theme", state.theme);
    if (comb) comb.recolor();
  });
  seg("mock-animation", [["true", "On"], ["false", "Off"]], "animation", syncComb);
  seg("mock-reduce", [["false", "Off"], ["true", "On"]], "reduce", () => {
    // Reduce motion turned on or off starts the comb over, as in the app.
    if (comb && leaveTimer === null) startComb();
  });

  $("mock-fold").addEventListener("click", () => {
    const panel = $("mock-panel");
    const folded = panel.toggleAttribute("data-folded");
    $("mock-fold").textContent = folded ? "Show" : "Hide";
    $("mock-fold").setAttribute("aria-expanded", String(!folded));
  });

  document.documentElement.setAttribute("data-theme", state.theme);
  page.setAttribute("data-header", state.header);
  renderProgress();
  renderList();
  note();
  syncComb();
})();
