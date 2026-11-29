// Mockup only: one card's lanes, rounds, sessions and subagents, with made-up token counts.
// Usage per model is [input, cache write, cache read, output] in tokens.

// The hive's own price table: API list prices per million tokens, updated by hand.
window.PRICES = {
  opus: { name: "Opus", id: "claude-opus-5-5", input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
  sonnet: { name: "Sonnet", id: "claude-sonnet-5-5", input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
  haiku: { name: "Haiku", id: "claude-haiku-5-5", input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5 },
  fable: { name: "Fable", id: "claude-fable-5-2", input: 8, cacheWrite: 10, cacheRead: 0.2, output: 40 },
};
window.PRICES_UPDATED = "29 Nov 2026";

window.CARD = {
  title: "Adjustable printer font size",
  project: "flux",
};

// Every lane the card has been in, in lane order. Each round is one visit, oldest first.
window.LANES_DONE = [
  {
    lane: "Refine",
    rounds: [
      {
        when: "26 Nov 09:12 · 48 min",
        rows: [
          { who: "Product owner", meta: "4 turns", usage: { opus: [6200, 148000, 1720000, 13800] } },
          { who: "Setup", meta: "1 turn, in the background", usage: { sonnet: [3100, 61000, 840000, 7400] } },
        ],
      },
    ],
  },
  {
    lane: "Mockup",
    rounds: [
      {
        when: "26 Nov 10:05 · 1 h 31 min",
        rows: [
          { who: "Designer", meta: "5 turns", usage: { opus: [9400, 212000, 3150000, 41200] } },
          { who: "Explore: the printer settings screen", sub: true, meta: "Subagent", usage: { haiku: [2100, 38000, 410000, 3900] } },
        ],
      },
    ],
  },
  {
    lane: "Spec",
    rounds: [
      {
        when: "26 Nov 11:40 · 1 h 18 min",
        rows: [
          { who: "Spec writer", meta: "4 turns, one of them Review findings", usage: { opus: [7800, 236000, 2480000, 28600] } },
          { who: "Spec reviewer", meta: "1 turn", usage: { fable: [2400, 54000, 380000, 9100] } },
        ],
      },
      {
        amendment: 1,
        when: "26 Nov 16:14 · 6 min",
        rows: [
          { who: "Spec amender · Amendment 1", meta: "1 turn, in the spec writer's session", usage: { opus: [3300, 46000, 1920000, 9700] } },
        ],
      },
    ],
  },
  {
    lane: "Plan",
    rounds: [
      {
        when: "26 Nov 13:02 · 17 min",
        rows: [{ who: "Planner", meta: "1 turn", usage: { opus: [4100, 96000, 1380000, 11200] } }],
      },
      {
        amendment: 1,
        when: "26 Nov 16:21 · 5 min",
        rows: [{ who: "Planner", meta: "1 turn", usage: { opus: [2800, 31000, 1460000, 6200] } }],
      },
    ],
  },
  {
    lane: "Build",
    rounds: [
      {
        when: "26 Nov 13:20 · 1 h 11 min",
        rows: [
          { who: "Developer", meta: "1 turn", usage: { opus: [14800, 382000, 9420000, 61900], haiku: [1200, 0, 0, 300] } },
          { who: "Chunk 2: the font size field", sub: true, meta: "Subagent", usage: { sonnet: [5200, 118000, 2110000, 22400] } },
          { who: "Chunk 3: the migration", sub: true, meta: "Subagent", usage: { sonnet: [3900, 84000, 1240000, 14100] } },
        ],
      },
      {
        when: "26 Nov 15:02 · 22 min",
        rows: [{ who: "Developer", meta: "1 turn, with Check round 1's 2 bugs", usage: { opus: [3900, 88000, 2970000, 14300] } }],
      },
      {
        amendment: 1,
        when: "26 Nov 16:27 · 22 min",
        rows: [{ who: "Developer", meta: "1 turn", usage: { opus: [3600, 71000, 3420000, 12800] } }],
      },
    ],
  },
  {
    lane: "Check",
    rounds: [
      {
        when: "26 Nov 14:31 · 31 min",
        rows: [
          { who: "Reviewer", meta: "1 turn", usage: { opus: [5600, 164000, 2860000, 19700] } },
          { who: "Tester", meta: "1 turn", usage: { sonnet: [4800, 121000, 3340000, 17800] } },
        ],
      },
      {
        when: "26 Nov 15:24 · 46 min",
        rows: [
          { who: "Reviewer", meta: "1 turn", usage: { opus: [5100, 142000, 2410000, 16800] } },
          { who: "Tester", meta: "1 turn", usage: { sonnet: [4300, 108000, 2980000, 15200] } },
          { who: "Spec keeper · batch", meta: "1 turn, in the spec writer's session", usage: { opus: [6800, 196000, 1540000, 12900] } },
        ],
      },
      {
        amendment: 1,
        when: "26 Nov 16:49 · 23 min",
        rows: [
          { who: "Reviewer", meta: "1 turn", usage: { opus: [4700, 133000, 2210000, 14900] } },
          { who: "Tester", meta: "1 turn", usage: { sonnet: [3900, 99000, 2640000, 13600] } },
        ],
      },
    ],
  },
  {
    lane: "Try it",
    rounds: [
      {
        when: "26 Nov 16:10 · 4 min",
        rows: [
          { who: "Feedback reader · Send back", meta: "1 turn, in the spec writer's session", usage: { opus: [2100, 22000, 1810000, 3800] } },
        ],
      },
      {
        when: "26 Nov 17:12 · 18 min",
        empty: "No session ran: you tried the app and accepted it.",
        rows: [],
      },
    ],
  },
  {
    lane: "Ship",
    rounds: [
      {
        when: "26 Nov 17:30 · 2 min",
        rows: [{ who: "Committer", meta: "1 turn", usage: { sonnet: [1800, 24000, 160000, 900] } }],
      },
    ],
  },
];

// The same card earlier, in Check round 2 with both turns running.
window.LANES_CHECK = (function () {
  var copy = JSON.parse(JSON.stringify(window.LANES_DONE));
  var keep = ["Refine", "Mockup", "Spec", "Plan", "Build", "Check"];
  copy = copy.filter(function (l) { return keep.indexOf(l.lane) >= 0; });
  copy.forEach(function (l) {
    l.rounds = l.rounds.filter(function (r) { return !r.amendment; });
  });
  var check = copy.find(function (l) { return l.lane === "Check"; });
  check.rounds[1].when = "26 Nov 15:24 · since 12 min";
  check.rounds[1].rows = [
    { who: "Reviewer", meta: "1 turn", running: true, usage: { opus: null } },
    { who: "Tester", meta: "1 turn", running: true, usage: { sonnet: null } },
  ];
  return copy;
})();

// The same card in Done, but it started before the hive counted tokens: its first lanes have nothing recorded.
window.LANES_OLD = (function () {
  var copy = JSON.parse(JSON.stringify(window.LANES_DONE));
  copy.forEach(function (l) {
    l.rounds.forEach(function (r, i) {
      var before = l.lane === "Refine" || l.lane === "Mockup" || ((l.lane === "Spec" || l.lane === "Plan") && i === 0);
      if (before) r.rows.forEach(function (row) { row.notRecorded = true; });
    });
  });
  return copy;
})();
