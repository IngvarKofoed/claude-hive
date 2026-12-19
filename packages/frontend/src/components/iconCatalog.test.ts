import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { loadIconCatalog, resetIconCatalog } from "./iconCatalog";

beforeEach(() => resetIconCatalog());
afterEach(() => vi.restoreAllMocks());

describe("loadIconCatalog", () => {
  it("shares one fetch between calls", async () => {
    const spy = vi.spyOn(api, "projectIcons").mockResolvedValue({ version: "1", icons: [] });
    await Promise.all([loadIconCatalog(api), loadIconCatalog(api)]);
    await loadIconCatalog(api);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("fetches again after a failure", async () => {
    const spy = vi
      .spyOn(api, "projectIcons")
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce({ version: "1", icons: [] });
    await expect(loadIconCatalog(api)).rejects.toThrow("down");
    await expect(loadIconCatalog(api)).resolves.toEqual({ version: "1", icons: [] });
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
