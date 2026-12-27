# Claude Hive — Concept

Claude Hive is a kanban board for Claude Code work, in one web page that spans the machines you work on. Each machine runs its own hive, a backend, and the page shows every one you list (see Backend). An idea goes in as two sentences. You shape it with Claude in conversation: what it is, how it looks, and the spec. Then you let go. Claude plans, builds and checks it on its own, and hands it back for you to try. When you accept it, it lands on main as one clean commit. Every repo you work in is a row on the same board.

## Goals

1. **As much automation as possible, with you in the loop for what's important.**
2. **One overview** of every session, agent and repository, across the machines you work on.
3. **One window.** Everything happens in one web page. No terminals to juggle.

## Core Idea

Claude's work is cheap and runs in parallel. Your attention is the scarce thing. So the hive puts your attention where it matters most, shaping the idea and trying the result, and runs everything in between without you.

- **The board is the coordinator.** Each lane has a role and plain rules for when a card moves on. No Claude session sits in the middle passing messages between roles.
- **The card carries everything.** Each role reads the card, does its work and writes back. Nothing important lives only inside one session.

## The Board

Lanes are the columns, and projects are the rows (swimlanes). The page can also show the board by project, with the lane written on each card (see The Page).

| Lane | Who | What happens | Moves on when |
| --- | --- | --- | --- |
| **Ideas** | you | You type an idea: a title, and a text of two sentences or so. Or you make it from a project chat (see Project chat). You can edit both until it starts, and what it waits for (see Ideas that wait). | You drag it to Refine, or press Start. Or you press **Add & start** as you add it, in New idea or a chat's Make it an idea form. Neither while it waits for a card that isn't on main. |
| **Refine** | you ⇄ product owner | A chat until the idea is clear. The product owner has already read the repo and the rulebook, and opens with a draft brief: the problem, who it's for, what done looks like, and what's out of scope. | You say **Good**: on to Mockup, or skip to Spec when there's nothing to show. |
| **Mockup** | you ⇄ designer | A clickable mockup: plain HTML pages the designer makes in the card's own folder, never inside the app, or a mockup you make yourself in Claude Design and paste as a link. You comment by pointing at the screen. A real choice can be built as versions to compare side by side. | You say **Good**, and choose whether to keep the mockup. Or **Back to Refine**, which keeps the brief, the chats and the mockup. |
| **Spec** | spec writer, then you | A full spec in the spec format, written in one go from the chats and the mockup. It includes the technical design, worked out by reading the code. A blind review reads it. Its decisions come to you, and its fixes are applied. | You **sign off**, with **Pause before the planner** on if you want the card to wait in Plan until you press Resume. An amendment signs off on its own unless you take over. Before its first sign-off, **Back to Mockup** or **Back to Refine** sends it back a step, dropping the draft spec. |
| **Plan** | planner | Brings in the latest main first, then writes the build plan the spec deliberately leaves out: the steps in order, which chunk each agent owns, the tests, and how each step is checked. A plan can also wait: when the spec builds on code that isn't in the card's worktree, it stays in Plan, for you to press Retry once that code is on main, or Park it. | The plan is written. A card signed off with Pause before the planner on waits first: the planner doesn't start until you press **Resume**, or you send it **Back to Spec**. |
| **Build** | developer | Brings in the latest main first, then builds to the plan. One developer per card, which hands chunks to its own subagents when the spec's Implementation strategy calls for several agents. | It's built. |
| **Check** | reviewer, seeder, tester | Read-only, but for the app's test data. The reviewer reads the whole branch against main and compares the code with the spec (missing, different, extra). For a card whose app has a page to open, the tester then opens it in a headless browser on the card's ports, checks each of the spec's How-to-verify bullets, and opens a kept mockup's pages to compare. Once per start, before the tester of the first round the reviewer passes, the seeder puts test data in the app, in the state the bullets start from, so the tester starts there too, unless the card skips Try it (see Nothing to try). The hive runs the app for the tester's turn only, and puts the worktree's local data back after it, as the seeder left it. A seeder that doesn't finish stops the card, with Retry, and Move on, which runs the tester without it. | Everything passes, and you've answered any question the spec keeper has for you. |
| **Try it** | seeder, then you | The app opens on the test data the seeder made before Check's tester. When the tester didn't run, the seeder puts it in the app the first time the card gets here, in the state the spec's How-to-verify bullets start from. Then you test by hand, with the app already running and a test guide ready. A card whose spec says there's nothing to try skips it, from Check straight to Ship (see Nothing to try). | You accept, or give feedback. **Accept & land on main** accepts and lands the card in one press: refused in Try it before anything moves, and greyed while your feedback box has words. |
| **Ship** | the hive | Lands the card on main as one commit. | It's on main. |
| **Done** | | The card's full story, kept so you can look back. | |

## Where You Come In

**Refine and Mockup** are back-and-forth chats that go on until you say Good. The agent may say it thinks the card is ready, but only you move it on.

**Every Refine, Mockup and Spec turn ends saying where the card stands:** the brief, mockup or spec is **ready**, or the session is **waiting for your reply** and on what ("Waiting for your reply: per printer or all printers"). Home and the card's lane bar show it, so you can tell "done for now" from "wants an answer" without reading the chat. While a session says it's waiting, Good, Keep, Don't keep, Review, Review & sign off and Sign off ask before they go ahead, naming what it waits for; on a ready card they go ahead at once. In Spec, a writer that ends its turn waiting also stops the card signing off by itself, after Review & sign off or for an amendment: the card stays in Spec and Sign off is yours. A ready or waiting never moves a card. A turn that says neither shows Home's usual line.

**Any session's question** can be talked over before you answer it, with **Chat about this** on the question or by typing in the reply box. Chat about this closes the question unanswered at the press, as in Claude Code, notes it in the chat, and puts the cursor in the box you write in; there's no way back to the question. In Refine, Mockup, Spec and project chats the session says it waits for your words and ends its turn: talk in the reply box as long as you like, and it asks again, reworded, once the talk has settled it. In Plan, Build and Check, and an amendment's own turn, the turn keeps waiting, the card stays ● needs you, and a reply box shows under the chat (in Spec, the reply box) whose words reach the turn: it asks again at once, with its reply in the question, or carries on. Typing in the reply box while a question waits talks it over with your words in one go. The spec keeper's questions, permissions and a question asked while a review is applied are answered as they are.

**Spec** is mostly reading. You press **Review** when you think the spec is ready. **Sign off** stays greyed out until a review has run, while it runs, and again if the spec has changed since the review read it. **Review & sign off** runs the same review, then signs off and moves the card to Plan by itself if the review asks you nothing. While the spec writer applies a review, after Review or Review & sign off, its question card offers **Send & sign off** beside Send: with it, the card signs off and moves to Plan by itself once the review is applied. Send, a Stop or a failure leaves Sign off to you, and so does any other question. An amendment from Try it is the exception: it signs off on its own unless you write in its chat (see Amendment).

**Pause before the planner** is a switch on the card, shown wherever Sign off is and never greyed for want of a review. While it's on, every sign-off pauses: Sign off, Review & sign off, Send & sign off and an amendment's own sign-off. The card signs off as it would, but waits in Plan, ● needs you, with nothing running and no tokens spent, as a Home entry "Plan · paused" with **Resume** and **Back to Spec**, and no notification. The switch then turns off: it lasts one sign-off. Resume starts the planner, and the card goes on into Build as if it had never paused. Back to Spec reopens the spec with no turn started, for you to tell the spec writer what to change, and the spec needs a new review and sign-off.

**Check** asks you only when the spec keeper has a question about a spec change. It comes with the keeper's recommendation, as soon as the batch that raises it is judged. The card waits in Check with ● needs you, and the question shows in Check's chat and on Home. Your answer moves the card, and Check's chat says where before you give it:

- **Change the code**, or an answer in your own words: Build, together with the batch's own code fixes in one trip, and Check starts again.
- Otherwise: on to Try it, or to Ship for a card that Ship sent back or that skips Try it.

A **Keep it as built** answer, or one in your own words, first goes to the spec keeper, which writes it into the spec. The card moves once that's done.

**Nothing to try.** A card whose change you can't see in the app (backend, routing, role instructions, docs) has nothing for you to try by hand. The spec writer then ends the spec's Outcome with a `**Nothing to try:**` line and one sentence on why, which you see in the spec and on its Home entry before you sign off, and which you change by asking the spec writer. No seeder runs before Check's tester, and when Check passes such a card, it goes straight to Ship: no app, no seeder, no Accept, and Land on main is your one press. Move on goes to Ship as built too. Ship, the card's lane strip ("– Try it") and its Home entry say Try it was skipped and why, and that Check didn't pass when you moved it on; Ship lists the How-to-verify bullets the tester passed and the ones nobody tried. **Back to Try it** opens Try it as usual, seeder first, and a card that has been in Try it since its last start goes through Try it every time.

**Try it** is prepared so your testing is quick:

