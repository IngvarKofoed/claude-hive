import { afterEach, describe, expect, it, vi } from "vitest";
import type { Backend } from "./backend";
import { api, apiFor, certificateHref, HttpError, imageUrl, mockupHref, onRequestFailed } from "./client";

const ORIGIN = "https://studio.tail4a2b.ts.net:4327";
const STUDIO: Backend = { label: "studio", name: "studio.tail4a2b.ts.net", origin: ORIGIN, base: `${ORIGIN}/api`, own: false };
const OWN: Backend = { label: null, name: null, origin: "http://localhost", base: "/api", own: true };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiFor", () => {
  it("is the exported api for the page's own backend", () => {
    expect(apiFor(OWN)).toBe(api);
  });

  it("is one object per other backend, kept", () => {
    expect(apiFor(STUDIO)).not.toBe(api);
    expect(apiFor(STUDIO)).toBe(apiFor({ ...STUDIO }));
  });

  it("starts another backend's requests, mockups, images and certificate at its origin", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve("{}") });
    vi.stubGlobal("fetch", fetchMock);
    const studio = apiFor(STUDIO);
    await studio.board();
    expect(fetchMock.mock.calls[0]![0]).toBe(`${ORIGIN}/api/board`);
    expect(studio.mockupHref("c1", "a b/index.html")).toBe(`${ORIGIN}/api/cards/c1/mockup/a%20b/index.html`);
    expect(studio.mockupPageHref("c1", { folder: "docs/mockups/c1" }, "docs/mockups/c1/x.html")).toBe(
      `${ORIGIN}/api/cards/c1/mockup/x.html`,
    );
    expect(studio.imageUrl("i1")).toBe(`${ORIGIN}/api/images/i1`);
    expect(studio.certificateHref).toBe(`${ORIGIN}/api/certificate`);
  });

  it("keeps the page's own on /api", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve("{}") });
    vi.stubGlobal("fetch", fetchMock);
    await api.board();
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/board");
    expect(api.imageUrl("i1")).toBe("/api/images/i1");
    expect(imageUrl("i1")).toBe("/api/images/i1");
    expect(mockupHref("c1", "index.html")).toBe("/api/cards/c1/mockup/index.html");
    expect(api.certificateHref).toBe("/api/certificate");
    expect(certificateHref()).toBe("/api/certificate");
  });

  it("passes an abort signal on for the lookup's reads", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve("{}") });
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    await apiFor(STUDIO).card("c1", signal);
    expect(fetchMock.mock.calls[0]![0]).toBe(`${ORIGIN}/api/cards/c1`);
    expect(fetchMock.mock.calls[0]![1].signal).toBe(signal);
  });
});

describe("onRequestFailed", () => {
  it("fires with the backend when the fetch itself throws, and not for an HttpError", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const failed = vi.fn();
    const off = onRequestFailed(failed);
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(apiFor(STUDIO).board()).rejects.toThrow("Failed to fetch");
    expect(failed).toHaveBeenCalledTimes(1);
    expect(failed.mock.calls[0]![0]).toMatchObject({ base: STUDIO.base });
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, text: () => Promise.resolve('{"error":"boom"}') });
    await expect(apiFor(STUDIO).board()).rejects.toBeInstanceOf(HttpError);
    expect(failed).toHaveBeenCalledTimes(1);
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(api.board()).rejects.toThrow();
    expect(failed).toHaveBeenCalledTimes(2);
    expect(failed.mock.calls[1]![0]).toMatchObject({ base: "/api", own: true });
    off();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(api.board()).rejects.toThrow();
    expect(failed).toHaveBeenCalledTimes(2);
  });

  it("is not fired by the health read's own failure, which passes its abort signal on", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);
    const failed = vi.fn();
    const off = onRequestFailed(failed);
    const signal = new AbortController().signal;
    await expect(apiFor(STUDIO).health(signal)).rejects.toThrow();
    expect(failed).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0]![0]).toBe(`${ORIGIN}/api/health`);
    expect(fetchMock.mock.calls[0]![1].signal).toBe(signal);
    off();
  });
});
