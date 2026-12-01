// Mockup only: made-up cards and their lane visits. Times are local, "YYYY-MM-DDTHH:MM".
// A visit: lane, in, out (null while the card is there), amendment, cause (what sent it back), sessions, tokens,
// chat ([author, html]), and art (what the visit produced: a panel title and its html).
(function () {
  var LANE_NAMES = {
    ideas: "Ideas", refine: "Refine", mockup: "Mockup", spec: "Spec", plan: "Plan", build: "Build",
    check: "Check", tryit: "Try it", ship: "Ship", done: "Done",
  };
  window.LANE_NAMES = LANE_NAMES;
  window.LANE_ORDER = ["ideas", "refine", "mockup", "spec", "plan", "build", "check", "tryit", "ship", "done"];
  // The chat panel's title in each lane, as the card page's look-back names it.
  window.CHAT_TITLE = {
    ideas: "Project chat", refine: "Product owner", mockup: "Designer", spec: "Spec writer", plan: "Planner",
    build: "Developer", check: "Reviewer", tryit: "Your call", ship: "Landing", done: "Landed",
  };

  // ---------- What the visits produced ----------
  var BRIEF =
    '<div class="artifact">' +
    '<h3 class="artifact-title">A font size per printer</h3>' +
    '<section class="artifact-section"><h4 class="artifact-heading">Problem</h4><p>Labels print at a fixed 10 pt, too small to read from a metre away on the lab\'s label printer.</p></section>' +
    '<section class="artifact-section"><h4 class="artifact-heading">Who it\'s for</h4><p>Lab staff reading labels on sample racks.</p></section>' +
    '<section class="artifact-section"><h4 class="artifact-heading">What done looks like</h4><ul class="artifact-list"><li>Each printer has its own font size, set in Preferences → Printers</li><li>From 8 to 24 pt; existing printers keep printing as they do today</li><li>Labels print at their printer\'s size</li></ul></section>' +
    '<section class="artifact-section"><h4 class="artifact-heading">Out of scope</h4><ul class="artifact-list"><li>Fonts other than the label font</li><li>Sizes per label template</li></ul></section>' +
    "</div>";

  function spec(limit, amendments) {
    return (
      '<div class="spec-md">' +
      "<h1>Adjustable printer font size</h1>" +
      "<h2>Outcome</h2><ul>" +
      "<li>Each printer has its own font size, from 8 to " + limit + " pt, in Preferences → Printers.</li>" +
      "<li>Labels print at their printer's size. Existing printers start at 12.</li></ul>" +
      "<h2>Key decisions</h2><ul>" +
      "<li><strong>Per printer</strong>, not one size for all printers. (new)</li>" +
      "<li><strong>A number field with steppers</strong>, not a slider: the mockup's version B.</li>" +
      "<li><strong>Existing printers get 12</strong>, what they print at today.</li></ul>" +
      "<h2>How to verify</h2><ul>" +
      "<li>Set a printer to 18 and print a test label: its text is 18 pt.</li>" +
      "<li>Type 0, or " + (limit + 1) + ": the field refuses it and keeps the last size.</li>" +
      "<li>An existing printer shows 12 after the update.</li></ul>" +
      (amendments ? "<h2>Amendments</h2><ul>" + amendments + "</ul>" : "") +
      "</div>"
    );
  }
  var SPEC_1 = spec(24, "");
  var SPEC_2 = spec(
    32,
    "<li>30 Nov 15:39 · Spec keeper: the font size lives on the <code>printers</code> table, which had no column for it.</li>" +
      "<li>30 Nov 16:19 · Amendment 1: the limit is 32, not 24, from your Try it feedback.</li>",
  );

  var PLAN_1 =
    '<div class="artifact"><section class="artifact-section"><h4 class="artifact-heading">Steps</h4><ol class="artifact-steps">' +
    '<li><p class="artifact-sub">Add <code>font_size</code> to printers</p><p class="detail">A migration, with 12 for every existing printer.</p><p class="artifact-check">Checked by: the migration test</p></li>' +
    '<li><p class="artifact-sub">The field in Preferences → Printers</p><p class="detail">A number field with steppers, 8 to 24.</p><p class="artifact-check">Checked by: PrinterSettings.test.tsx</p></li>' +
    '<li><p class="artifact-sub">Print at the stored size</p><p class="artifact-check">Checked by: a label rendered at 18 pt</p></li>' +
    '</ol></section><section class="artifact-section"><h4 class="artifact-heading">Chunks</h4><ul class="artifact-items">' +
    '<li class="artifact-item"><p class="artifact-sub">Database and printing · Opus</p><span class="file"><span class="chip" data-mono>src/db/migrations/014_printer_font.sql</span><span class="chip" data-mono>src/print/labels.ts</span></span></li>' +
    '<li class="artifact-item"><p class="artifact-sub">Settings screen · Sonnet</p><span class="file"><span class="chip" data-mono>src/printers/PrinterSettings.tsx</span></span></li>' +
    "</ul></section></div>";

  var PLAN_2 =
    '<div class="artifact"><section class="artifact-section"><h4 class="artifact-heading">Steps</h4><ol class="artifact-steps">' +
    '<li><p class="artifact-sub">Raise the field\'s limit to 32</p><p class="artifact-check">Checked by: PrinterSettings.test.tsx</p></li>' +
    '<li><p class="artifact-sub">Let the label wrap above the field on a narrow window</p><p class="detail">The bug from the same feedback.</p><p class="artifact-check">Checked by: the tester at 40rem</p></li>' +
    "</ol></section></div>";

  function build(what, files, issues) {
    return (
      '<div class="artifact"><section class="artifact-section"><h4 class="artifact-heading">What was built</h4><p>' + what + "</p>" +
      '<p class="artifact-sub">Departures from the plan</p><p class="detail">None.</p></section>' +
      '<section class="artifact-section"><h4 class="artifact-heading">Files changed</h4>' +
      files.map(function (f) { return '<span class="file"><span class="chip" data-mono>' + f[0] + '</span><span class="counts">' + f[1] + "</span></span>"; }).join("") +
      "</section>" +
      '<section class="artifact-section"><h4 class="artifact-heading">Spec issues</h4>' + (issues || '<p class="detail">None.</p>') + "</section></div>"
    );
  }
  var BUILD_1 = build(
    "All three steps: the column and its migration, the field in Preferences → Printers, and printing at the stored size.",
    [["src/db/migrations/014_printer_font.sql", "+18"], ["src/printers/PrinterSettings.tsx", "+64 −3"], ["src/print/labels.ts", "+12 −4"]],
    '<ul class="artifact-items"><li class="artifact-item"><p class="artifact-sub">Technical design · the settings table</p><p class="detail">The spec puts the size in the settings table, which has no per-printer column.</p><p class="detail">Built as: a <code>font_size</code> column on <code>printers</code>.</p></li></ul>',
  );
  var BUILD_2 = build(
    "Fixed both bugs: the field now refuses 0 and anything over 24, and the migration gives existing printers 12.",
    [["src/printers/PrinterSettings.tsx", "+9 −2"], ["src/db/migrations/014_printer_font.sql", "+3 −1"]],
  );
  var BUILD_3 = build(
    "Raised the limit to 32, and the label now wraps above the field below 40rem.",
    [["src/printers/PrinterSettings.tsx", "+6 −3"], ["src/printers/PrinterSettings.module.css", "+8"]],
  );
  var BUILD_4 = build(
    "Resolved the conflict with main: main moved the printer list into a table, so the font size is now one of its columns.",
    [["src/printers/PrinterSettings.tsx", "+41 −38"], ["src/printers/PrinterTable.tsx", "+22 −2"]],
  );

  var BUGS_1 =
    '<ul class="artifact-items">' +
    '<li class="artifact-item"><span class="chip" data-mono>src/printers/PrinterSettings.tsx:61</span><p class="detail">The font size field accepts 0 and saves it.</p></li>' +
    '<li class="artifact-item"><span class="chip" data-mono>src/db/migrations/014_printer_font.sql</span><p class="detail">Existing printers get no font size, so printing falls back to 10.</p></li></ul>';

  function check(bugs, tester, issues) {
    return (
      '<div class="artifact"><section class="artifact-section"><h4 class="artifact-heading">Bugs</h4>' + (bugs || '<p class="detail">No bugs.</p>') + "</section>" +
      '<section class="artifact-section"><h4 class="artifact-heading">How to verify</h4><ul class="artifact-items">' +
      tester.map(function (t) { return '<li class="artifact-item"><span class="badge" data-small data-tone="' + (t[0] === "pass" ? "done" : "stopped") + '">' + (t[0] === "pass" ? "✓ pass" : "■ fail") + '</span><p class="detail">' + t[1] + "</p></li>"; }).join("") +
      "</ul></section>" + (issues ? '<section class="artifact-section"><h4 class="artifact-heading">Spec issues</h4>' + issues + "</section>" : "") + "</div>"
    );
  }
  var CHECK_1 = check(BUGS_1, [["pass", "Set a printer to 18 and print a test label: its text is 18 pt."], ["fail", "Type 0, or 25: the field saved 0."], ["fail", "An existing printer showed no size after the update."]]);
  var CHECK_2 = check(null, [["pass", "Set a printer to 18 and print a test label: its text is 18 pt."], ["pass", "Type 0, or 25: the field refuses it."], ["pass", "An existing printer shows 12 after the update."]],
    '<ul class="artifact-items"><li class="artifact-item"><p class="artifact-sub">Technical design · the settings table</p><p class="detail">Spec keeper: the spec was wrong, minor. The spec now says the size lives on <code>printers</code>.</p></li></ul>');
  var CHECK_3 = check(null, [["pass", "Type 33: the field refuses it, and 32 is kept."], ["pass", "At 40rem the label sits above the field."]]);
  var CHECK_4 = check(null, [["pass", "The printer table shows each printer's font size."], ["pass", "Set a printer to 18 and print a test label: its text is 18 pt."]]);

  var FEEDBACK_WORDS = "The limit should be 32, not 24: the lab's labels are read from a metre away. And the label overlaps the field on a narrow window.";
  var TRYIT_1 =
    '<div class="artifact"><section class="artifact-section"><h4 class="artifact-heading">Your feedback</h4><p>' + FEEDBACK_WORDS + "</p></section>" +
    '<section class="artifact-section"><h4 class="artifact-heading">How the spec keeper read it</h4><ul class="artifact-items">' +
    '<li class="artifact-item"><span class="chip">Spec</span><p class="detail">The limit is 32, not 24: it changes the Outcome.</p></li>' +
    '<li class="artifact-item"><span class="chip">Bug</span><p class="detail">The label overlaps the field on a narrow window.</p></li></ul>' +
    '<p class="detail">So the card went to Spec as Amendment 1, and the bug went with it to the developer.</p></section></div>';

  var MOCKUP =
    '<div class="artifact"><section class="artifact-section"><h4 class="artifact-heading">Version B, picked · kept in <code>docs/mockups/adjustable-printer-font-size-3c1f/</code></h4>' +
    '<div class="mock-frame"><strong>Preferences → Printers</strong>' +
    '<div class="mock-frame-row"><span>Lab label printer · Zebra ZD421</span><span><span class="pin">1</span> <span class="mock-frame-field">18 pt ▴▾</span></span></div>' +
    '<div class="mock-frame-row"><span>Office · Brother QL-820</span><span class="mock-frame-field">12 pt ▴▾</span></div></div>' +
    '<p><a href="#" data-toast="Opens the mockup the card kept, as Home\'s Mockup link does.">Open the mockup</a></p></section>' +
    '<section class="artifact-section"><h4 class="artifact-heading">Your comments</h4><ul class="artifact-items"><li class="artifact-item"><span class="chip"><span class="pin">1</span> Font size field</span><p class="detail">max 24</p></li></ul></section>' +
    '<section class="artifact-section"><h4 class="artifact-heading">Version A, not picked</h4><p class="detail">A slider in the print dialog.</p></section></div>';

  var IDEA =
    '<div class="artifact"><h3 class="artifact-title">Adjustable printer font size</h3><p>The printer font is too small for some users. Make it adjustable.</p></div>';

  // ---------- The card that went round the loop ----------
  function loopVisits() {
    return [
      { lane: "ideas", in: "2026-11-30T08:50", out: "2026-11-30T09:12", chat: [], noChat: "A typed idea has no chat.", art: ["Idea", IDEA] },
      {
        lane: "refine", in: "2026-11-30T09:12", out: "2026-11-30T10:00",
        sessions: [["Product owner", "turns 1–4"], ["Setup", "in the background"]], round: 1, tokens: "≈ $0.88",
        chat: [
          ["product-owner", "I've read how labels are printed today. Here's a draft brief. One question first: should the size be set per printer, or once for all printers?"],
          ["you", "Per printer. The lab's label printer needs bigger text than the office one."],
          ["product-owner", "Per printer, then. What range? I'd go from 8 to 24 pt, with existing printers kept as they are."],
          ["you", "8 to 24 is fine."],
          ["product-owner", "The brief is ready, with no open points left. I think it's ready for Good."],
          ["hive", "Good · on to Mockup."],
        ],
        art: ["Brief", BRIEF],
      },
      {
        lane: "mockup", in: "2026-11-30T10:00", out: "2026-11-30T11:31",
        sessions: [["Designer", "turns 1–5"]], round: 1, tokens: "≈ $1.51",
        chat: [
          ["designer", "Two versions: A puts a slider in the print dialog, B a number field in Preferences → Printers."],
          ["hive", "Versions to compare: A and B."],
          ["you", "B. On the field: max 24."],
          ["designer", "Capped the field at 24, with steppers. I think it's ready."],
          ["hive", "Good · kept in docs/mockups/adjustable-printer-font-size-3c1f/."],
        ],
        art: ["Mockup", MOCKUP],
      },
      {
        lane: "spec", in: "2026-11-30T11:31", out: "2026-11-30T13:02",
        sessions: [["Spec writer", "turns 1–6"], ["Spec reviewer", "review 1"]], round: 1, tokens: "≈ $2.32",
        chat: [
          ["spec-writer", "The spec is written: <code>docs/specs/2026-11-30-adjustable-printer-font-size.md</code>. Press Review when you think it's ready."],
          ["hive", "Review 1: the blind reviewer found 1 decision and 3 fixes."],
          ["spec-writer", "I applied the 3 fixes. One decision is yours: what font size should existing printers get?"],
          ["you", "12, the size they print at today."],
          ["hive", "Signed off by you. On to Plan."],
        ],
        art: ["Spec", SPEC_1], spec: "copy",
      },
      {
        lane: "plan", in: "2026-11-30T13:02", out: "2026-11-30T13:19",
        sessions: [["Planner", "turn 1"]], round: 1, tokens: "≈ $0.62",
        chat: [
          ["hive", "The planner started."],
          ["planner", "Three steps: the column and its migration, the field in Preferences, then printing at the stored size."],
          ["hive", "The plan is written. On to Build."],
        ],
        art: ["Plan", PLAN_1],
      },
      {
        lane: "build", in: "2026-11-30T13:19", out: "2026-11-30T14:05",
        sessions: [["Developer", "turns 1–2"], ["Settings screen", "subagent"]], round: 1, tokens: "≈ $3.05",
        chat: [
          ["hive", "Brought in the latest main: already up to date."],
          ["developer", "Built all three steps. The settings table had no per-printer column, so I added <code>font_size</code> to printers and reported it as a spec issue."],
          ["hive", "Built. Checkpoint committed. On to Check."],
        ],
        art: ["Build", BUILD_1],
      },
      {
        lane: "check", in: "2026-11-30T14:05", out: "2026-11-30T14:31",
        sessions: [["Reviewer", "round 1"], ["Tester", "round 1"]], round: 1, tokens: "≈ $1.20",
        chat: [
          ["hive", "Check round 1: the reviewer and the tester started."],
          ["reviewer", "Two bugs. The font size field accepts 0 and saves it, and existing printers get no font size after the migration, so printing falls back to 10."],
          ["hive", "Round 1 found 2 bugs. Back to Build."],
        ],
        art: ["Check", CHECK_1],
      },
      {
        lane: "build", in: "2026-11-30T14:31", out: "2026-11-30T15:02",
        cause: { short: "From Check: 2 bugs", title: "Sent back from Check", html: '<p class="detail">Check round 1 found 2 bugs.</p>' + BUGS_1 },
        sessions: [["Developer", "turns 3–4"]], round: 2, tokens: "≈ $1.12",
        chat: [
          ["hive", "Back from Check with 2 bugs. Brought in the latest main: 2 new commits, no conflicts."],
          ["developer", "Fixed both: the field refuses 0 and anything over 24, and the migration gives existing printers 12."],
          ["hive", "Built. On to Check."],
        ],
        art: ["Build", BUILD_2],
      },
      {
        lane: "check", in: "2026-11-30T15:02", out: "2026-11-30T15:40",
        sessions: [["Reviewer", "round 2"], ["Tester", "round 2"], ["Spec keeper", "batch, in the spec writer's session"]], round: 2, tokens: "≈ $1.48",
        chat: [
          ["hive", "Check round 2: the reviewer and the tester started."],
          ["reviewer", "No bugs. Both fixes hold."],
          ["hive", "Round 2 passed. The spec keeper judged 1 issue: minor, and the spec was updated."],
          ["hive", "On to Try it."],
        ],
        art: ["Check", CHECK_2],
      },
      {
        lane: "tryit", in: "2026-11-30T15:40", out: "2026-11-30T16:14",
        sessions: [["Feedback reader", "in the spec writer's session"]], round: 1, tokens: "≈ $0.21",
        chat: [
          ["hive", "Try it: the app is running on port 5213."],
          ["you", FEEDBACK_WORDS],
          ["hive", "The spec keeper read your feedback: 1 spec change and 1 bug. To Spec, as Amendment 1."],
        ],
        art: ["Try it", TRYIT_1],
      },
      {
        lane: "spec", in: "2026-11-30T16:14", out: "2026-11-30T16:20", amendment: 1,
        cause: {
          short: "From Try it: your feedback",
          title: "Sent back from Try it",
          html: '<p>' + FEEDBACK_WORDS + '</p><p class="detail">The spec keeper read 1 spec change and 1 bug, so it opened Amendment 1.</p>',
        },
        sessions: [["Spec amender", "Amendment 1, in the spec writer's session"]], round: 2, tokens: "≈ $0.41",
        chat: [
          ["hive", "Amendment 1, from your Try it feedback."],
          ["spec-writer", "Changed the limit to 32 in the Outcome and How to verify, and added a line to Amendments. It changes one number, so it needs no review."],
          ["hive", "Amendment 1 signed off by itself. On to Plan."],
        ],
        art: ["Spec", SPEC_2], spec: "copy",
      },
      {
        lane: "plan", in: "2026-11-30T16:20", out: "2026-11-30T16:31", amendment: 1,
        sessions: [["Planner", "turn 2"]], round: 2, tokens: "≈ $0.30",
        chat: [
          ["hive", "The planner started on what's left of Amendment 1."],
          ["planner", "Two steps: raise the field's limit to 32, and let the label wrap on a narrow window."],
          ["hive", "The plan is written. On to Build."],
        ],
        art: ["Plan", PLAN_2],
      },
      {
        lane: "build", in: "2026-11-30T16:31", out: "2026-11-30T17:10", amendment: 1,
        sessions: [["Developer", "turns 5–6"]], round: 3, tokens: "≈ $0.96",
        chat: [
          ["hive", "Brought in the latest main: already up to date."],
          ["developer", "Raised the limit to 32, and the label now wraps above the field below 40rem."],
          ["hive", "Built. On to Check."],
        ],
        art: ["Build", BUILD_3],
      },
      {
        lane: "check", in: "2026-11-30T17:10", out: "2026-11-30T17:42", amendment: 1,
        sessions: [["Reviewer", "round 1"], ["Tester", "round 1"]], round: 3, tokens: "≈ $1.02",
        chat: [
          ["hive", "Check round 1: the reviewer and the tester started."],
          ["reviewer", "No bugs. The limit is 32, and the label wraps."],
          ["hive", "Round 1 passed. No open issues. On to Try it."],
        ],
        art: ["Check", CHECK_3],
      },
    ];
  }

  var LOOP = loopVisits();
  LOOP.push({
    lane: "tryit", in: "2026-11-30T17:42", out: null, state: "needs-you",
    sessions: [], round: 2, tokens: null,
    chat: [["hive", "Try it: the app is running on port 5213."], ["hive", "Ready for you to try. The test guide is on the card."]],
    art: null,
  });

  var DONE = loopVisits();
  DONE.push(
    {
      lane: "tryit", in: "2026-11-30T17:42", out: "2026-12-01T09:31",
      sessions: [], round: 2, tokens: null, noSessions: "No session ran in this visit.",
      chat: [["hive", "Try it: the app is running on port 5213."], ["hive", "Accepted. On to Ship."]],
      art: ["Try it", '<p class="detail">No feedback: you accepted.</p>'],
    },
    {
      lane: "ship", in: "2026-12-01T09:31", out: "2026-12-01T09:33",
      sessions: [["Committer", "1 turn"]], round: 1, tokens: "≈ $0.04",
      chat: [
        ["hive", "Land on main: squashing onto the latest main."],
        ["error", "A conflict with main in <code>src/printers/PrinterSettings.tsx</code>: main changed the same lines. Nothing reached main. Back to Build."],
      ],
      art: ["Ship", '<p class="detail">Landing didn\'t finish: a conflict with main in <code>src/printers/PrinterSettings.tsx</code>. Nothing reached main.</p>'],
    },
    {
      lane: "build", in: "2026-12-01T09:33", out: "2026-12-01T09:51",
      cause: {
        short: "From Ship: a conflict with main",
        title: "Sent back from Ship",
        html: '<p class="detail">Landing met a conflict with main in <code>src/printers/PrinterSettings.tsx</code>. After Check, the card goes straight back to Ship.</p>',
      },
      sessions: [["Developer", "turn 7"]], round: 4, tokens: "≈ $0.74",
      chat: [
        ["hive", "Back from Ship with a conflict. Merged the latest main: 1 file conflicts."],
        ["developer", "Resolved it: main moved the printer list into a table, so the font size is now one of its columns."],
        ["hive", "Built. On to Check."],
      ],
      art: ["Build", BUILD_4],
    },
    {
      lane: "check", in: "2026-12-01T09:51", out: "2026-12-01T10:20",
      sessions: [["Reviewer", "round 1"], ["Tester", "round 1"]], round: 4, tokens: "≈ $0.98",
      chat: [
        ["hive", "Check round 1: the reviewer and the tester started."],
        ["reviewer", "No bugs."],
        ["hive", "Round 1 passed. Straight back to Ship."],
      ],
      art: ["Check", CHECK_4],
    },
    {
      lane: "ship", in: "2026-12-01T10:20", out: "2026-12-01T10:24",
      sessions: [["Committer", "1 turn"]], round: 2, tokens: "≈ $0.03",
      chat: [["hive", "Land on main: squashing onto the latest main."], ["hive", "Landed on main as 3f9c2ab."]],
      art: ["Ship", '<p class="detail">On main as <code>3f9c2ab</code> Add a font size per printer. Your checkout\'s main followed.</p>'],
    },
    {
      lane: "done", in: "2026-12-01T10:24", out: null, state: "done",
      sessions: [], tokens: null, chat: [],
      art: ["Landed", '<p class="detail">On main as <code>3f9c2ab</code> Add a font size per printer.</p>'],
    },
  );
  // A landed card's branch is gone: its Spec visits show the hive's copies, which are now the only ones.
  DONE.forEach(function (v) {
    if (v.spec === "copy") v.spec = "copy-only";
  });

  // ---------- An older card, from before the hive recorded visits or kept copies of the spec ----------
  var CSV_SPEC =
    '<div class="spec-md"><h1>Export weights as CSV</h1><h2>Outcome</h2><ul><li>An Export button on the weighings list saves what the filter shows as a CSV file.</li><li>Dates in ISO 8601, weights in grams, one row per weighing.</li></ul>' +
    "<h2>Key decisions</h2><ul><li><strong>The filtered list</strong>, not every weighing. (new)</li><li><strong>A comma, always</strong>, whatever the locale.</li></ul>" +
    "<h2>How to verify</h2><ul><li>Filter to one scale, press Export: the file has only that scale's rows.</li></ul></div>";

  function oldVisits() {
    return [
      { lane: "ideas", unrecorded: true, chat: [], noChat: "A typed idea has no chat.", art: ["Idea", '<div class="artifact"><h3 class="artifact-title">Export weights as CSV</h3><p>Lab staff copy weights into spreadsheets by hand. Let them export the list.</p></div>'] },
      {
        lane: "refine", unrecorded: true, sessions: [["Product owner", "turns 1–3"]], round: null, tokens: "Not recorded",
        chat: [["product-owner", "Draft brief below. Should the export follow the list's filter, or always hold every weighing?"], ["you", "Follow the filter."], ["hive", "Good · skip to Spec."]],
        art: ["Brief", '<div class="artifact"><h3 class="artifact-title">Export weights as CSV</h3><section class="artifact-section"><h4 class="artifact-heading">What done looks like</h4><ul class="artifact-list"><li>An Export button on the weighings list</li><li>The file holds what the filter shows</li></ul></section></div>'],
      },
      {
        lane: "spec", unrecorded: true, sessions: [["Spec writer", "turns 1–4"], ["Spec reviewer", "review 1"]], round: null, tokens: "Not recorded",
        chat: [["spec-writer", "The spec is written. Press Review when you think it's ready."], ["hive", "Review 1: the blind reviewer found 2 fixes."], ["hive", "Signed off by you. On to Plan."]],
        art: ["Spec", CSV_SPEC], spec: "git",
      },
      {
        lane: "plan", unrecorded: true, sessions: [["Planner", "turn 1"]], round: null, tokens: "Not recorded",
        chat: [["planner", "Two steps: the CSV writer, then the button on the list."], ["hive", "The plan is written. On to Build."]],
        art: ["Plan", '<div class="artifact"><section class="artifact-section"><h4 class="artifact-heading">Steps</h4><ol class="artifact-steps"><li><p class="artifact-sub">The CSV writer</p></li><li><p class="artifact-sub">The Export button</p></li></ol></section></div>'],
      },
      {
        lane: "build", in: null, inBefore: "2026-11-29T14:02", out: "2026-11-29T14:40",
        sessions: [["Developer", "turns 1–2"]], round: 1, tokens: "≈ $1.87",
        chat: [["developer", "Built both steps."], ["hive", "Built. On to Check."]],
        art: ["Build", build("The CSV writer and the Export button.", [["src/weighings/exportCsv.ts", "+58"], ["src/weighings/WeighingList.tsx", "+14 −1"]])],
      },
      {
        lane: "check", in: "2026-11-29T14:40", out: "2026-11-29T15:05",
        sessions: [["Reviewer", "round 1"], ["Tester", "round 1"]], round: 1, tokens: "≈ $0.92",
        chat: [["reviewer", "One bug: a weight of exactly 0 is written as an empty cell."], ["hive", "Round 1 found 1 bug. Back to Build."]],
        art: ["Check", check('<ul class="artifact-items"><li class="artifact-item"><span class="chip" data-mono>src/weighings/exportCsv.ts:31</span><p class="detail">A weight of 0 is written as an empty cell.</p></li></ul>', [["pass", "Filter to one scale, press Export: the file has only that scale's rows."]])],
      },
      {
        lane: "build", in: "2026-11-29T15:05", out: "2026-11-29T15:30",
        cause: { short: "From Check: 1 bug", title: "Sent back from Check", html: '<p class="detail">Check round 1 found 1 bug: a weight of 0 is written as an empty cell.</p>' },
        sessions: [["Developer", "turn 3"]], round: 2, tokens: "≈ $0.40",
        chat: [["developer", "A weight of 0 is now written as 0."], ["hive", "Built. On to Check."]],
        art: ["Build", build("A weight of 0 is now written as 0.", [["src/weighings/exportCsv.ts", "+2 −1"]])],
      },
    ];
  }
  var OLD = oldVisits();
  OLD.push({
    lane: "check", in: "2026-11-29T15:30", out: null, state: "working",
    sessions: [["Reviewer", "round 2"]], round: 2, tokens: null,
    chat: [["hive", "Check round 2: the reviewer and the tester started."]],
    art: null, activity: "Reading src/weighings/exportCsv.ts…",
  });

  var OLD_DONE = oldVisits();
  OLD_DONE.forEach(function (v) {
    if (v.spec === "git") v.spec = "gone";
  });
  OLD_DONE.push(
    {
      lane: "check", in: "2026-11-29T15:30", out: "2026-11-29T15:58",
      sessions: [["Reviewer", "round 2"], ["Tester", "round 2"]], round: 2, tokens: "≈ $0.81",
      chat: [["reviewer", "No bugs."], ["hive", "Round 2 passed. On to Try it."]],
      art: ["Check", check(null, [["pass", "Filter to one scale, press Export: the file has only that scale's rows."]])],
    },
    {
      lane: "tryit", in: "2026-11-29T15:58", out: "2026-11-29T16:30", sessions: [], tokens: null, noSessions: "No session ran in this visit.",
      chat: [["hive", "Accepted. On to Ship."]], art: ["Try it", '<p class="detail">No feedback: you accepted.</p>'],
    },
    {
      lane: "ship", in: "2026-11-29T16:30", out: "2026-11-29T16:33", sessions: [["Committer", "1 turn"]], round: 1, tokens: "≈ $0.03",
      chat: [["hive", "Landed on main as 81be0d2."]], art: ["Ship", '<p class="detail">On main as <code>81be0d2</code> Export weights as CSV.</p>'],
    },
    { lane: "done", in: "2026-11-29T16:33", out: null, state: "done", sessions: [], tokens: null, chat: [], art: ["Landed", '<p class="detail">On main as <code>81be0d2</code> Export weights as CSV.</p>'] },
  );

  var PRINTER = { title: "Adjustable printer font size", project: "flux", color: "orange", branch: "hive/adjustable-printer-font-size-3c1f", specPath: "docs/specs/2026-11-30-adjustable-printer-font-size.md" };
  var CSV = { title: "Export weights as CSV", project: "scales", color: "teal", branch: "hive/export-weights-as-csv-71aa", specPath: "docs/specs/2026-11-28-export-weights-as-csv.md", gitCommit: "9c41e0b", gitWhen: "28 Nov 16:12", recordedFrom: "29 Nov 14:02" };

  window.SCENARIOS = {
    loop: { label: "Sent back, now in Try it", card: PRINTER, now: "2026-12-01T09:30", visits: LOOP, sessions: 14, tokens: "≈ $15.08" },
    done: { label: "Landed", card: PRINTER, now: "2026-12-01T10:40", visits: DONE, sessions: 16, tokens: "≈ $16.87" },
    old: { label: "Older card", card: CSV, now: "2026-12-01T09:30", visits: OLD, sessions: 8, tokens: "≈ $3.19" },
    oldDone: { label: "Older card, landed", card: CSV, now: "2026-12-01T09:30", visits: OLD_DONE, sessions: 10, tokens: "≈ $4.03" },
  };
})();
