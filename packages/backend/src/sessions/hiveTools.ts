// The hive's own tools: their names, descriptions and input shapes, with no SDK in sight. sdkRunner.ts wraps them
// with the SDK's tool(), and the Role prompts page shows the same definitions (docs/specs/2026-11-27-role-prompts-page.md).
import { z } from "zod";
import { IMAGES_PER_BOX, type RoleTool } from "@hive/shared";

export const briefShape = {
  title: z.string().describe("A short name for the card"),
  problem: z.string().describe("The problem, in a sentence or two"),
  whoItsFor: z.string().describe("Who it's for"),
  whatDoneLooksLike: z.array(z.string()).describe("What done looks like, as short bullets"),
  outOfScope: z.array(z.string()).describe("What is out of scope, as short bullets"),
  openPoints: z.array(z.string()).describe("What is still open; empty when nothing is"),
};

export const copyShape = {
  paths: z.array(z.string()).describe("Paths relative to the checkout, as the list gave them; a folder ends with /"),
};

export const mockupShape = {
  page: z.string().optional().describe(
    "The HTML page to open first, relative to your working folder, inside the card's mockup folder: " +
      "docs/mockups/<card>/index.html"),
  link: z.string().optional().describe("An https link to a mockup made elsewhere, such as a Claude Design link"),
};

export const statusShape = {
  status: z.enum(["ready", "waiting"]).describe(
    "ready: you think the person can move the card on. waiting: you want their reply first"),
  waitingFor: z.string().optional().describe("For waiting: what you need from them, in a few words on one line"),
};

const card = (what: string) => z.string().describe(`${what}: a card's id, from list_cards or an earlier result`);

/**
 * Pictures from the chat's scratch folder that go with an idea as its pasted images
 * (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Into an idea).
 */
const images = z.array(z.string()).max(IMAGES_PER_BOX).optional().describe(
  `Images from your scratch folder that go with it, as paths relative to the folder, at most ${IMAGES_PER_BOX}: ` +
    "SVG (drawn as PNG), PNG, JPEG, GIF or WebP. Only when the person asks for it");

export const listCardsShape = {};

export const readCardShape = { card: card("The card to read") };

export const makeIdeaShape = {
  title: z.string().describe("A short title for the idea"),
  text: z.string().describe("A few sentences in the person's words: the problem and what to do about it"),
  waitsFor: card("The card the idea waits for, of this project").optional(),
  start: z.boolean().optional().describe("Start it at once, as Add & start does"),
  images,
};

export const makePhasesShape = {
  phases: z.array(z.object({
    title: z.string().describe("A short title for the phase"),
    text: z.string().describe("A few sentences: what this phase does"),
    images,
  })).min(1).describe("The phases in the chat's order; each waits for the one before"),
  waitsFor: card("The card phase 1 waits for, of this project").optional(),
  start: z.boolean().optional().describe("Start phase 1 at once"),
};

/** A card session's make_idea (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md). */
export const cardMakeIdeaShape = {
  title: z.string().describe("A short title for the idea"),
  text: z.string().describe(
    "A few sentences: the problem and what to do about it, with enough of this talk that someone who wasn't in it " +
      "understands"),
  waitsForThisCard: z.boolean().optional().describe(
    "True when the idea can't start before this card lands, as a follow-up; an out-of-scope piece usually doesn't"),
};

/** A card session's make_phases: the phases after this card, which stays phase 1. */
export const cardMakePhasesShape = {
  phases: z.array(z.object({
    title: z.string().describe("A short title for the phase"),
    text: z.string().describe(
      "A few sentences: what this phase does, so someone who wasn't in this talk understands it"),
  })).min(1).describe(
    "The phases after this one, in order: this card is phase 1, so the first you give is phase 2. It waits for this " +
      "card, and each later one for the one before"),
};

export const startIdeaShape = {
  card: card("The idea to start, made from this chat"),
};

export const editIdeaShape = {
  card: card("The idea to change, made from this chat and still in Ideas"),
  title: z.string().optional().describe("The new title; left out, it stays"),
  text: z.string().optional().describe("The new text; left out, it stays"),
  waitsFor: z.string().nullable().optional().describe(
    "The card it waits for, by id from list_cards; null for nothing; left out, it stays"),
};

/** The line every idea tool's description ends with: the role file says it at length. */
const ONLY_WHEN_ASKED =
  "Use it only when the person asked for it in words, or said yes to your question; card ids come from list_cards " +
  "or an earlier result.";

/** The line a card session's idea tools end with: no start, no images, nothing but this card's project. */
const CARD_ONLY_WHEN_ASKED =
  "Use it only when the person asked for it in words, or said yes to your question \"Make this an idea?\"; never " +
  "for something you noticed in the code on your own. It never starts or changes an idea, and an idea gets no images. " +
  "The hive ends each idea's text with a line naming this card. A refusal answers \"Not done: <reason>\"; \"already " +
  "added\" means an earlier turn made it, so don't reword it to add it again.";

