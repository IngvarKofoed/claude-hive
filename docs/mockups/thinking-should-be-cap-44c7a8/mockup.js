// Mockup only: the bar's switches, the header, and the line while a turn runs.
// ?v=today shows the line as the app writes it now; no ?v shows it with the capital T.
// ?theme=dark shows the dark theme. ?mark=0 drops the dashed outline round the line.
(function () {
  var params = new URLSearchParams(location.search);
  var today = params.get("v") === "today";
  var dark = params.get("theme") === "dark";
  var mark = params.get("mark") !== "0";
  var page = document.body.getAttribute("data-page");

  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");

  // The two words this card is about. Tool lines stay as they are.
  var WORKING = today ? "thinking…" : "Thinking…";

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
      '<span class="mock-group"><span class="mock-label">Page</span><span class="mock-seg">' +
      seg(link({}, "card.html"), page === "card", "Card chat") +
      seg(link({}, "chat.html"), page === "chat", "Project chat") +
      seg(link({}, "sessions.html"), page === "sessions", "Sessions feed") +
      "</span></span>" +
      '<span class="mock-group"><span class="mock-label">The line</span><span class="mock-seg">' +
      seg(link({ v: "today" }), today, "Today: thinking…") +
      seg(link({ v: null }), !today, "After: Thinking…") +
      "</span></span>" +
      '<span class="mock-group"><span class="mock-label">Theme</span><span class="mock-seg">' +
      seg(link({ theme: null }), !dark, "Light") +
      seg(link({ theme: "dark" }), dark, "Dark") +
      "</span></span>" +
      '<span class="mock-group"><span class="mock-label">Outline</span><span class="mock-seg">' +
      seg(link({ mark: null }), mark, "On") +
      seg(link({ mark: "0" }), !mark, "Off") +
      "</span></span>" +
      '<button type="button" class="mock-button" id="play">Play a turn</button>' +
      '<span class="mock-note">The dashed outline only marks the line this card changes.</span>';
  }

  // ---------- Header, as in the app ----------
  var header = el("header");
  if (header) {
    header.className = "header";
    header.innerHTML =
      '<a href="#" class="header-name">' +
      '<svg class="mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">' +
      '<polygon class="accent" points="16.00,2.63 22.06,6.13 22.06,13.13 16.00,16.63 9.94,13.13 9.94,6.13" stroke-width="1.5" stroke-linejoin="round"/>' +
      '<polygon class="cell" points="8.64,15.38 14.70,18.88 14.70,25.88 8.64,29.38 2.58,25.88 2.58,18.88" stroke-width="1.5" stroke-linejoin="round"/>' +
      '<polygon class="cell" points="23.36,15.38 29.42,18.88 29.42,25.88 23.36,29.38 17.30,25.88 17.30,18.88" stroke-width="1.5" stroke-linejoin="round"/>' +
      "</svg><span>Claude Hive</span></a>" +
      '<nav aria-label="Main" class="nav">' +
      '<a href="#" class="nav-link" aria-label="Home, 2 waiting">Home <span class="pill">2</span></a>' +
      '<a href="#" class="nav-link">Board</a></nav>' +
      '<button type="button" class="button filter">All projects ' +
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg></button>' +
      '<span class="header-version">v0.1.0-96-gf0a4e26</span>' +
      '<a href="#" class="meter" aria-label="Session 18%, week 4%">' +
      '<span class="meter-window"><span class="meter-label">Session</span><span class="meter-bar"><span class="meter-fill" style="width:18%"></span></span><span class="meter-percent">18%</span></span>' +
      '<span class="meter-window"><span class="meter-label">Week</span><span class="meter-bar"><span class="meter-fill" style="width:4%"></span></span><span class="meter-percent">4%</span></span></a>' +
      '<button type="button" class="button" data-variant="primary">New idea</button>' +
      '<button type="button" class="menu-button" aria-label="More">' +
      '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14"/></svg></button>';
  }

  // ---------- The line while a turn runs ----------
  // A tool's line wins; otherwise a running turn with no text streaming and no question waiting shows WORKING.
  var line = el("activity");
  function show(text) {
    if (!line) return;
    line.textContent = text;
    if (mark && text === WORKING) line.setAttribute("data-changed", "");
    else line.removeAttribute("data-changed");
    var log = line.closest(".log");
    if (log) log.scrollTop = log.scrollHeight;
  }
  show(WORKING);

  // Play a turn: the line passes through tool lines, which keep their lower case, and back to WORKING.
  var TOOLS = {
    card: ["reading src/printers/PrinterSettings.tsx…", "searching for fontSize…", "updating the brief…"],
    chat: ["reading docs/ARCHITECTURE.md…", "running git log --oneline -20…"],
    sessions: ["reading src/printers/PrinterSettings.tsx…", "running npm test -- printers…"],
  }[page] || [];
  var steps = [WORKING].concat(
    TOOLS.reduce(function (all, tool) {
      return all.concat([tool, WORKING]);
    }, []),
  );
  var timer = null;
  var play = el("play");
  if (play) {
    play.addEventListener("click", function () {
      clearTimeout(timer);
      var n = 0;
      (function next() {
        show(steps[n]);
        n++;
        if (n < steps.length) timer = setTimeout(next, steps[n - 1] === WORKING ? 1600 : 1100);
      })();
    });
  }

  // The reply box's Stop, Send and the lane actions do nothing here.
  document.addEventListener("submit", function (event) {
    event.preventDefault();
  });
})();
