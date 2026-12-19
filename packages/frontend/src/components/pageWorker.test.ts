import { describe, expect, it, vi } from "vitest";
import { registerPageWorker } from "./pageWorker";

const at = (protocol: string, hostname: string) => ({ protocol, hostname });
const worker = (result: Promise<unknown> = Promise.resolve({})) => ({ register: vi.fn(() => result) as never });

describe("registerPageWorker", () => {
  it("registers /sw.js at a Tailscale name", () => {
    const container = worker();
    registerPageWorker(at("https:", "mac.tail4a2b.ts.net"), container);
    expect(container.register).toHaveBeenCalledExactlyOnceWith("/sw.js");
  });

  it.each([
    ["http localhost", at("http:", "localhost")],
    ["an IPv4 address", at("https:", "100.64.0.7")],
    ["[::1]", at("https:", "[::1]")],
  ])("doesn't register at %s", (_name, page) => {
    const container = worker();
    registerPageWorker(page, container);
    expect(container.register).not.toHaveBeenCalled();
  });

  it("doesn't register without serviceWorker", () => {
    expect(() => registerPageWorker(at("https:", "mac.tail4a2b.ts.net"), undefined)).not.toThrow();
  });

  it("swallows a rejected register", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    registerPageWorker(at("https:", "mac.tail4a2b.ts.net"), worker(Promise.reject(new Error("untrusted"))));
    await new Promise((r) => setTimeout(r, 10));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
