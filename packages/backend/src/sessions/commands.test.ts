import type { SlashCommand } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SdkCommandLists, toClaudeCommands } from "./commands";

const row = (name: string, extra: Partial<SlashCommand> = {}): SlashCommand => ({ name, description: `${name} it`, argumentHint: "", ...extra });

describe("toClaudeCommands", () => {
  it("defaults aliases and builtin, and keeps the SDK's order", () => {
    expect(toClaudeCommands([row("b", { builtin: true, aliases: ["bee"], argumentHint: "<x>" }), row("a")])).toEqual([
      { name: "b", description: "b it", argumentHint: "<x>", aliases: ["bee"], builtin: true },
      { name: "a", description: "a it", argumentHint: "", aliases: [], builtin: false },
    ]);
  });

  it("drops __ names and every hidden name or alias", () => {
    const names = toClaudeCommands([
      row("__internal"), row("clear"), row("Effort"), row("other", { aliases: ["reset"] }), row("model", { builtin: true }),
      row("compact", { builtin: true }), row("mine"),
    ]).map((c) => c.name);
    expect(names).toEqual(["compact", "mine"]);
  });

  it("keeps the builtin row when two share a name", () => {
    expect(toClaudeCommands([row("review"), row("review", { builtin: true, description: "own" }), row("x")])).toEqual([
      { name: "review", description: "own", argumentHint: "", aliases: [], builtin: true },
      { name: "x", description: "x it", argumentHint: "", aliases: [], builtin: false },
    ]);
    expect(toClaudeCommands([row("review", { builtin: true, description: "own" }), row("review")])[0]!.description).toBe("own");
  });
});

describe("SdkCommandLists", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = (read: (dir: string, signal: AbortSignal) => Promise<SlashCommand[]>) => {
    let t = 1_000_000;
    const reader = vi.fn(read);
    const lists = new SdkCommandLists({ read: reader, now: () => t });
    return { lists, reader, advance: (ms: number) => (t += ms) };
  };

  it("waits for the first read, and a second request within 60 s reads nothing", async () => {
    const { lists, reader, advance } = make(async () => [row("compact")]);
    expect((await lists.list("/a")).map((c) => c.name)).toEqual(["compact"]);
    advance(59_000);
    expect((await lists.list("/a")).map((c) => c.name)).toEqual(["compact"]);
    expect(reader).toHaveBeenCalledTimes(1);
  });

  it("answers the old list at once after 60 s and starts one background read", async () => {
    let n = 0;
    let release!: () => void;
    const { lists, reader, advance } = make(() => {
      n++;
      if (n === 1) return Promise.resolve([row("old")]);
      return new Promise((resolve) => (release = () => resolve([row("fresh")])));
    });
    await lists.list("/a");
    advance(61_000);
    expect((await lists.list("/a")).map((c) => c.name)).toEqual(["old"]);
    expect((await lists.list("/a")).map((c) => c.name)).toEqual(["old"]);
    expect(reader).toHaveBeenCalledTimes(2);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect((await lists.list("/a")).map((c) => c.name)).toEqual(["fresh"]);
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("shares one read between concurrent first requests, and keeps folders apart", async () => {
    const { lists, reader } = make(async (dir) => [row(dir.slice(1))]);
    const [a, b] = await Promise.all([lists.list("/a"), lists.list("/a")]);
    expect(a).toEqual(b);
    expect(reader).toHaveBeenCalledTimes(1);
    expect((await lists.list("/b"))[0]!.name).toBe("b");
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("answers [] for a read that throws, and reads again next time", async () => {
    let fail = true;
    const { lists, reader } = make(async () => {
      if (fail) throw new Error("no claude");
      return [row("compact")];
    });
    expect(await lists.list("/a")).toEqual([]);
    fail = false;
    expect((await lists.list("/a")).map((c) => c.name)).toEqual(["compact"]);
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("answers [] and aborts a read that takes past 15 s", async () => {
    let signal!: AbortSignal;
    const { lists } = make((_dir, s) => {
      signal = s;
      return new Promise(() => {});
    });
    const answer = lists.list("/a");
    await vi.advanceTimersByTimeAsync(14_999);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect(await answer).toEqual([]);
    expect(signal.aborted).toBe(true);
  });
});
