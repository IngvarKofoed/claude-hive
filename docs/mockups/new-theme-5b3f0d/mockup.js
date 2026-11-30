// Mockup only: the bar on top, the header as in the app, and the theme switching live.
(function () {
  var root = document.documentElement;
  var page = document.body.dataset.page;
  var params = new URLSearchParams(location.search);
  var state = {
    theme: params.get("theme") || "dark",
    chat: params.get("chat") === "inter" ? "inter" : "mono",
  };
  var systemDark = matchMedia("(prefers-color-scheme: dark)");

  function query(over) {
    var p = new URLSearchParams({ theme: state.theme, chat: state.chat });
    Object.keys(over || {}).forEach(function (k) {
      p.set(k, over[k]);
    });
    return "?" + p.toString();
  }

  function resolved() {
    return state.theme === "dark" || (state.theme === "system" && systemDark.matches) ? "dark" : "light";
  }

  // Picking a theme restyles the page at once: only the attribute on <html> changes.
  function apply() {
    if (page === "palette") {
      document.querySelector('.sheet-side[data-side="dark"]').setAttribute("data-chat-font", state.chat);
    } else {
      root.dataset.theme = resolved();
    }
    root.dataset.chatFont = state.chat;
    history.replaceState(null, "", location.pathname + query());
    document.querySelectorAll("a[data-keep]").forEach(function (a) {
      a.setAttribute("href", a.getAttribute("href").split("?")[0] + query());
    });
    renderBar();
    var buttons = document.querySelectorAll("[data-theme-choice]");
    buttons.forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.themeChoice === state.theme));
    });
    var now = document.getElementById("theme-now");
    if (now) {
      now.textContent =
        state.theme === "system"
          ? "Follows macOS, and switches when macOS does. macOS is " + (systemDark.matches ? "dark" : "light") + " now."
          : "Kept in this browser, like the board's layout.";
    }
  }

  // Match system switches by itself when macOS does.
  systemDark.addEventListener("change", function () {
    if (state.theme === "system") apply();
  });

  // ---------- The mockup bar ----------
  function seg(items, current, key) {
    return items
      .map(function (it) {
        var over = {};
        over[key] = it[0];
        return '<a href="' + location.pathname.split("/").pop() + query(over) + '" data-set="' + key + ":" + it[0] + '"' +
          (it[0] === current ? ' aria-current="true"' : "") + ">" + it[1] + "</a>";
      })
      .join("");
  }

  function renderBar() {
    var bar = document.getElementById("mock-bar");
    if (!bar) return;
    var pages = [
      ["board.html", "Board"],
      ["card.html", "Card"],
      ["settings.html", "Settings"],
      ["palette.html", "Light beside dark"],
    ];
    bar.className = "mock-bar";
    bar.innerHTML =
      '<span class="mock-tag">Mockup</span>' +
      '<span class="mock-group"><span class="mock-label">Page</span><span class="mock-seg">' +
      pages
        .map(function (p) {
          return '<a href="' + p[0] + query() + '"' + (page + ".html" === p[0] ? ' aria-current="true"' : "") + ">" + p[1] + "</a>";
        })
        .join("") +
      "</span></span>" +
      (page === "palette"
        ? ""
        : '<span class="mock-group"><span class="mock-label">Theme</span><span class="mock-seg">' +
          seg([["light", "Light"], ["dark", "Dark"], ["system", "Match system"]], state.theme, "theme") +
          "</span></span>") +
      '<span class="mock-group"><span class="mock-label">Chats in dark</span><span class="mock-seg"' +
      (resolved() === "dark" || page === "palette" ? "" : " data-off") + ">" +
      seg([["mono", "A · JetBrains Mono"], ["inter", "B · Inter"]], state.chat, "chat") +
      "</span></span>" +
      (resolved() === "dark" || page === "palette" ? "" : '<span class="mock-hint">The light theme keeps Inter either way.</span>');
    bar.querySelectorAll("a[data-set]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        var kv = a.dataset.set.split(":");
        state[kv[0]] = kv[1];
        apply();
      });
    });
  }

  // ---------- Header, as in the app ----------
  var burger =
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" /></svg>';
  function bar(percent, severity) {
    return (
      '<svg class="usage-bar" data-severity="' + severity + '" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">' +
      '<rect class="track" width="100" height="4" /><rect class="fill" width="' + percent + '" height="4" /></svg>'
    );
  }
  var header = document.getElementById("header");
  if (header) {
    header.className = "header";
    header.innerHTML =
      '<a href="board.html" data-keep class="header-name">Claude Hive</a>' +
      '<nav aria-label="Main" class="nav">' +
      '<a href="board.html" data-keep class="nav-link"' + (page === "board" ? ' aria-current="page"' : "") + ">Board</a>" +
      '<a href="#" class="nav-link" aria-label="For you, 3 waiting">For you <span class="pill">3</span></a></nav>' +
      '<button type="button" class="button filter">All projects ' +
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg></button>' +
      '<span class="header-version">v0.1.0-71-g16d38e8</span>' +
      '<a href="#" class="meter" aria-label="Usage: session 78% used, week 46% used">' +
      '<span class="meter-window" data-severity="warning"><span class="meter-label">Session</span>' + bar(78, "warning") +
      '<span class="meter-percent">78%</span><span class="meter-reset">· 1 h 12 min</span></span>' +
      '<span class="meter-window" data-severity="normal"><span class="meter-label">Week</span>' + bar(46, "normal") +
      '<span class="meter-percent">46%</span><span class="meter-reset">· 3 d 4 h</span></span></a>' +
      '<button type="button" class="button" data-variant="primary">New idea</button>' +
      '<div class="menu-wrap"><button type="button" class="menu-button" aria-label="More" aria-expanded="false"' +
      (page === "settings" ? " data-current" : "") + ">" + burger + "</button>" +
      '<div class="menu-list" hidden>' +
      '<a class="menu-item" href="#"><span class="menu-item-name">Projects</span><span class="menu-item-note">Colors, trust and removing a project</span></a>' +
      '<a class="menu-item" href="#"><span class="menu-item-name">Role prompts</span><span class="menu-item-note">What each lane\'s sessions are told</span></a>' +
      '<a class="menu-item" href="settings.html" data-keep' + (page === "settings" ? " data-current" : "") +
      '><span class="menu-item-name">Settings</span><span class="menu-item-note">Theme and notifications</span></a>' +
      "</div></div>";
    var menuButton = header.querySelector(".menu-button");
    var menuList = header.querySelector(".menu-list");
    menuButton.addEventListener("click", function () {
      menuList.hidden = !menuList.hidden;
      menuButton.setAttribute("aria-expanded", String(!menuList.hidden));
    });
  }

  // ---------- Settings: the Theme buttons ----------
  document.querySelectorAll("[data-theme-choice]").forEach(function (b) {
    b.addEventListener("click", function () {
      state.theme = b.dataset.themeChoice;
      apply();
    });
  });

  // ---------- Board: the layout buttons and Compact only show they're pressable ----------
  document.querySelectorAll("[data-toggle-group] .button").forEach(function (b) {
    b.addEventListener("click", function () {
      b.parentNode.querySelectorAll(".button").forEach(function (o) {
        o.setAttribute("aria-pressed", String(o === b));
      });
    });
  });

  // ---------- Card: the question's options are pickable ----------
  document.querySelectorAll(".options .button[data-option]").forEach(function (b) {
    b.addEventListener("click", function () {
      b.closest(".options").querySelectorAll(".button[data-option]").forEach(function (o) {
        o.setAttribute("aria-pressed", String(o === b));
      });
    });
  });

  apply();
})();
