// A draft form keeps an edit made before React ran its first effects, as on a busy Mac, where Testing Library's
// findBy can hand a test the field that soon (docs/changelog/2026-12-08-draft-forms-keep-an-early-edit.md).
import type { ReactElement } from "react";
import { fireEvent } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IdeaDraft } from "@hive/shared";
import { api } from "../api/client";
import { IdeaDraftForm } from "./IdeaDraftForm";
import { PhaseListForm } from "./PhaseListForm";

afterEach(() => vi.restoreAllMocks());

/**
 * Renders the form outside act(), so React keeps its effects for later, and clears the first field matching `selector`
 * the moment it's in the DOM: what the field matching it holds once the effects have run, looked up again, since an
 * effect may have put a new one in its place.
 */
async function clearedBeforeEffects(form: ReactElement, selector: string): Promise<string> {
  // Fetched by the Waits for picker in an effect, run with the rest of the form's first effects: when it's been
  // called, those have run.
  const waitOptions = vi.spyOn(api, "waitOptions").mockResolvedValue({ options: [] });
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const actEnvironment = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = false;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    const cleared = new Promise<void>((resolve) => {
      const seen = new MutationObserver(() => {
        const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
        if (!field) return;
        seen.disconnect();
        fireEvent.change(field, { target: { value: "" } });
        resolve();
      });
      seen.observe(host, { childList: true, subtree: true });
    });
    root.render(form);
    await cleared;
    await vi.waitFor(() => expect(waitOptions).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0)); // and anything they set has rendered
    return host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)?.value ?? "(gone)";
  } finally {
    root.unmount();
    host.remove();
    env.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
  }
}

describe("A draft form's first effects", () => {
  it("leave an Idea cleared before them cleared", async () => {
    const draft: IdeaDraft = {
      status: "ready", kind: "idea", phases: [], title: "Per-printer font", text: "Make the font adjustable.", reason: "",
    };
    const form = <IdeaDraftForm projectId="p1" chatId="c1" draft={draft} onChanged={() => {}} />;
    expect(await clearedBeforeEffects(form, "textarea")).toBe("");
  });

  it("leave a phase's title cleared before them cleared", async () => {
    const draft: IdeaDraft = {
      status: "ready", kind: "phases", title: "", text: "", reason: "",
      phases: [{ title: "Settings", text: "A page." }, { title: "Font", text: "Adjustable." }],
    };
    const form = <PhaseListForm projectId="p1" chatId="c1" draft={draft} onChanged={() => {}} />;
    expect(await clearedBeforeEffects(form, "input[aria-label='Title of phase 1']")).toBe("");
  });
});
