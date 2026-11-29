# Readable spec keeper questions

When the spec keeper asks you about a spec issue, the question is one long paragraph: the spec section, the
developer's or reviewer's whole write-up, the keeper's reasoning and internal issue ids, run together. The
recommended choice is only named in small grey text under the buttons. This spec has the keeper write each judgment
a second time for you, in plain words: a one-line headline, what the spec says, what was built, what it recommends
and why, and what each choice means for this issue. The question opens with the headline and shows those parts
under labels, marks the recommended button, and folds the original write-up under **Details**. The Spec issues
list leads each judged issue with its headline. Questions and issues judged before this change look as they do
today.

## Outcome

**What you get:**

- A spec keeper question, in Check or on a blocked build in Build, opens with a one-line headline. Under it come
  three labelled parts in plain words: **What the spec says**, **What was built**, **The spec keeper recommends**.
  None of them contains an issue id.
- Under the buttons, each choice says what it means for this issue. The recommended button stands out and carries
  a **Recommended** tag. Its label is unchanged.
- The developer's or reviewer's original write-up is folded under **Details**. The question looks the same in
  Check's chat, in Build and in For you, and its notification names the headline.
- The Spec issues list in the Build panel leads each judged issue with its headline and folds the rest under
  Details. Issues the keeper hasn't judged yet, and anything judged before this change, look as they do today.

**How to verify:**

- On a test card, get Check to raise a keeper question (a spec issue that changes what you signed off). In Check's
  chat the question shows the headline, the three labelled parts, a line under the buttons for each choice, and
  Recommended on one button. Details opens on the developer's or reviewer's original text. No issue id shows outside
  Details.
- Open For you. It shows the same question, laid out the same way, and answering it there moves the card as
  before.
- After you answer, the Spec issues list on the card shows each judged issue's headline, with Details closed. An
  issue that is still open shows its write-up in full.
- A card with a keeper question or judged issues from before this change shows them exactly as before.

## Key decisions

- **The keeper writes the plain words** (extends). Each judgment in `KEEPER_SCHEMA` gains a required `plain` object:
  `headline`, `spec`, `built`, `advice`, `specChanges` and `codeChanges`. Every judgment needs one, because plain
  code (`fateOf`) decides later which judgments become questions, and the list needs a headline for every judged
  issue. Only the keeper has read both the spec and the code, so only it can say the issue plainly.
- **`reason` and `recommendation` stay as they are** (reuses). They still go word for word into the developer's
  "The spec stands: …" messages and the severe error line, where the technical detail is useful. `plain` is for
  you only.
- **Stored on the issue as JSON** (reuses). A new `issues.plain` column, added through `ADDED_COLUMNS`, becomes
  `IssueJudgment.plain: PlainIssue | null`. Older judgments read as null.
- **The question item carries what the page shows** (extends). A keeper question gains `explained`, aligned with
  `questions` and `issueIds`. Each entry is a copy of the issue as it stood when asked, the recommended label, and
  the earlier issue in words for a repeat. It is copied in `raiseKeeperQuestion`, as the questions already are,
  because For you's entries carry no issues to look up.
- **The headline is the question's text** (extends). `Question.question` becomes `"1. <headline>"`, and each
  option's `description` becomes the keeper's text for that choice. For you's one line and its notification use
  `questionLine`, so they get the headline with no further change. Answers are still keyed by question text.
- **Recommended is data, not prose** (new). The page marks the option named by `explained[n].recommended`. It
  doesn't look for "The spec keeper recommends this." in the description, a prefix that new questions drop. The
  recommended option stays first, so `answerKeeper`'s fallback to the first option is unchanged.
