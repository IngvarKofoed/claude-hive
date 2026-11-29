// Mockup only: a made-up clock that runs from the picked moment, the countdowns in the new form and in today's, and
// the controls that pick them. The page keeps the picks in its address, so a reload keeps them.
(function () {
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  var MOMENTS = [
    {
      key: "sunday",
      label: "Sunday afternoon",
      now: "2026-11-29T13:20:00",
      session: "2026-11-29T18:00:00",
      week: "2026-12-01T13:00:00",
      note: "The idea’s case: Tuesday’s weekly reset is almost 48 hours away. Today it reads “in 1 day” on the page and “1d” in the header.",
    },
    {
      key: "hour",
      label: "Under an hour",
      now: "2026-11-29T17:47:30",
      session: "2026-11-29T18:00:00",
      week: "2026-12-01T13:00:00",
      note: "Under an hour, minutes and seconds, and the seconds count down live in the header and on the page.",
    },
    {
      key: "minute",
      label: "Under a minute",
      now: "2026-11-29T17:59:15",
      session: "2026-11-29T18:00:00",
      week: "2026-12-01T13:00:00",
      note: "Under a minute, seconds only. Watch it pass: then the header reads “now” and the page “Resetting now”.",
    },
    {
      key: "days",
      label: "Days away",
      now: "2026-12-02T09:00:00",
      session: "2026-12-02T13:00:00",
      week: "2026-12-08T13:00:00",
      note: "The second unit is always there and always two digits: “4h 00m”, “6d 04h”.",
    },
    {
      key: "widest",
      label: "Widest header",
      now: "2026-11-30T13:01:00",
      session: "2026-11-30T18:00:00",
      week: "2026-12-01T13:00:00",
      note: "The widest the header gets, as today: “4h 59m” and “23h 59m”. Pick Narrowest to see it at 1,409px, the narrowest window that still shows the countdowns.",
    },
    {
      key: "passed",
      label: "Passed",
      now: "2026-11-29T18:00:20",
      session: "2026-11-29T18:00:00",
      week: "2026-12-01T13:00:00",
      note: "A reset that has passed still reads “now” in the header and “Resetting now” on the page.",
    },
  ];

  var FORMATS = [
    { key: "new", label: "New" },
    { key: "today", label: "Today" },
  ];

  var FRAMES = [
    { key: "window", label: "Window width" },
    { key: "narrowest", label: "Narrowest (1,409px)" },
  ];

  var PERIODS = [
    {
      name: "Last 24 h",
      count: "5,165 requests · 139 sessions",
      tips: [
        [61, "Start fresh when you switch tasks", "run /clear"],
        [51, "Run fewer sessions at once", "up to 13 at once"],
        [29, "Trim docs/ARCHITECTURE.md", "12k tokens per request"],
      ],
      tops: [
        ["Top skills", [["/code-review", 3], ["/spec", 2]]],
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
      ],
      tops: [
        ["Top skills", [["/code-review", 8], ["/spec", 2], ["/feature-flow", 1]]],
        ["Top MCP servers", [["playwright", 5]]],
      ],
    },
  ];

  var params = new URLSearchParams(location.search);
  var pick = {
    m: find(MOMENTS, params.get("m")) ? params.get("m") : "sunday",
    f: find(FORMATS, params.get("f")) ? params.get("f") : "new",
    h: find(FRAMES, params.get("h")) ? params.get("h") : "window",
  };

  function find(list, key) {
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  var pad = function (n) {
    return String(n).padStart(2, "0");
  };

  // ---------- The clock: starts at the moment's time and runs in real time ----------
  var startedAt = Date.now();
  var shownNow = 0; // what today's views last drew with: they redraw every 30 s
  var shownAt = 0;

  function moment() {
    return find(MOMENTS, pick.m);
  }

  function simNow() {
    return Date.parse(moment().now) + (Date.now() - startedAt);
  }

  function restartClock() {
    startedAt = Date.now();
    shownNow = simNow();
    shownAt = Date.now();
  }

  // ---------- Dates, as the app writes them ----------
  function clockTime(ms) {
    var d = new Date(ms);
    return pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }

  function dayWord(at, now) {
    var a = new Date(at);
    var diff = Math.round((startOfDay(a) - startOfDay(new Date(now))) / 86400000);
    if (diff === 0) return "today";
    if (diff === 1) return "tomorrow";
    return DAYS[a.getDay()] + " " + a.getDate() + " " + MONTHS[a.getMonth()];
  }

  // ---------- The new countdown: the two largest units, rounded down, the second padded ----------
  function twoUnits(ms) {
    var s = Math.floor(ms / 1000);
    var d = Math.floor(s / 86400);
    var h = Math.floor((s % 86400) / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    if (d >= 1) return d + "d " + pad(h) + "h";
    if (h >= 1) return h + "h " + pad(m) + "m";
    if (m >= 1) return m + "m " + pad(sec) + "s";
    return sec + "s";
  }

  // ---------- Today's countdown, copied from usageTime.ts ----------
  function timeLeft(ms) {
    var minutes = Math.floor(ms / 60000);
    var hours = Math.floor(minutes / 60);
    return { minutes: minutes, hours: hours, restMinutes: minutes % 60, days: Math.floor(hours / 24) };
  }

  function oldUntil(ms) {
    var t = timeLeft(ms);
    if (t.minutes < 1) return "in under a minute";
    if (t.minutes < 60) return "in " + t.minutes + " min";
    if (t.hours < 24) return t.restMinutes === 0 ? "in " + t.hours + " h" : "in " + t.hours + " h " + t.restMinutes + " min";
    return t.days === 1 ? "in 1 day" : "in " + t.days + " days";
  }

  function oldCountdown(ms) {
    var t = timeLeft(ms);
    if (t.minutes < 1) return "<1m";
    if (t.minutes < 60) return t.minutes + "m";
    if (t.hours < 24) return t.restMinutes === 0 ? t.hours + "h" : t.hours + "h " + t.restMinutes + "m";
    return t.days + "d";
  }

  // ---------- What each view shows ----------
  function headerCountdown(at, now) {
    var left = at - now;
    if (left <= 0) return "now";
    return pick.f === "new" ? twoUnits(left) : oldCountdown(left);
  }

  function pageReset(at, now) {
    var left = at - now;
    if (left <= 0) return "Resetting now";
    var until = pick.f === "new" ? "in " + twoUnits(left) : oldUntil(left);
    return "Resets " + dayWord(at, now) + " at " + clockTime(at) + " · " + until;
  }

  function windows() {
    var m = moment();
    return [
      { kind: "session", label: "Current session", short: "Session", long: "session", percent: 34, severity: "normal", at: Date.parse(m.session) },
      { kind: "weekly_all", label: "Current week (all models)", short: "Week", long: "week", percent: 76, severity: "warning", at: Date.parse(m.week) },
      { kind: "weekly_fable", label: "Current week (Fable)", percent: 12, severity: "normal", at: Date.parse(m.week) },
    ];
  }

  function bar(percent, severity, size, label) {
    var w = Math.min(100, Math.max(0, percent));
    return (
      '<svg class="bar" viewBox="0 0 100 1" preserveAspectRatio="none" data-size="' + size + '" data-severity="' + severity + '"' +
      (label
        ? ' role="meter" aria-label="' + esc(label) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + w + '"'
        : ' aria-hidden="true"') +
      '><rect class="track" x="0" y="0" width="100" height="1"></rect><rect class="fill" x="0" y="0" width="' + w + '" height="1"></rect></svg>'
    );
  }

  var meter = document.getElementById("meter");
  var limitsBox = document.getElementById("limits");

  function render() {
    var real = simNow();
    // Today's views redraw every 30 s; the new ones every second, so seconds count down live under an hour.
    if (pick.f === "today") {
      if (Date.now() - shownAt >= 30000) {
        shownNow = real;
        shownAt = Date.now();
      }
    } else {
      shownNow = real;
      shownAt = Date.now();
    }
    var now = shownNow;
    var ws = windows();
    var shown = ws.slice(0, 2);

    meter.innerHTML = shown
      .map(function (w) {
        return (
          '<span class="meter-window" data-severity="' + w.severity + '">' +
          '<span class="meter-label">' + w.short + "</span>" +
          bar(w.percent, w.severity, "meter") +
          '<span class="meter-percent">' + w.percent + "%</span>" +
          '<span class="meter-reset">· ' + headerCountdown(w.at, now) + "</span>" +
          "</span>"
        );
      })
      .join("");
    meter.setAttribute(
      "aria-label",
      "Usage: " + shown.map(function (w) { return w.long + " " + w.percent + "% used"; }).join(", "),
    );
    meter.title =
      shown.map(function (w) { return w.short + " " + w.percent + "% used, resets " + dayWord(w.at, now) + " " + clockTime(w.at); }).join("\n") +
      "\nUpdated 2 min ago";

    limitsBox.innerHTML = ws
      .map(function (w) {
        return (
          '<div class="limit" data-severity="' + w.severity + '">' +
          '<div class="limit-top"><span class="limit-name">' + esc(w.label) + '</span><span class="limit-percent">' + w.percent + "% used</span></div>" +
          bar(w.percent, w.severity, "page", w.label) +
          '<p class="limit-reset">' + pageReset(w.at, now) + "</p>" +
          "</div>"
        );
      })
      .join("");

    var d = new Date(real);
    document.getElementById("mock-clock").textContent =
      "Mockup clock: " + DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()] + " " +
      pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  // ---------- The tips panel: unchanged, here so the page looks whole ----------
  document.getElementById("periods").innerHTML = PERIODS.map(function (p) {
    return (
      '<section class="period" aria-label="' + esc(p.name) + '">' +
      '<div class="period-head"><h3 class="period-name">' + esc(p.name) + '</h3><span class="period-count">' + esc(p.count) + "</span></div>" +
      '<ul class="tips">' +
      p.tips
        .map(function (t) {
          return (
            '<li class="tip"><span class="tip-share">' + t[0] + '%</span><span class="tip-body"><span class="tip-title">' + esc(t[1]) +
            "</span>" + (t[2] ? '<span class="tip-detail">' + esc(t[2]) + "</span>" : "") + "</span></li>"
          );
        })
        .join("") +
      "</ul>" +
      '<div class="tops">' +
      p.tops
        .map(function (top) {
          return (
            '<div class="top"><span class="legend">' + esc(top[0]) + '</span><span class="top-chips">' +
            top[1].map(function (c) { return '<span class="chip">' + esc(c[0]) + " " + c[1] + "%</span>"; }).join("") +
            "</span></div>"
          );
        })
        .join("") +
      "</div></section>"
    );
  }).join("");

  // ---------- The mockup controls ----------
  function note() {
    var text = moment().note;
    if (pick.f === "today") text += " Showing today’s countdown: whole days from a day up, and both views redraw only every 30 s.";
    document.getElementById("mock-note").textContent = text;
  }

  function group(id, key, list, onPick) {
    var box = document.getElementById(id);
    list.forEach(function (item) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "mock-option";
      b.textContent = item.label;
      b.dataset.key = item.key;
      b.setAttribute("aria-pressed", String(pick[key] === item.key));
      b.onclick = function () {
        pick[key] = item.key;
        box.querySelectorAll(".mock-option").forEach(function (o) {
          o.setAttribute("aria-pressed", String(o.dataset.key === item.key));
        });
        history.replaceState(null, "", "?" + new URLSearchParams(pick).toString());
        if (onPick) onPick();
        note();
        render();
      };
      box.appendChild(b);
    });
  }

  function applyFrame() {
    document.body.dataset.frame = pick.h;
  }

  group("mock-moment", "m", MOMENTS, restartClock);
  group("mock-format", "f", FORMATS, restartClock);
  group("mock-frame", "h", FRAMES, applyFrame);

  applyFrame();
  restartClock();
  note();
  render();
  setInterval(render, 250);
})();
