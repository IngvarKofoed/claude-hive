// docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md, The band: Park's question, asked in the band.
import { useState } from "react";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parkQuestion, type CardDetail, type CardSummary, type ChatItem } from "@hive/shared";
import { api, HttpError } from "../api/client";
import { ParkCard } from "./ParkCard";

const detail = {
  id: "c1", lane: "build", branch: "hive/printer-font-c1", title: "T", waitedBy: [], chat: [], turnRunning: false,
} as unknown as CardDetail;

afterEach(() => vi.restoreAllMocks());

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** What the band does: ☰'s Park opens the question from outside. */
function Harness(props: {
  d?: CardDetail;
  onBusy?: (busy: boolean) => void;
  reload?: () => Promise<void>;
  onParked?: () => void;
  start?: boolean;
}) {
  const [open, setOpen] = useState(props.start ?? true);
  return (
    <>
      <button onClick={() => setOpen(true)}>☰ Park</button>
      <ParkCard
        detail={props.d ?? detail}
        open={open}
        onClose={() => setOpen(false)}
        onBusy={props.onBusy ?? (() => {})}
        reload={props.reload ?? (async () => {})}
        onParked={props.onParked ?? (() => {})}
      />
    </>
  );
}

const question = () => screen.queryByRole("group", { name: "Confirm Park" });

describe("ParkCard", () => {
  it("asks today's question, naming the branch, with Park and Cancel", () => {
    render(<Harness />);
    const row = within(question()!);
    expect(row.getByText(parkQuestion("hive/printer-font-c1"))).toBeInTheDocument();
    expect(row.getAllByRole("button").map((b) => b.textContent)).toEqual(["Park", "Cancel"]);
  });

  it("says its branch for a card with none", () => {
    render(<Harness d={{ ...detail, branch: null }} />);
    expect(screen.getByText(parkQuestion(null))).toBeInTheDocument();
  });

  it("asks nothing while closed", () => {
    render(<Harness start={false} />);
    expect(question()).toBeNull();
  });

  it("parks: Parking… with both buttons greyed and Esc doing nothing meanwhile, then closes, reloads and calls onParked", async () => {
    const answer = deferred<CardSummary>();
    const park = vi.spyOn(api, "park").mockReturnValue(answer.promise);
    const busy: boolean[] = [];
    const order: string[] = [];
    render(
      <Harness
        onBusy={(b) => busy.push(b)}
        reload={async () => {
          order.push("reload");
        }}
        onParked={() => order.push("parked")}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Park" }));
    expect(park).toHaveBeenCalledWith("c1");
    expect(busy).toEqual([true]);
    const row = within(question()!);
    expect(row.getByRole("button", { name: "Parking…" })).toBeDisabled();
    expect(row.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(question()).not.toBeNull();
    await act(async () => answer.resolve({} as CardSummary));
    expect(busy).toEqual([true, false]);
    expect(question()).toBeNull();
    expect(order).toEqual(["reload", "parked"]);
  });

  it("keeps the question open with a refusal under it, and parks on a second press", async () => {
    const park = vi.spyOn(api, "park").mockRejectedValueOnce(new HttpError("This card is already moving.", 409));
    const busy: boolean[] = [];
    const onParked = vi.fn();
    render(<Harness onBusy={(b) => busy.push(b)} onParked={onParked} />);
    await userEvent.click(screen.getByRole("button", { name: "Park" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This card is already moving.");
    expect(question()).not.toBeNull();
    expect(busy).toEqual([true, false]);
    expect(onParked).not.toHaveBeenCalled();
    expect(within(question()!).getByRole("button", { name: "Park" })).toBeEnabled();
    park.mockResolvedValueOnce({} as CardSummary);
    await userEvent.click(screen.getByRole("button", { name: "Park" }));
    expect(onParked).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("closes on Cancel and on Esc without parking, and opens again without the old refusal", async () => {
    const park = vi.spyOn(api, "park").mockRejectedValueOnce(new HttpError("Build is bringing in main. Park once the developer runs.", 409));
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Park" }));
    await screen.findByRole("alert");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(question()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "☰ Park" }));
    expect(question()).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(question()).toBeNull();
    expect(park).toHaveBeenCalledTimes(1);
  });

  it("closes an idle question when the card leaves Refine through Try it", () => {
    const { rerender } = render(<Harness />);
    expect(question()).not.toBeNull();
    rerender(<Harness d={{ ...detail, lane: "ship" }} />);
    expect(question()).toBeNull();
    rerender(<Harness d={detail} />);
    expect(question()).toBeNull();
  });

  it("keeps a running park's question up when its own move to Ideas arrives first", async () => {
    const answer = deferred<CardSummary>();
    vi.spyOn(api, "park").mockReturnValue(answer.promise);
    const onParked = vi.fn();
    const { rerender } = render(<Harness onParked={onParked} />);
    await userEvent.click(screen.getByRole("button", { name: "Park" }));
    rerender(<Harness d={{ ...detail, lane: "ideas" }} onParked={onParked} />);
    expect(within(question()!).getByRole("button", { name: "Parking…" })).toBeDisabled();
    await act(async () => answer.resolve({} as CardSummary));
    expect(question()).toBeNull();
    expect(onParked).toHaveBeenCalledTimes(1);
  });
});

// docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, Park: ☰'s question says what the wait line's says.
describe("ParkCard on a plan's wait", () => {
  const wait = (card: { id: string; title: string | null; lane: "build" | "done" | null } | null): ChatItem => ({
    kind: "error", id: "w1", at: "t", message: "The plan has to wait.", actions: ["park", "retry", "back-to-spec"],
    wait: { missing: "The editor.", card },
  });
  const inPlan = (last: ChatItem, turnRunning = false) =>
    ({ ...detail, lane: "plan", chat: [last], turnRunning }) as unknown as CardDetail;
  const named = { id: "c2", title: "Editor", lane: "build" as const };

  it("asks that the idea waits for the card the wait names", () => {
    render(<Harness d={inPlan(wait(named))} />);
    expect(screen.getByText(parkQuestion("hive/printer-font-c1", named))).toBeInTheDocument();
    expect(screen.getByText(/waits for “Editor”/)).toBeInTheDocument();
  });

  it("says ready to Start when that card is on main, and today's question with no card or a turn running", () => {
    const { unmount } = render(<Harness d={inPlan(wait({ ...named, lane: "done" }))} />);
    expect(screen.getByText(/ready to Start, since “Editor” is on main/)).toBeInTheDocument();
    unmount();
    const second = render(<Harness d={inPlan(wait(null))} />);
    expect(screen.getByText(parkQuestion("hive/printer-font-c1"))).toBeInTheDocument();
    second.unmount();
    render(<Harness d={inPlan(wait(named), true)} />);
    expect(screen.getByText(parkQuestion("hive/printer-font-c1"))).toBeInTheDocument();
  });
});
