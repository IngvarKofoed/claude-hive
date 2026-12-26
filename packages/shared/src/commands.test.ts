import { describe, expect, it } from "vitest";
import {
  COMMAND_WITHOUT_IMAGES, HIDDEN_COMMANDS, HIVE_COMMAND_NAME, commandWord, hiddenCommand, isHiveWord, readWord,
  refusedCommand, takeFollowUp,
} from "./commands";

describe("readWord", () => {
  it("names /hive:list and /hive:read in any case, in lower case", () => {
    expect(readWord("/hive:list")).toBe("hive:list");
    expect(readWord("/Hive:Read abc")).toBe("hive:read");
    expect(readWord("  /hive:read")).toBe("hive:read");
    expect(readWord("/hive:read\nmore")).toBe("hive:read");
  });

  it("is null for anything else", () => {
    expect(readWord("/hive:readme")).toBeNull();
    expect(readWord("/hive:good")).toBeNull();
    expect(readWord("/context")).toBeNull();
    expect(readWord("read the card")).toBeNull();
    expect(readWord("please /hive:read abc")).toBeNull();
    expect(readWord("")).toBeNull();
  });
});

describe("commandWord", () => {
  it("reads the command a message starts with", () => {
    expect(commandWord("/context")).toBe("context");
    expect(commandWord("  /compact now")).toBe("compact");
    expect(commandWord("/hive:good")).toBe("hive:good");
    expect(commandWord("/plugin:skill.name_2 with args")).toBe("plugin:skill.name_2");
    expect(commandWord("/context\nmore")).toBe("context");
  });

  it("reads a path or words as no command", () => {
    expect(commandWord("/Users/me/x")).toBeNull();
    expect(commandWord("hello /context")).toBeNull();
    expect(commandWord("/")).toBeNull();
    expect(commandWord("/ context")).toBeNull();
    expect(commandWord("")).toBeNull();
  });

  it("reads /hive:list and /hive:read as words, not commands", () => {
    expect(commandWord("/hive:list")).toBeNull();
    expect(commandWord("/Hive:Read abc what did it settle?")).toBeNull();
    expect(commandWord("/hive:readme")).toBe("hive:readme");
  });

  it("reads /tmp is full as tmp, as Claude Code does", () => {
    expect(commandWord("/tmp is full")).toBe("tmp");
  });
});

describe("isHiveWord", () => {
  it("is true for hive: names only", () => {
    expect(isHiveWord("hive:good")).toBe(true);
    expect(isHiveWord("hive")).toBe(false);
    expect(isHiveWord("context")).toBe(false);
  });
});

describe("hidden commands", () => {
  it("finds clear by its aliases reset and new, and config by settings", () => {
    expect(hiddenCommand("reset")?.name).toBe("clear");
    expect(hiddenCommand("new")?.name).toBe("clear");
    expect(refusedCommand("reset")?.name).toBe("clear");
    expect(refusedCommand("settings")?.name).toBe("config");
    expect(refusedCommand("CLEAR")?.name).toBe("clear");
  });

  it("hides effort without refusing it", () => {
    expect(hiddenCommand("effort")?.kind).toBe("process");
    expect(refusedCommand("effort")).toBeUndefined();
    expect(hiddenCommand("checkup")?.name).toBe("doctor");
    expect(refusedCommand("doctor")).toBeUndefined();
  });

  it("shows the commands that work in a hive turn", () => {
    for (const name of ["context", "compact", "usage", "code-review"]) expect(hiddenCommand(name)).toBeUndefined();
  });

  it("names each command once", () => {
    const names = HIDDEN_COMMANDS.flatMap((c) => [c.name, ...c.aliases]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("words each refusal so it reads after the command", () => {
    for (const c of HIDDEN_COMMANDS.filter((c) => c.kind === "refused")) expect(c.why).toMatch(/^would .*\.$/);
  });
});

describe("HIVE_COMMAND_NAME", () => {
  it("names every action that has one", () => {
    expect(Object.values(HIVE_COMMAND_NAME).sort()).toEqual([
      "hive:accept", "hive:accept-and-land", "hive:back-to-build", "hive:back-to-mockup", "hive:back-to-refine", "hive:back-to-spec",
      "hive:back-to-try-it",
      "hive:commit-and-land", "hive:discard-and-land", "hive:dont-keep", "hive:good", "hive:keep", "hive:land", "hive:leave-queue",
      "hive:move-on", "hive:prepare-and-land", "hive:resume", "hive:retry", "hive:review", "hive:review-sign-off", "hive:sign-off",
      "hive:skip-mockup",
    ]);
  });
});

describe("takeFollowUp", () => {
  it("runs words, a command and the words after it as three turns", () => {
    let queue = ["one", "two", "/cmd", "three"];
    const turns: string[] = [];
    for (let next = takeFollowUp(queue); next; next = takeFollowUp(queue)) {
      turns.push(next.message);
      queue = next.rest;
    }
    expect(turns).toEqual(["one\n\ntwo", "/cmd", "three"]);
  });

  it("runs two commands one after the other", () => {
    expect(takeFollowUp(["/a", "/b"])).toEqual({ message: "/a", rest: ["/b"] });
  });

  it("joins /hive:read and /hive:list messages with words", () => {
    expect(takeFollowUp(["one", "/hive:read abc what?", "/hive:list", "/cmd"])).toEqual({
      message: "one\n\n/hive:read abc what?\n\n/hive:list",
      rest: ["/cmd"],
    });
  });

  it("answers null for nothing queued", () => {
    expect(takeFollowUp([])).toBeNull();
  });
});

it("says why a command goes without images", () => {
  expect(COMMAND_WITHOUT_IMAGES).toBe("A command goes without images. Send them in a message of their own.");
});
