// The mockup: made-up cards, every screen drawn from strings, and the controls. Nothing here is part of the app.
(function () {
  "use strict";

  const LANES = [
    ["ideas", "Ideas"], ["refine", "Refine"], ["mockup", "Mockup"], ["spec", "Spec"], ["plan", "Plan"],
    ["build", "Build"], ["check", "Check"], ["tryit", "Try it"], ["ship", "Ship"], ["done", "Done"],
  ];
  const HANDS_OFF = new Set(["plan", "build", "check", "ship"]);
  const laneName = (id) => LANES.find((l) => l[0] === id)[1];

  const SCREENS = [
    { group: "Phone, not paired yet" },
    { id: "pair", name: "Pair this phone" },
    { group: "Phone" },
    { id: "home", name: "Home" },
    { id: "home-menu", name: "Home · ☰ open" },
    { id: "newidea", name: "New idea" },
    { id: "card-refine", name: "Card · Refine, a question" },
    { id: "card-mockup", name: "Card · Mockup" },
    { id: "card-spec", name: "Card · Spec" },
    { id: "card-tryit", name: "Card · Try it" },
    { id: "card-lanes", name: "Card · lane list open" },
    { id: "card-menu", name: "Card · ☰ open" },
    { id: "chat", name: "Project chat" },
    { id: "board", name: "Board (fitted, not designed)" },
    { group: "On the Mac" },
    { id: "mac", name: "Settings · Other devices" },
  ];

  const NOTES = {
    pair: "What a phone sees until it's paired: nothing else of the hive answers it. Type <b>482913</b> and press Pair to go on; any other code shows the error.",
    home: "The header keeps Home's count, New idea and ☰. Entries read in full, buttons fill the width, and a question is answered right here. In progress, the column a wide window shows on the left, comes under the entries.",
    "home-menu": "☰ opens a sheet from the bottom, in thumb reach: Board, the Projects filter, the usage meter, then the pages the desktop ☰ holds.",
    newidea: "New idea, beside ☰ in the header, opens as a full sheet instead of a popover, so the keyboard never hides its buttons.",
    "card-refine": "Tabs for the two halves, with the dock at the bottom: the lane's actions and the reply box, on both tabs. The ● on a tab says something new waits there.",
    "card-mockup": "The Mockup tab has Open the mockup ↗ at full width; it opens in a new tab on the phone, through the same HTTPS and pairing. You comment by replying to the designer.",
    "card-spec": "The Spec tab starts with the review's state, then the spec. The band (project, title, lane) scrolls away; the tabs stay.",
    "card-tryit": "Try it's app link is the Mac's address over HTTPS, so it opens on the phone too. The dock holds your feedback box with Send back and Accept.",
    "card-lanes": "The ten lane pills don't fit a phone, so the band shows the thin strip and the lane's name. A tap lists the lanes: finished ones open their look-back.",
    "card-menu": "The card's ☰ adds what hovering the title shows on a wide window: the project, branch and path.",
    chat: "The chat list folds into the title: tap it to switch chats or start a new one. Make it an idea and Make it phases sit under the chat.",
    board: "Not a phone design: By project, one panel under another, tiles two across. By lane can't fit ten lanes in 390px, so it's greyed here with its reason.",
    mac: "The Mac's own page, on localhost as today. A new panel in Settings: where to open the hive, trusting the certificate once, the pairing code, and the paired devices with Unpair.",
  };

  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const state = {
    screen: "home",
    overlay: null,
    tab: "chat",
    theme: prefersDark ? "dark" : "light",
    picks: {},
    pairError: false,
    macCode: false,
    unpairAsk: null,
    unpaired: new Set(),
    fromHome: false,
  };

  const $ = (id) => document.getElementById(id);

  // ── Pieces ─────────────────────────────────────────────────────────────────────────────────────────────────────

  const MARK = (cls = "hive-mark") => `<svg class="${cls}" viewBox="0 0 32 32" aria-hidden="true">
    <polygon class="accent" points="16.00,2.63 22.06,6.13 22.06,13.13 16.00,16.63 9.94,13.13 9.94,6.13" stroke-width="1.5" stroke-linejoin="round"/>
    <polygon class="cell" points="8.64,15.38 14.70,18.88 14.70,25.88 8.64,29.38 2.58,25.88 2.58,18.88" stroke-width="1.5" stroke-linejoin="round"/>
    <polygon class="cell" points="23.36,15.38 29.42,18.88 29.42,25.88 23.36,29.38 17.30,25.88 17.30,18.88" stroke-width="1.5" stroke-linejoin="round"/></svg>`;

  const ICON_MENU = `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14"/></svg>`;
  const ICON_PLUS = `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>`;
  const ICON_CLOSE = `<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg>`;
  const ICON_LOCK = `<svg width="11" height="13" viewBox="0 0 11 13" aria-hidden="true"><rect x="0.5" y="5.5" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M2.5 5.5V4a3 3 0 0 1 6 0v1.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>`;
  const CHEVRON = `<span aria-hidden="true">▾</span>`;

  function strip(lane) {
    const at = LANES.findIndex((l) => l[0] === lane);
    return `<ol class="strip" aria-hidden="true">${LANES.map(([id], i) => {
      const status = i < at ? "past" : i === at ? "current" : "future";
      return `<li class="segment" data-status="${status}"${HANDS_OFF.has(id) ? " data-hands-off" : ""}></li>`;
    }).join("")}</ol>`;
  }

  const HOME_COUNT = 4;

  function header(current) {
    return `<header class="header">
      <a href="#" class="header-name" data-act="go:home">${MARK()}<span>Claude Hive</span></a>
      <a href="#" class="header-link" data-act="go:home"${current === "home" ? ' aria-current="page"' : ""} aria-label="Home, ${HOME_COUNT} waiting">Home<span class="pill">${HOME_COUNT}</span></a>
      <button type="button" class="button header-new" data-variant="primary" data-act="overlay:newidea">New idea</button>
      <button type="button" class="icon-button" aria-label="Menu" data-act="overlay:menu">${ICON_MENU}</button>
    </header>`;
  }

  function sheet(title, body, { full = false, form = false } = {}) {
    return `<div class="scrim" data-act="close"></div>
      <div class="sheet"${full ? " data-full" : ""} role="dialog" aria-label="${title}">
        <span class="grabber" aria-hidden="true"></span>
        <div class="sheet-head"><h2 class="sheet-title">${title}</h2>
          <button type="button" class="icon-button" data-variant="ghost" aria-label="Close" data-act="close">${ICON_CLOSE}</button></div>
        <div class="sheet-body"${form ? " data-form" : ""}>${body}</div>
      </div>`;
  }

  function mainMenu() {
    return sheet("Menu", `
      <a href="#" class="menu-item" data-act="go:board">Board</a>
      <button type="button" class="menu-item" data-act="toast:Opens the Projects filter: tick the projects to show, with Add project… at the end.">Projects shown<span class="menu-note">All projects ${CHEVRON}</span></button>
      <a href="#" class="meter-rows" data-act="toast:Opens the Usage page.">
        <span class="meter-row"><span class="meter-label">Session</span><svg class="usage-bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><rect class="usage-track" width="100" height="4"/><rect class="usage-fill" width="34" height="4"/></svg><span>34% <span class="meter-reset">· 2 h 10 min</span></span></span>
        <span class="meter-row"><span class="meter-label">Week</span><svg class="usage-bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><rect class="usage-track" width="100" height="4"/><rect class="usage-fill" width="61" height="4"/></svg><span>61% <span class="meter-reset">· 3 d</span></span></span>
      </a>
      <div class="menu-rule"></div>
      <a href="#" class="menu-item" data-act="toast:Opens Projects.">Projects</a>
      <a href="#" class="menu-item" data-act="toast:Opens Role prompts.">Role prompts</a>
      <a href="#" class="menu-item" data-act="toast:Opens Settings. Paired devices are listed on the Mac's Settings; see the last screen.">Settings</a>
      <p class="version">v0.1.0-96-g43dbc0d</p>`);
  }

  function newIdeaSheet() {
    return sheet("New idea", `
      <label class="field">Project
        <select class="control"><option>claude-hive</option><option>flux</option><option>atlas</option></select></label>
      <label class="field">Title
        <input class="control" type="text" placeholder="" value="Retry all from the phone" /></label>
      <label class="field">Idea
        <textarea class="control" placeholder="Two sentences is enough.">When the limit lifts while I'm out, I'd like to press Retry all from Home on the phone.</textarea></label>
      <label class="field">Waits for
        <select class="control"><option>Nothing</option><option>Pause hands-off lanes near the limit · Refine</option></select></label>
      <div class="button-row">
        <button type="button" class="button" data-variant="primary" data-act="added:Added to claude-hive's Ideas.">Add</button>
        <button type="button" class="button" data-act="added:Added and started: the card is in Refine.">Add &amp; start</button>
      </div>
      <p class="note">Add &amp; start adds the idea and sends it to Refine at once.</p>`, { full: true, form: true });
  }

  // ── Home ───────────────────────────────────────────────────────────────────────────────────────────────────────

  function questionCard(q) {
    return `<div class="question-card">
      <div class="question-legend"><span class="chip">${q.chip}</span><span class="question-text">${q.text}</span></div>
      <div class="options">${q.options.map((o) => {
        const pressed = state.picks[q.id] === o.label;
        return `<button type="button" class="option" aria-pressed="${pressed}" data-act="pick:${q.id}:${o.label}">
          <span class="option-label">${o.label}</span><span class="option-description">${o.description}</span></button>`;
      }).join("")}</div>
      <input class="free" type="text" placeholder="Or answer in your own words" aria-label="Your own words" />
      <div class="button-row">
        <button type="button" class="button" data-variant="primary"${state.picks[q.id] ? "" : " disabled"} data-act="answer:${q.id}">Send</button>
        <button type="button" class="button" data-act="toast:Chat about this: the question closes unanswered, and your words go to the session.">Chat about this</button>
      </div>
    </div>`;
  }

  const Q_LANES = {
    id: "lanes", chip: "Lanes", text: "Which lanes should hold back first once the 5-hour window passes 90%?",
    options: [
      { label: "Plan and Build", description: "The long turns. Check and the spec keeper still run, so built cards get through." },
      { label: "Every hands-off lane", description: "Nothing new starts until the window resets." },
      { label: "None, only warn", description: "The meter turns orange and Home says so; you decide." },
    ],
  };

  const Q_SITE = {
    id: "site", chip: "Existing printers", text: "Which site should the printers you have today get?",
    options: [
      { label: "Copenhagen", description: "Where most of them stand today." },
      { label: "None until you pick", description: "They keep today's defaults until a site is set." },
    ],
  };

  function entry({ color, tag, project, title, card, ago, body }) {
    return `<article class="entry" data-project-color="${color}">
      <div class="entry-top"><span class="tag">${tag}</span><span class="ago">${ago}</span></div>
      <p class="entry-title"><span class="entry-project">${project} ·</span> <a href="#" data-act="open:${card}">${title}</a></p>
      ${body}
    </article>`;
  }

  function mini(card) {
    return `<li><a href="#" class="mini" data-project-color="${card.color}" data-act="${card.open ? `open:${card.open}` : "toast:Opens the card."}">
      <span class="mini-title">${card.title}</span>
      <span class="mini-meta"><span class="mini-lane">${laneName(card.lane)}</span>${strip(card.lane)}
        ${card.needs ? `<span class="badge" data-tone="needs-you">●</span>` : `<span class="badge" data-tone="working">▶</span>`}</span>
    </a></li>`;
  }

  const PROGRESS = [
    { name: "claude-hive", color: "blue", ideas: 3, asks: false, cards: [
      { title: "Pause hands-off lanes near the limit", lane: "refine", needs: true, color: "blue", open: "card-refine" },
      { title: "Search Done cards by commit", lane: "spec", needs: true, color: "blue", open: "card-spec" },
      { title: "Archive sessions at Done", lane: "build", color: "blue" },
    ] },
    { name: "flux", color: "orange", ideas: 1, asks: true, cards: [
      { title: "Adjustable printer font size", lane: "mockup", needs: true, color: "orange", open: "card-mockup" },
      { title: "Label templates per printer", lane: "plan", color: "orange" },
    ] },
    { name: "atlas", color: "green", ideas: 2, asks: false, cards: [
      { title: "Export trips as GPX", lane: "tryit", needs: true, color: "green", open: "card-tryit" },
    ] },
  ];

  function homeScreen() {
    const entries = [
      entry({
        color: "orange", tag: "Mockup · ready", project: "flux", title: "Adjustable printer font size", card: "card-mockup", ago: "4 min",
        body: `<p>Mockup ready. Say Good, or reply to the designer.</p>
          <p class="app-link"><a href="#" data-act="toast:Opens the mockup in a new tab, through the hive's HTTPS address.">Open the mockup ↗</a></p>
          <div class="button-row">
            <button type="button" class="button" data-variant="primary" data-act="done:Good · keep in docs/mockups">Good · keep in docs/mockups</button>
            <button type="button" class="button" data-act="done:Good · don't keep">Good · don't keep</button>
            <a href="#" class="button" data-act="open:card-mockup">Open the chat</a>
          </div>`,
      }),
      entry({
        color: "blue", tag: "Refine · question", project: "claude-hive", title: "Pause hands-off lanes near the limit", card: "card-refine", ago: "12 min",
        body: `${questionCard(Q_LANES)}
          <div class="button-row" data-start><a href="#" class="button" data-act="open:card-refine">Open the card</a></div>`,
      }),
      entry({
        color: "blue", tag: "Spec · sign off", project: "claude-hive", title: "Search Done cards by commit", card: "card-spec", ago: "38 min",
        body: `<p>The review is fresh. Sign off, or reply to the spec writer.</p>
          <section class="what-you-get"><h3>What you get</h3><ul>
            <li>A search field at the top of Done, on the Board in both layouts</li>
            <li>A word finds cards by title, brief or spec; a commit hash, 7 characters or more, finds the card it landed as</li>
            <li>Results newest first, each opening the card's Done page</li></ul></section>
          <div class="button-row">
            <button type="button" class="button" data-act="done:Review">Review</button>
            <button type="button" class="button" data-act="done:Review &amp; sign off">Review &amp; sign off</button>
            <button type="button" class="button" data-variant="primary" data-act="done:Sign off">Sign off</button>
            <a href="#" class="button" data-act="open:card-spec">Open the chat</a>
          </div>`,
      }),
      entry({
        color: "green", tag: "Try it", project: "atlas", title: "Export trips as GPX", card: "card-tryit", ago: "1 h",
        body: `<p>Ready to try. The app is running, with a test guide.</p>
          <p class="app-link"><a href="#" data-act="toast:Opens the card's app on the phone: the Mac's address over HTTPS, behind the same pairing.">https://mje-mac.tail4a2b.ts.net:5213</a></p>
          <div class="button-row">
            <button type="button" class="button" data-variant="primary" data-act="done:Accept">Accept</button>
            <a href="#" class="button" data-act="open:card-tryit">Open the card</a>
          </div>`,
      }),
    ].join("");

    const progress = PROGRESS.map((p) => `<section class="progress-project" data-project-color="${p.color}">
      <div class="progress-heading"><span class="dot"></span><span class="progress-name">${p.name}</span>
        <a href="#" class="button" data-act="${p.name === "flux" ? "go:chat" : "toast:Opens the project's chat."}">${p.asks ? '<span class="chat-asks">●&nbsp;</span>' : ""}Chat</a>
        <a href="#" class="button" data-act="toast:Opens the project's Ideas page.">Ideas ${p.ideas}</a></div>
      <ul class="mini-list">${p.cards.map(mini).join("")}</ul>
    </section>`).join("");

    return `<div class="screen">${header("home")}
      <div class="scroll"><div class="page-pad">
        ${entries}
        <h2 class="section-title">In progress</h2>
        ${progress}
      </div></div>
      ${state.overlay === "menu" ? mainMenu() : ""}
      ${state.overlay === "newidea" ? newIdeaSheet() : ""}
    </div>`;
  }

  // ── Card page ──────────────────────────────────────────────────────────────────────────────────────────────────

  const msg = (from, label, html) => `<div class="msg" data-from="${from}"><span class="msg-label">${label}</span><div class="bubble" data-from="${from}">${html}</div></div>`;
  const note = (html) => `<p class="hive-note"><b>Hive:</b> ${html}</p>`;

  const CARDS = {
    "card-refine": {
      project: "claude-hive", color: "blue", title: "Pause hands-off lanes near the limit", lane: "refine", slug: "pause-hands-off-lanes-7d21c4", needs: true,
      chatTitle: "Product owner", laneTitle: "Brief", question: true,
      log: () => [
        msg("you", "You", "When the 5-hour window gets close, the hive should hold back the hands-off lanes before the limit hits."),
        msg("po", "Product owner", "<p>Got it: hold back hands-off work near the plan's 5-hour limit, so a limit never cuts a turn off halfway.</p><p>I've drafted the brief. One thing decides its shape:</p>"),
        questionCard(Q_LANES),
      ].join(""),
      lanePanels: () => `<section class="panel"><h2 class="panel-title">Brief</h2><div class="brief">
        <h3 class="brief-title">Pause hands-off lanes near the limit</h3>
        <div class="brief-section"><h4 class="brief-heading">Problem</h4><p>A hands-off turn that starts at 95% of the 5-hour window often hits the limit halfway, and waits for the reset with half its work done.</p></div>
        <div class="brief-section"><h4 class="brief-heading">Who it's for</h4><p>You, when several cards run at once.</p></div>
        <div class="brief-section"><h4 class="brief-heading">What done looks like</h4><ul class="brief-list">
          <li>Past 90% of the 5-hour window, new hands-off turns wait instead of starting</li>
          <li>A turn already running carries on</li>
          <li>The header's meter says the lanes are held, and why</li>
          <li>Retry all starts them at once</li></ul></div>
        <div class="brief-section"><h4 class="brief-heading">Out of scope</h4><ul class="brief-list"><li>The weekly window</li><li>Pacing chats</li></ul></div>
        <div class="brief-section"><h4 class="brief-heading">Open points</h4><ul class="brief-list"><li>Which lanes hold back first</li></ul></div>
      </div></section>`,
      dock: () => replyDock({
        actions: [["Good · on to Mockup", true], ["Good · skip to Spec", false]],
        placeholder: "Talk it over: the question stays unanswered",
      }),
    },
    "card-mockup": {
      project: "flux", color: "orange", title: "Adjustable printer font size", lane: "mockup", slug: "adjustable-printer-font-3c1a9e", needs: true,
      chatTitle: "Designer", laneTitle: "Mockup",
      log: () => [
        msg("you", "You", "Per printer, max 24."),
        msg("po", "Designer", "<p>I've made two pages: the printer settings with a Font size field, and the print dialog showing the size it will use.</p><p>Open the mockup to try them; the field takes 8 to 24.</p>"),
        msg("you", "You", "Make the preview bigger, it's hard to judge on the small label."),
        msg("po", "Designer", "Done: the preview now fills the dialog's width, at the label's real size. Reload the mockup's tab to see it."),
      ].join(""),
      lanePanels: () => `<section class="panel"><h2 class="panel-title">Mockup</h2><div class="mockup-panel">
          <a href="#" class="button mockup-open" data-variant="primary" data-act="toast:Opens settings.html in a new tab, through the hive's HTTPS address.">Open the mockup ↗</a>
          <p class="mockup-path">docs/mockups/adjustable-printer-font-3c1a9e/</p>
          <ul class="mockup-files"><li><a href="#" data-act="toast:Opens settings.html.">settings.html</a></li><li><a href="#" data-act="toast:Opens print-dialog.html.">print-dialog.html</a></li></ul>
        </div></section>
        <section class="panel"><h2 class="panel-title">Brief</h2><div class="brief">
          <h3 class="brief-title">Adjustable printer font size</h3>
          <div class="brief-section"><h4 class="brief-heading">What done looks like</h4><ul class="brief-list">
            <li>Each printer has its own font size, set in the printer's settings</li>
            <li>The size goes from 8 to 24</li>
            <li>The print dialog shows the size it will use</li></ul></div>
        </div></section>`,
      dock: () => replyDock({
        status: ["ready", "Mockup ready"],
        actions: [["Good · keep in docs/mockups", true], ["Good · don't keep", false]],
      }),
    },
    "card-spec": {
      project: "claude-hive", color: "blue", title: "Search Done cards by commit", lane: "spec", slug: "search-done-cards-by-commit-e0b5a2", needs: true,
      chatTitle: "Spec writer", laneTitle: "Spec",
      log: () => [
        msg("po", "Spec writer", "<p>The spec is written: <code>docs/specs/2026-12-02-search-done-cards-by-commit.md</code>.</p><p>It adds a search field to Done that matches a word in the title, brief or spec, or a commit hash through its Hive-Card trailer.</p>"),
        note("Review 1 found 2 decisions and 3 fixes."),
        msg("po", "Spec writer", "I've applied the 3 fixes. You answered both decisions: a partial hash matches from 7 characters, and results list newest first."),
        note("The review is fresh."),
      ].join(""),
      lanePanels: () => `<div class="review-state"><span class="review-line" data-review="fresh">The review is fresh</span><span class="reason">Review 1 read this text at 10:42.</span></div>
        <section class="panel"><h2 class="panel-title">Spec</h2><div class="spec">
          <h1>Search Done cards by commit</h1>
          <h2>What you get</h2>
          <ul><li>A search field at the top of Done, on the Board in both layouts</li>
            <li>A word finds cards by title, brief or spec; a commit hash, 7 characters or more, finds the card it landed as</li>
            <li>Results newest first, each opening the card's Done page</li></ul>
          <h2>How to verify</h2>
          <ul><li>Type <code>a3f9c21</code> into Done's search: the card that landed as that commit is the only result</li>
            <li>Type <code>usage</code>: every Done card with the word in its title, brief or spec, newest first</li></ul>
          <h2>Key decisions</h2>
          <ul><li>Partial hashes match from 7 characters (new)</li><li>Search runs on SQLite's full-text index (new)</li></ul>
          <h2>Technical design</h2>
          <p>A <code>cards_fts</code> table, filled at Done from the card's title, brief and spec, and the <code>Hive-Card:</code> trailer read back from the landed commit…</p>
        </div></section>`,
      dock: () => replyDock({
        status: ["ready", "Spec ready"],
        actions: [["Review", false], ["Review & sign off", false], ["Sign off", true]],
      }),
    },
    "card-tryit": {
      project: "atlas", color: "green", title: "Export trips as GPX", lane: "tryit", slug: "export-trips-as-gpx-91fd30", needs: true,
      chatTitle: "Your call", laneTitle: "Try it",
      log: () => `<div class="notes">
        <div><h3>Checked for you</h3><ul><li>All 4 How-to-verify checks passed</li><li>The GPX file validates against the 1.1 schema</li></ul></div>
        <div><h3>Check by hand</h3><ul><li>The file opens in your maps app</li><li>A trip with no points says so instead of exporting</li></ul></div>
        <div class="notes"><h3>Decided for you</h3>
          <div class="decided"><span class="decided-what">A track point every 5 s</span><span class="decided-alt">Instead of every recorded point</span></div>
          <div class="decided"><span class="decided-what">The file is named after the trip's date</span><span class="decided-alt">Instead of its title</span></div></div>
      </div>`,
      lanePanels: () => `<section class="panel"><h2 class="panel-title">Try it</h2><div class="notes">
        <div class="tryit-section"><h3 class="tryit-heading">The app</h3>
          <div class="button-row" data-start><button type="button" class="button" data-act="toast:Stops the card's app.">Stop</button><button type="button" class="button" data-act="toast:Restarts the card's app.">Restart</button></div>
          <div class="app-card"><div class="app-head"><span class="app-what">Web app</span><span class="badge" data-tone="done">Running</span></div>
            <a href="#" class="app-link" data-act="toast:Opens the app on the phone, through the hive's HTTPS and pairing.">https://mje-mac.tail4a2b.ts.net:5213</a></div>
        </div>
        <div class="tryit-section"><h3 class="tryit-heading">Test guide</h3><ol class="guide">
          <li>Open a trip from last week.</li><li>Press Export, then GPX.</li><li>Open the file in your maps app: the track follows the trip.</li><li>Open an empty trip and press Export: it says there's nothing to export.</li></ol></div>
      </div></section>`,
      dock: () => `<div class="dock">
        <textarea class="reply-box" rows="2" placeholder="What you found, if anything" aria-label="What you found" data-input="feedback"></textarea>
        <div class="button-row dock-actions">
          <button type="button" class="button" data-variant="primary" disabled data-send-back data-act="done:Send back">Send back</button>
          <button type="button" class="button" data-act="done:Accept">Accept</button>
        </div>
        <p class="reason" data-send-back-reason>Send back: write what you found first.</p>
      </div>`,
    },
  };

  function replyDock({ status, actions, placeholder = "Your reply" }) {
    return `<div class="dock" data-folds>
      ${status ? `<p class="dock-status" data-tone="${status[0]}">${status[1]}</p>` : ""}
      <div class="button-row dock-actions">${actions.map(([label, primary]) =>
        `<button type="button" class="button"${primary ? ' data-variant="primary"' : ""} data-act="done:${label}">${label.replace("&", "&amp;")}</button>`).join("")}</div>
      <div class="reply"><textarea class="reply-box" rows="${placeholder.length > 20 ? 2 : 1}" placeholder="${placeholder}" aria-label="Your reply"></textarea>
        <button type="button" class="button" data-variant="primary" data-act="toast:Sends your reply to the session.">Send</button></div>
    </div>`;
  }

  function band(card) {
    return `<div class="band" data-project-color="${card.color}">
      <div class="band-top"><span class="band-project"><span class="dot"></span>${card.project}</span>
        <button type="button" class="icon-button" data-variant="ghost" aria-label="Card menu" data-act="overlay:cardmenu">${ICON_MENU}</button></div>
      <h1 class="band-title">${card.title}</h1>
      <div class="band-lane">${strip(card.lane)}
        <button type="button" class="lane-button" data-act="overlay:lanes">${laneName(card.lane)} ${CHEVRON}</button>
        ${card.needs ? `<span class="badge" data-tone="needs-you">● needs you</span>` : `<span class="badge" data-tone="working">▶ working</span>`}</div>
    </div>`;
  }

  function laneSheet(card) {
    const at = LANES.findIndex((l) => l[0] === card.lane);
    return sheet("Lanes", `<ol class="lane-list">${LANES.map(([id, name], i) => {
      const status = i < at ? "past" : i === at ? "current" : "future";
      const act = status === "past" ? `toast:Opens the look-back at ${name}: its chat and what it produced, read-only.` : status === "current" ? "close" : "";
      const tag = status === "current" ? "a" : status === "past" ? "a" : "span";
      return `<li><${tag} ${tag === "a" ? 'href="#"' : ""} class="lane-item" data-status="${status}"${act ? ` data-act="${act}"` : ""}>${name}${status === "current" ? '<span class="menu-note">Now</span>' : ""}</${tag}></li>`;
    }).join("")}</ol>`);
  }

  function cardMenu(card) {
    return sheet("Card", `<dl class="card-details">
        <div class="card-details-row"><dt>Project</dt><dd>${card.project}</dd></div>
        <div class="card-details-row"><dt>Branch</dt><dd class="mono">hive/${card.slug}</dd></div>
        <div class="card-details-row"><dt>Path</dt><dd class="mono">~/work/${card.project}/.claude/worktrees/${card.slug}</dd></div>
      </dl>
      <div class="menu-rule"></div>
      <a href="#" class="menu-item" data-act="toast:Opens the card's History.">History</a>
      <a href="#" class="menu-item" data-act="toast:Opens the card's Sessions.">Sessions<span class="menu-note">4</span></a>
      <a href="#" class="menu-item" data-act="toast:Opens the card's Tokens.">Tokens<span class="menu-note">$3.12</span></a>
      <div class="menu-rule"></div>
      <button type="button" class="menu-item" data-danger data-act="toast:Delete card asks first, as today.">Delete card</button>`);
  }

  function cardScreen(id) {
    const card = CARDS[id];
    const onChat = state.tab === "chat";
    const dotOnChat = !onChat && card.question;
    const body = `${band(card)}
      <div class="tabs-sticky">
        <div class="tabs" role="tablist">
          <button type="button" class="tab" role="tab" aria-selected="${onChat}" data-act="tab:chat">${card.chatTitle}${dotOnChat ? '<span class="tab-new" aria-label="A question waits"></span>' : ""}</button>
          <button type="button" class="tab" role="tab" aria-selected="${!onChat}" data-act="tab:lane">${card.laneTitle}</button>
        </div>
      </div>
      <div class="tab-pane">${onChat ? `<div class="log">${card.log()}</div>` : card.lanePanels()}</div>`;
    return `<div class="screen">${header("card")}
      <div class="scroll" id="scroll">${body}</div>
      ${card.dock()}
      ${state.overlay === "lanes" ? laneSheet(card) : ""}
      ${state.overlay === "cardmenu" ? cardMenu(card) : ""}
      ${state.overlay === "menu" ? mainMenu() : ""}
      ${state.overlay === "newidea" ? newIdeaSheet() : ""}
    </div>`;
  }

  // ── Project chat ───────────────────────────────────────────────────────────────────────────────────────────────

  function chatScreen() {
    const chats = sheet("flux · Chats", `
      <button type="button" class="menu-item chat-item" data-current data-act="close">Printer profiles per site<span class="chat-item-when">● A question waits · 2 min</span></button>
      <button type="button" class="menu-item chat-item" data-act="toast:Opens that chat.">Label template cleanup<span class="chat-item-when">Yesterday</span></button>
      <button type="button" class="menu-item chat-item" data-act="toast:Opens that chat.">Why does Aarhus print twice?<span class="chat-item-when">28 Nov</span></button>
      <div class="menu-rule"></div>
      <div class="menu-new"><button type="button" class="button" data-act="toast:Opens a new chat for flux.">New chat</button></div>`);
    return `<div class="screen">${header("chat")}
      <div class="chat-bar" data-project-color="orange">
        <button type="button" class="chat-picker" data-act="overlay:chats">
          <span class="chat-picker-project"><span class="dot"></span>flux · Chat</span>
          <span class="chat-picker-title">Printer profiles per site ${CHEVRON}</span></button>
        <button type="button" class="icon-button" aria-label="New chat" data-act="toast:Opens a new chat for flux.">${ICON_PLUS}</button>
      </div>
      <div class="scroll"><div class="tab-pane">
        <div class="log">
          ${msg("you", "You", "Could each site have its own printer defaults? Copenhagen uses 62 mm labels, Aarhus 29 mm.")}
          ${msg("po", "Claude", "<p>Yes. Today printer settings live per printer in <code>printers.json</code>, with no idea of a site. Two ways:</p><ul><li>A site field on each printer, with defaults per site</li><li>Profiles you pick for each print job</li></ul>")}
          ${msg("you", "You", "The first. Profiles feel heavier than we need.")}
          ${msg("po", "Claude", "Then it's a site field and a table of defaults per site. Before I sum it up:")}
          ${questionCard(Q_SITE)}
        </div>
        <div class="button-row">
          <button type="button" class="button" data-act="toast:Make it an idea: the chat drafts a title and text for you to edit, then Add or Add &amp; start.">Make it an idea</button>
          <button type="button" class="button" data-act="toast:Make it phases: one idea per phase the chat settled, each waiting for the one before.">Make it phases</button>
        </div>
      </div></div>
      <div class="dock"><div class="reply"><textarea class="reply-box" rows="2" placeholder="Talk it over: the question stays unanswered" aria-label="Your message"></textarea>
        <button type="button" class="button" data-variant="primary" data-act="toast:Sends your message to the chat.">Send</button></div></div>
      ${state.overlay === "chats" ? chats : ""}
      ${state.overlay === "menu" ? mainMenu() : ""}
      ${state.overlay === "newidea" ? newIdeaSheet() : ""}
    </div>`;
  }

  // ── Board ──────────────────────────────────────────────────────────────────────────────────────────────────────

  function boardScreen() {
    const tile = (t, color) => `<a href="#" class="tile" data-project-color="${color}" data-act="${t.open ? `open:${t.open}` : "toast:Opens the card."}">
      <span class="tile-lane">${laneName(t.lane)}</span><span class="tile-title">${t.title}</span>
      ${t.needs ? `<span class="badge" data-tone="needs-you">● needs you</span>` : `<span class="badge" data-tone="working">▶ working</span>`}</a>`;
    const panels = PROGRESS.map((p) => `<section class="project-panel" data-project-color="${p.color}">
      <div class="project-panel-head"><span class="dot"></span>${p.name}<span class="menu-note">${p.ideas} ideas · ${p.cards.length} in progress</span></div>
      <div class="tile-grid">${p.cards.map((t) => tile(t, p.color)).join("")}</div>
      <input class="free" type="text" placeholder="New idea for ${p.name}" aria-label="New idea for ${p.name}" />
    </section>`).join("");
    return `<div class="screen">${header("board")}
      <div class="scroll"><div class="page-pad">
        <div class="board-summary"><span class="muted">3 projects · 4 wait for you</span>
          <div class="seg"><button type="button" aria-pressed="true">By project</button><button type="button" disabled title="By lane needs a wider window">By lane</button></div></div>
        <p class="reason">By lane needs a wider window.</p>
        ${panels}
      </div></div>
      ${state.overlay === "menu" ? mainMenu() : ""}
      ${state.overlay === "newidea" ? newIdeaSheet() : ""}
    </div>`;
  }

  // ── Pairing ────────────────────────────────────────────────────────────────────────────────────────────────────

  function pairScreen() {
    return `<div class="screen"><div class="scroll"><div class="pair">
      <span class="pair-brand">${MARK()}Claude Hive</span>
      <h1>Pair this phone</h1>
      <p>On your Mac, open the hive's Settings and press <b>Pair a device</b>. Type the code it shows.</p>
      <label class="field">Code
        <input class="code-input" id="pair-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" /></label>
      <label class="field">Name this device
        <input class="control" type="text" value="iPhone" /></label>
      ${state.pairError ? `<p class="error-line" role="alert">That code didn't match, or it ran out. Press Pair a device on the Mac for a new one.</p>` : ""}
      <button type="button" class="button" data-variant="primary" data-act="pair">Pair</button>
      <div class="cert-line"><b>Safari warned about the certificate?</b>
        <span>Install the hive's certificate once, then turn on full trust for it in Settings → General → About → Certificate Trust Settings.</span>
        <a href="#" data-act="toast:Downloads the hive's certificate as a profile for iOS to install.">Install the certificate</a></div>
    </div></div></div>`;
  }

  // ── The Mac's Settings ─────────────────────────────────────────────────────────────────────────────────────────

  function qr() {
    // A made-up pattern: it only stands for the code that opens the address.
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const cells = [];
    const N = 25;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const inF = (x < 7 && y < 7) || (x > 17 && y < 7) || (x < 7 && y > 17);
      if (inF) {
        const lx = x > 17 ? x - 18 : x, ly = y > 17 ? y - 18 : y;
        const ring = lx === 0 || lx === 6 || ly === 0 || ly === 6 || (lx >= 2 && lx <= 4 && ly >= 2 && ly <= 4);
        if (ring) cells.push([x, y]);
      } else if (rnd() > 0.52) cells.push([x, y]);
    }
    return `<svg class="qr" viewBox="0 0 ${N} ${N}" shape-rendering="crispEdges" aria-label="QR code for the Tailscale address">${cells.map(([x, y]) => `<rect x="${x}" y="${y}" width="1" height="1"/>`).join("")}</svg>`;
  }

  function macScreen() {
    const devices = [
      { id: "iphone", name: "iPhone", meta: "Paired 2 Dec 2026 · last seen 3 min ago, over Tailscale" },
      { id: "ipad", name: "iPad", meta: "Paired 28 Nov 2026 · last seen 4 days ago, over Wi-Fi" },
    ].filter((d) => !state.unpaired.has(d.id));
    const deviceRows = devices.length
      ? devices.map((d) => state.unpairAsk === d.id
        ? `<li class="device"><div class="confirm-row"><span>Unpair ${d.name}? It's refused from now on, until it pairs again.</span>
            <button type="button" class="button" data-variant="primary" data-act="unpair-yes:${d.id}">Unpair</button>
            <button type="button" class="button" data-act="unpair-no">Cancel</button></div></li>`
        : `<li class="device"><div class="device-text"><span class="device-name">${d.name}</span><span class="device-meta">${d.meta}</span></div>
            <button type="button" class="button" data-act="unpair:${d.id}">Unpair</button></li>`).join("")
      : `<li class="device"><span class="muted">No paired devices.</span></li>`;
    const pairing = state.macCode
      ? `<div class="pair-code"><span class="pair-code-digits">482 913</span>
          <span class="pair-code-note">Type this code on the device. It works once, for the next 4:52.</span>
          <button type="button" class="button" data-act="mac-cancel">Cancel</button></div>`
      : `<div><button type="button" class="button" data-variant="primary" data-act="mac-pair">Pair a device</button></div>`;
    return `<div class="mac">
      <header class="mac-header">
        <a href="#" class="header-name">${MARK()}<span>Claude Hive</span></a>
        <a href="#" class="header-link">Home<span class="pill">4</span></a><a href="#" class="header-link">Board</a>
        <span class="spacer"></span>
        <span class="version">v0.1.0-96-g43dbc0d</span>
        <button type="button" class="button" data-variant="primary">New idea</button>
        <button type="button" class="icon-button" aria-label="Menu">${ICON_MENU}</button>
      </header>
      <main class="mac-main">
        <h1>Settings</h1>
        <section class="panel"><h2 class="panel-title">Theme</h2><p class="muted">Light, Dark or Match system, as today.</p></section>
        <section class="panel"><h2 class="panel-title">Other devices</h2>
          <div class="mac-sub"><h3>Open the hive on your phone</h3>
            <div class="devices-grid">
              <div class="addr-wrap">
                <ul class="addr-list">
                  <li class="addr"><span class="addr-kind">Tailscale</span><code>https://mje-mac.tail4a2b.ts.net:4317</code><button type="button" class="button" data-act="toast:Copied.">Copy</button></li>
                  <li class="addr"><span class="addr-kind">Wi-Fi</span><code>https://192.168.1.24:4317</code><button type="button" class="button" data-act="toast:Copied.">Copy</button></li>
                </ul>
                <p class="note">Over HTTPS, with the hive's own certificate. This Mac's page stays on http://localhost:4317 and needs no pairing.</p>
              </div>
              <div>${qr()}<p class="qr-note">Tailscale address</p></div>
            </div>
          </div>
          <div class="mac-sub"><h3>Trust the certificate once</h3>
            <ol class="steps-list">
              <li>Open the address on the phone. Safari warns about the certificate: tap <b>Show Details</b>, then <b>visit this website</b>.</li>
              <li>On the pairing page, tap <b>Install the certificate</b>, then install it in Settings → General → VPN &amp; Device Management.</li>
              <li>Turn on full trust for "Claude Hive" in Settings → General → About → Certificate Trust Settings.</li>
            </ol>
            <p class="note">Made 2 Dec 2026 on this Mac, valid until 2 Dec 2028. It names the addresses above.</p>
          </div>
          <div class="mac-sub"><h3>Pair a device</h3>
            <p class="muted">A device that isn't this Mac must pair once with a code from here. Until then, the hive refuses it everything but the pairing page.</p>
            ${pairing}
          </div>
          <div class="mac-sub"><h3>Paired devices</h3><ul class="device-list">${deviceRows}</ul></div>
        </section>
        <section class="panel"><h2 class="panel-title">How</h2>
          <p><b>Stay quiet while the hive's page is in front of you</b> — only this Mac's page counts; a phone with the hive open doesn't silence the Mac's notifications.</p></section>
      </main>
    </div>`;
  }

  // ── Frame and controls ─────────────────────────────────────────────────────────────────────────────────────────

  function screenHtml() {
    switch (state.screen) {
      case "pair": return pairScreen();
      case "home": return homeScreen();
      case "chat": return chatScreen();
      case "board": return boardScreen();
      default: return cardScreen(state.screen);
    }
  }

  function render() {
    document.documentElement.dataset.theme = state.theme;
    const frame = $("frame");
    if (state.screen === "mac") {
      frame.className = "window";
      frame.innerHTML = `<div class="window-bar"><span class="window-dots"><span></span><span></span><span></span></span><span class="window-url">localhost:4317/settings</span></div>
        <div class="window-body">${macScreen()}</div>`;
    } else {
      frame.className = "phone";
      frame.innerHTML = `<div class="phone-screen">
        <div class="status-bar"><span>9:41</span><span class="status-icons">▂▄▆ 5G ▭</span></div>
        <div class="address-bar">${ICON_LOCK}<span>mje-mac.tail4a2b.ts.net</span></div>
        <div class="app-area">${screenHtml()}</div>
        <div class="home-bar"></div></div>`;
    }
    renderControls();
  }

  function seg(id, options, key) {
    $(id).innerHTML = options.map(([value, label]) =>
      `<button type="button" aria-pressed="${state[key] === value}" data-ctl="${key}:${value}">${label}</button>`).join("");
  }

  function currentScreenId() {
    if (state.screen === "home" && state.overlay === "menu") return "home-menu";
    if (state.screen === "home" && state.overlay === "newidea") return "newidea";
    if (state.screen === "card-mockup" && state.overlay === "cardmenu") return "card-menu";
    if (state.screen === "card-mockup" && state.overlay === "lanes") return "card-lanes";
    return state.screen;
  }

  function renderControls() {
    const current = currentScreenId();
    $("mock-screens").innerHTML = SCREENS.map((s) => s.group
      ? `<li class="mock-sub">${s.group}</li>`
      : `<li><button type="button" aria-pressed="${s.id === current}" data-screen="${s.id}">${s.name}</button></li>`).join("");
    seg("mock-theme", [["light", "Light"], ["dark", "Dark"]], "theme");
    $("mock-note").innerHTML = NOTES[current] || "";
  }

  function pickScreen(id) {
    state.overlay = null;
    state.tab = "chat";
    state.fromHome = false;
    if (id === "home-menu") { state.screen = "home"; state.overlay = "menu"; }
    else if (id === "newidea") { state.screen = "home"; state.overlay = "newidea"; }
    else if (id === "card-menu") { state.screen = "card-mockup"; state.overlay = "cardmenu"; }
    else if (id === "card-lanes") { state.screen = "card-mockup"; state.overlay = "lanes"; }
    else state.screen = id;
    if (id === "card-spec" || id === "card-tryit") state.tab = id === "card-spec" ? "lane" : "chat";
    render();
  }

  let toastTimer;
  function toast(text) {
    const t = $("mock-toast");
    t.innerHTML = text;
    t.dataset.show = "";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => delete t.dataset.show, 2800);
  }

  document.addEventListener("click", (event) => {
    const screenBtn = event.target.closest("[data-screen]");
    if (screenBtn) { pickScreen(screenBtn.dataset.screen); return; }
    const ctl = event.target.closest("[data-ctl]");
    if (ctl) {
      const [key, value] = ctl.dataset.ctl.split(":");
      state[key] = value;
      render();
      return;
    }
    const el = event.target.closest("[data-act]");
    if (!el || el.disabled) return;
    event.preventDefault();
    const act = el.dataset.act;
    const [verb, ...rest] = act.split(":");
    const arg = rest.join(":");
    switch (verb) {
      case "go":
        state.overlay = null; state.screen = arg; state.tab = "chat"; state.fromHome = false; render(); break;
      case "open":
        state.fromHome = state.screen === "home"; state.overlay = null; state.screen = arg; state.tab = "chat"; render();
        break;
      case "overlay":
        state.overlay = arg; render(); break;
      case "close":
        state.overlay = null; render(); break;
      case "tab":
        state.tab = arg; render(); $("scroll") && ($("scroll").scrollTop = 0); break;
      case "toast":
        toast(arg); break;
      case "pick":
        { const [q, ...label] = arg.split(":"); state.picks[q] = label.join(":"); render(); }
        break;
      case "answer":
        toast(`Sends “${state.picks[arg]}” to the session that asked.`); break;
      case "done":
        if (state.screen === "home") toast(`${arg}: the entry leaves Home, and the next one moves up.`);
        else if (state.fromHome) { toast(`${arg}, then back to Home: the next thing waiting is one glance away.`); state.screen = "home"; state.overlay = null; render(); }
        else toast(`${arg}: the card moves on, as on a wide window.`);
        break;
      case "added":
        state.overlay = null; render(); toast(arg); break;
      case "pair":
        if (($("pair-code").value || "").replace(/\s/g, "") === "482913") { state.pairError = false; state.screen = "home"; render(); toast("Paired. The phone keeps its token from now on."); }
        else { state.pairError = true; render(); }
        break;
      case "mac-pair": state.macCode = true; render(); break;
      case "mac-cancel": state.macCode = false; render(); break;
      case "unpair": state.unpairAsk = arg; render(); break;
      case "unpair-no": state.unpairAsk = null; render(); break;
      case "unpair-yes": state.unpaired.add(arg); state.unpairAsk = null; render(); toast("Unpaired. Its next request is refused."); break;
      default: break;
    }
  });

  // Send back stays greyed until you've written what you found, as on a wide window.
  document.addEventListener("input", (event) => {
    if (event.target.dataset.input !== "feedback") return;
    const filled = event.target.value.trim().length > 0;
    const button = document.querySelector("[data-send-back]");
    const reason = document.querySelector("[data-send-back-reason]");
    if (button) button.disabled = !filled;
    if (reason) reason.hidden = filled;
  });

  render();
})();
