// Mockup only: made-up usage in each state, and the switcher that picks one. The numbers and tips are shaped like a
// real `claude -p "/usage" --output-format json` run (its usage_report.rate_limits and its text).
(function () {
  var params = new URLSearchParams(location.search);
  var state = params.get("s") || "normal";
  var style = params.get("m") || "inline";
  var tipsMode = params.get("t") || "auto";
  var collapsed = params.get("c") === "1";

  var SESSION_RESET = "Resets today at 11:00 · in 4 h 41 min";
  var WEEK_RESET = "Resets Sat 6 Dec at 03:00 · in 6 days";

  var LIMITS = {
    normal: [
      { name: "Current session", short: "Session", percent: 6, severity: "normal", reset: SESSION_RESET, shortReset: "11:00" },
      { name: "Current week (all models)", short: "Week", percent: 1, severity: "normal", reset: WEEK_RESET, shortReset: "Sat 6 Dec 03:00" },
      { name: "Current week (Fable)", percent: 0, severity: "normal", reset: WEEK_RESET },
    ],
    warning: [
      { name: "Current session", short: "Session", percent: 78, severity: "warning", reset: SESSION_RESET, shortReset: "11:00" },
      { name: "Current week (all models)", short: "Week", percent: 46, severity: "normal", reset: WEEK_RESET, shortReset: "Sat 6 Dec 03:00" },
      { name: "Current week (Fable)", percent: 12, severity: "normal", reset: WEEK_RESET },
    ],
    critical: [
      { name: "Current session", short: "Session", percent: 96, severity: "critical", reset: SESSION_RESET, shortReset: "11:00" },
      { name: "Current week (all models)", short: "Week", percent: 83, severity: "warning", reset: WEEK_RESET, shortReset: "Sat 6 Dec 03:00" },
      { name: "Current week (Fable)", percent: 40, severity: "normal", reset: WEEK_RESET },
    ],
  };
  // What "unavailable" still has: the last numbers that were read, shown greyed on the page only.
  LIMITS.failed = LIMITS.normal;

  var PERIODS = [
    {
      name: "Last 24 h",
      count: "5,165 requests · 139 sessions",
      tips: [
        [61, "Start fresh when you switch tasks", "run /clear"],
        [57, "Check which models your subagents use", "share covers whole sessions, not only subagents"],
        [51, "Run fewer sessions at once", "up to 13 at once"],
        [29, "Trim ~/work/claude-hive/docs/ARCHITECTURE.md", "12k tokens per request"],
      ],
      tops: [
        ["Top skills", [["/code-review", 3], ["/spec", 2]]],
        ["Top subagents", [["general-purpose", 4], ["spec", 1]]],
        ["Top MCP servers", [["playwright", 8], ["hive", 1]]],
      ],
    },
    {
      name: "Last 7 days",
      count: "21,899 requests · 305 sessions",
      tips: [
        [75, "Start fresh when you switch tasks", "run /clear"],
        [33, "Review sessions active over many hours", "whole sessions with requests in 8 or more separate hours"],
        [25, "Run fewer sessions at once", "up to 20 at once"],
        [23, "Check which model “general-purpose” subagents use", ""],
        [19, "Trim ~/work/flux/docs/ARCHITECTURE.md", "18k tokens per request"],
      ],
      tops: [
        ["Top skills", [["/code-review", 8], ["/spec", 2], ["/feature-flow", 1], ["/foss-design-system", 1]]],
        ["Top subagents", [["general-purpose", 23], ["feature-flow", 2], ["spec", 1]]],
        ["Top MCP servers", [["playwright", 5]]],
      ],
    },
  ];

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function query(over) {
    var p = new URLSearchParams({ s: state, m: style, t: tipsMode, c: collapsed ? "1" : "0" });
    Object.keys(over || {}).forEach(function (k) {
      p.set(k, over[k]);
    });
    return "?" + p.toString();
  }

  // Links between the mockup's pages keep the chosen state.
  document.querySelectorAll("a[data-keep]").forEach(function (a) {
    a.setAttribute("href", a.getAttribute("href").split("?")[0] + query());
  });

  // ---------- The header meter ----------
  var meter = document.getElementById("meter");
  if (meter) {
    meter.setAttribute("href", "usage.html" + query());
    meter.dataset.style = style;
    var limits = LIMITS[state];
    if (limits && state !== "failed") {
      var shown = limits.slice(0, 2);
      meter.innerHTML = shown
        .map(function (l) {
          return (
            '<span class="meter-window" data-severity="' + l.severity + '">' +
            '<span class="meter-label">' + l.short + "</span>" +
            '<span class="meter-bar" aria-hidden="true"><span class="meter-fill" style="width:' + Math.max(l.percent, 2) + '%"></span></span>' +
            '<span class="meter-percent">' + l.percent + "%</span>" +
            "</span>"
          );
        })
        .join("");
      meter.setAttribute(
        "aria-label",
        "Usage: session " + shown[0].percent + "% used, week " + shown[1].percent + "% used",
      );
      meter.title =
        "Session " + shown[0].percent + "% used, resets " + shown[0].shortReset +
        "\nWeek (all models) " + shown[1].percent + "% used, resets " + shown[1].shortReset +
        "\nUpdated 2 min ago";
    } else {
      meter.dataset.style = "note";
      var note = { reading: "Reading usage…", nolimits: "No plan limits", failed: "Usage unavailable" }[state];
      meter.innerHTML =
        '<span class="meter-note"' + (state === "failed" ? ' data-tone="failed"' : "") + ">" + note + "</span>";
      meter.setAttribute("aria-label", note);
      meter.title =
        state === "failed"
          ? "Couldn't read usage 41 min ago. The hive tries again in 5 min."
          : state === "nolimits"
            ? "Claude Code is signed in with an API key, which has no plan limits."
            : "Reading usage from Claude Code";
    }
  }

  // ---------- The Usage page ----------
  var subtitle = document.getElementById("usage-subtitle");
  var limitsBox = document.getElementById("limits");
  var tipsBox = document.getElementById("tips");

  function limitRows(list) {
    return list
      .map(function (l) {
        return (
          '<div class="limit" data-severity="' + l.severity + '">' +
          '<div class="limit-top"><span class="limit-name">' + esc(l.name) + "</span>" +
          '<span class="limit-percent">' + l.percent + "% used</span></div>" +
          '<div class="bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + l.percent + '" aria-label="' + esc(l.name) + '">' +
          '<span class="bar-fill" style="width:' + Math.max(l.percent, 1) + '%"></span></div>' +
          '<p class="limit-reset">' + esc(l.reset) + "</p>" +
          "</div>"
        );
      })
      .join("");
  }

  if (limitsBox) {
    if (state === "normal" || state === "warning" || state === "critical") {
      subtitle.textContent = "On your Claude subscription. Read from Claude Code’s /usage, updated 2 min ago.";
      limitsBox.innerHTML =
        '<h2 class="panel-title">Plan limits</h2><div class="limits">' + limitRows(LIMITS[state]) + "</div>";
    } else if (state === "reading") {
      subtitle.textContent = "On your Claude subscription. Read from Claude Code’s /usage.";
      limitsBox.innerHTML =
        '<h2 class="panel-title">Plan limits</h2>' +
        '<p class="gathering"><span class="spinner" aria-hidden="true"></span>Reading usage from Claude Code…</p>';
    } else if (state === "nolimits") {
      subtitle.textContent = "Read from Claude Code’s /usage, updated 2 min ago.";
      limitsBox.innerHTML =
        '<h2 class="panel-title">Plan limits</h2>' +
        '<div class="message"><p><strong>No plan limits to show.</strong></p>' +
        "<p>Claude Code is signed in with an API key, which has no session or weekly limits.</p></div>";
    } else if (state === "failed") {
      subtitle.textContent = "On your Claude subscription. Read from Claude Code’s /usage.";
      limitsBox.insertAdjacentHTML(
        "beforebegin",
        '<p class="error" role="alert">Couldn’t read usage: <span class="code">claude -p "/usage"</span> didn’t answer within 30 s. The hive tries again in 5 min.</p>',
      );
      limitsBox.innerHTML =
        '<div class="panel-head"><h2 class="panel-title">Plan limits</h2>' +
        '<span class="panel-note">Last read at 05:38, 41 min ago. These may be out of date.</span></div>' +
        '<div class="limits" data-stale>' + limitRows(LIMITS.failed) + "</div>";
    }
  }

  function renderTips(mode) {
    var head =
      '<div class="panel-head"><h2 class="panel-title">What’s contributing to your usage?</h2>' +
      '<span class="panel-note">Approximate · sessions on this machine only · shares overlap</span></div>';
    if (mode === "gathering") {
      tipsBox.innerHTML =
        head +
        '<p class="gathering"><span class="spinner" aria-hidden="true"></span>Gathering tips from this machine’s sessions. This takes a few seconds.</p>' +
        '<div class="periods" aria-hidden="true">' +
        [0, 1]
          .map(function () {
            return (
              '<div class="skeleton"><div class="skeleton-line" style="width:40%"></div>' +
              '<div class="skeleton-line" style="width:90%"></div><div class="skeleton-line" style="width:75%"></div>' +
              '<div class="skeleton-line" style="width:82%"></div></div>'
            );
          })
          .join("") +
        "</div>";
      return;
    }
    if (mode === "failed") {
      tipsBox.innerHTML =
        head +
        '<p class="error" role="alert">Couldn’t gather the tips: <span class="code">claude -p "/usage"</span> didn’t answer within 30 s.</p>' +
        '<div class="actions"><button type="button" class="button" data-compact id="tips-retry">Try again</button></div>';
      document.getElementById("tips-retry").onclick = function () {
        renderTips("gathering");
        setTimeout(function () {
          renderTips("loaded");
        }, 2500);
      };
      return;
    }
    tipsBox.innerHTML =
      head +
      '<div class="periods">' +
      PERIODS.map(function (p) {
        return (
          '<section class="period" aria-label="' + p.name + '">' +
          '<div class="period-head"><h3 class="period-name">' + p.name + '</h3><span class="period-count">' + p.count + "</span></div>" +
          '<ul class="tips">' +
          p.tips
            .map(function (t) {
              return (
                '<li class="tip"><span class="tip-share">' + t[0] + '%</span><span class="tip-body">' +
                '<span class="tip-title">' + esc(t[1]) + "</span>" +
                (t[2] ? '<span class="tip-detail">' + esc(t[2]) + "</span>" : "") +
                "</span></li>"
              );
            })
            .join("") +
          "</ul>" +
          '<div class="tops">' +
          p.tops
            .map(function (top) {
              return (
                '<div class="top"><span class="legend">' + top[0] + '</span><span class="top-chips">' +
                top[1]
                  .map(function (c) {
                    return '<span class="chip"><span class="chip-name">' + esc(c[0]) + "</span> " + c[1] + "%</span>";
                  })
                  .join("") +
                "</span></div>"
              );
            })
            .join("") +
          "</div></section>"
        );
      }).join("") +
      "</div>";
  }

  if (tipsBox) {
    if (tipsMode === "auto") {
      // The tips are fetched when the page opens, and take a few seconds.
      renderTips("gathering");
      setTimeout(function () {
        renderTips("loaded");
      }, 2500);
    } else {
      renderTips(tipsMode);
    }
  }

  // ---------- The switcher (mockup only) ----------
  function group(label, key, current, options) {
    return (
      '<div class="mock-group"><span class="mock-label">' + label + '</span><div class="mock-options">' +
      options
        .map(function (o) {
          return '<button type="button" data-key="' + key + '" data-value="' + o[0] + '" aria-pressed="' + (o[0] === current) + '">' + o[1] + "</button>";
        })
        .join("") +
      "</div></div>"
    );
  }

  var mock = document.createElement("aside");
  mock.className = "mock";
  if (collapsed) mock.dataset.collapsed = "";
  mock.innerHTML =
    '<div class="mock-head"><span>Mockup states</span><button type="button" id="mock-toggle">' + (collapsed ? "Show" : "Hide") + "</button></div>" +
    '<div class="mock-body">' +
    group("Usage", "s", state, [
      ["normal", "Normal"],
      ["warning", "Warning"],
      ["critical", "Critical"],
      ["reading", "Reading"],
      ["nolimits", "No plan limits"],
      ["failed", "Unavailable"],
    ]) +
    group("Header meter", "m", style, [
      ["inline", "Inline"],
      ["stacked", "Stacked"],
    ]) +
    (tipsBox
      ? group("Tips", "t", tipsMode, [
          ["auto", "Load on open"],
          ["gathering", "Gathering"],
          ["failed", "Failed"],
        ])
      : "") +
    "</div>";
  document.body.appendChild(mock);
  mock.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.id === "mock-toggle") {
      location.search = query({ c: collapsed ? "0" : "1" });
      return;
    }
    if (b.dataset.key) {
      var over = {};
      over[b.dataset.key] = b.dataset.value;
      location.search = query(over);
    }
  });
})();
