// Mockup only: the bar, the header, and the spec keeper's question card.
// ?look=today shows the card as the app draws it now: an outlined button with a Recommended badge beside it.
// No ?look shows it after this card: "(Recommended)" at the end of the button's label, and no outline.
// ?theme=dark shows the dark theme.
(function () {
  var params = new URLSearchParams(location.search);
  var today = params.get("look") === "today";
  var dark = params.get("theme") === "dark";
  var page = document.body.getAttribute("data-page");

  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");

  function el(id) {
    return document.getElementById(id);
  }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function link(over, file) {
    var p = new URLSearchParams(location.search);
    Object.keys(over).forEach(function (k) {
      if (over[k] === null) p.delete(k);
      else p.set(k, over[k]);
    });
    var q = p.toString();
    return (file || "") + (q ? "?" + q : "");
  }
  function seg(href, on, label) {
    return '<a href="' + href + '"' + (on ? ' aria-current="true"' : "") + ">" + label + "</a>";
  }

  // ---------- The mockup's bar ----------
  var bar = el("mock-bar");
  if (bar) {
    bar.className = "mock-bar";
    bar.innerHTML =
      '<span class="mock-tag">Mockup</span>' +
      '<span class="mock-group"><span class="mock-label">Where</span><span class="mock-seg">' +
      seg(link({}, "check.html"), page === "check", "Check's chat") +
      seg(link({}, "build.html"), page === "build", "Build") +
      seg(link({}, "home.html"), page === "home", "Home") +
      "</span></span>" +
      '<span class="mock-group"><span class="mock-label">Look</span><span class="mock-seg">' +
      seg(link({ look: "today" }), today, "Today") +
      seg(link({ look: null }), !today, "After") +
      "</span></span>" +
      '<span class="mock-group"><span class="mock-label">Theme</span><span class="mock-seg">' +
      seg(link({ theme: null }), !dark, "Light") +
      seg(link({ theme: "dark" }), dark, "Dark") +
      "</span></span>" +
      '<button type="button" class="mock-reset" id="mock-reset">Ask again</button>' +
      '<span class="mock-note">Pick a choice and press Send to see what your answer says.</span>';
    el("mock-reset").addEventListener("click", function () {
      location.reload();
    });
  }

  // ---------- Header, as in the app ----------
  var header = el("header");
  if (header) {
    header.className = "header";
    header.innerHTML =
      '<a href="home.html' + link({}) + '" class="header-name">' +
      '<svg class="hive-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">' +
      '<polygon class="hive-mark-accent" points="16.00,2.63 22.06,6.13 22.06,13.13 16.00,16.63 9.94,13.13 9.94,6.13" stroke-width="1.5" stroke-linejoin="round"/>' +
      '<polygon class="hive-mark-cell" points="8.64,15.38 14.70,18.88 14.70,25.88 8.64,29.38 2.58,25.88 2.58,18.88" stroke-width="1.5" stroke-linejoin="round"/>' +
      '<polygon class="hive-mark-cell" points="23.36,15.38 29.42,18.88 29.42,25.88 23.36,29.38 17.30,25.88 17.30,18.88" stroke-width="1.5" stroke-linejoin="round"/>' +
      "</svg><span>Claude Hive</span></a>" +
      '<nav aria-label="Main" class="header-nav">' +
      '<a href="home.html' + link({}) + '" class="header-link"' + (page === "home" ? ' aria-current="page"' : "") +
      '>Home <span class="header-pill">2</span></a>' +
      '<a href="#" class="header-link">Board</a></nav>' +
      '<button type="button" class="button header-filter"><span class="header-filter-label">All projects</span><span aria-hidden="true">▾</span></button>' +
      '<span class="header-version">v0.1.0-98-geeaacb0</span>' +
      '<a href="#" class="meter" aria-label="Usage: session 34% used, week 61% used">' +
      '<span class="meter-window"><span class="meter-label">Session</span><span class="meter-bar"><i class="meter-34"></i></span><span class="meter-percent">34%</span><span class="meter-reset">· 2 h 10 min</span></span>' +
      '<span class="meter-window"><span class="meter-label">Week</span><span class="meter-bar"><i class="meter-61"></i></span><span class="meter-percent">61%</span><span class="meter-reset">· 3 d</span></span></a>' +
      '<button type="button" class="button" data-variant="primary">New idea</button>' +
      '<button type="button" class="header-menu" aria-label="Menu">' +
      '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14"/></svg></button>';
  }

  // ---------- The spec keeper's questions ----------
  // As the hive builds them: the recommended option first, its label bare. Only the page adds "(Recommended)".
  var CHECK = [
    {
      question: "1. The font size field accepts 6 to 32 pt, not 8 to 24",
      recommended: "Keep it as built",
      spec: "Each printer's font size is between 8 and 24 pt.",
      built: "The field accepts 6 to 32 pt, the range the printer driver itself allows.",
      advice: "Keep it as built. The driver's own range is safe, and 6 pt suits the small 29 mm labels.",
      options: [
        { label: "Keep it as built", description: "The spec changes to 6 to 32 pt, and the field stays as it is." },
        { label: "Change the code", description: "The field is limited to 8 to 24 pt, and Check runs again." },
      ],
      where: "Outcome · Printer settings",
      problem: "The spec caps the font size at 8–24 pt; PrinterSettings.tsx clamps to 6–32 pt.",
      guess: "Used the driver's FONT_MIN and FONT_MAX, 6 and 32.",
      reason: "The cap of 24 came from the Brother's 62 mm label; the driver already refuses sizes that don't fit.",
      foundIn: "Check",
    },
    {
      question: "2. The print dialog shows the size in pixels",
      recommended: "Change the code",
      spec: "The print dialog shows the font size it will use, in pt.",
      built: "The dialog shows it in px: 13 px for 10 pt.",
      advice: "Change the code. Everywhere else in flux the size is in pt, so px would confuse people.",
      options: [
        { label: "Change the code", description: "The dialog shows the size in pt, and Check runs again." },
        { label: "Keep it as built", description: "The spec changes to say the dialog shows px." },
      ],
      where: "Outcome · Print dialog",
      problem: "PrintDialog.tsx renders fontSizePx; the spec asks for pt.",
      guess: "Showed the CSS size the preview uses.",
      reason: "The spec is clear, and the settings field already says pt.",
      foundIn: "Check",
    },
  ];
  var BUILD = [
    {
      question: "1. The printers table has no column for a font size",
      recommended: "Change the spec",
      spec: "The font size is stored on each printer, in the printers table.",
      built: "Nothing yet. The printers table is shared with the label designer, so a new column there needs its migration too.",
      advice: "Change the spec. Keep the size in printer_settings, which is per printer already and has no other reader.",
      options: [
        { label: "Change the spec", description: "The spec stores the size in printer_settings, and the developer carries on." },
        { label: "Keep the spec", description: "The developer adds the column to printers, with the label designer's migration." },
      ],
      where: "Technical design · Data",
      problem: "printers has no font_size column, and the label designer reads printers through a fixed schema.",
      guess: "Stopped before the migration.",
      reason: "printer_settings is keyed by printer and read only by the settings screen.",
      foundIn: "Build",
    },
  ];

  function optionHtml(q, qi, o) {
    var recommended = o.label === q.recommended;
    var cls = "button" + (today && recommended ? " pq-recommended" : "");
    var label = esc(o.label) + (!today && recommended ? " (Recommended)" : "");
    var badgeId = "rec-" + qi;
    var button =
      '<button type="button" class="' + cls + '" data-compact aria-pressed="false" data-q="' + qi +
      '" data-label="' + esc(o.label) + '" title="' + esc(o.description) + '"' +
      (today && recommended ? ' aria-describedby="' + badgeId + '"' : "") +
      ">" + label + "</button>";
    if (!(today && recommended)) return button;
    return '<span class="pq-choice">' + button + '<span class="badge" data-tone="neutral" id="' + badgeId + '">Recommended</span></span>';
  }

  function questionHtml(q, qi) {
    return (
      '<fieldset class="pq">' +
      '<legend class="pq-legend"><span class="chip">Spec issue</span><span class="pq-text">' + esc(q.question) + "</span></legend>" +
      '<div class="parts">' +
      '<div class="part"><p class="part-label">What the spec says</p><p class="part-text">' + esc(q.spec) + "</p></div>" +
      '<div class="part"><p class="part-label">What was built</p><p class="part-text">' + esc(q.built) + "</p></div>" +
      '<div class="part"><p class="part-label">The spec keeper recommends</p><p class="part-text">' + esc(q.advice) + "</p></div>" +
      "</div>" +
      '<details class="pq-fold"><summary class="pq-summary">Details</summary><div class="parts">' +
      '<p class="part-note">Reported in ' + esc(q.foundIn) + "</p>" +
      '<p class="part-title">' + esc(q.where) + "</p>" +
      '<p class="part-text">' + esc(q.problem) + "</p>" +
      '<p class="part-note">Built as: ' + esc(q.guess) + "</p>" +
      '<div class="part"><p class="part-label">The spec keeper\'s notes:</p><p class="part-note">' + esc(q.reason) + "</p></div>" +
      "</div></details>" +
      '<div class="pq-options">' + q.options.map(function (o) { return optionHtml(q, qi, o); }).join("") + "</div>" +
      '<ul class="pq-descriptions">' +
      q.options.map(function (o) { return "<li><strong>" + esc(o.label) + ":</strong> " + esc(o.description) + "</li>"; }).join("") +
      "</ul>" +
      '<input class="pq-free" type="text" data-q="' + qi + '" aria-label="Your own words for: ' + esc(q.question) +
      '" placeholder="Or answer in your own words" />' +
      "</fieldset>"
    );
  }

  function render(host, questions, onSent) {
    var picks = {};
    var free = {};
    host.innerHTML =
      '<div class="pending">' + questions.map(questionHtml).join("") +
      '<div class="pq-options"><button type="button" class="button" data-variant="primary" data-send disabled>Send</button></div></div>';
    var send = host.querySelector("[data-send]");
    function answers() {
      return questions.map(function (_, qi) {
        var words = (free[qi] || "").trim();
        return words || picks[qi] || "";
      });
    }
    function refresh() {
      send.disabled = answers().some(function (a) { return a === ""; });
    }
    host.addEventListener("click", function (event) {
      var b = event.target.closest("button[data-q]");
      if (b) {
        var qi = b.getAttribute("data-q");
        var label = b.getAttribute("data-label");
        picks[qi] = picks[qi] === label ? undefined : label;
        host.querySelectorAll('button[data-q="' + qi + '"]').forEach(function (other) {
          other.setAttribute("aria-pressed", String(other.getAttribute("data-label") === picks[qi]));
        });
        refresh();
        return;
      }
      if (event.target.closest("[data-send]") && !send.disabled) {
        var given = answers();
        host.innerHTML = "";
        onSent(given);
      }
    });
    host.addEventListener("input", function (event) {
      var input = event.target.closest("input[data-q]");
      if (!input) return;
      free[input.getAttribute("data-q")] = input.value;
      refresh();
    });
  }

  function toast(text) {
    var t = el("mock-toast");
    if (!t) return;
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, 4000);
  }

  // Your answer goes into the chat as the bare labels, one per line, as the hive writes it today.
  function answerInChat(log, given, then) {
    var row = document.createElement("div");
    row.className = "msg";
    row.setAttribute("data-from", "you");
    row.innerHTML = '<span class="msg-label">You</span><div class="bubble" data-from="you">' + esc(given.join("\n")) + "</div>";
    log.appendChild(row);
    var note = document.createElement("p");
    note.className = "note";
    note.innerHTML = '<span class="note-label">Hive:</span> ' + esc(then);
    log.appendChild(note);
    log.scrollTop = log.scrollHeight;
  }

  var host = el("pending");
  if (host && page === "check") {
    render(host, CHECK, function (given) {
      var change = given.indexOf("Change the code") !== -1;
      answerInChat(el("log"), given, change
        ? "The code fixes go to the developer, and Check starts again at round 1."
        : "Your answers are in. On to Try it.");
      toast("Sent as: " + given.join(" · "));
    });
  } else if (host && page === "build") {
    render(host, BUILD, function (given) {
      answerInChat(el("log"), given, given[0] === "Change the spec"
        ? "The spec keeper changes the spec, and the developer carries on."
        : "The developer carries on with the spec as it is.");
      toast("Sent as: " + given.join(" · "));
    });
  } else if (host && page === "home") {
    render(host, CHECK, function (given) {
      var entry = host.closest(".entry");
      if (entry) entry.hidden = true;
      var pill = document.querySelector(".header-pill");
      if (pill) pill.textContent = "1";
      toast("Sent as: " + given.join(" · "));
    });
  }

  // The app's own buttons do nothing here.
  document.addEventListener("submit", function (event) {
    event.preventDefault();
  });
})();
