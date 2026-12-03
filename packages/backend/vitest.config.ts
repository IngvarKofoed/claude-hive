// The backend's tests drive whole card flows through real git on throwaway repos. On a loaded machine, a flow that
// takes 2 s alone can take over 8 s in the full parallel run, past vitest's 5 s default, so Ship's test run on the
// squash failed on timeouts alone. Several files already set 30 s on their describe by hand; this sets it for all.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
