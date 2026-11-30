// Mockup only: the mockup's switches, the header, a small Markdown renderer standing in for react-markdown + remark-gfm,
// and each page's made-up chat, feed and questions.
(function () {
  var params = new URLSearchParams(location.search);
  var today = params.get("md") === "0";
  var page = document.body.getAttribute("data-page");

  function el(id) {
    return document.getElementById(id);
  }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // ---------- Today: what the app does now ----------
  // The feed's Rich: plain, with `code` and **bold**.
  function rich(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  // ---------- New: Markdown with GitHub's extensions ----------
  // Raw HTML is escaped first, so it shows as text and never runs. Links open in a new tab.
  function inline(s) {
    var codes = [];
    s = s.replace(/`([^`]+)`/g, function (_, c) {
      codes.push("<code>" + esc(c) + "</code>");
      return "\u0000" + (codes.length - 1) + "\u0000";
    });
    s = esc(s)
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
      .replace(/(^|[^_\w])_([^_\s][^_]*)_(?!\w)/g, "$1<em>$2</em>")
      .replace(/~~([^~]+)~~/g, "<del>$1</del>");
    return s.replace(/\u0000(\d+)\u0000/g, function (_, n) {
      return codes[+n];
    });
  }

  var RE = {
    fence: /^\s*```/,
    heading: /^(#{1,6})\s+(.*)$/,
    hr: /^\s*([-*_])(\s*\1){2,}\s*$/,
    quote: /^\s*>\s?/,
    item: /^([-*+]|\d+[.)])\s+(.*)$/,
    tableSep: /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/,
  };

  function startsBlock(lines, i) {
    var l = lines[i];
    return (
      RE.fence.test(l) || RE.heading.test(l) || RE.quote.test(l) || RE.item.test(l) ||
      (l.indexOf("|") !== -1 && i + 1 < lines.length && RE.tableSep.test(lines[i + 1]))
    );
  }

  function cells(row) {
    return row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(function (c) {
      return c.trim();
    });
  }

  function md(src) {
    var lines = src.replace(/\r/g, "").split("\n");
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) {
        i++;
        continue;
      }
      if (RE.fence.test(line)) {
        var code = [];
        i++;
        while (i < lines.length && !RE.fence.test(lines[i])) code.push(lines[i++]);
        i++;
        out.push("<pre><code>" + esc(code.join("\n")) + "</code></pre>");
        continue;
      }
      var h = line.match(RE.heading);
      if (h) {
        out.push("<h" + h[1].length + ">" + inline(h[2]) + "</h" + h[1].length + ">");
        i++;
        continue;
      }
      if (RE.hr.test(line)) {
        out.push("<hr />");
        i++;
        continue;
      }
      if (RE.quote.test(line)) {
        var q = [];
        while (i < lines.length && RE.quote.test(lines[i])) q.push(lines[i++].replace(RE.quote, ""));
        out.push("<blockquote>" + md(q.join("\n")) + "</blockquote>");
        continue;
      }
      if (line.indexOf("|") !== -1 && i + 1 < lines.length && RE.tableSep.test(lines[i + 1])) {
        var head = cells(line);
        i += 2;
        var rows = [];
        while (i < lines.length && lines[i].indexOf("|") !== -1 && lines[i].trim()) rows.push(cells(lines[i++]));
        out.push(
          "<table><thead><tr>" + head.map(function (c) { return "<th>" + inline(c) + "</th>"; }).join("") +
            "</tr></thead><tbody>" +
            rows.map(function (r) {
              return "<tr>" + head.map(function (_, n) { return "<td>" + inline(r[n] || "") + "</td>"; }).join("") + "</tr>";
            }).join("") +
            "</tbody></table>",
        );
        continue;
      }
      var it = line.match(RE.item);
      if (it) {
        var ordered = /\d/.test(it[1]);
        var items = [];
        while (i < lines.length) {
          var m = lines[i].match(RE.item);
          if (m) {
            items.push([m[2]]);
            i++;
          } else if (items.length && /^\s{2,}\S/.test(lines[i])) {
            items[items.length - 1].push(lines[i].replace(/^\s{2,4}/, ""));
            i++;
          } else break;
        }
        var tag = ordered ? "ol" : "ul";
        out.push(
          "<" + tag + ">" +
            items.map(function (parts) {
              return "<li>" + inline(parts[0]) + (parts.length > 1 ? md(parts.slice(1).join("\n")).replace(/^<div class="md"[^>]*>|<\/div>$/g, "") : "") + "</li>";
            }).join("") +
            "</" + tag + ">",
        );
        continue;
      }
      // A paragraph keeps its line breaks, so a plain message looks as it does today.
      var para = [];
      while (i < lines.length && lines[i].trim() && (para.length === 0 || !startsBlock(lines, i))) para.push(lines[i++]);
      out.push("<p>" + para.map(inline).join("<br />") + "</p>");
    }
    return out.join("");
  }

  // A block of Markdown, or today's rendering of the same text.
  function body(text, kind) {
    if (!today) return '<div class="md" data-size="chat">' + md(text) + "</div>";
    if (kind === "feed") return rich(text);
    return esc(text);
  }
  // A one-line piece (a question, an option's description).
  function piece(text, cls) {
    if (today) return '<span class="' + cls + '">' + esc(text) + "</span>";
    return '<span class="' + cls + ' md">' + md(text) + "</span>";
  }
  // A tooltip: the description without its Markdown marks.
  function plainText(s) {
    return s.replace(/`([^`]+)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  }
  var mdAttr = today ? "" : " data-md";

  // ---------- The mockup's bar ----------
  function link(over) {
    var p = new URLSearchParams(location.search);
    Object.keys(over).forEach(function (k) {
      if (over[k] === null) p.delete(k);
      else p.set(k, over[k]);
    });
    var q = p.toString();
    return q ? "?" + q : "";
  }
  var bar = el("mock-bar");
  if (bar) {
    var mdq = today ? "?md=0" : "";
    function pageSeg(file, name, label) {
      return '<a href="' + file + mdq + '"' + (page === name ? ' aria-current="true"' : "") + ">" + label + "</a>";
    }
    bar.className = "mock-bar";
    bar.innerHTML =
      '<span class="mock-tag">Mockup</span>' +
      '<span class="mock-group"><span class="mock-label">Page</span><span class="mock-seg">' +
      pageSeg("card.html", "card", "Card chat") +
      pageSeg("sessions.html", "sessions", "Sessions feed") +
      pageSeg("foryou.html", "foryou", "For you") +
      "</span></span>" +
      '<span class="mock-group"><span class="mock-label">Messages</span><span class="mock-seg">' +
      '<a href="' + link({ md: "0" }) + '"' + (today ? ' aria-current="true"' : "") + ">Today: raw text</a>" +
      '<a href="' + link({ md: null }) + '"' + (!today ? ' aria-current="true"' : "") + ">With Markdown</a>" +
      "</span></span>" +
      (page !== "foryou" ? '<button type="button" class="mock-button" id="replay">Replay the reply being written</button>' : "");
  }

  function toast(text) {
    var t = document.querySelector(".mock-toast");
    if (!t) {
      t = document.createElement("div");
      t.className = "mock-toast";
      document.body.appendChild(t);
    }
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () {
      t.hidden = true;
    }, 2600);
  }

  // A link in a message opens in a new tab; here it only says so.
  document.addEventListener("click", function (event) {
    var a = event.target.closest(".md a");
    if (!a) return;
    event.preventDefault();
    toast("Opens " + a.getAttribute("href") + " in a new tab. The hive page stays put.");
  });

  // ---------- Header, as in the app ----------
  var header = el("header");
  if (header) {
    header.className = "header";
    header.innerHTML =
      '<a href="#" class="header-name">Claude Hive</a>' +
      '<nav aria-label="Main" class="nav"><a href="#" class="nav-link">Board</a>' +
      '<a href="foryou.html' + (today ? "?md=0" : "") + '" class="nav-link" aria-label="For you, 2 waiting">For you <span class="pill">2</span></a></nav>' +
      '<button type="button" class="button filter">All projects ' +
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg></button>' +
      '<span class="header-version">v0.1.0-72-g16d38e8</span>' +
      '<a href="#" class="meter" aria-label="Session 6%, week 1%">' +
      '<span class="meter-window"><span class="meter-label">Session</span><span class="meter-bar"><span class="meter-fill" style="width:6%"></span></span><span class="meter-percent">6%</span></span>' +
      '<span class="meter-window"><span class="meter-label">Week</span><span class="meter-bar"><span class="meter-fill" style="width:1%"></span></span><span class="meter-percent">1%</span></span></a>' +
      '<button type="button" class="button" data-variant="primary">New idea</button>' +
      '<button type="button" class="menu-button" aria-label="More">' +
      '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14"/></svg></button>';
  }

  // ---------- Pieces shared by the pages ----------
  function bubble(from, label, text, opts) {
    opts = opts || {};
    return (
      '<div class="row" data-from="' + from + '">' +
      '<span class="label">' + esc(label) + "</span>" +
      '<div class="bubble" data-from="' + from + '"' + (opts.streaming ? " data-streaming" : "") + mdAttr + (opts.id ? ' id="' + opts.id + '"' : "") + ">" +
      body(text, opts.kind) +
      "</div></div>"
    );
  }
  function note(text) {
    return '<p class="note"><span class="note-label">Hive:</span> ' + esc(text) + "</p>";
  }

  // A question card, as PendingCard draws it.
  function questionCard(q) {
    var options = q.options
      .map(function (o, n) {
        var b =
          '<button type="button" class="button" data-compact data-option aria-pressed="false" title="' + esc(plainText(o.description)) + '">' +
          esc(o.label) + "</button>";
        return b;
      })
      .join("");
    var descriptions = q.options
      .map(function (o) {
        return "<li><strong>" + esc(o.label) + ":</strong> " + piece(o.description, "desc") + "</li>";
      })
      .join("");
    return (
      '<div class="pending">' +
      '<fieldset class="question">' +
      '<legend class="legend"><span class="chip">' + esc(q.header) + "</span>" + piece(q.question, "q-text") + "</legend>" +
      '<div class="options">' + options + "</div>" +
      '<ul class="descriptions">' + descriptions + "</ul>" +
      '<input class="free" type="text" placeholder="Or answer in your own words" aria-label="Your own words" />' +
      "</fieldset>" +
      '<div class="options"><button type="button" class="button" data-variant="primary" data-send disabled>Send</button>' +
      '<button type="button" class="button">Chat about this</button></div>' +
      "</div>"
    );
  }
  document.addEventListener("click", function (event) {
    var b = event.target.closest("[data-option]");
    if (!b) return;
    var card = b.closest(".pending");
    card.querySelectorAll("[data-option]").forEach(function (o) {
      o.setAttribute("aria-pressed", String(o === b));
    });
    card.querySelector("[data-send]").disabled = false;
  });

  // Plays `text` into the element with `id`, a few characters at a time, re-rendering the Markdown as it grows.
  function play(id, text, kind, done) {
    var target = el(id);
    if (!target) return;
    clearInterval(play.timer);
    var n = 0;
    target.setAttribute("data-streaming", "");
    play.timer = setInterval(function () {
      n = Math.min(text.length, n + 4 + Math.floor(Math.random() * 6));
      target.innerHTML = body(text.slice(0, n), kind);
      var log = target.closest(".log");
      if (log) log.scrollTop = log.scrollHeight;
      if (n >= text.length) {
        clearInterval(play.timer);
        if (done) done(target);
      }
    }, 45);
  }

  // ---------- Card chat: a card in Refine ----------
  if (page === "card") {
    var DRAFT =
      "I read the printing code and the settings screens. Here's a first draft of the brief.\n\n" +
      "## Draft brief\n\n" +
      "**Problem:** labels print at a fixed 10 pt, which is too small for some users.\n\n" +
      "**Who it's for:** people who print labels on flux's thermal printers.\n\n" +
      "### What done looks like\n" +
      "- Each printer has its own font size, set in *Printer settings*\n" +
      "- Sizes from 6 to 24 pt, rounded to whole points\n" +
      "- The print dialog shows the size it will use\n\n" +
      "### Out of scope\n" +
      "1. Fonts other than the default\n" +
      "2. A size per label\n\n" +
      "| Printer | Label | Today | After |\n" +
      "| --- | --- | --- | --- |\n" +
      "| Zebra ZD421 | 57 × 32 mm | 10 pt | its own size |\n" +
      "| Brother QL-820NWB | 62 mm roll | 10 pt | its own size |\n\n" +
      "The field would sit with the other printer options, in `src/printers/PrinterSettings.tsx`:\n\n" +
      "```tsx\n" +
      "<NumberField label=\"Font size\" min={MIN_FONT_SIZE} max={MAX_FONT_SIZE} value={printer.fontSize ?? DEFAULT_FONT_SIZE} onChange={setFontSize} />\n" +
      "```\n\n" +
      "> Per printer, or one size for all printers? I've assumed per printer, since the label sizes differ.\n\n" +
      "The other options are described in the [printer settings guide](https://example.com/flux/docs/printers). A raw <b>tag</b> in a message shows as text.";

    var YOURS =
      "> Per printer, or one size for all printers?\n\n" +
      "Per printer. Two more things:\n" +
      "- cap it at **24 pt**: the Brother can't fit more on a `62 mm` label\n" +
      "- the field belongs in *Printer settings*, not the print dialog";

    var PLAIN = "Got it: per printer, capped at 24 pt, in Printer settings. I've updated the brief.\nOne thing is left before it's ready.";

    var LIVE =
      "Existing printers have no font size yet, so they need one to start with:\n\n" +
      "| Start at | What users see after the update |\n" +
      "| --- | --- |\n" +
      "| **12 pt** | Labels print a little larger |\n" +
      "| **10 pt** | Nothing changes until someone edits a printer |\n\n" +
      "I'd go with 12. It's the new default, and the migration is one line:\n\n" +
      "```sql\n" +
      "UPDATE printers SET font_size = 12 WHERE font_size IS NULL;\n" +
      "```";

    var QUESTION = {
      header: "Default",
      question: "What should **existing printers** start at? Today every label prints at `10 pt`.",
      options: [
        { label: "12 pt (Recommended)", description: "The new default. Labels printed after the update get **slightly larger** text." },
        { label: "Keep 10 pt", description: "Nothing changes until someone edits a printer. New printers still get `12`." },
      ],
    };

    var log = el("log");
    log.innerHTML =
      note("Refine started. The worktree is being set up in the background.") +
      bubble("product-owner", "Product owner", DRAFT) +
      bubble("you", "You", YOURS) +
      bubble("product-owner", "Product owner", PLAIN) +
      '<div id="live-row"></div><div id="question-slot"></div>';

    function startLive() {
      el("question-slot").innerHTML = "";
      el("live-row").innerHTML = bubble("product-owner", "Product owner", "", { streaming: true, id: "live" });
      play("live", LIVE, "chat", function (target) {
        target.removeAttribute("data-streaming");
        el("question-slot").innerHTML = questionCard(QUESTION);
        log.scrollTop = log.scrollHeight;
      });
    }
    startLive();
    var replay = el("replay");
    if (replay) replay.addEventListener("click", startLive);
  }

  // ---------- Sessions feed: the spec writer's session ----------
  if (page === "sessions") {
    var PROMPT =
      "You're the spec writer for the card **Adjustable printer font size** in flux.\n\n" +
      "## The brief\n" +
      "- **Problem:** labels print at a fixed 10 pt, which is too small for some users.\n" +
      "- **Who it's for:** people who print labels on flux's thermal printers.\n" +
      "- **Done:** each printer has its own font size, 6 to 24 pt, set in Printer settings.\n\n" +
      "## The mockup\n" +
      "Kept at `docs/mockups/adjustable-printer-font-size-3c81f0/`. Open `index.html` first.\n\n" +
      "## Your job\n" +
      "1. Read the code the brief touches.\n" +
      "2. Write the spec in the spec format, at `docs/specs/2026-11-27-adjustable-printer-font-size.md`.\n" +
      "3. Ask with `AskUserQuestion`, never in your reply.";

    var THINKING =
      "The brief settles **per printer**. Still open:\n" +
      "1. what existing printers start at\n" +
      "2. whether the print dialog only *shows* the size\n\n" +
      "Start with `src/printers/PrinterSettings.tsx`, then the migrations.";

    var TEXT =
      "I've written the spec at `docs/specs/2026-11-27-adjustable-printer-font-size.md`.\n\n" +
      "### Key decisions\n" +
      "- **Per printer** (new): a `font_size` column on `printers`\n" +
      "- **6 to 24 pt**, rounded to whole points\n" +
      "- Existing printers start at **12 pt**, as you answered\n\n" +
      "| Section | State |\n" +
      "| --- | --- |\n" +
      "| Outcome | 4 bullets |\n" +
      "| Technical design | written, from the code |\n" +
      "| How to verify | 6 checks |\n\n" +
      "Press **Review** when you think it's ready.";

    var YOU = "Looks good. One change:\n- the print dialog should *show* the size, never change it";

    var LIVE_FEED =
      "Updated `## Outcome`:\n\n" +
      "- The print dialog shows the printer's font size, **read-only**\n" +
      "- Changing it stays in Printer settings\n\n" +
      "And one line in `## Amendments`.";

    el("sess-list").innerHTML = [
      ["Product owner · Refine", "Draft brief: adjustable printer font size", "27 Nov 09:12 · 4 turns", false],
      ["Designer · Mockup", "Mockup: font size field in printer settings", "27 Nov 10:05 · 3 turns", false],
      ["Spec writer · Spec", "Write spec: adjustable printer font size", "27 Nov 11:20 · 2 turns", true],
    ]
      .map(function (s) {
        return (
          '<a class="sess-entry" href="#"' + (s[3] ? ' aria-current="page"' : "") + ">" +
          '<span class="sess-entry-top"><span class="sess-name">' + esc(s[0]) + "</span>" +
          (s[3] ? '<span class="badge" data-tone="working" data-small>▶ running</span>' : "") + "</span>" +
          '<span class="sess-cc">' + esc(s[1]) + '</span><span class="sess-meta">' + esc(s[2]) + "</span></a>"
        );
      })
      .join("");

    var clamped = true;
    el("feed").innerHTML =
      '<div class="feed-head">' +
      '<div class="feed-heading"><h2 class="feed-role">Spec writer · Spec</h2><span class="badge" data-tone="working">▶ turn running</span></div>' +
      '<p class="feed-cc">Write spec: adjustable printer font size</p>' +
      '<div class="feed-chips"><span class="chip">Opus</span><span class="chip">Conversation session</span><span class="chip">Started 27 Nov 11:20</span><span class="chip">2 turns</span></div>' +
      "</div>" +
      '<div class="feed-body" id="feed-body">' +
      '<div class="turn">Turn 1 · Hive · 11:20</div>' +
      '<div class="row" data-from="hive"><span class="label">Hive</span><div class="bubble clamp" data-from="hive" data-clamped>' +
      '<div class="clamp-body"' + mdAttr + ">" + body(PROMPT, "feed") + "</div>" +
      '<button type="button" class="more" id="more">Show all</button></div></div>' +
      '<details class="thinking" open><summary>Thinking</summary><div class="thinking-text"' + mdAttr + ">" + body(THINKING, "feed") + "</div></details>" +
      '<div class="tool"><div class="tool-head"><span class="tool-name">Read</span><span class="tool-arg">src/printers/PrinterSettings.tsx</span>' +
      '<span class="tool-status" data-status="ok">142 lines</span><button type="button" class="tool-toggle">Input</button></div></div>' +
      '<div class="tool"><div class="tool-head"><span class="tool-name">Write</span><span class="tool-arg">docs/specs/2026-11-27-adjustable-printer-font-size.md</span>' +
      '<span class="tool-status" data-status="ok">done</span><button type="button" class="tool-toggle">Input</button></div></div>' +
      bubble("spec-writer", "Spec writer", TEXT, { kind: "feed" }) +
      '<p class="turn-end">Turn ended · 11:31</p>' +
      '<div class="turn">Turn 2 · You · 11:44</div>' +
      bubble("you", "You", YOU, { kind: "feed" }) +
      '<div class="tool"><div class="tool-head"><span class="tool-name">Edit</span><span class="tool-arg">docs/specs/2026-11-27-adjustable-printer-font-size.md</span>' +
      '<span class="tool-status" data-status="ok">done</span><button type="button" class="tool-toggle">Input</button></div></div>' +
      '<div id="feed-live"></div>' +
      "</div>";

    // The feed's bubbles: label on top, text below, as FeedEntryBubble draws them.
    var more = el("more");
    more.addEventListener("click", function () {
      clamped = !clamped;
      var b = more.closest(".clamp");
      if (clamped) b.setAttribute("data-clamped", "");
      else b.removeAttribute("data-clamped");
      more.textContent = clamped ? "Show all" : "Show less";
    });

    function startFeed() {
      el("feed-live").innerHTML = bubble("spec-writer", "Spec writer", "", { streaming: true, id: "feed-stream", kind: "feed" });
      play("feed-stream", LIVE_FEED, "feed");
    }
    startFeed();
    var replayFeed = el("replay");
    if (replayFeed) replayFeed.addEventListener("click", startFeed);
  }

  // ---------- For you ----------
  if (page === "foryou") {
    var Q = {
      header: "Rounding",
      question: "The spec says sizes are whole points. Should a typed **12.5** round up to `13`, or down to `12`?",
      options: [
        { label: "Round up (Recommended)", description: "Matches `Math.round`, which `clampFontSize` already uses." },
        { label: "Round down", description: "Never prints larger than asked, but needs `Math.floor` in **two** places: the field and the print path." },
      ],
    };
    el("list").innerHTML =
      '<article class="entry" data-project-color="orange">' +
      '<div class="entry-top"><span class="entry-tag">Spec · Question</span>' +
      '<span class="entry-title">flux · <a href="card.html' + (today ? "?md=0" : "") + '">Adjustable printer font size</a></span>' +
      '<span class="entry-ago">3 min ago</span></div>' +
      questionCard(Q) +
      "</article>" +
      '<article class="entry" data-project-color="teal">' +
      '<div class="entry-top"><span class="entry-tag">Refine · Your turn</span>' +
      '<span class="entry-title">claude-hive · <a href="#">Markdown in chat messages</a></span>' +
      '<span class="entry-ago">12 min ago</span></div>' +
      '<p class="entry-text">The product owner replied. It\'s your turn in the chat.</p>' +
      '<div class="actions"><a class="entry-link" href="#">Open the chat</a></div>' +
      "</article>";
  }
})();
