import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNotifier } from "./notify.js";

class FakeNote {
  handlers = new Map<string, (...a: any[]) => void>();
  shown = false;
  closed = false;
  constructor(public options: any) {}
  on(e: string, l: (...a: any[]) => void) {
    this.handlers.set(e, l);
  }
  show() {
    this.shown = true;
  }
  close() {
    this.closed = true;
    this.handlers.get("close")?.();
  }
  fire(e: string, ...a: any[]) {
    this.handlers.get(e)?.(...a);
  }
}
const mk = (id: string, tag = id) => ({ id, title: "T", subtitle: "S", body: "B", path: `/p/${id}`, tag });

function setup() {
  const made: FakeNote[] = [];
  const onClick = vi.fn();
  const n = createNotifier({ create: (o) => { const f = new FakeNote(o); made.push(f); return f; }, onClick });
  return { made, onClick, n };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("notifier", () => {
  it("show answers ok, with no icon", async () => {
    const { made, n } = setup();
    const p = n.notify(mk("a"));
    expect(made[0]!.options).toEqual({ title: "T", subtitle: "S", body: "B", groupId: "a" });
    made[0]!.fire("show");
    expect(await p).toEqual({ ok: true });
  });
  it("failed answers with the System Settings sentence", async () => {
    const { made, n } = setup();
    const p = n.notify(mk("a"));
    made[0]!.fire("failed", {}, "Not authorized");
    const r = await p;
    expect(r).toEqual({ ok: false, message: expect.stringContaining("System Settings") });
  });
  it("neither within 8 s answers the slow message", async () => {
    const { n } = setup();
    const p = n.notify(mk("a"));
    await vi.advanceTimersByTimeAsync(8000);
    expect(await p).toEqual({
      ok: false,
      message: "macOS didn't show it. Answer its prompt, or allow Claude Hive in System Settings › Notifications.",
    });
  });
  it("a repeat shows nothing and gets the first answer, waiting while pending", async () => {
    const { made, n } = setup();
    const first = n.notify(mk("a"));
    const again = n.notify(mk("a"));
    expect(made).toHaveLength(1);
    made[0]!.fire("show");
    expect(await first).toEqual({ ok: true });
    expect(await again).toEqual({ ok: true });
    expect(await n.notify(mk("a"))).toEqual({ ok: true });
    expect(made).toHaveLength(1);
  });
  it("forgets ids past 200", async () => {
    const { made, n } = setup();
    for (let i = 0; i < 201; i++) {
      const p = n.notify(mk(`n${i}`));
      made[i]!.fire("show");
      await p;
    }
    void n.notify(mk("n0"));
    expect(made).toHaveLength(202);
    void n.notify(mk("n200"));
    expect(made).toHaveLength(202);
  });
  it("the same tag closes the earlier one", () => {
    const { made, n } = setup();
    void n.notify(mk("a", "t"));
    void n.notify(mk("b", "t"));
    expect(made[0]!.closed).toBe(true);
    expect(made[1]!.closed).toBe(false);
  });
  it("a click calls onClick with the path", () => {
    const { made, n, onClick } = setup();
    void n.notify(mk("a"));
    made[0]!.fire("click");
    expect(onClick).toHaveBeenCalledWith("/p/a");
  });
});
