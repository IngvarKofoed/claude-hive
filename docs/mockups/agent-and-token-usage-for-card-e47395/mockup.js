// Mockup only: draws the header, the card page's ☰ menu and the Tokens page from data.js.
(function () {
  var params = new URLSearchParams(location.search);
  var scenario = ["check", "done", "old"].indexOf(params.get("w")) >= 0 ? params.get("w") : "check";
  var page = document.body.getAttribute("data-page");
  var lanes = scenario === "check" ? window.LANES_CHECK : scenario === "old" ? window.LANES_OLD : window.LANES_DONE;
  var P = window.PRICES;
  var q = "?w=" + scenario;

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function el(id) {
    return document.getElementById(id);
  }

  // ---------- Numbers ----------
  function zero() {
    return { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, dollars: 0, byModel: {} };
  }
  function add(into, model, u) {
    var p = P[model];
    var d = (u[0] * p.input + u[1] * p.cacheWrite + u[2] * p.cacheRead + u[3] * p.output) / 1e6;
    into.input += u[0];
    into.cacheWrite += u[1];
    into.cacheRead += u[2];
    into.output += u[3];
    into.dollars += d;
    var m = into.byModel[model] || (into.byModel[model] = { tokens: 0, dollars: 0 });
    m.tokens += u[0] + u[1] + u[2] + u[3];
    m.dollars += d;
  }
  function rowSum(row) {
    var s = zero();
    if (row.running || row.notRecorded) return s;
    Object.keys(row.usage).forEach(function (m) { add(s, m, row.usage[m]); });
    return s;
  }
  function merge(into, s) {
    into.input += s.input;
    into.cacheWrite += s.cacheWrite;
    into.cacheRead += s.cacheRead;
    into.output += s.output;
    into.dollars += s.dollars;
    Object.keys(s.byModel).forEach(function (m) {
      var t = into.byModel[m] || (into.byModel[m] = { tokens: 0, dollars: 0 });
      t.tokens += s.byModel[m].tokens;
      t.dollars += s.byModel[m].dollars;
    });
  }
  function total(s) {
    return s.input + s.cacheWrite + s.cacheRead + s.output;
  }
  function tokens(n) {
    if (n < 1000) return String(n);
    if (n < 1e6) return (n < 1e4 ? (n / 1000).toFixed(1) : Math.round(n / 1000)) + "k";
    return (n / 1e6).toFixed(n < 1e7 ? 2 : 1) + "M";
  }
  function exact(n) {
    return n.toLocaleString("en-US") + " tokens";
  }
  function dollars(x) {
    return "$" + x.toFixed(2);
  }
  // "≈ $1.34", or "< $0.01" for a sliver.
  function approx(x) {
    return x > 0 && x < 0.01 ? "< $0.01" : "≈ " + dollars(x);
  }

  // Every round's and lane's sums, and the card's.
  var card = zero();
  var counts = { running: 0, notRecorded: 0, subagents: 0, roundsNotRecorded: [] };
  lanes.forEach(function (lane) {
    lane.sum = zero();
    lane.running = 0;
    lane.notRecorded = 0;
    lane.rows = 0;
    lane.rounds.forEach(function (round, i) {
      round.n = i + 1;
      round.sum = zero();
      round.running = 0;
      round.notRecorded = 0;
      round.rows.forEach(function (row) {
        row.sum = rowSum(row);
        merge(round.sum, row.sum);
        lane.rows++;
        if (row.sub) counts.subagents++;
        if (row.running) round.running++;
        if (row.notRecorded) round.notRecorded++;
      });
      merge(lane.sum, round.sum);
      lane.running += round.running;
      lane.notRecorded += round.notRecorded;
      counts.running += round.running;
      if (round.notRecorded) counts.roundsNotRecorded.push(lane.lane + " round " + round.n);
    });
    merge(card, lane.sum);
    counts.notRecorded += lane.notRecorded;
  });
  var sessionCount = scenario === "check" ? 11 : 14;

  // ---------- Mockup bar ----------
  var bar = el("mock-bar");
  if (bar) {
    var here = page === "tokens" ? "tokens.html" : "card.html";
    function seg(w, label) {
      return '<a href="' + here + "?w=" + w + '"' + (w === scenario ? ' aria-current="true"' : "") + ">" + label + "</a>";
    }
    bar.className = "mock-bar";
    bar.innerHTML =
      '<span class="mock-tag">Mockup</span>' +
      '<span class="mock-group"><span class="mock-label">The card</span><span class="mock-seg">' +
      seg("check", "In Check, turns running") +
      seg("done", "Done") +
      seg("old", "Done, began before tokens were counted") +
      "</span></span>" +
      '<span class="mock-group"><span class="mock-label">Page</span><span class="mock-seg">' +
      '<a href="card.html' + q + '"' + (page === "card" ? ' aria-current="true"' : "") + ">Card</a>" +
      '<a href="tokens.html' + q + '"' + (page === "tokens" ? ' aria-current="true"' : "") + ">Tokens</a>" +
      "</span></span>";
  }

  // ---------- Header, as in the app ----------
  var header = el("header");
  if (header) {
    header.className = "header";
    header.innerHTML =
      '<a href="#" class="header-name">Claude Hive</a>' +
      '<nav aria-label="Main" class="nav"><a href="#" class="nav-link">Board</a>' +
      '<a href="#" class="nav-link" aria-label="For you, 2 waiting">For you <span class="pill">2</span></a></nav>' +
      '<button type="button" class="button filter">All projects ' +
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg></button>' +
      '<span class="header-version">v0.1.0-64-g1c43684</span>' +
      '<a href="#" class="meter" aria-label="Session 6%, week 1%">' +
      '<span class="meter-window"><span class="meter-label">Session</span><span class="meter-bar"><span class="meter-fill" style="width:6%"></span></span><span class="meter-percent">6%</span></span>' +
      '<span class="meter-window"><span class="meter-label">Week</span><span class="meter-bar"><span class="meter-fill" style="width:1%"></span></span><span class="meter-percent">1%</span></span></a>' +
      '<button type="button" class="button" data-variant="primary">New idea</button>' +
      '<button type="button" class="menu-button" aria-label="More">' + burger() + "</button>";
  }
  function burger() {
    return '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14"/></svg>';
  }

  // ---------- A small note for links the mockup doesn't follow ----------
  var toastTimer;
  function toast(text) {
    var t = el("mock-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "mock-toast";
      t.className = "mock-toast";
      t.setAttribute("role", "status");
      document.body.appendChild(t);
    }
    t.textContent = "Mockup: " + text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest("[data-toast]");
    if (!a) return;
    e.preventDefault();
    toast(a.getAttribute("data-toast"));
  });

  // Links back to the card keep the scenario.
  Array.prototype.forEach.call(document.querySelectorAll("[data-keep-w]"), function (a) {
    a.setAttribute("href", a.getAttribute("href") + q);
  });

  if (page === "card") drawCard();
  if (page === "tokens") drawTokens();

  // ---------- The card page ----------
  function drawCard() {
    var names = ["Ideas", "Refine", "Mockup", "Spec", "Plan", "Build", "Check", "Try it", "Ship", "Done"];
    var current = scenario === "check" ? "Check" : "Done";
    var ci = names.indexOf(current);
    el("steps").innerHTML = names
      .map(function (n, i) {
        if (i < ci) return '<li class="step" data-status="past"><a href="#" data-toast="Looks back at ' + n + '.">✓ ' + n + "</a></li>";
        if (i === ci) return '<li class="step" data-status="current" aria-current="step">● ' + n + "</li>";
        return '<li class="step" data-status="future">' + n + "</li>";
      })
      .join("");
    el("badge").hidden = scenario !== "check";
    el("lane-check").hidden = scenario !== "check";
    el("lane-done").hidden = scenario === "check";
    el("delete-question").textContent =
      scenario === "check"
        ? "Delete this card? Its worktree and the branch hive/adjustable-printer-font-size-3b81c0 are removed, and its history is deleted. Work that isn't on main is lost."
        : "Delete this card's history? Its commit on main stays.";

    // The ☰ menu: Sessions, Tokens, Delete card.
    var wrap = el("card-menu");
    var button = wrap.querySelector(".menu-button");
    var list = el("card-menu-list");
    el("menu-sessions").textContent = sessionCount;
    el("menu-tokens").textContent = approx(card.dollars);
    function setOpen(open) {
      list.hidden = !open;
      button.setAttribute("aria-expanded", open ? "true" : "false");
    }
    button.addEventListener("click", function () { setOpen(list.hidden); });
    document.addEventListener("mousedown", function (e) {
      if (!wrap.contains(e.target)) setOpen(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (!list.hidden) {
        setOpen(false);
        button.focus();
      } else if (!el("delete-panel").hidden) {
        el("delete-panel").hidden = true;
      }
    });
    el("menu-delete").addEventListener("click", function () {
      setOpen(false);
      el("delete-panel").hidden = false;
    });
    el("delete-cancel").addEventListener("click", function () {
      el("delete-panel").hidden = true;
    });
    el("delete-confirm").addEventListener("click", function () {
      toast("Deletes the card and goes back to the board.");
    });
    if (params.get("menu") === "1") setOpen(true);
  }

  // ---------- The Tokens page ----------
  function drawTokens() {
    var noted = counts.roundsNotRecorded;
    var models = Object.keys(card.byModel).sort(function (a, b) { return card.byModel[b].dollars - card.byModel[a].dollars; });

    var totalNote = "";
    if (counts.running) {
      totalNote =
        '<p class="total-note" data-tone="working">▶ ' + counts.running + " turns are running in Check round 2. Their tokens are counted when they end.</p>";
    } else if (counts.notRecorded) {
      totalNote =
        '<p class="total-note">Not recorded: ' + esc(listText(lanesWithGaps())) +
        ". They ran before the hive counted tokens, so the card used more than this.</p>";
    }

    el("total").innerHTML =
      '<div class="total">' +
      '<div class="total-main">' +
      '<span class="total-label">This card' + (counts.notRecorded ? ", what was recorded" : counts.running ? ", so far" : "") + "</span>" +
      '<span class="total-figure">' + approx(card.dollars) + "</span>" +
      '<span class="total-sub" title="' + exact(total(card)) + '">' + tokens(total(card)) + " tokens · " + sessionCount + " sessions · " +
      counts.subagents + " subagents</span>" +
      "</div>" +
      '<div class="kinds">' +
      kind("Input", card.input) +
      kind("Cache write", card.cacheWrite) +
      kind("Cache read", card.cacheRead) +
      kind("Output", card.output) +
      "</div>" +
      totalNote +
      "</div>" +
      '<p class="models"><span class="models-label">By model</span>' +
      models
        .map(function (m) {
          var b = card.byModel[m];
          return '<span class="model-share" title="' + exact(b.tokens) + '"><strong>' + P[m].name + "</strong> " + approx(b.dollars) + " · " + tokens(b.tokens) + "</span>";
        })
        .join("") +
      "</p>";

    el("lanes").innerHTML = lanes.map(drawLane).join("");

    el("prices-body").innerHTML =
      "<p>The hive works out dollars from each turn's tokens and its own table of API list prices, per million tokens. " +
      "Your subscription isn't billed per token: this is what the same work would cost on the API. The table lives in the hive's code and was last updated on " +
      window.PRICES_UPDATED + ".</p>" +
      '<table class="price-table"><thead><tr><th>Model</th><th>Input</th><th>Cache write</th><th>Cache read</th><th>Output</th></tr></thead><tbody>' +
      Object.keys(P)
        .map(function (m) {
          var p = P[m];
          return "<tr><td>" + p.name + ' <span class="muted">' + p.id + "</span></td><td>$" + p.input.toFixed(2) + "</td><td>$" + p.cacheWrite.toFixed(2) +
            "</td><td>$" + p.cacheRead.toFixed(2) + "</td><td>$" + p.output.toFixed(2) + "</td></tr>";
        })
        .join("") +
      "</tbody></table>";
  }

  function lanesWithGaps() {
    var out = [];
    lanes.forEach(function (lane) {
      if (!lane.notRecorded) return;
      var whole = lane.rounds.every(function (r) { return r.rows.length === 0 || r.notRecorded === r.rows.length; });
      if (whole) out.push(lane.lane);
      else lane.rounds.forEach(function (r) { if (r.notRecorded) out.push(lane.lane + " round " + r.n); });
    });
    return out;
  }
  function listText(items) {
    if (items.length < 2) return items.join("");
    return items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
  }

  function kind(label, n) {
    return '<div class="kind" title="' + exact(n) + '"><span class="kind-label">' + label + '</span><span class="kind-value">' + tokens(n) + "</span></div>";
  }

  function nums(s, dash) {
    if (dash) return '<td>–</td><td>–</td><td>–</td><td>–</td><td>–</td><td class="dollars">–</td>';
    return (
      '<td title="' + exact(s.input) + '">' + tokens(s.input) + "</td>" +
      '<td title="' + exact(s.cacheWrite) + '">' + tokens(s.cacheWrite) + "</td>" +
      '<td title="' + exact(s.cacheRead) + '">' + tokens(s.cacheRead) + "</td>" +
      '<td title="' + exact(s.output) + '">' + tokens(s.output) + "</td>" +
      '<td title="' + exact(total(s)) + '">' + tokens(total(s)) + "</td>" +
      '<td class="dollars">' + approx(s.dollars) + "</td>"
    );
  }

  function drawLane(lane) {
    var rounds = lane.rounds.length;
    var whole = lane.notRecorded && lane.notRecorded === lane.rows;
    var head = whole
      ? '<span class="lane-total" data-none>Not recorded</span>'
      : '<span class="lane-total"><strong>' + approx(lane.sum.dollars) + "</strong> · " + tokens(total(lane.sum)) + " tokens · " +
        rounds + (rounds === 1 ? " round" : " rounds") +
        (lane.running ? " · " + lane.running + " turns running" : "") +
        (lane.notRecorded ? " · some not recorded" : "") +
        "</span>";
    return (
      '<section class="panel" aria-label="' + esc(lane.lane) + '">' +
      '<div class="lane-head"><h2 class="panel-title">' + esc(lane.lane) + "</h2>" + head + "</div>" +
      '<div class="table-scroll"><table class="usage">' +
      '<colgroup><col class="c-who"><col class="c-model"><col class="c-num"><col class="c-num"><col class="c-num"><col class="c-num"><col class="c-num"><col class="c-num"></colgroup>' +
      "<thead><tr><th>Round, session or subagent</th><th>Model</th><th>Input</th><th>Cache write</th><th>Cache read</th><th>Output</th><th>Total</th>" +
      '<th title="Estimated at API list prices">≈ Dollars</th></tr></thead>' +
      lane.rounds.map(function (r) { return drawRound(lane, r); }).join("") +
      "</table></div></section>"
    );
  }

  function drawRound(lane, round) {
    var dash = round.rows.length === 0 || round.running === round.rows.length || round.notRecorded === round.rows.length;
    var name =
      '<span class="round-name">Round ' + round.n +
      (round.amendment ? ' <span class="chip">Amendment ' + round.amendment + "</span>" : "") +
      ' <span class="round-when">' + esc(round.when) + "</span></span>";
    var out = '<tbody><tr class="round-row"><td>' + name + "</td><td></td>" + nums(round.sum, dash) + "</tr>";
    if (round.empty) {
      out += '<tr class="round-empty"><td colspan="8">' + esc(round.empty) + "</td></tr>";
    }
    round.rows.forEach(function (row) {
      var models = Object.keys(row.usage);
      var main = P[models[0]].name;
      var more = models.slice(1).map(function (m) { return P[m].name; });
      var moreTitle = models
        .map(function (m) {
          var s = zero();
          if (row.usage[m]) add(s, m, row.usage[m]);
          return P[m].name + ": " + tokens(total(s)) + " tokens, " + approx(s.dollars);
        })
        .join("\n");
      var link = row.sub
        ? "Opens this subagent's steps in the developer's feed on the Sessions page."
        : "Opens this session's feed on the Sessions page" + (row.meta.indexOf("spec writer's session") >= 0 ? ", at this turn." : ".");
      var who =
        '<div class="who"><span class="who-top">' +
        (row.sub ? '<span class="sub-mark" aria-hidden="true">↳</span>' : "") +
        '<a class="who-name" href="#" data-toast="' + esc(link) + '">' + esc(row.who) + "</a>" +
        (row.running ? '<span class="badge" data-tone="working" data-small>▶ running</span>' : "") +
        '</span><span class="who-meta">' + esc(row.meta) + "</span></div>";
      var model = main + (more.length ? '<span class="model-more" title="' + esc(moreTitle) + '">+ ' + more.join(", ") + "</span>" : "");
      var cells;
      if (row.running) cells = '<td colspan="6" class="cell-note">Counted when the turn ends</td>';
      else if (row.notRecorded) cells = '<td colspan="6" class="cell-note">Not recorded: ran before the hive counted tokens</td>';
      else cells = nums(row.sum, false);
      out +=
        '<tr class="session-row"' + (row.sub ? " data-sub" : "") + (row.running ? " data-running" : "") + ">" +
        "<td>" + who + "</td><td" + (more.length ? ' title="' + esc(moreTitle) + '"' : "") + ">" + model + "</td>" + cells + "</tr>";
    });
    return out + "</tbody>";
  }
})();
