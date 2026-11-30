// Mockup only: the bar on top, the header as in the app, and switching the theme live.
var Mock = (function () {
  var root = document.documentElement;
  var page = document.body.dataset.page;
  var params = new URLSearchParams(location.search);
  var state = {
    v: HiveIcons.VERSIONS[params.get("v")] ? params.get("v") : "a",
    tile: HiveIcons.TILES[params.get("tile")] ? params.get("tile") : "orange",
    theme: params.get("theme") === "dark" ? "dark" : "light",
  };
  var renderers = [];

  function query(over) {
    var p = new URLSearchParams({ theme: state.theme });
    Object.keys(over || {}).forEach(function (k) {
      p.set(k, over[k]);
    });
    return "?" + p.toString();
  }

  // The mockup's own tab shows the picked favicon, so it can be judged among your real tabs too.
  function favicon() {
    var link = document.querySelector('link[rel="icon"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    link.type = "image/svg+xml";
    link.href = HiveIcons.tileUrl(state.v, state.tile);
  }

  function seg(items, current, key) {
    return (
      '<span class="mock-seg">' +
      items
        .map(function (it) {
          return '<a href="#" data-set="' + key + ":" + it[0] + '"' + (it[0] === current ? ' aria-current="true"' : "") + ">" +
            it[1] + "</a>";
        })
        .join("") +
      "</span>"
    );
  }

  function renderBar() {
    var bar = document.getElementById("mock-bar");
    if (!bar) return;
    var pages = [
      ["index.html", "icon", "The icon"],
      ["in-place.html", "in-place", "In place"],
    ];
    bar.className = "mock-bar";
    bar.innerHTML =
      '<span class="mock-tag">Mockup</span>' +
      '<span class="mock-group"><span class="mock-label">Page</span><span class="mock-seg">' +
      pages
        .map(function (p) {
          return '<a href="' + p[0] + query() + '" data-page-link' + (page === p[1] ? ' aria-current="true"' : "") + ">" +
            p[2] + "</a>";
        })
        .join("") +
      "</span></span>" +
      '<span class="mock-group"><span class="mock-label">Theme</span>' +
      seg([["light", "Light"], ["dark", "Dark"]], state.theme, "theme") +
      "</span>";
    bar.querySelectorAll("a[data-set]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        var kv = a.dataset.set.split(":");
        set(kv[0], kv[1]);
      });
    });
  }

  // ---------- Header, as in the app, with the icon beside the name ----------
  var burger =
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" /></svg>';
  function usageBar(percent, severity) {
    return (
      '<svg class="usage-bar" data-severity="' + severity + '" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">' +
      '<rect class="track" width="100" height="4" /><rect class="fill" width="' + percent + '" height="4" /></svg>'
    );
  }
  function headerHtml(current) {
    return (
      '<a href="in-place.html' + query() + '" data-page-link class="header-name">' + HiveIcons.mark(state.v, "header-logo") +
      "<span>Claude Hive</span></a>" +
      '<nav aria-label="Main" class="nav">' +
      '<a href="#" class="nav-link"' + (current === "board" ? ' aria-current="page"' : "") + ">Board</a>" +
      '<a href="#" class="nav-link" aria-label="For you, 3 waiting">For you <span class="pill">3</span></a></nav>' +
      '<button type="button" class="button filter">All projects ' +
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg></button>' +
      '<span class="header-version">v0.1.0-74-gb8b2ad1</span>' +
      '<a href="#" class="meter" aria-label="Usage: session 41% used, week 46% used">' +
      '<span class="meter-window" data-severity="normal"><span class="meter-label">Session</span>' + usageBar(41, "normal") +
      '<span class="meter-percent">41%</span><span class="meter-reset">· 3 h 12 min</span></span>' +
      '<span class="meter-window" data-severity="normal"><span class="meter-label">Week</span>' + usageBar(46, "normal") +
      '<span class="meter-percent">46%</span><span class="meter-reset">· 3 d 4 h</span></span></a>' +
      '<button type="button" class="button" data-variant="primary">New idea</button>' +
      '<div class="menu-wrap"><button type="button" class="menu-button" aria-label="More">' + burger + "</button></div>"
    );
  }

  function renderHeaders() {
    document.querySelectorAll("[data-header]").forEach(function (h) {
      h.className = "header";
      h.innerHTML = headerHtml(h.dataset.header);
    });
  }

  function apply() {
    root.dataset.theme = state.theme;
    history.replaceState(null, "", location.pathname + query());
    favicon();
    renderBar();
    renderHeaders();
    renderers.forEach(function (fn) {
      fn(state);
    });
    document.querySelectorAll("a[data-page-link]").forEach(function (a) {
      a.href = a.getAttribute("href").split("?")[0] + query();
    });
  }

  function set(key, value) {
    state[key] = value;
    apply();
  }

  return {
    state: state,
    set: set,
    onRender: function (fn) {
      renderers.push(fn);
    },
    start: apply,
  };
})();
