import { afterEach, describe, expect, it, vi } from "vitest";

const ORIGIN = "https://studio.tail4a2b.ts.net:4327";

async function load(other: boolean) {
  vi.resetModules();
  vi.doMock("./backend", () => ({
    API_BASE: other ? `${ORIGIN}/api` : "/api",
    BACKEND: other ? { kind: "other", name: "studio.tail4a2b.ts.net", origin: ORIGIN } : { kind: "own" },
  }));
  return import("./client");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock("./backend");
  vi.resetModules();
});

describe("the page's base", () => {
  it("starts request, mockupHref, imageUrl and CERTIFICATE_HREF at the other origin", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve("{}") });
    vi.stubGlobal("fetch", fetchMock);
    const client = await load(true);
    await client.api.board();
    expect(fetchMock.mock.calls[0]![0]).toBe(`${ORIGIN}/api/board`);
    expect(client.mockupHref("c1", "a b/index.html")).toBe(`${ORIGIN}/api/cards/c1/mockup/a%20b/index.html`);
    expect(client.imageUrl("i1")).toBe(`${ORIGIN}/api/images/i1`);
    expect(client.CERTIFICATE_HREF).toBe(`${ORIGIN}/api/certificate`);
  });

  it("stays on the page's own /api for its own backend", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve("{}") });
    vi.stubGlobal("fetch", fetchMock);
    const client = await load(false);
    await client.api.board();
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/board");
    expect(client.imageUrl("i1")).toBe("/api/images/i1");
    expect(client.CERTIFICATE_HREF).toBe("/api/certificate");
  });
});

describe("onRequestFailed", () => {
  it("fires when the fetch itself throws, and not for an HttpError", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const client = await load(true);
    const failed = vi.fn();
    const off = client.onRequestFailed(failed);
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(client.api.board()).rejects.toThrow("Failed to fetch");
    expect(failed).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, text: () => Promise.resolve('{"error":"boom"}') });
    await expect(client.api.board()).rejects.toBeInstanceOf(client.HttpError);
    expect(failed).toHaveBeenCalledTimes(1);
    off();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(client.api.board()).rejects.toThrow();
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it("is not fired by the health read's own failure, which passes its abort signal on", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);
    const client = await load(true);
    const failed = vi.fn();
    client.onRequestFailed(failed);
    const signal = new AbortController().signal;
    await expect(client.api.health(signal)).rejects.toThrow();
    expect(failed).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0]![0]).toBe(`${ORIGIN}/api/health`);
    expect(fetchMock.mock.calls[0]![1].signal).toBe(signal);
  });
});
