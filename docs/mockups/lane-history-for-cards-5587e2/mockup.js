// Mockup only: draws the header, the card page's ☰ menu and the History page from data.js.
(function () {
  var params = new URLSearchParams(location.search);
  var scenarioId = window.SCENARIOS[params.get("w")] ? params.get("w") : "loop";
  var theme = params.get("t") === "dark" ? "dark" : "light";
  var S = window.SCENARIOS[scenarioId];
  var visits = S.visits;
  var page = document.body.getAttribute("data-page");
  var NOW = new Date(S.now);
  document.documentElement.setAttribute("data-theme", theme);

  function el(id) {
    return document.getElementById(id);
  }
  function q(extra) {
    var p = new URLSearchParams({ w: scenarioId });
    if (theme === "dark") p.set("t", "dark");
    Object.keys(extra || {}).forEach(function (k) { p.set(k, extra[k]); });
    return "?" + p.toString();
  }

  // ---------- Times ----------
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function d(s) {
    return s ? new Date(s) : null;
  }
  function pad(n) {
    return (n < 10 ? "0" : "") + n;
  }
  function hm(t) {
    return pad(t.getHours()) + ":" + pad(t.getMinutes());
  }
  function day(t) {
    return t.getDate() + " " + MONTHS[t.getMonth()];
  }
  function dayLong(t) {
    return DAYS[t.getDay()] + " " + day(t);
  }
  function sameDay(a, b) {
    return a.toDateString() === b.toDateString();
  }
  function dur(ms) {
    var min = Math.round(ms / 60000);
    if (min < 1) return "under a minute";
    if (min < 60) return min + " min";
    var h = Math.floor(min / 60);
    var m = min % 60;
    if (h < 24) return h + " h" + (m ? " " + m + " min" : "");
    var dd = Math.floor(h / 24);
    var hh = h % 24;
    return dd + " d" + (hh ? " " + hh + " h" : "");
  }

  function lane(v) {
    return window.LANE_NAMES[v.lane];
  }
  // Which visit to this lane it is, as the Tokens page numbers rounds.
  function nth(i) {
    var n = 0;
    for (var j = 0; j <= i; j++) if (visits[j].lane === visits[i].lane) n++;
    return n;
  }
  function timesIn(laneId) {
    return visits.filter(function (v) { return v.lane === laneId; }).length;
  }

  function stateBadge(v, small) {
    var s = small ? " data-small" : "";
    if (v.state === "needs-you") return '<span class="badge"' + s + ' data-tone="needs-you">● needs you</span>';
    if (v.state === "working") return '<span class="badge"' + s + ' data-tone="working">▶ working</span>';
    if (v.state === "done") return '<span class="badge"' + s + ' data-tone="done">✓ landed</span>';
    return "";
  }

  // The list's time line: the day sits in the heading above, so only a day the visit didn't start on is written.
  function whenLine(v) {
    if (v.unrecorded) return "Times not recorded";
    var out = d(v.out);
    if (!v.in && v.inBefore) {
      return "In before " + hm(d(v.inBefore)) + " · left " + hm(out);
    }
    var inn = d(v.in);
    if (!out) return "Since " + hm(inn) + " · " + dur(NOW - inn) + " so far";
    return hm(inn) + " – " + (sameDay(inn, out) ? "" : day(out) + " ") + hm(out) + " · " + dur(out - inn);
  }

  // ---------- Toasts ----------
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
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest("[data-toast]");
    if (!a) return;
    e.preventDefault();
    toast(a.getAttribute("data-toast"));
  });

  // ---------- The mockup's bar ----------
  function seg(items, current, key) {
    return (
      '<span class="mock-seg">' +
      items.map(function (it) {
        var extra = {};
        extra[key] = it[0];
        var href;
        if (key === "w") href = q({}).replace(/w=[^&]*/, "w=" + it[0]);
        else if (key === "t") {
          var p = new URLSearchParams(location.search);
          if (it[0] === "dark") p.set("t", "dark");
          else p.delete("t");
          href = "?" + p.toString();
        } else href = it[2];
        return '<a href="' + href + '"' + (it[0] === current ? ' aria-current="true"' : "") + ">" + it[1] + "</a>";
      }).join("") +
      "</span>"
    );
  }
  el("mock-bar").className = "mock-bar";
  el("mock-bar").innerHTML =
    '<span class="mock-tag">Mockup</span>' +
    '<span class="mock-group"><span class="mock-label">Page</span>' +
    seg([["card", "Card page", "card.html" + q()], ["history", "History", "history.html" + q()]], page, "page") + "</span>" +
    '<span class="mock-group"><span class="mock-label">Card</span>' +
    seg(Object.keys(window.SCENARIOS).map(function (k) { return [k, window.SCENARIOS[k].label]; }), scenarioId, "w") + "</span>" +
    '<span class="mock-group"><span class="mock-label">Theme</span>' + seg([["light", "Light"], ["dark", "Dark"]], theme, "t") + "</span>";

  // ---------- The header, as today ----------
  el("header").className = "header";
  el("header").innerHTML =
    '<a href="#" class="header-name" data-toast="Opens Home.">' +
    '<svg class="hive-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">' +
    '<polygon class="hive-mark-accent" points="16.00,2.63 22.06,6.13 22.06,13.13 16.00,16.63 9.94,13.13 9.94,6.13" stroke-width="1.5" stroke-linejoin="round" />' +
    '<polygon class="hive-mark-cell" points="8.64,15.38 14.70,18.88 14.70,25.88 8.64,29.38 2.58,25.88 2.58,18.88" stroke-width="1.5" stroke-linejoin="round" />' +
    '<polygon class="hive-mark-cell" points="23.36,15.38 29.42,18.88 29.42,25.88 23.36,29.38 17.30,25.88 17.30,18.88" stroke-width="1.5" stroke-linejoin="round" />' +
    "</svg><span>Claude Hive</span></a>" +
    '<nav aria-label="Main" class="header-nav">' +
    '<a href="#" class="header-link" data-toast="Opens Home.">Home <span class="header-pill">2</span></a>' +
    '<a href="#" class="header-link" data-toast="Opens the Board.">Board</a></nav>' +
    '<button type="button" class="button header-filter" data-toast="The Projects filter, as today."><span class="header-filter-label">All projects</span><span aria-hidden="true">▾</span></button>' +
    '<span class="header-version">v0.1.0-91-gc4101dd</span>' +
    '<a href="#" class="meter" data-toast="Opens the Usage page.">' +
    '<span class="meter-window"><span class="meter-label">Session</span><span class="meter-bar"><i class="meter-34"></i></span><span class="meter-percent">34%</span><span class="meter-reset">· 2 h 10 min</span></span>' +
    '<span class="meter-window"><span class="meter-label">Week</span><span class="meter-bar"><i class="meter-61"></i></span><span class="meter-percent">61%</span><span class="meter-reset">· 3 d</span></span></a>' +
    '<button type="button" class="button" data-variant="primary" data-toast="New idea, as today.">New idea</button>' +
    '<button type="button" class="header-menu" aria-label="Menu" data-toast="The header\'s ☰, as today.">' +
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" /></svg></button>';

  var now = visits[visits.length - 1];
  var card = S.card;

  // ---------- The card page: only its top band and ☰ menu matter here ----------
  function drawCard() {
    document.title = card.title + " · Claude Hive";
    el("project").setAttribute("data-project-color", card.color);
    el("project").title = card.project;
    el("project-name").textContent = card.project;
    el("card-title").textContent = card.title;
    el("badge").outerHTML = now.state === "done" ? "<span></span>" : stateBadge(now);
    var at = window.LANE_ORDER.indexOf(now.lane);
    var seen = {};
    visits.forEach(function (v) { seen[v.lane] = true; });
    el("steps").innerHTML = window.LANE_ORDER.map(function (id, i) {
      var status = i < at ? (seen[id] ? "past" : "skipped") : i === at ? "current" : "future";
      var mark = status === "past" ? "✓ " : status === "current" ? "● " : status === "skipped" ? "– " : "";
      var label = mark + window.LANE_NAMES[id];
      var inner = status === "past" ? '<a href="#" data-toast="Looks back at ' + window.LANE_NAMES[id] + ', as today: the lane strip stays as it is.">' + label + "</a>" : label;
      return '<li class="step" data-status="' + (status === "skipped" ? "past" : status) + '">' + inner + "</li>";
    }).join("");
    el("menu-history").href = "history.html" + q();
    el("menu-sessions-figure").textContent = S.sessions;
    el("menu-tokens-figure").textContent = S.tokens;

    var chatTitle = window.CHAT_TITLE[now.lane];
    el("lane-chat-title").textContent = chatTitle;
    el("lane-chat").innerHTML = chatHtml(now.chat, now.activity) ;
    el("lane-art-title").textContent = now.art ? now.art[0] : lane(now);
    el("lane-art").innerHTML = now.art ? now.art[1] : '<p class="detail">The app is running on port 5213, with the test guide below it. (As today.)</p>';

    var button = el("menu-button");
    var list = el("menu-list");
    button.addEventListener("click", function () {
      var open = list.hidden;
      list.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("mousedown", function (e) {
      if (!el("card-menu").contains(e.target)) {
        list.hidden = true;
        button.setAttribute("aria-expanded", "false");
      }
    });
    if (params.get("menu") === "open") button.click();
  }

  // ---------- A chat, read-only, as ChatBubble draws it ----------
  var AUTHOR = {
    you: "You", "product-owner": "Product owner", "spec-writer": "Spec writer", designer: "Designer", planner: "Planner",
    developer: "Developer", reviewer: "Reviewer",
  };
  function chatHtml(items, activity) {
    var html = items.map(function (m) {
      if (m[0] === "hive") return '<p class="note"><span class="note-label">Hive:</span> ' + m[1] + "</p>";
      if (m[0] === "error") return '<div class="row"><div class="bubble" data-from="error">' + m[1] + "</div></div>";
      return '<div class="row" data-from="' + m[0] + '"><span class="label">' + AUTHOR[m[0]] + '</span><div class="bubble" data-from="' + m[0] + '">' + m[1] + "</div></div>";
    }).join("");
    if (activity) html += '<p class="activity">' + activity + "</p>";
    return '<div class="log">' + html + "</div>";
  }

  // ---------- The History page ----------
  function drawHistory() {
    document.title = "History · Claude Hive";
    var back = el("back");
    back.href = "card.html" + q();
    back.setAttribute("data-project-color", card.color);
    el("back-title").textContent = card.title;

    // Opens on the newest visit the card has left; ?v= picks another.
    var pick = parseInt(params.get("v"), 10);
    if (!(pick >= 0 && pick < visits.length)) pick = Math.max(0, visits.length - 2);

    // The summary line
    var sentBack = visits.filter(function (v) { return v.cause; }).length;
    var unrec = visits.filter(function (v) { return v.unrecorded; }).length;
    var first = visits.find(function (v) { return v.in; });
    var parts = [visits.length + " visits"];
    if (unrec) parts.push("the first " + unrec + " from before the hive recorded visits");
    else parts.push("since " + dayLong(d(first.in)) + " " + hm(d(first.in)));
    parts.push(sentBack === 0 ? "never sent back" : "sent back " + (sentBack === 1 ? "once" : sentBack + " times"));
    if (now.state === "done") parts.push("landed " + dayLong(d(now.in)) + " " + hm(d(now.in)));
    else parts.push("in " + lane(now) + " now");
    el("summary").textContent = parts.join(" · ");

    drawList(pick);
    drawVisit(pick);
  }

  function drawList(pick) {
    var html = "";
    var lastDay = null;
    visits.forEach(function (v, i) {
      var key = v.unrecorded ? "unrecorded" : dayLong(d(v.in || v.inBefore));
      if (key !== lastDay) {
        html += '<p class="visit-day">' + (v.unrecorded ? "Before visits were recorded" : key) + "</p>";
        lastDay = key;
      }
      var isNow = !v.out && !v.unrecorded;
      var round = timesIn(v.lane) > 1 && !v.unrecorded ? ' <span class="visit-when">· ' + ordinal(nth(i)) + " time</span>" : "";
      html +=
        '<a class="visit" href="history.html' + q({ v: i }) + '"' +
        (i === pick ? ' aria-current="page"' : "") +
        (i === 0 ? " data-first" : "") +
        (i === visits.length - 1 ? " data-last" : "") +
        (isNow ? " data-now" : "") +
        (v.unrecorded ? " data-unrecorded" : "") + ">" +
        '<span class="visit-rail"><span class="visit-dot"></span></span>' +
        '<span class="visit-body">' +
        '<span class="visit-top"><span class="visit-lane">' + lane(v) + "</span>" + round +
        (v.amendment ? '<span class="chip visit-chip">Amendment ' + v.amendment + "</span>" : "") +
        (isNow ? stateBadge(v, true) : "") + "</span>" +
        (v.cause ? '<span class="visit-cause">↩ ' + v.cause.short + "</span>" : "") +
        '<span class="visit-when"' + (v.unrecorded ? " data-unrecorded" : "") + ">" + whenLine(v) + "</span>" +
        "</span></a>";
    });
    el("visits").innerHTML = html;
    var current = el("visits").querySelector('[aria-current="page"]');
    if (current) current.scrollIntoView({ block: "nearest" });
  }

  function ordinal(n) {
    return n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th");
  }

  function drawVisit(i) {
    var v = visits[i];
    var isNow = !v.out && !v.unrecorded;
    var n = nth(i);
    var many = timesIn(v.lane) > 1 && !v.unrecorded;

    // Heading: the lane, which time, its state if it's where the card is now, and the walk through the visits
    var head =
      '<div class="visit-heading"><h2>' + lane(v) + (many ? ' <span class="visit-when">· ' + ordinal(n) + " time</span>" : "") + "</h2>" +
      (isNow ? stateBadge(v) : "") +
      '<span class="visit-steps">' +
      (i > 0 ? '<a class="button" data-compact href="history.html' + q({ v: i - 1 }) + '">← Earlier</a>' : '<button class="button" data-compact disabled>← Earlier</button>') +
      (i < visits.length - 1 ? '<a class="button" data-compact href="history.html' + q({ v: i + 1 }) + '">Later →</a>' : '<button class="button" data-compact disabled>Later →</button>') +
      "</span></div>";

    // When it came in, left and how long it stayed
    var facts = [];
    if (v.unrecorded) {
      facts.push('<span class="chip" data-unrecorded>Times not recorded: the hive started recording lane visits on ' + (card.recordedFrom || "29 Nov") + "</span>");
    } else {
      var inn = d(v.in);
      var out = d(v.out);
      if (inn) facts.push('<span class="chip">Came in ' + dayLong(inn) + " " + hm(inn) + "</span>");
      else facts.push('<span class="chip" data-unrecorded>Came in before ' + dayLong(d(v.inBefore)) + " " + hm(d(v.inBefore)) + ", when the hive started recording visits</span>");
      if (out) facts.push('<span class="chip">Left ' + (inn && sameDay(inn, out) ? "" : dayLong(out) + " ") + hm(out) + "</span>");
      if (inn && out) facts.push('<span class="chip">Stayed ' + dur(out - inn) + "</span>");
      if (inn && !out) facts.push('<span class="chip">' + (v.state === "done" ? "Landed " + dur(NOW - inn) + " ago" : "Here " + dur(NOW - inn) + " so far") + "</span>");
      if (!inn && out) facts.push('<span class="chip" data-unrecorded>Stayed at least ' + dur(out - d(v.inBefore)) + "</span>");
    }
    if (v.amendment) facts.push('<span class="chip">Amendment ' + v.amendment + "</span>");

    // Its sessions and its round on the Tokens page
    var sessions = (v.sessions || []).length
      ? v.sessions.map(function (s) {
          return '<span><a href="#" data-toast="Opens the Sessions page on the ' + s[0].toLowerCase() + "'s session, at this visit's turns.\">" + s[0] + '</a> <span class="muted">' + s[1] + "</span></span>";
        }).join("")
      : '<span class="muted">' + (v.noSessions || (v.lane === "ideas" ? "An idea runs no session." : isNow ? "None yet." : "No session ran in this visit.")) + "</span>";
    var tokensWhat = v.unrecorded ? "Before rounds were recorded" : lane(v) + ", round " + n;
    var tokens =
      v.lane === "ideas" || v.lane === "done"
        ? '<span class="muted">Nothing used</span>'
        : v.tokens === null || v.tokens === undefined
          ? '<span><a href="#" data-toast="Opens the Tokens page at ' + tokensWhat + '.">' + tokensWhat + '</a> <span class="muted">' + (isNow ? "· counted as turns end" : "· nothing used") + "</span></span>"
          : '<span><a href="#" data-toast="Opens the Tokens page at ' + tokensWhat + '.">' + tokensWhat + '</a> <span class="muted">· ' + v.tokens + "</span></span>";
    var links =
      '<div class="visit-links"><span class="visit-links-label">Sessions</span><span class="visit-links-value">' + sessions + "</span>" +
      '<span class="visit-links-label">Tokens</span><span class="visit-links-value">' + tokens + "</span></div>";

    var note = isNow
      ? '<p class="visit-note">The card is in ' + lane(v) + (v.state === "done" ? "" : " now") + ". This is what it has written so far, read-only. " +
        '<a href="card.html' + q() + '">Open the card</a></p>'
      : v.unrecorded
        ? '<p class="visit-note">Visits weren\'t recorded yet when the card was here, so this shows everything ' + lane(v) + " wrote, from every visit.</p>"
        : "";

    var html = '<section class="panel visit-head" aria-label="Visit">' + head + '<div class="visit-facts">' + facts.join("") + "</div>" + links + note + "</section>";

    if (v.cause) {
      html +=
        '<section class="panel sent-back"><h2 class="panel-title">' + v.cause.title +
        (v.amendment ? ' <span class="chip">Amendment ' + v.amendment + "</span>" : "") + "</h2>" + v.cause.html + "</section>";
    }

    // The visit's chat and what it produced
    var chat = v.chat.length ? chatHtml(v.chat, isNow ? v.activity : null) : '<p class="empty">' + (v.noChat || "Nothing was said in this visit.") + "</p>";
    var art;
    if (!v.art) {
      art = '<p class="empty">Nothing finished yet. What ' + lane(v) + ' is producing shows on the card. <a href="card.html' + q() + '">Open the card</a></p>';
    } else {
      art = specSource(v) + (v.spec === "gone" ? "" : v.art[1]);
    }
    var artTitle = v.art ? v.art[0] : lane(v);
    if (v.spec) artTitle = "Spec, as this visit left it";
    html +=
      '<div class="visit-columns">' +
      '<section class="panel"><h2 class="panel-title">' + window.CHAT_TITLE[v.lane] + "</h2>" + chat + "</section>" +
      '<section class="panel"><h2 class="panel-title">' + artTitle + "</h2>" + art + "</section></div>";

    el("pane").innerHTML = html;
  }

  // Where the spec shown came from
  function specSource(v) {
    var at = v.out ? hm(d(v.out)) : "";
    if (v.spec === "copy")
      return '<p class="source"><span class="chip">The hive\'s copy</span> The spec as it stood when this visit ended, at ' + dayLong(d(v.out)) + " " + at + ".</p>";
    if (v.spec === "copy-only")
      return '<p class="source"><span class="chip">The hive\'s copy</span> The spec as it stood when this visit ended, at ' + dayLong(d(v.out)) + " " + at +
        ". The card's branch went when it landed, so this copy is the only one.</p>";
    if (v.spec === "git")
      return '<p class="source"><span class="chip">From git</span> The hive kept no copy of the spec yet, so this is read from the card\'s branch: <code>' +
        card.gitCommit + "</code>, the spec you signed off on " + card.gitWhen + ".</p>";
    if (v.spec === "gone")
      return '<div class="gone"><strong>This version of the spec is gone.</strong>' +
        "<p>The hive kept no copy of the spec yet when the card was in Spec, and the card's branch went when it landed.</p>" +
        "<p>The spec as it landed is on main: <code>" + card.specPath + "</code></p></div>";
    return "";
  }

  if (page === "card") drawCard();
  else drawHistory();
})();