export const HIVE_TOOLS = {
  write_brief: {
    description: "Replace the card's brief with this one. Send every section each time; lists may be empty.",
    shape: briefShape,
  },
  copy_local_files: {
    description:
      "Copy git-ignored files or folders from the person's checkout into this worktree. Existing files are kept; " +
      "folders are copied file by file. Returns one line per path: copied, kept, or refused with the reason.",
    shape: copyShape,
  },
  set_mockup: {
    description:
      "Name the card's current mockup, which the card page links to. Set exactly one of page and link. A page is a " +
      ".html file relative to your working folder, inside the card's mockup folder; a link is an https URL. Each " +
      "call replaces the current mockup. Call it again whenever the page to open changes.",
    shape: mockupShape,
  },
  set_status: {
    description:
      "Say where the card stands as your turn ends; the person sees it on Home and the card page without reading the " +
      "chat. Call it once the turn's work is done, after any other hive tool, and then write your reply: the reply " +
      "comes last, after every tool call, because what you write before a tool call can reach the person only as a " +
      "short summary. ready: you think your work is ready for the person " +
      "to move the card on. waiting: you want their reply first, as after they chat about one of your questions; say " +
      "what you're waiting for in waitingFor. Each call replaces the one before. It never moves the card.",
    shape: statusShape,
  },
  list_cards: {
    description:
      "List the project's cards, the bin left out, in board lane order: id, title, lane, and the card it waits for. " +
      "Done cards come last, each with the day it landed; read_card reads any listed card. In a project chat, it also " +
      "says which cards came from this chat, and gives an idea from this chat still in Ideas with its text as it is " +
      "now: read it before you set Waits for, or start or change an idea. " +
      "/hive:list in the person's words asks you to call this.",
    shape: listCardsShape,
  },
  read_card: {
    description:
      "Read one of the project's cards, in any lane, Done included: its idea, brief, spec, plan, Check's last round, " +
      "spec issues and the decisions made for you, and for a landed card the commit it landed as. Reading changes " +
      "nothing: read a card whenever the talk turns to it. /hive:read <card> in the person's words asks you to call " +
      "this on that card: by its id, or, when it's named in words, after finding it with list_cards.",
    shape: readCardShape,
  },
  make_idea: {
    description:
      "Add one idea to the project's Ideas, as Make it an idea's Add does, or Add & start with start. Returns its id. " +
      ONLY_WHEN_ASKED,
    shape: makeIdeaShape,
    card: {
      description:
        "Add one idea to this card's project's Ideas, for work that's out of this card's scope or a follow-up. With " +
        "waitsForThisCard it waits for this card and can't start before this card lands. Leaves a line in this card's " +
        "chat linking to it, and returns its id. " + CARD_ONLY_WHEN_ASKED,
      shape: cardMakeIdeaShape,
    },
  },
  make_phases: {
    description:
      "Add phases as ideas in the chat's order, as Make it phases does: phase 1 waits for waitsFor, each later phase " +
      "for the one before; start starts phase 1. Returns each phase's id. " + ONLY_WHEN_ASKED,
    shape: makePhasesShape,
    card: {
      description:
        "Split this card into phases: this card stays phase 1, and the phases you give become ideas in this card's " +
        "project's Ideas, the first waiting for this card and each later one for the one before. In the same turn, " +
        "narrow this card to phase 1: the brief (product owner) or the spec (spec writer); the designer narrows its " +
        "mockup and says in its reply that the brief still holds the whole scope. Leaves a line per phase in this " +
        "card's chat, and returns each phase's id. " + CARD_ONLY_WHEN_ASKED,
      shape: cardMakePhasesShape,
    },
  },
  start_idea: {
    description: "Start an idea made from this chat that's still in Ideas, as Start does: it moves to Refine. " + ONLY_WHEN_ASKED,
    shape: startIdeaShape,
  },
  edit_idea: {
    description:
      "Change the title, text or Waits for of an idea made from this chat while it's in Ideas, as Edit does; a field " +
      "left out keeps its value. Returns what the change replaced, so you can put it back when asked. " + ONLY_WHEN_ASKED,
    shape: editIdeaShape,
  },
} as const;

export type HiveToolName = keyof typeof HIVE_TOOLS;

/**
 * The line the runner puts before a message whose first word is `/hive:list` or `/hive:read`, so Claude Code never
 * reads one as a command (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, What the session gets).
 */
export const READ_WORDS_LEAD =
  "The person's message starts with /hive:list or /hive:read. These are the hive's words, not a command. /hive:list " +
  "asks you to call list_cards. /hive:read <card> asks you to call read_card on that card: by its id, or, when it's " +
  "named in words, after finding it with list_cards. Do that first, then answer the rest of the message.";

/**
 * A tool as the page shows it: its inputs as JSON schema, from the same shape the SDK tool is built from. `card` picks
 * a card session's variant where the tool has one (make_idea, make_phases).
 */
export function describeHiveTool(name: HiveToolName, variant?: "card"): RoleTool {
  const entry: { description: string; shape: z.ZodRawShape; card?: { description: string; shape: z.ZodRawShape } } =
    HIVE_TOOLS[name];
  const { description, shape } = variant === "card" && entry.card ? entry.card : entry;
  return { name, description, input: z.toJSONSchema(z.object(shape)) as RoleTool["input"] };
}
