// Mockup only: draws the header, the Sessions list and a session's feed from data.js, and plays the running turn.
(function () {
  var params = new URLSearchParams(location.search);
  var where = params.get("w") === "done" ? "done" : "check";
  var collapsed = params.get("c") === "1";

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  // Text the way the app's chat shows it: plain, with `code` and **bold**.
  function rich(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }
  function query(over) {
    var p = new URLSearchParams(location.search);
    Object.keys(over).forEach(function (k) {
      if (over[k] === null) p.delete(k);
      else p.set(k, over[k]);
    });
    var q = p.toString();
    return q ? "?" + q : "";
  }

  // ---------- Header, as in the app ----------
  var header = document.getElementById("header");
  if (header) {
    header.className = "header";
    header.innerHTML =
      '<a href="#" class="header-name">Claude Hive</a>' +
      '<nav aria-label="Main" class="nav"><a href="#" class="nav-link">Board</a>' +
      '<a href="#" class="nav-link" aria-label="For you, 2 waiting">For you <span class="pill">2</span></a></nav>' +
      '<button type="button" class="button filter">All projects ' +
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg></button>' +
      '<span class="header-version">v0.1.0-61-gd56b1ef</span>' +
      '<a href="#" class="meter" aria-label="Session 6%, week 1%">' +
      '<span class="meter-window"><span class="meter-label">Session</span><span class="meter-bar"><span class="meter-fill" style="width:6%"></span></span><span class="meter-percent">6%</span></span>' +
      '<span class="meter-window"><span class="meter-label">Week</span><span class="meter-bar"><span class="meter-fill" style="width:1%"></span></span><span class="meter-percent">1%</span></span></a>' +
      '<button type="button" class="button">New idea</button>' +
      '<button type="button" class="menu-button" aria-label="More">' +
      '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14"/></svg></button>';
  }

  var card = window.CARD;
  var sessions = window.SESSIONS.map(function (s) {
    return Object.assign({}, s, where === "done" ? { running: false } : {});
  });
  if (where === "done") sessions = sessions.concat(window.DONE_SESSIONS);

  // The card page: only the Sessions link's count needs filling in.
  var count = document.getElementById("sessions-count");
  if (count) count.textContent = sessions.length;

  var list = document.getElementById("sess-list");
  if (!list) return;

  function nameOf(s) {
    return [s.role, s.lane, s.round].filter(Boolean).join(" · ");
  }

  // ---------- The list ----------
  var running = sessions.filter(function (s) { return s.running; });
  var selectedId = params.get("s") || (running[0] || sessions[sessions.length - 1]).id;
  var selected = sessions.find(function (s) { return s.id === selectedId; }) || sessions[0];

  function renderList() {
    list.innerHTML = sessions
      .map(function (s) {
        var turns = s.turns + (s.turns === 1 ? " turn" : " turns") + (s.rides ? ", " + s.rides : "");
        return (
          '<a class="sess-entry" href="' + query({ s: s.id }) + '"' + (s === selected ? ' aria-current="page"' : "") + ">" +
          '<span class="sess-entry-top"><span class="sess-name">' + esc(nameOf(s)) + "</span>" +
          (s.running ? '<span class="badge" data-tone="working" data-small>▶ running</span>' : "") + "</span>" +
          '<span class="sess-cc" title="' + esc(s.cc) + '">' + esc(s.cc) + "</span>" +
          (s.gone
            ? '<span class="sess-meta" data-gone>' + esc(s.started) + " · transcript gone</span>"
            : '<span class="sess-meta">' + esc(s.started) + " · " + esc(turns) + "</span>") +
          "</a>"
        );
      })
      .join("");
  }
  renderList();
  document.title = nameOf(selected) + " · Sessions · Claude Hive";

  // ---------- The feed ----------
  var feed = document.getElementById("feed");
  var resumeGone = where === "done" || selected.gone;
  var resume = "cd " + card.worktree + " && claude --resume " + selected.uuid;

  feed.innerHTML =
    '<div class="feed-head">' +
    '<div class="feed-heading"><h2 class="feed-role">' + esc(nameOf(selected)) + "</h2>" +
    (selected.running ? '<span class="badge" data-tone="working" id="feed-badge">▶ turn running</span>' : "") + "</div>" +
    '<p class="feed-cc">' + esc(selected.cc) + "</p>" +
    '<div class="feed-chips"><span class="chip">' + esc(selected.model) + '</span><span class="chip">' + esc(selected.kind) +
    ' session</span><span class="chip">Started ' + esc(selected.started) + '</span><span class="chip">' + selected.turns +
    (selected.turns === 1 ? " turn" : " turns") + "</span></div>" +
    '<div class="feed-ids">' +
    '<span class="id-label">Session id</span><code class="id-value">' + esc(selected.uuid) + "</code>" +
    '<button type="button" class="button" data-compact data-copy="' + esc(selected.uuid) + '">Copy</button>' +
    '<span class="id-label">Resume</span><code class="id-value"' + (resumeGone ? " data-unavailable" : "") + ">" + esc(resume) + "</code>" +
    '<button type="button" class="button" data-compact' + (resumeGone ? " disabled" : "") + ' data-copy="' + esc(resume) + '">Copy</button>' +
    (resumeGone
      ? '<p class="id-note">' +
        (selected.gone
          ? "Can't be resumed: Claude Code has deleted the transcript."
          : "Can't be resumed: the card's worktree is gone, and Claude Code keeps a session with the folder it ran in.") +
        "</p>"
      : "") +
    "</div></div>" +
    '<div class="feed-body" id="feed-body"></div>';

  var body = document.getElementById("feed-body");

  if (selected.gone) {
    body.innerHTML =
      '<div class="gone"><p class="gone-title">This session&apos;s transcript is gone</p>' +
      "<p>Claude Code deleted the session file, so there&apos;s no feed to show. The card page still has what the hive kept of it: its chat lines and its report.</p></div>";
  }

  var entries = selected.gone ? [] : (window.FEEDS[selected.id] || window.genericFeed(selected)).slice();
  // A finished card: the running turn has ended, with everything it did.
  if (selected.id === "reviewer-2" && !selected.running) {
    window.LIVE.forEach(function (step) {
      if (step.e) entries.push(step.e.t === "stream" ? { t: "text", text: step.e.text } : Object.assign({}, step.e, { running: false }));
      if (step.done) Object.assign(entries[entries.length - 1], step.done);
    });
  }

  function lineCount(e) {
    return e.lines || (e.result ? e.result.split("\n").length : 0);
  }

  function toolHtml(e, label) {
    var n = lineCount(e);
    var long = n > 8;
    var status = e.running ? "running" : e.error ? "error" : "ok";
    var statusText = e.running ? "running" : e.error ? "error" : n > 1 ? n + " lines" : "done";
    var html =
      '<div class="tool">' +
      '<div class="tool-head"><span class="tool-name">' + esc(e.name) + '</span><span class="tool-arg" title="' + esc(e.arg) + '">' + esc(e.arg) + "</span>" +
      '<span class="tool-status" data-status="' + status + '">' + statusText + "</span>" +
      '<button type="button" class="tool-toggle" data-toggle="input" aria-expanded="false">Input</button></div>' +
      '<div class="tool-part" data-kind="input" hidden><span class="tool-part-label">Input</span><pre>' + esc(JSON.stringify(e.input, null, 2)) + "</pre></div>";
    if (e.diff) {
      html += '<div class="tool-part"><pre>' + e.diff.map(function (l) {
        return '<span class="' + (l[0] === "-" ? "diff-del" : "diff-add") + '">' + esc(l) + "</span>";
      }).join("") + "</pre></div>";
    }
    if (e.result && !e.running && !e.diff) {
      html +=
        '<div class="tool-part" data-kind="result"' + (e.error ? " data-error" : "") + (long ? " data-collapsed" : "") + ">" +
        "<pre>" + esc(e.result) + "</pre>" +
        (long ? '<button type="button" class="tool-more" data-lines="' + n + '">Show all ' + n + " lines</button>" : "") +
        "</div>";
    }
    return html + "</div>";
  }

  function askHtml(e) {
    return (
      '<div class="tool"><div class="tool-head"><span class="tool-name">AskUserQuestion</span><span class="tool-arg">' + esc(e.question) +
      '</span><span class="tool-status" data-status="ok">answered</span></div>' +
      '<div class="tool-part" data-kind="result"><div class="ask-q">' + esc(e.question) + '<div class="ask-options">' +
      e.options.map(function (o) {
        return '<span class="chip ask-option"' + (o === e.picked ? " data-picked" : "") + ">" + esc(o) + "</span>";
      }).join("") +
      "</div></div></div></div>"
    );
  }

  function agentHtml(e) {
    var long = lineCount(e) > 8;
    return (
      '<div class="tool">' +
      '<div class="tool-head"><span class="tool-name">Agent</span><span class="tool-arg" title="' + esc(e.desc) + '">' + esc(e.type) + " · " + esc(e.desc) + "</span>" +
      '<span class="tool-status" data-status="ok">' + esc(e.stats) + "</span>" +
      '<button type="button" class="tool-toggle" data-toggle="steps" aria-expanded="true">Hide steps</button></div>' +
      '<div class="subagent">' +
      '<span class="subagent-label">Subagent · ' + esc(e.type) + " · " + esc(e.model) + "</span>" +
      entryHtml({ t: "prompt", from: "hive", text: e.prompt, label: selected.role }) +
      e.steps.map(function (s) { return entryHtml(s, e.type); }).join("") +
      "</div>" +
      '<div class="tool-part" data-kind="result"' + (long ? " data-collapsed" : "") + '><span class="tool-part-label">Result</span><pre>' + esc(e.result) + "</pre></div>" +
      "</div>"
    );
  }

  function entryHtml(e, who) {
    who = who || selected.role;
    switch (e.t) {
      case "turn":
        return '<div class="turn"><span>Turn ' + e.n + " · " + esc(e.at) + "</span>" + (e.tag ? '<span class="turn-tag">' + esc(e.tag) + "</span>" : "") + "</div>";
      case "prompt": {
        var from = e.from === "you" ? "you" : "hive";
        var label = e.from === "you" ? "You" : e.label || "Hive";
        var clamp = e.text.split("\n").length > 5 || e.text.length > 360;
        return (
          '<div class="row" data-from="' + from + '"><span class="label">' + esc(label) + "</span>" +
          '<div class="bubble clamp" data-from="' + from + '"' + (clamp ? " data-clamped" : "") + '><div class="clamp-body">' + rich(e.text) + "</div>" +
          (clamp ? '<button type="button" class="more" data-clamp>Show all</button>' : "") + "</div></div>"
        );
      }
      case "thinking":
        return '<details class="thinking" open><summary>Thinking</summary><p class="thinking-text">' + rich(e.text) + "</p></details>";
      case "text":
        return '<div class="row"><span class="label">' + esc(who) + '</span><div class="bubble">' + rich(e.text) + "</div></div>";
      case "stream":
        return '<div class="row"><span class="label">' + esc(who) + '</span><div class="bubble" data-streaming id="stream"></div></div>';
      case "tool":
        return toolHtml(e);
      case "ask":
        return askHtml(e);
      case "agent":
        return agentHtml(e);
      case "end":
        return '<p class="turn-end">' + esc(e.text) + "</p>";
    }
    return "";
  }

  body.insertAdjacentHTML("beforeend", entries.map(function (e) { return entryHtml(e); }).join(""));

  // ---------- Toggles and copy ----------
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("button");
    if (!b) return;
    if (b.dataset.toggle === "input") {
      var part = b.closest(".tool").querySelector('[data-kind="input"]');
      part.hidden = !part.hidden;
      b.setAttribute("aria-expanded", String(!part.hidden));
      b.textContent = part.hidden ? "Input" : "Hide input";
    } else if (b.dataset.toggle === "steps") {
      var steps = b.closest(".tool").querySelector(".subagent");
      steps.hidden = !steps.hidden;
      b.setAttribute("aria-expanded", String(!steps.hidden));
      b.textContent = steps.hidden ? "Show steps" : "Hide steps";
    } else if (b.classList.contains("tool-more")) {
      var res = b.closest(".tool-part");
      var open = res.hasAttribute("data-collapsed");
      res.toggleAttribute("data-collapsed", !open);
      b.textContent = open ? "Show less" : "Show all " + b.dataset.lines + " lines";
    } else if (b.hasAttribute("data-clamp")) {
      var c = b.closest(".clamp");
      var opened = c.hasAttribute("data-clamped");
      c.toggleAttribute("data-clamped", !opened);
      b.textContent = opened ? "Show less" : "Show all";
    } else if (b.dataset.copy) {
      var done = function (t) {
        b.textContent = t;
        setTimeout(function () { b.textContent = "Copy"; }, 2000);
      };
      if (navigator.clipboard) navigator.clipboard.writeText(b.dataset.copy).then(function () { done("Copied"); }, function () { done("Couldn't copy"); });
      else done("Couldn't copy");
    }
  });

  // ---------- Live: the running turn's next steps arrive while you watch ----------
  var newActivity = document.getElementById("new-activity");
  function atBottom() {
    return window.innerHeight + window.scrollY >= document.body.scrollHeight - 8;
  }
  function follow(was) {
    if (was) window.scrollTo(0, document.body.scrollHeight);
    else newActivity.hidden = false;
  }
  newActivity.addEventListener("click", function () {
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
    newActivity.hidden = true;
  });
  window.addEventListener("scroll", function () {
    if (atBottom()) newActivity.hidden = true;
  });

  if (selected.id === "reviewer-2" && selected.running) {
    var activity = document.createElement("p");
    activity.className = "activity";
    activity.textContent = "thinking…";
    body.appendChild(activity);
    var i = 0;
    var next = function () {
      var step = window.LIVE[i++];
      if (!step) return;
      setTimeout(function () {
        var was = atBottom();
        if (step.e) {
          activity.insertAdjacentHTML("beforebegin", entryHtml(step.e));
          if (step.e.t === "stream") {
            var el = document.getElementById("stream");
            var words = step.e.text.split(" ");
            var w = 0;
            activity.textContent = "";
            var typer = setInterval(function () {
              var wasIn = atBottom();
              w++;
              el.innerHTML = rich(words.slice(0, w).join(" "));
              follow(wasIn);
              if (w >= words.length) {
                clearInterval(typer);
                el.removeAttribute("data-streaming");
                el.removeAttribute("id");
                activity.textContent = "thinking…";
              }
            }, 90);
          } else if (step.e.running) {
            activity.textContent = "Running " + step.e.arg + "…";
          } else {
            activity.textContent = "thinking…";
          }
        }
        if (step.done) {
          var tools = body.querySelectorAll(":scope > .tool");
          var last = tools[tools.length - 1];
          var e = Object.assign({}, window.LIVE[i - 2].e, step.done, { running: false });
          last.outerHTML = toolHtml(e);
          activity.textContent = "thinking…";
        }
        if (step.finish) {
          activity.remove();
          var badge = document.getElementById("feed-badge");
          if (badge) badge.remove();
          selected.running = false;
          renderList();
        }
        follow(was);
        next();
      }, step.wait);
    };
    next();
  }

  // ---------- The switcher (mockup only) ----------
  function group(label, key, current, options) {
    return (
      '<div class="mock-group"><span class="mock-label">' + label + '</span><div class="mock-options">' +
      options.map(function (o) {
        return '<button type="button" data-key="' + key + '" data-value="' + o[0] + '" aria-pressed="' + (o[0] === current) + '">' + o[1] + "</button>";
      }).join("") +
      "</div></div>"
    );
  }
  var mock = document.createElement("aside");
  mock.className = "mock";
  if (collapsed) mock.dataset.collapsed = "";
  mock.innerHTML =
    '<div class="mock-head"><span>Mockup states</span><button type="button" id="mock-toggle">' + (collapsed ? "Show" : "Hide") + "</button></div>" +
    '<div class="mock-body">' +
    group("The card", "w", where, [["check", "In Check, round 2 running"], ["done", "Done, worktree gone"]]) +
    '<span>Pick <strong>Setup</strong> in the list for a transcript that&apos;s gone. Reload to replay the running turn.</span>' +
    "</div>";
  document.body.appendChild(mock);
  mock.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    e.stopPropagation();
    if (b.id === "mock-toggle") location.search = query({ c: collapsed ? "0" : "1" });
    else if (b.dataset.key) {
      var over = {};
      over[b.dataset.key] = b.dataset.value;
      // Done has no running session to open by default.
      if (b.dataset.key === "w") over.s = null;
      location.search = query(over);
    }
  });
})();
