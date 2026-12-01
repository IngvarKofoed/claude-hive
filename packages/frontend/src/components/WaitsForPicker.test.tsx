import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WaitLink, WaitOption } from "@hive/shared";
import { api } from "../api/client";
import { WaitsForPicker } from "./WaitsForPicker";

afterEach(() => vi.restoreAllMocks());

const options: WaitOption[] = [
  { id: "r1", title: "Printer list", lane: "refine", loop: false },
  { id: "b1", title: "Font size", lane: "build", loop: false },
  { id: "b2", title: "Font colour", lane: "build", loop: false },
  { id: "i1", title: "Phase 2", lane: "ideas", loop: true },
];

function Harness({ projectId = "p1", forCard, start = null, onChange = () => {}, note }: {
  projectId?: string | null; forCard?: string; start?: string | null; onChange?: (link: WaitLink | null) => void;
  note?: boolean;
}) {
  const [value, setValue] = useState<string | null>(start);
  return (
    <WaitsForPicker
      projectId={projectId}
      forCard={forCard}
      value={value}
      note={note}
      onChange={(link) => {
        setValue(link?.id ?? null);
        onChange(link);
      }}
    />
  );
}

describe("WaitsForPicker", () => {
  it("fetches the project's options for the idea, with Nothing first and an optgroup per lane in board order", async () => {
    const fetch = vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
    render(<Harness forCard="c9" />);
    await screen.findByRole("option", { name: "Font size" });
    expect(fetch).toHaveBeenCalledWith("p1", "c9");
    const select = screen.getByLabelText("Waits for");
    const labels = [...select.querySelectorAll("optgroup")].map((g) => g.getAttribute("label"));
    expect(labels).toEqual(["Ideas", "Refine", "Build"]);
    expect([...select.querySelectorAll("option")].map((o) => o.textContent)).toEqual([
      "Nothing", "Phase 2 · waits for this idea", "Printer list", "Font size", "Font colour",
    ]);
  });

  it("greys a card that waits for this idea", async () => {
    vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
    render(<Harness />);
    expect(await screen.findByRole("option", { name: "Phase 2 · waits for this idea" })).toBeDisabled();
    expect(screen.getByRole("option", { name: "Font size" })).toBeEnabled();
  });

  it("says what a pick means, and what Nothing means", async () => {
    vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
    render(<Harness />);
    await screen.findByRole("option", { name: "Font size" });
    expect(screen.getByText("Pick a card this idea builds on, and Start waits until it's on main.")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Waits for"), "b1");
    expect(screen.getByText("Start waits until “Font size” is on main. It's in Build now.")).toBeInTheDocument();
  });

  it("calls onChange with the option's link, or null for Nothing", async () => {
    vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await screen.findByRole("option", { name: "Font size" });
    await userEvent.selectOptions(screen.getByLabelText("Waits for"), "b1");
    expect(onChange).toHaveBeenLastCalledWith({ id: "b1", title: "Font size", lane: "build" });
    await userEvent.selectOptions(screen.getByLabelText("Waits for"), "");
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("is disabled with Choose a project first. until a project is chosen, and fetches nothing", () => {
    const fetch = vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
    render(<Harness projectId={null} />);
    expect(screen.getByLabelText("Waits for")).toBeDisabled();
    expect(screen.getByText("Choose a project first.")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps a pick missing from the list, a card that has landed since", async () => {
    vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
    render(<Harness start="gone" />);
    expect(await screen.findByRole("option", { name: "The card it waited for · on main" })).toBeInTheDocument();
    expect(screen.getByLabelText("Waits for")).toHaveValue("gone");
    expect(screen.getByText("✓ The card it waited for is on main")).toBeInTheDocument();
  });

  it("leaves the note out with note={false}", async () => {
    vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
    render(<Harness note={false} />);
    await screen.findByRole("option", { name: "Font size" });
    expect(screen.queryByText(/Pick a card this idea builds on/)).not.toBeInTheDocument();
  });

  it("reads the saved pick's lane from the live link, and fetches again when that lane changes", async () => {
    const fetch = vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
    const picker = (lane: "build" | "done") => (
      <WaitsForPicker projectId="p1" forCard="c9" value="b1" current={{ id: "b1", title: "Font size", lane }} onChange={() => {}} />
    );
    const { rerender } = render(picker("build"));
    await screen.findByRole("option", { name: "Font size" });
    expect(screen.getByText("Start waits until “Font size” is on main. It's in Build now.")).toBeInTheDocument();
    rerender(picker("done"));
    expect(screen.getByText("✓ Font size is on main")).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });

  it("fetches again when the project changes", async () => {
    const fetch = vi.spyOn(api, "waitOptions").mockResolvedValue({ options });
    const { rerender } = render(<Harness projectId="p1" />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("p1", undefined));
    rerender(<Harness projectId="p2" />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("p2", undefined));
  });
});