- **The recommended button gets an outline, not a fill** (diverges from the brief's "drawn as the primary button").
  In `Button`, a filled primary button already means "picked" (`aria-pressed`). A recommended button drawn filled
  would look picked before you pick it, and two filled buttons would show once you pick the other. So it gets the
  primary colour as border and text, plus a `Badge` reading Recommended, and fills only when you pick it.
- **One renderer for the question and the list** (new). A `components/IssueParts.tsx` draws the labelled parts and
  the Details fold from a `SpecIssue`. `PendingCard` and `BuildView` both use it, so the words read the same in
  both places.

## Goals

- You can tell at a glance what was found, what was built, what the keeper suggests, and which button does that.
- The question reads the same wherever you answer it.

## Non-goals

- How the keeper judges: verdicts, levels, the loop guard, and where your answer moves the card.
- Questions sessions ask themselves with `AskUserQuestion`, such as the spec writer's review decisions and the
  developer's questions. `QuestionOption` and the general options rendering don't change.
- The severe error line and its buttons.
- A third "Do what the keeper suggests" button.
- Rewriting older questions or issues to the new look.

## Design

### The keeper's report

Each judgment in `KEEPER_SCHEMA` (`spec/reports.ts`) gains `plain`, required, with six string fields. The schema
descriptions say the same as the bullets:

- `headline`: what the issue is, in one line of plain words, under about 80 characters.
- `spec`: what the spec says about it, or that it says nothing, in a sentence or two.
- `built`: what was built, in a sentence or two.
- `advice`: what you recommend and why. For a `code-wrong` verdict it's always a recommendation, since the keeper
  never changes code itself, and such an issue can still come to you: after the fix rounds are used up, in an
  `as-built` turn, or after Move on. Only for a `spec-wrong` / `minor` issue that isn't a repeat, the one kind you
  settle by editing the spec yourself, is it what you did and why.
- `specChanges`: what it means for this issue if the spec changes to fit the code. That is Keep it as built in
  Check, and Change the spec on a blocked build. For a `no-change` verdict nothing is edited when you pick it, so
  `specChanges` says what staying as built means and that the spec isn't changed, for example "Nothing changes:
  the spec and the code stay as they are." The schema description and `roles/spec-keeper.md` both say this.
- `codeChanges`: what it means for this issue if the code follows the spec. That is Change the code in Check, and
  Keep the spec on a blocked build. Example: "Unrecorded prompts are labelled Hive, and the spec says so."

`roles/spec-keeper.md` gains a short **Writing it for the person** part. Write for someone who knows the product
but hasn't read the reports or the code. Don't use issue ids, function, file or table names they wouldn't see, or
the reviewer's test notes. Describe a repeat in words, not by its id. Write plain sentences, without Markdown.
`keeperMessage` names the two choices that apply to this turn: Change the spec and Keep the spec for a `blocking`
turn, Keep it as built and Change the code otherwise. This lets the keeper phrase `specChanges` and `codeChanges`
for the buttons you'll see. The instructions come with every keeper message, so cards already past sign-off get
them on their next batch.

`parseKeeperReport` reads `plain` and keeps it only when it's an object of six strings with a non-empty
`headline`. Anything else becomes `plain: null`, and the judgment still counts. A missing headline shouldn't stop a
card: that issue just shows as it does today.

### Storage

```ts
// shared
export interface PlainIssue { headline: string; spec: string; built: string; advice: string;
  specChanges: string; codeChanges: string }
export interface IssueJudgment { /* …as today… */ plain: PlainIssue | null }
```

The new `issues.plain` column (`TEXT`, JSON) is written by `judgeIssue` and read by `toIssue`. The `judged` event
already stores the whole judgment, so its history gets `plain` with no extra work.

### The question item

```ts
// PendingItem, kind "question"
/** Keeper questions only, aligned with `questions`: null for an issue judged before plain words existed. */
explained?: ({ issue: SpecIssue; recommended: string; repeatOf: string | null } | null)[];
```

`keeperQuestion` keeps today's rule for which option comes first: the spec's option, unless the verdict is
`code-wrong`. When the issue's judgment has `plain`:

- `question` is `"${n + 1}. ${plain.headline}"`. `header` stays "Spec issue".
- Each option's `description` is `plain.specChanges` or `plain.codeChanges`, whichever matches its label. It has
  no "The spec keeper recommends this." prefix.
- `explained[n]` is the issue, the first option's label as `recommended`, and for a repeat the earlier issue's
  headline (or its spec section, if it was judged before this change) as `repeatOf`.

Without `plain`, the question is built exactly as today, and `explained[n]` is null.

### The page

For a question whose `explained[n]` is set, `PendingCard` shows, top to bottom:

1. The legend, as today: the "Spec issue" chip and the headline.
2. The labelled parts from `IssueParts`: What the spec says, What was built, The spec keeper recommends. For a
   repeat, a line follows: "This came back after it was settled once: <repeatOf>."
3. **Details**, folded. It holds where the issue was reported (Build or Check), the spec section, the original
   problem, "Built as: <guess>", and the keeper's `reason` and `recommendation` as "The spec keeper's notes".
4. The option buttons. The recommended one has the outline and the Recommended badge.
5. The line for each choice ("<label>: <description>"), and the own-words field, as today.

All of the keeper's text shows as plain text. A question without `explained[n]`, including any question on a
session's own `AskUserQuestion` call, renders as today. Chat's question card and For you's entry both use
`PendingCard`, so Check, Build and For you match with no further change.

In `BuildView`'s Spec issues list, an issue whose judgment has `plain` shows its headline in place of the spec
section, then the status badge and "You said" as today. One Details fold holds the labelled parts, then the
original write-up and the keeper's notes. An issue with no judgment, or one without `plain`, shows as it does today.

`IssueParts` picks the label for `advice` from the issue: "The spec keeper recommends" on a question, and in the
list for an issue that was put to you (`waiting`, or one with an answer). Every other judged issue reads "The spec
keeper decided", since nothing was put to you.

### Docs

`docs/ARCHITECTURE.md` changes in three places: the spec keeper's report line (adding `plain`), the Issue row of
the Data Model (`plain`), and the PendingItem row (`explained`).

## Open questions

- **Q:** Should the recommended option start out picked, so that Send sends it with one press? **Default:** no. You
  pick every answer yourself, as today. The outline and the badge make the recommendation clear, and a pre-picked
  answer could be sent without being read.
- **Q:** Should the per-round "Spec issues reported" lists (in `CheckView` and `BuildRoundView`, under Check's and
  Build's rounds) show headlines too? **Default:** no. They record what each round reported, before any judgment,
  and nothing links a reported item to the issue that was judged.
- **Q:** Should code shorten a headline that's too long? **Default:** no. The instructions ask for under about 80
  characters, and the page wraps a longer one.

## Alternatives considered

- **Code reshapes the existing fields** (split the write-up into parts, strip ids with a pattern). Rejected: the
  jargon is in the reporter's own text, and only a model that has read the spec and the code can say it plainly.
- **The page looks up the card's issues by `issueIds`.** Rejected: For you's entries carry no issues, so each
  entry would need a second fetch.
- **Rewrite `reason` and `recommendation` in plain words instead of adding `plain`.** Rejected: the developer gets
  them word for word, and the severe line shows them. Both need the technical detail.
- **A separate short turn that explains the judgments.** Rejected: it adds a turn to every batch, and the judging
  turn already holds everything it would need.
- **Telling the keeper when a code fix will become a question,** so it phrases `advice` to suit. Rejected for the
  recommends / decided split: the list would still need two labels.
- **One neutral label for `advice`,** such as "The spec keeper's view", everywhere. Rejected: a question should say
  plainly that this is a recommendation.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead lands the shared types first (`PlainIssue`, `IssueJudgment.plain`,
  `explained`). It then builds the backend: `KEEPER_SCHEMA` and `parseKeeperReport`, the `issues.plain` column,
  `keeperQuestion` and `raiseKeeperQuestion`, `keeperMessage`, `roles/spec-keeper.md`, the ARCHITECTURE lines and
  the backend tests. Once the types land, one subagent builds the page in parallel: `components/IssueParts.tsx`,
  `PendingCard`, `BuildView`, their CSS modules and tests. The lead runs the browser check at the end.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The keeper's instructions and the fallback rules carry the judgment
  calls. The page renders settled types.
