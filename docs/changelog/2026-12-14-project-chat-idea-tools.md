# Project chat makes, starts and changes ideas through tools

A project chat can now make ideas and phases, start an idea and change one when you ask it to, with the hive's own
tools: `list_cards`, `make_idea`, `make_phases`, `start_idea` and `edit_idea`. It changes nothing in the repo. Make it
an idea and Make it phases stay, as the way to edit a draft yourself first.

## Detail
- Reverses two decisions of `2026-11-28-project-chat`: no `draft_idea` tool, since the session would choose when to
  call it, and the chat never proposing ideas. Now you ask in words and the chat acts; it may ask "Make this an
  idea?" and makes nothing without a yes. The buttons keep their fixed-format draft turns, and a draft turn gets no
  tools.
- Repeat guard: `make_idea` and `make_phases` compare each idea's title and text, trimmed, with every card this chat
  made that isn't in the bin, in any lane. A match refuses the whole call ("Not done: that idea was already added.")
  before anything is added. A reworded repeat slips past it.
- A tool's add (origin "tool") writes nothing to the chat's draft form and never marks a draft start-failed, so a Make
  it an idea form you have open keeps its edits.
- The card's copy of the chat catches up (`Hive.catchUpChatCopy`) on every start, so the product owner reads the whole
  talk, whoever started the idea: Start, the drag, Home, Add & start, Make it phases' start, the tools' start and a
  parked card's restart all go through `enterRefine`, which runs it right before the lane changes. It also runs after
  `edit_idea`, in the edit's transaction. "Since the copy's newest message" is a time comparison: a chat message with
  the same time as that newest copy counts as copied for as many copies as share that time, since a fast turn can
  write two lines in one millisecond.
- A change's note keeps what it replaced on the lines below its first ("Was:", the old title and text, "Waited for:
  <card>" or "nothing"), only the fields that changed. The chat page now links only a note's first line, so the old
  words stay plain text to copy back.
- Words the page had none for, picked by the build: "Not done: “<title>” has already started; it's in <Lane>." for a
  `start_idea` on a card past Ideas, "Not done: nothing to change." for an `edit_idea` that changes nothing (no note is
  written), and "Not done: the chat is being deleted." for a late call.
- Only ideas made from this chat can be started or changed; others are refused ("Not done: that idea didn't come from
  this chat.").
- Settled by default: `idea-draft`'s rulebook rules don't reach the chat's turns (a rule for both goes under Every
  role or `project-chat`), and `list_cards` doesn't list Done cards.
