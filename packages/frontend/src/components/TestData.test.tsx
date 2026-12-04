import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardDetail, SeedRun, SetupReport } from "@hive/shared";
import { api } from "../api/client";
import { TestData } from "./TestData";

/** A time today, so the section shows the clock alone, whatever day the tests run. */
const today = (hours: number, minutes: number) => {
  const at = new Date();
  at.setHours(hours, minutes, 0, 0);
  return at.toISOString();
};

const run = (over: Partial<SeedRun & { laterVisit: boolean }> = {}): NonNullable<CardDetail["seed"]> => ({
  state: "ready", reason: null, summary: "s", made: ["3 printers"], where: ".hive-data", rules: [],
  startedAt: today(10, 0), endedAt: today(10, 5), laterVisit: false, lane: "tryit", changed: [], ...over,
});

const card = (seed: CardDetail["seed"], over: Partial<CardDetail> = {}) =>
  ({ id: "c1", projectName: "flux", seed, turnRunning: false, setup: null, ...over }) as CardDetail;

afterEach(() => vi.restoreAllMocks());

describe("TestData", () => {
  it("shows nothing without a seed outside Try it", () => {
    const { container } = render(<TestData detail={card(null, { lane: "ship" })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows None prepared, with Prepare test data again, for a Try it card with no seed", async () => {
    const seed = vi.spyOn(api, "seed").mockResolvedValue({});
    render(<TestData detail={card(null, { lane: "tryit" })} />);
    expect(screen.getByText("None prepared: the seeder hasn't run for this card.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Prepare test data again" }));
    expect(seed).toHaveBeenCalledWith("c1");
  });

  it("shows Preparing with its note, and no button", () => {
    render(<TestData detail={card(run({ state: "running", made: [], where: null, endedAt: null }))} />);
    expect(screen.getByRole("heading", { name: "Test data" })).toBeInTheDocument();
    expect(screen.getByText("▶ Preparing")).toBeInTheDocument();
    expect(screen.getByText("Started 10:00")).toBeInTheDocument();
    expect(screen.getByText(/It runs once per start: before Check's tester, or as the card first enters Try it when the tester didn't run\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Prepare test data again" })).toBeNull();
  });

  it("shows Ready with the made list and the where line, and the later-visit line only on a later visit", () => {
    const { rerender } = render(<TestData detail={card(run())} />);
    expect(screen.getByText("✓ Ready")).toBeInTheDocument();
    expect(screen.getByText("Prepared 10:05")).toBeInTheDocument();
    expect(screen.getByText("3 printers")).toBeInTheDocument();
    expect(screen.getByText(".hive-data").tagName).toBe("CODE");
    expect(screen.getByText(/in the worktree, which git ignores/)).toBeInTheDocument();
    expect(screen.getByText("Stops the app, runs the seeder on the data as it is now, and starts the app after.")).toBeInTheDocument();
    expect(screen.queryByText(/anything you changed while trying it/)).toBeNull();
    rerender(<TestData detail={card(run({ laterVisit: true }))} />);
    expect(screen.getByText("The app opens on the data as it is now, with anything you changed while trying it.")).toBeInTheDocument();
  });

  it("says a Check seed was prepared before Check's tester, and a Try it seed doesn't", () => {
    const { rerender } = render(<TestData detail={card(run({ lane: "check" }))} />);
    expect(screen.getByText("Prepared before Check's tester 10:05")).toBeInTheDocument();
    rerender(<TestData detail={card(run({ lane: "tryit" }))} />);
    expect(screen.queryByText(/Prepared before Check's tester/)).toBeNull();
    expect(screen.getByText("Prepared 10:05")).toBeInTheDocument();
  });

  it("puts Before Check's tester in front of a Check seed's reason, and not a Try it seed's", () => {
    const { rerender } = render(<TestData detail={card(run({ state: "didnt-finish", reason: "The seeder was stopped.", lane: "check" }))} />);
    expect(screen.getByText(/^Before Check's tester: The seeder was stopped\./)).toBeInTheDocument();
    rerender(<TestData detail={card(run({ state: "didnt-finish", reason: "The seeder was stopped.", lane: "tryit" }))} />);
    expect(screen.queryByText(/Before Check's tester:/)).toBeNull();
    expect(screen.getByText("The seeder was stopped.")).toBeInTheDocument();
  });

  it("shows why it didn't finish, what it made, and the where line", () => {
    render(<TestData detail={card(run({ state: "didnt-finish", reason: "The seeder was stopped.", made: ["1 printer"] }))} />);
    expect(screen.getByText("The seeder was stopped.")).toBeInTheDocument();
    expect(screen.getByText("What it made before it stopped")).toBeInTheDocument();
    expect(screen.getByText("1 printer")).toBeInTheDocument();
    expect(screen.getByText(".hive-data")).toBeInTheDocument();
  });

  it("leaves out an empty made list and a missing where on a run that didn't finish", () => {
    render(<TestData detail={card(run({ state: "didnt-finish", reason: "Cut off.", made: [], where: null }))} />);
    expect(screen.queryByText("What it made before it stopped")).toBeNull();
    expect(screen.queryByText(/which git ignores/)).toBeNull();
  });

  it("says none prepared, with why", () => {
    render(<TestData detail={card(run({ state: "none", reason: "The app keeps no data.", made: [], where: null }))} />);
    expect(screen.getByText("None prepared: The app keeps no data.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Prepare test data again" })).toBeInTheDocument();
  });

  it("quotes the rules under the project's name, and not at all with none", () => {
    const { rerender } = render(<TestData detail={card(run({ rules: ["Use 3 printers"] }))} />);
    expect(screen.getByText("Following flux's rule for the seeder")).toBeInTheDocument();
    expect(screen.getByText("Use 3 printers")).toBeInTheDocument();
    rerender(<TestData detail={card(run({ rules: ["a", "b"] }))} />);
    expect(screen.getByText("Following flux's rules for the seeder")).toBeInTheDocument();
    rerender(<TestData detail={card(run())} />);
    expect(screen.queryByText(/for the seeder/)).toBeNull();
  });

  it("calls the API, and greys the button while a turn or the setup runs", async () => {
    const seed = vi.spyOn(api, "seed").mockResolvedValue({});
    const { rerender } = render(<TestData detail={card(run())} />);
    await userEvent.click(screen.getByRole("button", { name: "Prepare test data again" }));
    expect(seed).toHaveBeenCalledWith("c1");
    rerender(<TestData detail={card(run(), { turnRunning: true })} />);
    expect(screen.getByRole("button", { name: "Prepare test data again" })).toBeDisabled();
    rerender(<TestData detail={card(run(), { setup: { status: "running" } as SetupReport })} />);
    expect(screen.getByRole("button", { name: "Prepare test data again" })).toBeDisabled();
  });

  it("greys the button while its own call runs, so a second press can't start a second run", async () => {
    let answer!: (value: unknown) => void;
    const seed = vi.spyOn(api, "seed").mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<TestData detail={card(run())} />);
    const button = screen.getByRole("button", { name: "Prepare test data again" });
    await userEvent.click(button);
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(seed).toHaveBeenCalledTimes(1);
    answer({});
    await vi.waitFor(() => expect(button).toBeEnabled());
  });

  it("shows a refusal as the section's error line", async () => {
    vi.spyOn(api, "seed").mockRejectedValue(new Error("The seeder is preparing the test data. Prepare it again once it's done."));
    render(<TestData detail={card(run())} />);
    await userEvent.click(screen.getByRole("button", { name: "Prepare test data again" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Prepare it again once it's done.");
  });
});
