// What the backend needs, looked for once at startup (docs/specs/2026-12-19-run-a-backend-on-linux.md, What the
// backend needs, at startup). Each need is found by its file, on PATH with an executable check or at a fixed path, and
// nothing is run. `claude-hive.ts` logs one line for each that's missing, with how to install it. It only reports: the hive
// starts all the same, since most cards still run without Chrome or Tailscale.
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import type { HostOs } from "@hive/shared";
import { TAILSCALE_PATHS } from "./net/addresses";

/** A need, in the words its startup line uses. */
export interface Need {
  /** "lsof", "Google Chrome", "the spec format". */
  name: string;
  /** What it's for, after "which": "finds free card ports and stops what a card's app leaves on them". */
  what: string;
  /** The command that installs it on this OS, or null when there's none to give. */
  command: string | null;
  /** How to get it in a sentence, when there's no command. */
  hint: string | null;
}

/** How the files are looked for: injected in tests. */
export interface NeedsLook {
  env: NodeJS.ProcessEnv;
  isFile: (path: string) => boolean;
  isExecutable: (path: string) => boolean;
}

export interface MissingNeedsOptions extends Partial<NeedsLook> {
  os: HostOs;
  /** Where the spec format is read from: `HIVE_SPEC_FORMAT_DIR`, else `~/.claude/skills/spec-format`. */
  specFormatDir: string;
}

/** Where Check's tester's Chrome is, as Playwright's `chrome` channel looks for it. */
export const CHROME_PATHS: Record<HostOs, string> = {
  linux: "/opt/google/chrome/chrome",
  macos: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
};

/** The one openssl the hive's certificates are made with. */
export const OPENSSL_PATH = "/usr/bin/openssl";

interface Check extends Need {
  found: (look: NeedsLook) => boolean;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return isFile(path);
  } catch {
    return false;
  }
}

/** A command on PATH that this user may run. */
function onPath(command: string, look: NeedsLook): boolean {
  const dirs = (look.env.PATH ?? "").split(delimiter).filter(Boolean);
  return dirs.some((dir) => look.isExecutable(join(dir, command)));
}

/** An entry of a path list: a bare command on PATH, or a file at its path. */
function there(path: string, look: NeedsLook): boolean {
  return path.includes("/") ? look.isFile(path) : onPath(path, look);
}

/** The table, worded for an OS: what each need is, how it's found, and how to install it there. */
export function needTable(os: HostOs, specFormatDir: string): Check[] {
  const mac = os === "macos";
  const apt = (pkg: string) => (mac ? null : `sudo apt install ${pkg}`);
  return [
    {
      name: "git",
      what: "every worktree, checkpoint and landing runs on",
      command: mac ? "xcode-select --install" : apt("git"),
      hint: null,
      found: (look) => onPath("git", look),
    },
    {
      name: "openssl",
      what: "makes the hive's own certificate for other devices",
      command: apt("openssl"),
      hint: mac ? `It comes with macOS, at ${OPENSSL_PATH}.` : null,
      found: (look) => look.isFile(OPENSSL_PATH),
    },
    {
      name: "lsof",
      what: "finds free card ports and stops what a card's app leaves on them",
      command: apt("lsof"),
      hint: mac ? "It comes with macOS, in /usr/sbin, which PATH should hold." : null,
      found: (look) => onPath("lsof", look),
    },
    {
      name: "Tailscale",
      what: "lets other devices, and other hives' pages, reach this backend",
      command: null,
      hint: mac ? "Install the Tailscale app from tailscale.com/download." : "See docs/linux-setup.md.",
      found: (look) => TAILSCALE_PATHS.some((path) => there(path, look)),
    },
    {
      name: "Google Chrome",
      what: "Check's tester opens the card's app in",
      command: null,
      hint: mac ? "Install Google Chrome from google.com/chrome." : "Install the .deb from google.com/chrome.",
      found: (look) => look.isFile(CHROME_PATHS[os]),
    },
    {
      name: "the spec format",
      what: "the spec writer, the planner and the spec review read",
      command: null,
      hint: mac
        ? `Put its format.md and review.md in ${specFormatDir}.`
        : `Copy ~/.claude/skills/spec-format/ from the Mac into ${specFormatDir}.`,
      found: (look) => look.isFile(join(specFormatDir, "format.md")) && look.isFile(join(specFormatDir, "review.md")),
    },
  ];
}

/** The needs this machine lacks, in the table's order. */
export function missingNeeds(options: MissingNeedsOptions): Need[] {
  const look: NeedsLook = {
    env: options.env ?? process.env,
    isFile: options.isFile ?? isFile,
    isExecutable: options.isExecutable ?? isExecutable,
  };
  return needTable(options.os, options.specFormatDir)
    .filter((check) => !check.found(look))
    .map(({ name, what, command, hint }) => ({ name, what, command, hint }));
}

/** `Missing: lsof, which finds free card ports … Install it with: sudo apt install lsof`. */
export function needLine(need: Need): string {
  const how = need.command ? `Install it with: ${need.command}` : need.hint ?? "";
  return `Missing: ${need.name}, which ${need.what}. ${how}`.trimEnd();
}