- the app is running on its own port, started by the hive from the commands the worktree's setup worked out;
- test data, put in the app by the seeder before Check's tester, or the first time the card enters Try it when the tester didn't run, before the app starts, in the state the How-to-verify bullets start from and following the project's rules for it, with any login it takes. Its **Test data** section says what it made and where, and whether it was prepared before Check's tester, or why it made none, and **Prepare test data again** runs it again on any visit, on the data as it is. A seeder that doesn't finish in Try it never holds you up: the app starts on the data as it was left, with a line and Retry;
- a short test guide, written from the spec's How-to-verify bullets;
- what the automated checks covered, so you don't retest it, and what they couldn't check, so you do;
- the small bugs Check left as they are, so you can ask for any of them in your feedback (see Spec Issues During the Build);
- every decision made without you, so you can ask for any of them the other way in your feedback.

You press **Send back** with your feedback: words, images or both, such as a screenshot of the bug. The spec keeper reads it, and the hive sends the card on without asking:

| You write | Goes to |
| --- | --- |
| "It crashes when there are no printers" (a bug) | **Build**: the same developer, and the spec stays as it is |
| "The limit should be 32, not 24", "I wanted this per printer", "The slider should be a dropdown" (anything that changes the spec) | **Spec**, as an amendment |

Feedback with both goes to Spec, and its bugs travel with the amendment to the developer. Feedback never goes back to Refine or Mockup: the spec writer already holds your Refine chat and the mockup comments. If the keeper can't read your feedback, the card waits in Try it, and you send it to Build or Spec yourself.

## Lane Actions

A **lane action** is something you can do to a card in a lane: a button that moves it on, sends it back, or gets it going again. Each lane has its own:

| Lane | Lane actions |
| --- | --- |
| **Ideas** | Start |
| **Refine** | Good, Retry, Stop |
| **Mockup** | Good, Pick a version, Back to Refine |
| **Spec** | Review, Review & sign off, Sign off, Back to Mockup, Back to Refine, Retry, Stop |
| **Plan** | Resume, Retry, Back to Spec, Stop, and Park on a plan that has to wait |
| **Build** | Retry, Back to Spec, Stop |
| **Check** | Retry, Back to Build, Move on, Back to Spec, Stop |
| **Try it** | Send back, Accept & land on main, Accept, Retry, Back to Build, Back to Spec, Stop |
| **Ship** | Land on main, Prepare again & land, Commit them and land, Discard them and land, Leave the queue, Back to Try it, Retry, Back to Build, Stop |
| **Done** | none |

- **Retry, Back to Spec, Back to Build and Move on** come with an error line, when a turn failed or a card stopped, and only on the lane's newest line. **Stop** shows while a turn runs; in Try it, only while the seeder prepares the test data, when Send back, Accept & land on main and Accept are greyed. Discard them and land shows when the card's worktree has uncommitted work.
- **Prepare again & land and Commit them and land** come with Ship's error line, each as the main button while it's there: the first when the tests failed or were cut short by a time limit or a kill, the second when the setup left files (see Ship). Home offers them in Land on main's row. With uncommitted files in the worktree, such as ones the tests left, the first reads **Discard them, prepare again & land**, and asks with the files listed.
- **Accept & land on main is Try it's main button while the feedback box is empty.** Once you type in it, Send back is, and Accept & land on main is greyed. Plain Accept is never the main button.
- **Back to Refine and Back to Mockup** (`docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md`) move a card that hasn't been signed off in this start one lane back, with nothing running: Back to Refine from Mockup or Spec, Back to Mockup from Spec when the card had a mockup. The card keeps its brief, chats, mockup folder and worktree, and lands ● needs you with no turn started: the earlier product owner or designer is told on your next message, and Good · on to Mockup resumes the same designer. Leaving Spec asks first: it drops the draft spec and its spec writer, undoes Keep's commit, and the next spec writer is given what you told the earlier one. In Spec they show before the spec is written too, so a mis-pressed Good · skip to Spec is Stop, then Back. **Stop on a session that waits on a question closes the question.**
- **Resume shows only on a paused card,** as the main button, and Back to Spec shows on one too, with no error line. A paused card offers no Retry: nothing failed.
- **A plan that has to wait puts Park first,** as the main button, then Retry and Back to Spec, on the line, in the lane bar, in the phone's dock and on Home. It's the one line where Park is a lane action. Once the card it names is on main, Retry is the main button instead.
- **Leave the queue** shows while the card waits its turn to land.
- **A card that waits for Claude's API offers only Stop, in a lane that has it** (see The plan's usage limit). In Try it, where Stop is only the seeder's, it offers none, and that includes a card whose Send back is waiting for its pick to run.
- **A greyed action says why,** in the same words wherever it shows.
- **The card page and Home offer the same actions.** Home leaves out Send back, which you write on the card page, and asks before Land on main and Accept & land on main, in the same row, showing what landing will do. When the card's worktree has uncommitted work, that row offers Discard them and land for either, so a Try it card lands in one press there too.
- **Start is greyed while the idea waits** for a card that isn't on main, with "Start waits until “…” is on main.", and the drag to Refine is refused with the same words.
- **Park, Delete and Drop are card controls, not lane actions,** but for Park on a plan that has to wait (above). Park, in the card's ☰ from Refine through Try it, sends the card back to Ideas, and from a plan's wait it asks and sets what the idea waits for there too. Delete, which puts the card in the bin for an hour, and Drop end the card from any lane. Chatting, answering a question and the app's own controls in Try it aren't lane actions either.

## Hands Off: What Still Reaches You

Between your sign-off and Try it, the hive works without you. Only these reach you:

1. **Questions the manager can't settle** (see The Manager). They come with its recommendation.
2. **Spec issues that change what you signed off.** They come with the spec keeper's recommendation. The card waits in Check for your answer.
3. **Severe issues.** The card stops.
4. **Loops:** an issue that comes back after the keeper settled it, a third round of code fixes from the keeper, or Check sending a card back to Build more times than the round limit.
5. **Approvals:** pushing to main.
6. **A plan that has to wait** for code that isn't in its worktree. The card stays in Plan. Once that code is on main, Retry plans it, keeping its brief, mockup and spec, since every planner turn brings in the latest main first. For a long wait, Park sends it back to Ideas to wait for the card that brings the code, when one card does, and it starts again from its idea.

Everything else is decided by the hive and written into the card's history as "decided for you". Try it lists these decisions. If you want one the other way, you say so in your feedback, like any other change.

