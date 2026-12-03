// The hive's own tools: their names, descriptions and input shapes, with no SDK in sight. sdkRunner.ts wraps them
// with the SDK's tool(), and the Role prompts page shows the same definitions (docs/specs/2026-11-27-role-prompts-page.md).
import { z } from "zod";
import type { RoleTool } from "@hive/shared";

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
} as const;

export type HiveToolName = keyof typeof HIVE_TOOLS;

/** A tool as the page shows it: its inputs as JSON schema, from the same shape the SDK tool is built from. */
export function describeHiveTool(name: HiveToolName): RoleTool {
  const { description, shape } = HIVE_TOOLS[name];
  return { name, description, input: z.toJSONSchema(z.object(shape)) as RoleTool["input"] };
}
