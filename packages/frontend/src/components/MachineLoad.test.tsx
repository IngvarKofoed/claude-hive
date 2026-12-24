import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MachineLoad as Load } from "@hive/shared";

vi.mock("./usage", async () => {
  const { ownBackend } = await import("../api/backend");
  return { useEveryUsage: () => [{ backend: ownBackend(), usage: {}, reach: "ok" }] };
});

import css from "./MachineLoad.module.css?raw";
import { HttpError, api } from "../api/client";
import { MachineLoad } from "./MachineLoad";

afterEach(() => vi.restoreAllMocks());

const fresh = (over: Partial<Load> = {}): Load => ({
  cpuPercent: 42,
  memPercent: 71,
  memTotalBytes: 32 * 1024 ** 3,
  readAt: new Date().toISOString(),
  error: null,
  ...over,
});

describe("MachineLoad", () => {
  it("shows dashes before the first answer, as an image with a spoken label", () => {
    vi.spyOn(api, "load").mockReturnValue(new Promise(() => {}));
    render(<MachineLoad />);
    const img = screen.getByRole("img");
    expect(img.textContent).toBe("CPU—Mem—");
    expect(img.hasAttribute("data-grey")).toBe(false);
    expect(img.closest("a")).toBeNull();
  });

  it("shows CPU over Mem with the machine, the memory total and the age in its tooltip", async () => {
    vi.spyOn(api, "load").mockResolvedValue(fresh());
    render(<MachineLoad />);
    const img = await screen.findByRole("img", { name: /CPU 42%, memory 71% on / });
    expect(img.textContent).toBe("CPU42%Mem71%");
    const lines = img.getAttribute("title")!.split("\n");
    expect(lines[1]).toBe("CPU 42% · Memory 71% of 32 GB, whole machine");
    expect(lines[2]).toBe("Updated just now");
    expect(img.getAttribute("aria-label")).toMatch(/^CPU 42%, memory 71% on \S/);
    expect(lines[0]).toBe(img.getAttribute("aria-label")!.replace("CPU 42%, memory 71% on ", ""));
  });

  it("greys and says why when the answer carries an error", async () => {
    vi.spyOn(api, "load").mockResolvedValue(fresh({ error: "vm_stat timed out.", readAt: new Date(Date.now() - 120_000).toISOString() }));
    render(<MachineLoad />);
    const img = await screen.findByRole("img", { name: /^Last read, CPU 42%, memory 71% on / });
    expect(img.getAttribute("data-grey")).toBe("true");
    const title = img.getAttribute("title")!;
    expect(title).toContain("Couldn't read CPU and memory: vm_stat timed out.");
    expect(title).toContain("Showing the read from 2 min ago.");
  });

  it("greys with the can't-be-reached line when a poll fails after a good one", async () => {
    const spy = vi.spyOn(api, "load").mockResolvedValueOnce(fresh()).mockRejectedValue(new Error("down"));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<MachineLoad />);
      await screen.findByRole("img", { name: /^CPU 42%/ });
      await vi.advanceTimersByTimeAsync(5_000);
      await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
      const img = await screen.findByRole("img", { name: /^Last read, CPU 42%/ });
      expect(img.getAttribute("title")).toMatch(/can't be reached\./);
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders nothing for a hive without the route", async () => {
    const spy = vi.spyOn(api, "load").mockRejectedValue(new HttpError("Not found", 404));
    const { container } = render(<MachineLoad />);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    await waitFor(() => expect(container.firstChild).toBeNull());
  });

  it("is styled by tokens: xs text, a target-high box, muted grey when stale, 3ch percentages", () => {
    expect(css).toContain("font-size: var(--text-xs)");
    expect(css).toContain("min-height: var(--target-min)");
    expect(css).toContain("min-width: 3ch");
    expect(css).toMatch(/\[data-grey\] \.percent[\s\S]*var\(--color-text-muted\)/);
    expect(css).toContain("font-size: var(--text-usage-phone)");
  });
});