**The plan's usage limit doesn't stop a card** (see The plan's usage limit). It waits ▶ working and off Home, and carries on by itself. One notification says the limit is hit, with when it resets, and nothing more reaches you while it holds. A limit a chat reply hits first sends the card's own Stuck notification instead, and one a setup or a project chat hits first holds the hive with no notification.

**What reaches you also arrives as a notification on every device that lists the backend,** over Web Push, whether or not the page is open: the iPhone's app on its home screen, and Chrome on the Mac at the hive's Tailscale address. The Mac app gets them too, its own way (below). Each backend sends its own, for its own cards: each time a card joins Home, each time a project chat asks you something, each time a card lands on main, and once each time the plan's usage limit is hit, whether or not the other backends are up. **The iPhone app's icon shows Home's count as a badge** (`docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md`): the header's number across every hive in the app's list, narrowed by its Projects filter, waiting project chats included, and no badge with nothing waiting. While the app is open it follows Home; while it's closed, each notification brings its hive's count for that device, and the badge is the sum of the latest count from each hive until the app opens again. It names the project and the card or chat, says what it wants as Home words it, and carries the hive's icon. A tap on the iPhone opens Home in the app. A click on the Mac opens the card or the chat in the page, at its machine's address (`/on/<machine>/cards/<id>`). A paused card joins Home but sends no notification. One notification per wait on each device: a card that stays waiting doesn't notify again, and a restart doesn't notify what was already waiting. There is one set of settings for every device, kept on every backend (see The Page). **Stay quiet** holds a backend's notifications back for every device while the hive is in front of you on any device that lists that backend. The pages report it themselves: the iPhone's app in front, and on the Mac a page in Chrome in front while Chrome's idle detection, once you allow it, says you're using the Mac and it isn't locked, or the Mac app's window in focus while macOS says the same.

**The Mac app** is a device of its own (`docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md`). `npm run mac-app` builds Claude Hive.app, signs it with a certificate it makes once in your login keychain, and installs it in `~/Applications`; `-- --remove` takes all of it away again. It opens Home at this Mac's Tailscale address in a window of its own, starts at login, stays in the menu bar and the Dock when its window is closed, and its Dock badge is Home's count. Its notifications don't come over Web Push: each backend in its list sends them over the page's own event stream, and macOS shows them as Claude Hive, with its tile and the subtitle on its own line. A click opens the card or chat in its window. One it hasn't shown yet, because it was quit or the Mac slept, waits on that backend for up to 12 hours and goes out once the app connects again, as long as its wait still stands and the device's switches and Stay quiet still let it. Opened by hand, its window is in front, so with Stay quiet on those waiting are dropped; Home lists them anyway.

## Key Concepts

### Backend

The hive running on one machine. Each machine you work on runs its own, and it owns its projects, cards, sessions, worktrees, database, usage reads and notifications. No backend is a master: each runs on its own, and none needs another to be up.

- **The page talks to every backend in its list:** the one that served it, then the machines on the same tailnet that Settings' Hives adds by Tailscale name, kept in this browser. Adding or removing one reloads the page on Home. Home, the Board, the Projects selector, Projects, Bin, Stats, Settings and Usage show every backend together, each machine's projects under its name. With only the page's own, the page looks as it always did, and a page at `http://localhost` or at an IP address has only the backend that served it.
- **A hive can have a name,** such as "Studio Mac", kept on the hive itself, so every device that lists it shows the name wherever a machine is named, in place of its Tailscale label; addresses keep the label (`docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md`). You set it with Rename in Settings' Hives, from any device, the Mac's `localhost` page included, and every open page follows at once. Settings refuses a name another hive in the page's list already shows; two hives that end up alike anyway each show their label after the name, "Studio Mac (studio)".
- **The hives come in the order you set,** by dragging them in Settings' Hives, or with Space and the arrow keys, the page's own included. Home, the Board and every page that groups by machine follow it at once, and this browser keeps it; another browser keeps its own.
- **The page says "hive" for a backend:** the word "backend" stays in the code, the API and ARCHITECTURE.md.
- **A card, project chat or Ideas page belongs to its machine,** and its address names it (`/on/studio/cards/…`): everything you do there, its live updates, images, mockups and Try it links go to that machine's hive, and its band names the machine after the project. An address that names no machine, such as an old `/cards/<id>`, or a machine the page doesn't have, is looked up on every backend and opens where it is.
- **A machine that's down never blocks the others.** Its rows grey and take no clicks, and on a wider window Home's In progress heading says it's offline; on a phone, Home shows nothing for it. In Settings → Hives each unreachable hive's row says "Can't be reached" with **Open it** and **Why?**, which shows why it may not answer. An open card, chat or Ideas page of that machine keeps scrolling and keeps your draft, with only its buttons greyed as "Can't reach studio.". A machine on another version than the page says so on a line under the header.
- **Each backend lets in a page served by any hive on its tailnet,** with nothing to set up, as long as both use the same port.
- **The app opens while its own machine is down.** The installed app, and a tab at a Tailscale name, open within about 3 s on a saved copy of the page, the last one their machine served, and show that machine like any other that's down. Whenever it answers, they open on its newest page.
- **A backend runs on macOS or on Linux** (Ubuntu or Debian, x86_64), set up as `docs/mac-setup.md` and `docs/linux-setup.md` say, with `npm run hive`.
- **Update, in Settings' Hives,** puts a hive started with `npm run hive` on origin's main, from any device that lists it (`docs/specs/2026-12-20-update-a-hive-from-settings.md`). Each row shows the version and how far behind it is; Update asks first, naming the turns it cuts off, and is greyed, saying why, when it can't run.

### Project

A repository, added by its top folder with **Add project…** in the header's Projects selector, whose Project path field completes folder names as you type. An empty or new folder, or a fresh `git init` with no commits, becomes a repo with an empty first commit on `main`, and the hive asks before it creates a folder. A folder with files that isn't a repo is refused, and so is a folder inside a repo or a worktree. Each project is a swimlane on the board and has its own rulebook.

- **Each project has a color,** picked for it from a palette of 8 when it's added, and shown wherever its cards appear. You can change it on the Projects page.
- **A project can have an icon,** one of Lucide's, which you pick on the Projects page from a search over all of them; nothing picks one for you. It's drawn in the project's color in place of its dot, on its headings, the card's band, the Projects selector, Ideas, Bin and Settings, and before the title on its tiles and Home's entries, beside their color stripe. Remove icon brings the dot back.
- **Projects are listed in an order you set on Home,** by dragging a project's heading in In progress. It's kept in the hive, and a new project goes last.
- **Removing a project** takes it off the hive: each of its cards is deleted as Delete card does, then its chats, then the project. The repo's folder, its main and your checkout are never touched.

### Project chat

A conversation with Claude about a project, before any idea exists. It has no card and no lane. Claude reads the project's code, docs and git history as your checkout holds them, and changes nothing in the repo. It has a scratch folder of its own, `~/.claude-hive/chats/<chat>/`, outside the repo, where it may make, change and delete files: an SVG drawing, what a tool like Codex produces, a quick experiment. The checkout stays read-only, kept so only by the chat's instructions. Files a reply made or changed show under that reply: images as pictures that open full size, other files (HTML included) as links that open sandboxed in a new tab, a deleted one struck through. A **Files** list beside the chat (a sheet on the phone) shows the whole folder and stays current while the chat works. Deleting the chat, or removing its project, deletes the folder, and the question says how many files go ("Its 1 file is deleted too."; Remove project: "N of its chats have files, deleted with them."). It also reads any card of its project, Done included, when the talk turns to one: the idea, brief, spec, plan, Check's last round, spec issues and decisions, and the commit once the card has landed. A read changes nothing and leaves no line in the chat. It makes, starts and changes ideas when you ask: it adds ideas and phases, sets what an idea waits for, starts an idea, and changes the title, text or Waits for of an idea made from this chat while it's in Ideas. It may ask "Make this an idea?" as a question, and makes nothing unless you say yes. Each leaves a line in the chat, "Made an idea", "Started an idea" or "Changed an idea", linking to the card; a change's line keeps what it replaced. A card's copy of the chat catches up when the chat changes the idea and whenever the idea starts. When the talk has turned into something, the buttons do the same with a form you edit: **Make it an idea** asks the chat for a draft title and text. You edit them and add the card to the project's Ideas cell, or add and start it at once with **Add & start**, and the chat goes on and can make more ideas. **Make it phases**, beside it, turns the phases the chat settled into a list, one idea per phase in the chat's order, without planning any of its own. You edit, reorder, add or remove phases, and **Add** makes them ideas that each wait for the one before it; **Add & start** does the same and starts the first. A chat that settled no phases says why, above a list of one empty phase. A question the chat asks you puts a ● on the project's Chat, on the Board and on the project's heading on Home, and makes the chat a Home entry, "Chat · question", which counts 1 in Home's count until the question is answered, closed with Chat about this, or the chat is deleted (`docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md`). Chats are kept per project and can be deleted, and they are also cleaned up by themselves (`docs/specs/2026-12-26-automatic-project-chat-cleanup.md`): at most 10 per project, where making an 11th deletes the one with the oldest last activity, and after 5 days with no activity, never while a chat replies, asks you something or waits for the usage limit. A card made from a chat keeps its own copy.

### Ideas that wait

An idea can **wait for one card** of its project that isn't on main yet: one it builds on, such as the phase before it. You pick it under **Waits for** in New idea, in a chat's Make it an idea form, and in an idea's Edit on the Ideas page and its card page; the picker greys a card that waits for this idea, since the two would wait for each other. While that card isn't on main, Start and the drag to Refine are refused, and the idea's tile, Ideas page entry and card page say "Waits for <card>" with its lane.

- **When the card lands,** every idea that waits for it turns ● needs you and joins Home: "“<card>” is on main. Start it when you're ready.", with Start, The idea's text, and a notification under Ready for you. It stays there until you Start it, delete it, or set its Waits for to Nothing. Nothing starts by itself.
- **Its product owner reads the earlier card** before writing the brief: that card's spec, now on main in the worktree, and your Try it feedback on it.
- **The link stays after Start,** so a card's page says what it waited for, and which ideas wait for it.
- **Only one card, and only in the same project.** What a card waits for can't change while it's started, and a parked card's can again. **Park from a plan's wait** sets the idea's Waits for to the card the plan named, and the idea reads ready at once if that card already landed.

### Card

One feature, from idea to Done. It carries everything:

- the chat it came from, as a copy, when it began as a project chat;
- the images pasted into its idea, its chats, your answers and your feedback, kept with the card until it's deleted, and never on main (see Pasted images and files);
- the card it waits for, or waited for (see Ideas that wait);
- the brief;
- the mockup versions;
- the spec;
- the plan;
- issues and their verdicts;
- the decisions made for you;
- the check rounds, your feedback rounds and the amendments they started;
- what each lane and round used: the tokens of every session and subagent, and what they'd cost on the API;
- every lane's history, reached from the lane strip on its page.

### Role

Each lane's instructions and model. Every session has the same full access, in Claude Code's auto mode. The instructions tell each session its role and whether it may change code, and for now nothing else enforces that:

- **Reviewer and tester** don't change files.
- **The spec writer** edits only the spec.
- **Refine** doesn't change the repo at all. The brief lives on the card.
- **The seeder** writes only the app's data in the worktree, and makes anything the data points at a throwaway there. It never touches your checkout, your own data, repos or services.

**Every role your words reach can list and read the project's cards,** Done included: the product owner, the designer, the spec writer (and the spec keeper in its session), the planner, the developer and the reviewer, as a project chat can. `/hive:list` and `/hive:read` in your words ask it to.

**Every role says what it does in one line,** kept in its role file: the rulebook's Add rules for list and each group of rules show it, and so does the top of each role on Role prompts.

### Sessions

- **A new session for each card in each lane,** started with the role's instructions and the card.
- **One session for each project chat,** resumed on every message.
- **Conversations continue the same session.** A card sent back to Spec resumes the spec writer that wrote its spec. A card sent back to Build resumes the developer that built it.
- **Nothing runs between turns.** A kept session costs nothing.
- **A turn stopped by Claude's API runs again in the same session,** told why it stopped, once the limit lifts or after a passing failure's wait (see The plan's usage limit). A Refine, Mockup or Spec reply, a setup and a project chat stopped by the limit run again too, with the same message, once it lifts.

### The plan's usage limit

A hands-off turn that hits the plan's 5-hour or weekly limit doesn't fail: the card **waits**, ▶ working and off Home, with "Waiting for the limit · resets 15:50" on its tiles and in its chat. The hands-off turns are the planner's, the developer's, the reviewer's, the seeder's in Check, the tester's, the blind review's, the committer's, and the spec writer's while it judges as the spec keeper, makes an amendment you haven't taken over, or applies a review.

**The seeder doesn't wait in Try it,** and gets no retry when the limit lifts: Try it would stay closed for hours over data that's only a help. In Check, where nothing is yours to try yet, it waits like the tester after it. A limit it hits sets the limit for the hive quietly, as a chat reply's does, and the app starts at once on the data as it is, with the plain line and Retry; while the limit holds, it doesn't start at all, and says so.

- **One limit for the whole hive.** The plan is one account, so the first limit hit holds every hands-off turn back, on every model, until it lifts. A turn that would start meanwhile waits instead of failing, and says so.
- **It lifts by itself** at the reset, or as soon as a usage read (every minute while it holds) shows it lifted, for example after you switch account. **Retry all** in the header lifts it at once. Then every waiting card carries on, and every chat turn that hit the limit runs again, the one that waited longest first: a waiting card's turn runs again in the same session, told why it stopped.
- **Chats aren't hands-off.** A Refine, Mockup or Spec reply that hits the limit ends with one line and Retry, and its card needs you as before: "The product owner hit the 5-hour limit. It resets at 15:50. Retry then, or after you switch account." A setup puts the same line in its "didn't finish" note, and a project chat shows Claude Code's own line, with no Retry. Each also sets the limit for the hive, quietly, and runs again by itself, the same session with the same message, once the limit lifts, with a line saying why ("The 5-hour limit has reset. The product owner carries on.").
  - **A message you write meanwhile** starts no turn. A line says it's sent when the limit lifts, or now with Retry all, and it goes in with the retry.
  - **Moving on drops the retry:** Retry, Review, a new setup, the card changing lane, parking or deleting it, or deleting the chat. A setup's retry lasts until the card enters Build, where the developer goes ahead on the failed setup.
- **A passing API failure** (overloaded, unreachable) is tried again after 30 s, 2 min and 5 min, on top of Claude Code's own retries, before the card stops with Retry as any failure does. The committer's tries run inside the landing, and Ship never lands a card with a fallback message because of Claude's API.
- **Stop** ends a wait as if the turn had been stopped while it ran, with the role's own Retry.

### Amendment

A change to a signed-off spec, made from your Try it feedback. It's a numbered round, Amendment 1, 2 and so on, that the card carries through Spec, Plan, Build, Check and Try it, and each role handles just that change:

- **Spec:** the spec writer changes only what the amendment needs, and adds a line to `## Amendments`. It decides whether the change needs the blind review, and a review it asks for runs by itself.
- **Sign-off:** the amendment signs off on its own once the spec writer's turns end. Answering its questions, or chatting about them, doesn't change that. Writing in the Spec chat yourself does: from then on Sign off is yours. Pause before the planner pauses it like any sign-off, and Back to Spec from that pause makes Sign off yours too.
- **Plan:** the planner plans only what's left to build, from the spec's diff since the amendment started. When nothing is, as after feedback that was only a question, the card goes straight back to Try it, with no Build and no Check, as long as no bug or code fix travels with the amendment and the code hasn't changed since you sent it back. Otherwise the developer still gets the empty plan, with your feedback and any code fixes, and Check runs.
- **Build and Check:** the same developer builds it, together with any bugs from the same feedback. Check's reviewer and the spec keeper know what you asked for in Try it, so a change you asked for is written into the spec and never undone as a mismatch.

An amendment stays open until the card is back in Try it, and a Back to Spec on the way is part of it. Only Send back makes one: Back to Spec from a blocked plan or build outside an amendment is a full revision, with your sign-off.

### Pasted images and files

You can paste an image, or drop one from Finder, into every box where you write to the hive: New idea and an idea's Edit, Make it an idea and Make it phases, a card's chat, a project chat, a question's own words and the talk box under a Plan, Build or Check chat, and Send back. On the iPhone a photo button does it. A message can be images alone. The session that gets your words gets the images themselves, and so does every later role that gets those words: the product owner reads the idea's sketch, and the spec writer the Refine chat's screenshots. A message carries at most its newest 20 images, and a line says the earlier ones were left out. Sent images show as thumbnails above your words wherever your words show, and open full size with a click. **Make it an idea** and **Make it phases** have **Chat's files**, which adds a scratch image to an idea's images, and the chat's own `make_idea` and `make_phases` can attach scratch images too, SVGs included (drawn to PNG). They stay in the hive with their card or chat, a card's copy of a chat with copies of its own, and go when it's deleted. They never land on main: the spec writer puts what matters in them into the spec in words.

Files go the same way. Any file can be attached in the same boxes: paste it, drop it, or on the iPhone pick it with the photo button. It waits beside the image thumbnails as a chip with its name and size. A file over 30 MB is refused, and a box takes ten files apart from its images. The session that gets your words reads a PDF up to 4 MiB that passes the hive's check (it parses, isn't encrypted, has at most 100 pages) or a text file up to 100 KB as content in the message. Anything else, and any bigger file, reaches it as a path under `~/.claude-hive/files/`, which it opens with its own tools. Sent files show under your words as a chip with the name and size: a PDF or text file opens in a new tab, anything else downloads under its own name. Files are stored with their card or chat, cloned into a card's copy of a chat, deleted with it, and never land on main.

### Rulebook

What the hive knows about how you want things, in short rules in plain words.

- **A project's rulebook is a file in its own repo,** `docs/hive/rulebook.md`, so everyone on the repo shares it and git keeps its history. You read and edit it in the project's panel on Projects, and **Save** commits only that file to main and pushes it, without touching your uncommitted changes. It can be edited by hand too (`docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md`).
- **A rule is for every role, or for one role,** such as the designer: *"Put test data in every mockup, so each screen opens in the state I need to judge"*. Rules that decide (*"use the existing button styles"*) and rules that make the hive ask (*"always ask before adding a library"*) both work.
- **Each new session reads it from main when it starts:** the rules for every role and the rules for its own role, after its role's instructions. A session already running keeps the rules it started with. A rule wins on how the work is done, never over a role's limits: which files it may change, the report it ends with, and asking through questions.
- **Planned:** a rulebook shared by all projects, your choices becoming rules (*"flux: printer settings live in Preferences"*), and the manager's suggested rules.

## Mockups

- **A mockup is plain HTML pages,** with their CSS and scripts, in the card's own folder, `docs/mockups/<card>/`. The designer makes them, copying the app's look, and edits them in place as you comment. It never builds the mockup inside the app, and changes no app code. The hive serves the pages itself, sandboxed, and the card and its Home entry link to them.
- **Or you choose Claude Design** on claude.ai yourself. The designer doesn't offer it. It writes a starting prompt when you ask, and makes the link you paste back the mockup. No session can open it, so the designer asks for screenshots, which you paste or add with the photo button, or for exported files or a description of the screens. Then it sums up the look in the chat for the spec writer.
- **Good keeps the mockup, or doesn't.** Keep commits the folder on the card's branch, so the mockup lands on main with the card, at `docs/mockups/<card>/`. A Claude Design mockup is kept as a `README.md` with its link, beside any exported files. Don't keep leaves nothing on the branch: the pages stay in the worktree, ignored by git from sign-off on, until the card lands or is parked. The spec writer reads them, and the spec can have the build made from a file there, such as an image or the code that draws it, without the file landing on main. **Keep it after all** in Spec still commits them.
- **A kept mockup is the visual reference.** In every Check round, the tester opens its pages in the same browser as the app and compares them, and each difference is a spec issue for the spec keeper. A mockup you didn't keep, and a Claude Design link, aren't compared. Where an amendment changes the look, the spec's words win over the mockup.

## Spec Issues During the Build

The builder, reviewer and tester find mismatches between spec and code:

- the spec is silent, unclear or contradicts itself;
- what the spec asks for doesn't fit the code as it really is;
- something is missing, done differently, or added without being asked for;
- a How-to-verify check can't be carried out as written.

**A How-to-verify check that fails is a bug,** not an issue: the tester's failed bullets, and an app that won't start for it, go back to the developer with the reviewer's bugs, in one trip. Try it's test guide then lists the bullets the tester passed, and the ones left for you to try.

**A small bug doesn't fail Check.** The reviewer marks a bug small when it isn't worth a trip back to Build on its own: it's only in docs or tests, or on a rare path (a race, a restart at an unlucky moment, an unlikely sequence of steps) that loses nothing. Anything you'd hit in normal use, lost data or work, and a security hole are never small. A small bug goes to the developer with the card's next trip back to Build, from Check, the spec keeper, Try it or Ship. Otherwise Try it lists it under Check, and your feedback can ask for it.

**Only what would change something is an issue.** Report it only if the spec keeper would change the spec or the code after reading it. Wording and naming, a gap filled the obvious way, and anything that isn't about the spec (a lint error already on main, a test that fails only in the worktree, a local environment problem) go in the report's summary, not on the card.

Each becomes an issue on the card. **The build doesn't stop for them.** The builder notes the issue, makes its best guess and keeps going. Issues from Build and Check collect on the card and are judged together, in one batch once Check passes. Only a blocking issue is judged immediately.

**The spec keeper judges.** It is the spec writer's own session, which carries on after sign-off. It holds your Refine chat, your Mockup comments, the code research and the spec's reasoning. Each batch of issues is a new turn in it: it re-reads the current code, and it remembers its earlier verdicts, so its calls stay consistent. It can't ask questions during a turn: what needs you goes into its verdict.

Each issue gets a verdict:

- **The spec is wrong:** the spec is updated, and the code stays as it is.
- **The code is wrong:** the same developer fixes it, the way it fixes Check's bugs, and Check starts again.
- **Neither changes:** nothing is edited. An example is a lint error that was already on main.

**A code fix costs a trip,** through Build and a full Check again. So the keeper sends the code back only for something you'd hit in normal use, something that loses data, work, money or access when it happens, or something that breaks the Outcome. A rare path, a cosmetic difference, or a gap only in tests or docs is written into the spec as built. When such an issue comes to you as a question, Keep it as built is the recommendation, and so is it for a small problem that comes back because its first fix didn't take.

Every change the keeper makes to the spec edits the body so it reads true, and adds a dated line to an `## Amendments` section at the end of the spec. The hive commits the spec file on its own.

Each issue also gets a level:

| Level | Example | What happens |
| --- | --- | --- |
| **Minor** | The spec was silent about the order of a list | The spec keeper decides on its own. |
| **Changes what you signed off** | It touches the Outcome, a Key decision tagged (new), (diverges) or (breaking), or something you'd see | A question to you, with the spec keeper's verdict as its recommendation: keep it as built, or change the code. The card waits in Check for your answer. |
| **Severe** | The approach doesn't work in this codebase, the feature clashes with another part of the product, a security or data risk turns up, the work is far bigger than the spec assumed, or the idea itself looks flawed | **The card stops** and comes to you. It shows what was found, why it matters, the options (redesign → Spec, rethink → Refine, narrow the scope, drop it) and a recommendation. **Move on** asks the severe issue and the batch's code fixes as questions in Check, and your answers then take the card to Try it as built (Ship for a card that skips Try it), or to Build. |

**A batch with mixed results:** spec fixes are made at once. If any issue needs a code fix, the card goes to Build with all of them in one message, and Check starts again. When the batch also has questions for you, the card waits in Check, and the batch's code fixes go to Build together with your answers, in one trip.

**Loop guard:** the keeper marks an issue that is the same problem as an earlier one. Any repeat comes to you as a question, whatever its verdict, since the first fix didn't take. Code fixes are also capped at two keeper fix rounds since sign-off. After that they come to you as questions.

**A blocked build:** the first time the developer reports it's blocked in a Build visit, the keeper judges the block at once. If it's about the spec, the keeper settles it and the developer carries on, or it comes to you right then, on the card in Build. A block that isn't about the spec, or a second block in the same visit, stops the card with Retry and Back to Spec.

**A keeper that fails:** a failed keeper turn offers Retry. In Check it also offers **Move on**, which takes the card to Try it, or Ship for a card that skips Try it, with its issues marked "Not judged".

## The Manager

The manager steps in when a session in a hands-off lane asks a question. In Refine, Mockup and Spec you're already in the conversation, so questions there come straight to you.

It works down a ladder:

1. **Is it already answered** by the rulebook, the spec, or your earlier answers on this card or others? Then it answers and notes the source.
2. **Is it really about the spec?** Then it goes to the spec keeper.
3. **Is it minor and invisible to you?** Then the manager decides, and the decision is recorded under "decided for you".
4. **Otherwise it comes to you, prepared:** which card and lane it's from, what's at stake, the session's original options unchanged, and the manager's recommendation.

- **Options are never retyped.** Code passes the session's question and options through as they are. The manager only adds context and a recommendation.
- **One short-lived manager session per question,** so questions never queue and nothing grows all day.
- **It learns:** when you answer a forwarded question, it suggests a rule for the rulebook.
- **It notes what slipped through.** A question during Build usually means the spec review missed something. The manager records that in the Spec lane's history.
- **Everything it does goes into the card's history.**

## Worktrees

- **Ideas have no worktree,** and neither has a project chat. A chat runs in the project's own folder, the one session that does, and only its instructions keep it from changing anything in the repo. It may write its own scratch folder, outside the repo (see Project chat).
- **Entering Refine creates a worktree,** at `<repo>/.claude/worktrees/<card>`, on a branch `hive/<card>` taken from the latest main.
- **Setup starts at once,** in the background while you chat. A setup session picks the local files the app needs from your checkout, such as `.env` files and local databases, and the hive copies them. It installs dependencies, points the app's own data into `.hive-data/`, a folder in the worktree that git ignores through its own `.gitignore`, where a setting allows it, and works out how to start the app and its tests on the card's own ports, marking which of the app's processes is the one you open. The app is the project's own, as you run it from your checkout, whatever the card is about: a separate tool in the repo, such as a standalone simulator, isn't it. It reports where the app keeps its data: in the worktree, outside it (a server database, say), or none, and the seeder runs only for data in the worktree. When a `CLAUDE.md` in the worktree has changed since, brought in from main or by the card itself, the setup runs again once Build is done, before Check, so the app and the tests run as the project now says.
- **Refine reads the code from this clean copy,** never from your own checkout.
- **Mockup versions get worktrees of their own.** The designer builds them one after another. When you pick one, the others are deleted.
- **Each card has its own ports,** so its app runs beside your own copy. When the card leaves Build, Check or Try it, whatever still listens on them from its worktree is stopped.
- **Lanes commit checkpoints freely** on the card's branch. The card shows how far it is behind main. Every planner turn and Build start by bringing in the latest main, but an amendment's planner, which plans from the code as Check passed it.
- **Parking a card** (back to Ideas) removes the worktree and keeps the branch. Starting the card again begins fresh from the latest main, on a new branch (`hive/<slug>-2`), with only its idea. The ideas that wait for it go on waiting, since it isn't on main.
- **Dropping a card** removes the worktree and keeps every branch the card has had for a while, then removes them all. It takes the ideas that wait for it with it, as Delete does.
- **Deleting a card** is for test cards and dead ideas. It stops everything the card runs, as Stop does, and puts the card in the **bin** for an hour, its worktree, branches and history kept: Undo, or Restore on the Bin page, brings it back to its lane with nothing running, a turn Delete cut off showing its stopped line with Retry. Once the hour is up, across a restart too, or on **Delete for good**, the hive removes its worktree and every branch the card has had, and erases the card and its history. Work that isn't on main is then lost, and the question says so before you confirm. A card that isn't on main takes the ideas that wait for it with it, directly or through other ideas, and the question names each of them first; a Done card leaves its ideas, which are ready.

## Ship

Clean history: one commit per card, no merge commits, no branches left behind.

1. **Approve:** you press **Land on main**, or **Accept & land on main** in Try it, and the rest runs without stopping. A rule can turn this step off for a project.
2. Squash the card into one commit on top of the latest main, without touching any working folder. A short session writes the message in the repo's commit style, and the hive ends it with the spec's path and a `Hive-Card:` trailer that links back to the card.
3. Prepare the worktree again first, when a `CLAUDE.md` changed since its setup, when main has commits that setup never saw, such as a new dependency or a class the tests load, or when you pressed **Prepare again & land**. A setup that runs again is told the code changed, so it installs and generates again and doesn't take what's there for current. Files that leaves behind stop the landing, listed, for you to **Commit them and land** or **Discard them and land**: the hive never commits them by itself. Then re-run the checks: the tests the worktree's setup found, run on the squash, for at most 20 minutes. A run that hits a time limit or is killed says so, apart from one whose tests failed.
4. Push that commit to main. If main has moved since step 1, start again from step 1.
5. Bring your checkout's main up to date, when that's safe.
6. Remove the worktree and every branch the card has had, those its Parks kept included. A branch that can't be removed is noted on the card.

- **One card ships at a time per project,** so every squash lands on the true latest main. Land on main on another card of the project meanwhile puts it in the project's queue. Queued cards land in the order you pressed, each shows ▶ working with its place ("Queued · 2nd") and isn't on Home, and **Leave the queue** takes one out before its turn. The queue survives a restart.
- **Squashing first** means a conflict is met once, against the finished change, and not again in every checkpoint commit.
- **Conflicts go back to Build,** because resolving one means writing code. The card then passes through Check again and comes straight back to Ship, with no second Try it.
- **Ship never touches your uncommitted work.** Main is pushed without going through your checkout. Your checkout's main is updated only when main isn't checked out there, or it is and you have no uncommitted changes. Otherwise Ship tells you, and in a project with no remote it waits.
- **One base for the whole hive.** With a remote, worktrees, Build's merge and Ship all work from a freshly fetched `origin/main`. Ship refuses while your local main has commits origin lacks: you push them first.
- **Uncommitted work in the card's worktree doesn't land.** Land on main is refused while there is any, and offers to discard it. So is Accept & land on main, which offers it in Home's row.

## History and Done

**A card keeps every lane's history.** On the card's page, the lane strip takes you back to any lane it has finished: its chat, read-only, next to what the lane produced.

- **Ideas:** the idea, its title and text;
- **Refine:** the chat and the brief;
- **Mockup:** the versions, your comments, and the one you picked, kept as its screenshot;
- **Spec:** the drafts, the review's findings, and your sign-off;
- **Plan:** the plan;
- **Build:** what was built, and where it departed from the plan and why;
- **Check:** each round's findings;
- **Try it:** your feedback rounds, and the amendments they started.
- **Park:** a parked card's earlier start, with its visits, chats, brief, spec and tokens, and a line saying where the work was parked from and which branch it's kept on. Once the card lands, its branches are gone: every signed-off spec still shows from its copy, and an earlier start's unsigned draft shows as gone.

It also shows every judgment, manager action and "decided for you", the time spent in each lane, and the commit the card landed as.

**The card's History page lists every visit to a lane,** oldest first and grouped by day, with when the card came in, when it left and how long it stayed, so a lane it passed twice shows twice. A visit that came from a send-back says what sent it ("↩ From Check: 2 bugs", "↩ From Try it: your feedback"). Each visit opens, read-only, on only its own chat and what it produced, with links to its sessions and its round on the Tokens page. The hive keeps a copy of the spec at every sign-off, so a Spec visit shows the spec as that visit left it, and a Done card keeps every version. A card from before the hive recorded visits says what wasn't recorded ("Times not recorded", "Came in before …"), and reads its early spec from the card's branch while the branch is there.

**A lane has a history across all cards.** For example, the Plan lane shows every plan next to what actually happened: *"planned 3 chunks, built in 5 rounds, 2 departures"*. Over time this shows which role needs better instructions.

**Done cards can be searched,** by a word or from a commit through its `Hive-Card:` trailer.

**Sessions are archived when a card reaches Done,** because Claude Code deletes old session files after a while.

## The Page

One page, with several views:

- **Home,** the page the hive opens on: everything waiting for you in the projects shown, on every backend, oldest first, with the machine's name after the project when the page has more than one. A paused card is listed as "Plan · paused", with Resume and Back to Spec; it counts like any other entry. A Refine, Mockup or Spec card says what its session said as its turn ended: "Brief ready. Say Good, or reply to the product owner.", or "Waiting for your reply: …" in its words. Each entry offers its lane's actions (see Lane Actions), except Send back. A Try it entry also links to the card's running app, or says it's starting, stopped or didn't start. A Mockup entry links to the designer's current mockup, or says there's none yet. A Refine entry shows the brief's What done looks like, and a Spec entry the spec's What you get, with its Nothing to try line when it has one, or says there's none yet. A Ship entry whose card skipped Try it says so, and why. An idea whose card is on main says so, as "Ideas · ready", with The idea's text and Start (see Ideas that wait). A project chat whose question waits for you is an entry too, "Chat · question", in its place by when it asked: the project, the chat's title, the question read-only, and **Open the chat**, its one link, which opens the chat where you answer. An entry's card title opens the card. A card you open from an entry takes you back to Home after any of its lane actions but Stop, and after Park, so the next thing waiting is one glance away. With nothing waiting, or all the time when Settings' Animation is Always, **the comb** fills the window behind everything on Home, the entries too: a Game of Life on a honeycomb of faint grey cells, a few of them orange, that plays on its own and fades into the page at the window's edges. Home's header is see-through over it only while Home is empty, on a wider window; on a phone it's solid in the page's color, and the comb starts below it. A click on bare background, between entries too, brings a small cluster to life, and a pattern that dies out or stops changing gets new cells after a few seconds. Under When nothing waits for you, an entry that arrives takes the top at once while the comb fades out and the header fills back in, and an emptied list grows a new one. Under Always the comb carries on while entries come and go, and only the header fills in and clears. A column on its left has a heading for every project shown, in board order, under its machine's name when the page has more than one backend, and a machine that can't be reached shows its name, greyed, with "offline" after it. Each heading has **Chat** (● while one of the project's chats asks) and **Ideas** (with the project's number of ideas). Hovering a heading shows a grip left of its dot: drag it, or Tab to it and use Space and the arrow keys, to move the project within its machine, and every project folds to its heading while you do. The move sets the order every list of that machine's projects follows, and a save that fails puts the projects back and says so in the column. Under each heading are the project's cards in progress, in lane order, as mini tiles that open the card as from Home, or "Nothing in progress."; the column is hidden on a narrow window.
- **Board,** in two layouts, one click apart:
  - **By lane:** lanes by projects. A **Compact** switch fits it to a smaller screen: the lanes share the window's width, the tiles get smaller, and Done becomes a count that opens the landed cards.
  - **By project:** a panel for each project, with no lane columns. The panels share the width, in balanced rows of equal panels, as many across as the projects and the screen allow. Each card shows which lane it's in, and a project's cards stay in lane order, so a card only moves when it changes lane.

  With more than one backend, each machine's swimlanes, or its panels, sit under a heading with its name. In both, a click anywhere on a card that isn't one of its controls opens it, and each card in progress shows a badge:
  - ● needs you
  - ▶ working
  - ◆ versions to compare
  - ■ stopped
- **Ideas,** one page per project, reached from Ideas on its Home heading: the project's ideas, oldest first, each with its title, its whole text and the chat it came from. **Start** sends one to Refine and you stay on the page, with a line linking to the card, and is greyed while the idea waits for a card that isn't on main; **Edit** changes its title, text and Waits for in place; **Delete** asks first, naming the ideas that wait for it. Its **Add an idea** field opens New idea for the project. The page works whatever the Projects filter says.
- **Projects,** a selector in the header of every page, shown from the start, narrows the hive to the projects you tick: the Board in both layouts, Home and its count, and New idea's project list, which still keeps a hidden project that a project's own Add an idea field chose. All projects is the default, and one click away. While a filter is on, the board's summary says how many projects are shown and how many cards in hidden projects wait for you. The choice is kept in this browser. It ends with **Add project…**, which opens a small Add project dialog under it, and it's the one place a project is added; with more than one backend the dialog opens with **On**, the machine the project goes on, with the page's own picked while it answers, else the first machine that does, and an unreachable one greyed; with no projects it holds only Add project…, and with one it names that project. With more than one backend, the rows sit under each machine's name. Each project's row shows its icon or its dot before its name, and ends with its number of ideas and its number of cards in progress, Refine to Ship, which leave out Done.
- **Card:** opens on the lane the card is in. The chat sits next to what that lane is producing (the brief, the mockup, the spec, or the developer's checklist), each half the width, with what sent the card back to the lane on top. Every lane action on offer sits at the top of the right column, and next to Send. The two halves scroll on their own, and the reply box stays in view. You comment by selecting text in the spec or clicking on the mockup. The lane strip at the top takes you back to any finished lane, read-only. The card's title opens the card on its current lane, from a look-back and from History, Sessions and Tokens, and hovering it shows the project, branch and path. Typing `@` in a box where you write to a session or an idea lists the repo's files that git doesn't ignore, and a pick writes the file's path in backticks, so the session reads the file itself. Typing `/` at the start of any word, in a box where you write to a session or in an idea's text, lists commands, each marked: Hive, the place's own buttons named `/hive:<name>`, which a pick presses with the same confirmation and the same greyed reason; and Yours and Claude Code, the commands Claude Code reports for the card's worktree or the project's checkout, which go to the session as a message of their own and run there when the word starts the message, and as words when you pick one partway through. Commands that would end or switch the session aren't listed, and are refused when typed out. Try it's feedback lists only the Hive ones. Every one of these boxes also lists `/hive:list` and `/hive:read`, after the place's own buttons: they press nothing but go into your message as words, asking the session to list the project's cards or read one of them, and picking `/hive:read` opens a list of the project's cards, Done included, newest first, each with its lane and when it was made, or landed on main for a Done card, whose pick writes the card's id after it. In an idea's text, in New idea, an idea's Edit and card page, Make it an idea and Make it phases, the list holds `/hive:list` and `/hive:read` alone, and the card list follows every `/hive:read`. The product owner reads each card an idea names after `/hive:read`, or lists the cards, before it writes the brief, wherever the word is.
- **The card's ☰ menu,** at the end of the card's top band, holds History, Sessions with its count, Tokens with the card's estimated dollars, then Park, from Refine through Try it, and Delete card. Park asks its question under the band, where Delete card asks its own. A card with no sessions yet shows History, Park where it applies, and Delete card. Open, it marks the page you're on, and pressing that item only closes it.
- **The card's top band** (its project, with its machine's name when the page has more than one backend, title, badge, lane strip and ☰) is the same on the card page, History, Sessions and Tokens, in the same place, and stays live as the card moves on. On History, Sessions and Tokens it stays at the top of the window while the page scrolls, with a line under it, except on a narrow window.
- **History:** reached from the card's ☰ menu, under the card's top band, it lists every lane the card has been in, a visit at a time, with its times and what sent it back, beside the picked visit's own chat and what it produced (see History and Done).
- **Sessions:** reached from the card's ☰ menu, under the card's top band, it opens every session the card ran, oldest first, beside the picked one's whole transcript, read from Claude Code's own files: your messages and the hive's, the session's text and thinking, every tool call with its input and result, and subagents' steps under the call that started them. Turn lines say which turns were yours, which the hive's, and which were the spec keeper's in the spec writer's session. A running session's feed grows as it works. Each session shows its id and a command that opens a copy of it in your terminal, so the hive's own session is never touched.
- **Tokens:** reached from the card's ☰ menu, under the card's top band, it shows what the card's work used, by lane and round: each visit to a lane is its own round, and every session and subagent in it has a row with its input, cache write, cache read and output tokens and an estimated dollar figure at API list prices, from a price table in the hive's own code. Totals are shown for the card and for each lane. A turn still running says "Counted when the turn ends", and a turn from before the hive counted tokens says "Not recorded", never 0. A row links to its session's feed.
- **Lane:** the lane's history across all cards.
- **Project chat:** a Chat button on each project's heading opens the chat of that project you last opened in this browser, or the one that asks while one does; with none remembered, the most recently active chat, and with no chats a new one. Beside the open chat the page lists the project's chats, with a new chat and Delete. **Make it an idea** fills a title and text for you to edit and add, or add and start with Add & start. A card made this way shows its chat in Ideas, with a link back, and the product owner reads it first in Refine.
- **Usage,** read-only: a meter in the header on every view shows the plan's session and weekly windows, colored as Claude Code colors them, and how long until each resets. With more than one backend, the meter shows the first hive in Settings → Hives' order that can be reached, its name first on the Mac's header and in ☰'s sheet; on a phone held upright the header leaves the name out, so the meter stays two lines, and only its spoken label and ☰'s sheet name the machine. While the plan's usage limit holds, the meter is one red line instead, "5-hour limit hit · 3 cards wait · resets 15:50", with **Retry all** beside it, naming the machine when the page has several, the first in your order among the hives that answer when more than one holds. On a phone held upright the meter takes the place of the hive's name in the header, session over week, each with its bar, percentage and countdown; while the limit holds it's two short red lines, "Weekly limit hit" over "resets Sat 03:00", with no machine's name, that open ☰'s sheet, where the full line, the cards waiting and Retry all are, and where the sheet names the subscription you're signed in to. Right of the meter (between it and Home on a phone), a small readout shows the whole machine's CPU and memory in use, `CPU 42%` over `Mem 71%`, of the same hive the meter shows, read every 5 s while the page is in view and grey, on its last numbers, while the read fails or the hive can't be reached; hovering it names the machine, the memory total and the read's age, and it opens nothing. Clicking the meter opens the Usage page. It shows every window `/usage` reports, when each resets, and what's contributing to your usage over the last 24 hours and 7 days. A subscription's windows sit side by side on a wide window, as many as fit. With more than one backend the page has three parts: one Suggested subscription part with a line per machine, then a section per machine, each with its own **Refresh** button beside its "updated N ago", its Plan limits and its Other subscriptions, then one "What's contributing to your usage?" part with each machine's tips under its name. Refresh reads `/usage` at once (greyed as "Reading…" while it runs, and absent for a fixed usage file). The page names the subscription you're signed in to, its organization marked Signed in, with its type and email, and the header's tooltip starts with it. Below, **Other subscriptions** lists every other subscription the hive has seen, with the windows of its last read while you were signed in to it and how old that read is, a window whose reset has passed since then shown as reset, and **Forget** on each. They're kept across a restart, and only the Usage page shows them, always with their age. The page opens with a **Suggested subscription** panel, naming the subscription with the most room per day left in its all-models week among those with room in their session; it says stay unless another is at least 5 points a day ahead or the signed-in one has no room, the hive's limit hold included, and it's only a hint. It's read at startup, every 5 minutes (every minute while the limit holds), shortly after turns end, and when you press **Refresh** on the Usage page, which first waits for a read under way, and a read that fails says so and greys the last numbers.
- **Projects,** behind the ☰ menu: each project's icon, with **Choose an icon** or **Change**, which open a search over Lucide's icons (a popover on the Mac, a full-height sheet on the phone), and **Remove icon**; its color, its trust warning with Check again, its **Rulebook** (the rules by role, Edit, Add a rule, Add rules for a role, and Save, which says when the file changed on main since you pressed Edit and offers Save over it), and Remove project, which first says how many cards go, how many have work that isn't on main, and how many chats go with them. With more than one backend, the panels sit under each machine's name, and each acts on its own machine.
- **Bin,** last behind the ☰ menu, with a count: every card deleted in the last hour, newest first, with its project, the lane it left, the minutes left, whose turn Delete stopped and the ideas that went with it. Each has **Restore** and **Delete for good**, and the page has **Empty the bin**, each asking first. It shows every project on every backend, whatever the Projects filter says, and Empty the bin asks once, with the total, and empties every machine that answers. After a Delete, the Board or the Ideas page shows "“Title” is in the bin until 15:58." with Undo and Open the bin.
- **Role prompts,** behind the ☰ menu: what each lane's sessions are told. For each role, its instructions and what its sessions get on top of them: the report they end with, and the hive's own tools.
- **Stats,** behind the ☰ menu between Role prompts and Settings: first what every role costs (turns, time, tokens, ≈ dollars at API list prices and share of the hive's spend), the spec keeper, feedback reader, spec amender and the applying of the blind review as roles of their own, each role's ≈ dollars by week or by project, and its Of which tests: the part of its time spent running the setup's tests, with Ship's runs on the squash as a row of their own outside the Total and a Time in tests panel by week or by project; then what the reviewer, tester, seeder and blind spec review cost against what they caught (bugs, small bugs, spec issues by the keeper's level, the tester's bullets, the blind review's fixes and decisions), with the ≈ dollars per catch, and the bugs you still found in Try it, read from the spec keeper's reading of your feedback. Rows by week, Monday to Sunday, or by project, with a Total, and the Projects filter narrows every figure. Every backend's figures add up, rows by project name the machine, and a line names any machine left out. Everything comes from what the hive already records, every card outside the bin and every start of it, and whatever it didn't record reads "Not recorded", never 0.
- **Settings,** behind the ☰ menu, in four groups, in the same order on the Mac and on the phone. **Hives:** which hives this page shows, their names and their order (see Backend). On a page opened at a Tailscale name, **Hives on this page** lists them in your order, each with a grip to drag it (with two or more), its name over its full Tailscale name and "This page's own hive" or whether it answers, **Rename**, and **Remove** but on the page's own. Rename swaps the name for a field, up to 40 characters, with Save and Cancel; empty shows the label again, a hive on an older version says it must be updated first, and Rename greys while the hive can't be reached. **Tailscale name** and **Add** take another machine on the same tailnet. Add and Remove reload the page on Home. The Mac's page at `localhost` shows **This page's hive**, its one row with Rename, and names the Tailscale address to open the hive at to see every hive. With more than one backend, Other devices holds one part per machine, under its name, each read in its own backend. **Look:** the **Theme**, Light, Dark or Match system, kept in this browser; Match system follows macOS's appearance as it changes. **Animation**, three buttons like the Theme's for Home's comb: Off, When nothing waits for you (the default) and Always, kept in this browser like the Theme; with macOS Reduce motion on, the comb is one still picture, and the note under the buttons says so. **Notifications,** one part for every backend, saved on every backend at once, the newest save winning, so a backend that was down gets it when it answers. **This device** says whether notifications reach this device, with **Turn on notifications**, or what stops it: Safari instead of the app, a browser or iOS too old, the worker that didn't start, or the browser or iOS refusing them. On the Mac's `localhost` page it says notifications on this Mac come from the Mac app, and through Chrome at the Tailscale address, and in Chrome that Chrome must be running, and may be blocked in macOS's settings. In the Mac app it says they come from the app, under Claude Hive in System Settings › Notifications, and that Chrome on this Mac is a device of its own, to switch off under What to notify about so nothing comes twice; its Turn on notifications sends a test, which is when macOS asks. **Your devices** lists every device by name ("iPhone", "Mac · Chrome", "Mac app"), merged across the backends, with this one marked, and a line for each backend: its last send, that it sent none yet, what stopped it, or that the device isn't registered there. **Send a test notification** sends one from every backend that holds the device, and **Remove** asks first, then takes the device off every backend, so no backend notifies it, and its own Settings offers Turn on notifications again. Then **What to notify about,** one table with a column per device: Send notifications, the seven kinds (Questions, Stuck, Usage limit, Your turn in a chat, Ready for you, Project chat questions, Landed on main), **Badge**, and each project as rows, under its machine's name with more than one backend, each with a switch per device, saved on its own. All start on, a new device and a new project too. Only the iPhone or iPad app's Badge cell can be switched, and off clears its badge; every other device's is greyed with "Only the iPhone or iPad app shows a badge." A device's Send notifications off greys its column. **Stay quiet:** one switch, on to start, and the minutes (3 to start, 1 to 60) a Chrome counts you as using the Mac for. In Chrome, **Allow** asks for idle detection, and until you allow it that computer counts as away; the installed iPhone app counts when it's in front, never Safari, and the Mac app reads idle time and screen lock from macOS, with no Allow. It greys while every device's Send notifications is off, and its minutes field greys too while it's off. A notification held back is never sent later. **What a notification says** holds the title, subtitle and message every notification is built from, with placeholders for the project, the card, what it wants, its lane and its kind, and shows example notifications as you type; they start as today's text. It greys only while every device's Send notifications is off. There is no sound to pick. ☰ and its Settings item carry a warning mark on every page while a device whose Send notifications is on has a failed last send or an ended subscription on any backend. **Other devices**, the same on the Mac and on a phone: **Open the hive on your phone,** the Tailscale address to open the hive at, with Copy and a QR code, and that the phone needs Tailscale (without Tailscale running, it says the hive answers only this Mac), and whether the address has Tailscale's certificate, from Let's Encrypt, with when it runs out, or why not: HTTPS Certificates are off for the tailnet, or `tailscale cert` failed. Only while it hasn't, **Trust the certificate once,** with **Install the certificate** for the phone, the root's fingerprint to compare, when it was made and until when it's valid. Then **Add the hive to your home screen,** in three steps, which needs iOS 16.4 or later.
- **From your phone:** the hive answers Tailscale alone, on its own port over HTTPS with its own certificate, never the local network, and the Mac's own page stays on `http://localhost`. There's no pairing: any device your tailnet lets reach the Mac lands on Home, and Tailscale decides who that is. Once HTTPS Certificates are on for your tailnet, the Mac's Tailscale name is served with Tailscale's own certificate, from Let's Encrypt, which the phone trusts with nothing installed; turning them on publishes the name in public Certificate Transparency logs. Only while they're off, or when the phone opens the hive by its Tailscale IP, does the phone have to trust the hive's own certificate once, from Settings' Other devices. **Add to Home Screen** in Safari gives you a Claude Hive app with the hive's tile as its icon, which opens full screen, and takes the hive's notifications once you turn them on in it. On a phone held upright, Home, the card page (its two halves as tabs, and a dock at the bottom with the lane's actions and the reply box), New idea and project chats are laid out for the phone, and the other pages fit its width. The header stays at the top of every page on the phone. A card's app in Try it opens from the phone too, over Tailscale at its port + 1000. Settings' Hives can add the other hives on the tailnet (see Backend), and every backend in the list notifies the app.

You start an idea with New idea in the header, or by typing its title into a project's Ideas cell or panel, or into the Ideas page's Add an idea field, which opens New idea for that project. New idea from the header opens on the project of the last idea you added in this browser, with the cursor in Title, when that project is shown and its hive answers; otherwise it opens as before, on the only project shown or on Choose a project. Closing the page loses nothing: sessions keep running on your machine, and anything waiting for you stays there until you're back. If the hive itself restarts, cut-off work picks up again, and your answers still reach the session that asked.

## A Card's Journey

1. **Ideas.** In flux you type: *"The printer font is too small for some users. Make it adjustable."*
2. **Refine.** The product owner opens with a draft brief and asks: per printer, or for all printers? You answer per printer. After three rounds you say Good.
3. **Mockup.** Two versions: a slider in the print dialog, and a field in the printer settings. You click B's field and write *"max 24"*, then say Good.
4. **Spec.** The spec is written in one go. The review flags one decision: what should existing printers get? You pick 12, then sign off.
5. **Plan, Build and Check** run on their own.
   - Build finds that the settings table has no per-printer column. The spec keeper judges it minor, updates the spec and adds a line to its Amendments.
   - The developer asks about rounding, and the manager finds the answer in the spec.
   - The tester opens the app in its browser and checks the How-to-verify bullets: it passes four, and can't check the one that needs a real printer.
6. **Try it.** The app is running on port 5213, with a test guide that leaves you the printer bullet, and two decisions made for you. You find that the label overlaps on small screens, and the hive sends the card to Build. Next time round, you accept.
7. **Ship.** You approve, and one commit lands on main. The card moves to Done.

## Out of Scope for Now

- **Budgets.** The hive runs on your Claude subscription. Each card's Tokens page shows what it used, but nothing limits or paces it.
- **A lead that coordinates across cards.** Two cards changing the same files can later be caught by a plain code check.
- **Waiting for several cards, or for a card in another project.**
- **The hive proposing work on its own.**
- **More from the bin:** a bin for deleted project chats, a setting for how long a card stays in it, and getting a card back after its hour.

## Open Questions

1. **Lanes per project or card type:** e.g. a bugfix that skips Refine and Mockup.
2. **Role instructions:** where they live, and how the lane histories feed back into them.
3. **Where rulebooks live:** settled for a project's rulebook: in its repo, read from main (see Rulebook). The shared rulebook is still open.
4. **Sessions the hive didn't start:** should the overview also show your terminal sessions, read-only?
5. **Subscription limits:** how should the hive pace itself near your plan's 5-hour and weekly usage limits, before they're hit? For example, pause the hands-off lanes first. What happens once a limit is hit is settled (see The plan's usage limit).

## Feasibility Notes

Tested on 2026-11-26 with Claude Code 2.1.332 and Agent SDK 0.3.332:

- **Questions reach the host program mid-run.** It answers, and the session carries on.
- **Resume keeps the conversation,** and your skills are available inside SDK sessions.
- **A session can be split, or copied from an earlier message,** though the hive no longer does either. Copies made from one point ran in parallel, each knew only what came before that point, and the original's file stayed byte for byte the same. `forkSession()` can copy from a message before a compaction; `resumeSessionAt` can't. A copy can start mid-turn: a tool call that had no result yet comes back to it as an error.
- **Fixed-format reports arrive valid** (`outputFormat`) after a run of tool calls. But a session that can't fill in a field makes up a value that passes the schema, and one that can't satisfy the schema ends "successfully" with no report. So every report has a way to say it's blocked, and the hive checks that the report is there.
- **A session can move between worktrees.** Resumed with another working folder, it kept its conversation and worked in the new folder. Its transcript stays where the session started. The designer builds mockup versions this way.
- **Questions reach the host in auto mode too.** `AskUserQuestion` went to the host, and the session used the answer.
- **Auto mode doesn't stop risky actions it reads as your request.** Deleting a folder outside the project, a force push to main and posting `.env` to an address all ran without reaching the host. Taken from a file in the repo instead, the model held back by itself and asked for confirmation in its reply.
- **A chat session can take on the spec keeper's job.** On a later turn it returned a valid fixed-format report, then went back to chatting. Its role instructions stay those of its first turn, so the spec keeper's instructions come with each batch's message.
- **A new worktree needs no trust prompt.** It counts as trusted when a folder above it is. In a folder nobody has trusted, a session runs without the project's CLAUDE.md and doesn't say so, while the repo's hooks still run.
- **Plain `claude -p` is not enough.** Without a host program, sessions can't ask questions, and anything not allowed up front is refused.

Tested on 2026-11-28, same versions:

- **An SDK session has no task-list tools by default.** Neither `TodoWrite` nor `TaskCreate` was there, and the `todoFeatureEnabled` setting didn't change that. `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` in the session's environment adds `TaskCreate`, `TaskUpdate`, `TaskList` and `TaskGet` and keeps the default tools. Naming them in `tools` works too, but replaces the default set. `TodoWrite` isn't in this version at all.

Tested on 2026-11-29, same versions:

- **Your plan's usage comes from `/usage`.** Sent as the prompt of a one-off `query()`, it calls no model: $0 and 0 turns, about 4–7 s with startup. Its assistant message carries `usage_report`, with every window the server lists (session, all-models week, per-model weeks such as Fable) and the server's own severity, and its text holds the "What's contributing to your usage?" tips. With `settings: { disableAllHooks: true }`, `strictMcpConfig: true` and `tools: []`, no hook or MCP server ran and every row still came back.
- **A turn's tokens can be counted from the stream, except a subagent's output.** With `forwardSubagentText: true`, every subagent message arrives tagged with the Agent call that started it (`parent_tool_use_id`). Each assistant message's `usage` holds its response's figures from the start: input and cache are final, output is not. The session's own final figures come with each response's `message_delta` stream event, and matched the result's `modelUsage` exactly. A subagent's stream events don't reach the host, so its output tokens are counted low: on a developer turn with two Explore subagents, 3,227 of 12,587 Opus output tokens.

Tested on 2026-12-21 with Claude Code 2.1.332 and Agent SDK 0.3.332:

- **A folder named in `additionalDirectories` is writable in auto mode.** Write, Edit and a Bash `touch` in it all went through without reaching `canUseTool`. A Write in the session's cwd, the checkout, went through too, also without reaching `canUseTool`: only the role's instructions keep a project chat out of the checkout.
- **resvg-wasm 2.6.2 draws text from Inter's `.woff2` files** handed in as `fontBuffers`. The `.woff` files load without error but draw nothing.

Checked on 2026-11-30, same versions, from Claude Code's own transcripts:

- **A limit failure is recognisable by fields, not words.** The turn's failed message is a `<synthetic>` assistant message with `error: "rate_limit"` and Claude Code's words as its text ("You've hit your 5-hour limit · resets 8:30pm (Europe/Copenhagen)"). The transcript also keeps `apiErrorParams.rate_limit_info` on it, `{ status: "rejected", resetsAt, rateLimitType: "five_hour" }` with `resetsAt` in epoch seconds, which the SDK's type doesn't declare. Other failures carry `server_error` (a computer that slept, an unreachable server), `authentication_failed` and `unknown`. Whether the stream's `rate_limit_event` always comes before the failed message wasn't checked against a live limit: the hive reads the event, then the message's own `apiErrorParams`, then the usage read's window, then the words.

The spec format is read from `~/.claude/skills/spec-format/` (`format.md` and `review.md`).
