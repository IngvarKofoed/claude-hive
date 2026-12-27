import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { joinImages, type CardDetail, type ShipPlan } from "@hive/shared";
import { api } from "../api/client";
import { LaneActionDoneProvider, laneActionsFor, type LaneActionCalls } from "./laneActions";
import { TryItFeedback } from "./TryItFeedback";
import { useImageTray } from "./useImageTray";
import { onlyCommandWord } from "./ui/commandWord";

function detail(over: Partial<CardDetail> = {}): CardDetail {
  return {
    id: "c1",
    projectId: "p1",
    projectName: "m",
    projectColor: "blue",
    projectIcon: null,
    title: "T",
    ideaTitle: "i",
    ideaText: "i",
    lane: "tryit",
    state: "needs-you",
    moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, parks: [], waitsFor: null,
    branch: "hive/c1",
    worktreePath: "/r/.claude/worktrees/c1",
    brief: null,
    mockup: null,
  signedOff: false,
    spec: null,
    specPath: "docs/specs/x.md",
    plan: null,
    build: null,
    check: null,
    checkRun: null,
    smallBugsSent: [],
    setup: null,
    seed: null,
    port: null,
    feedback: null,
    shipAfterCheck: false,
    checklist: null,
    apps: [],
    appStopped: false,
    issues: [],
    decisions: [],
    chat: [],
    pastChats: {},
    history: { plans: [], builds: [], checks: [], tryit: [] },
    pending: null,
    turnRunning: false,
    landed: null,
    landing: false,
    sendBack: null,
    amendment: null,
    fromChat: null,
    sessionCount: 0,
    waitedBy: [],
    ...over,
  };
}

afterEach(() => vi.restoreAllMocks());

/** Holds the box's words and builds the calls as Card.tsx's TryItView does. */
function Harness({ detail: d, onMoved }: { detail: CardDetail; onMoved: () => void }) {
  const [text, setText] = useState("");
  const tray = useImageTray();
  const actions = laneActionsFor(d, { hasFeedback: (text.trim() !== "" && !onlyCommandWord(text)) || tray.count > 0, imagesBusy: tray.busy });
  const calls: LaneActionCalls = {
    "send-back": async () => {
      await api.feedback(d.id, joinImages(text, tray.ids));
      setText("");
      tray.clear();
    },
  };
  return <TryItFeedback detail={d} text={text} setText={setText} tray={tray} actions={actions} calls={calls} onMoved={onMoved} />;
}

const accept = () => screen.getByRole("button", { name: "Accept" });
const land = () => screen.getByRole("button", { name: "Accept & land on main" });
const send = () => screen.getByRole("button", { name: "Send back" });
const box = () => screen.getByLabelText("What you found");

describe("TryItFeedback your call", () => {
  it("greys Send back while empty, sends the words without a lane, then clears the box", async () => {
    const feedback = vi.spyOn(api, "feedback").mockResolvedValue({} as never);
    const onMoved = vi.fn();
    const done = vi.fn();
    render(
      <LaneActionDoneProvider value={done}>
        <Harness detail={detail()} onMoved={onMoved} />
      </LaneActionDoneProvider>,
    );
    expect(send()).toBeDisabled();
    await userEvent.type(box(), "  It crashes ");
    expect(send()).toBeEnabled();
    await userEvent.click(send());
    expect(feedback).toHaveBeenCalledTimes(1);
    expect(feedback.mock.calls[0]).toEqual(["c1", "It crashes"]);
    await waitFor(() => expect(box()).toHaveValue(""));
    expect(onMoved).toHaveBeenCalled();
    expect(done).toHaveBeenCalledWith("send-back");
  });

  it("shows a refusal under the box and keeps the text", async () => {
    vi.spyOn(api, "feedback").mockRejectedValue(new Error("Nothing may run"));
    const onMoved = vi.fn();
    render(<Harness detail={detail()} onMoved={onMoved} />);
    await userEvent.type(box(), "bug");
    await userEvent.click(send());
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing may run");
    expect(box()).toHaveValue("bug");
    expect(onMoved).not.toHaveBeenCalled();
  });

  it("Accept calls the API and reports it", async () => {
    const accepted = vi.spyOn(api, "accept").mockResolvedValue({} as never);
    const done = vi.fn();
    render(
      <LaneActionDoneProvider value={done}>
        <Harness detail={detail()} onMoved={() => {}} />
      </LaneActionDoneProvider>,
    );
    await userEvent.click(accept());
    expect(accepted).toHaveBeenCalledWith("c1");
    expect(done).toHaveBeenCalledWith("accept");
  });

  it("makes Accept & land on main the main button while the box is empty, and Enter in it calls nothing", async () => {
    const feedback = vi.spyOn(api, "feedback").mockResolvedValue({} as never);
    const accepted = vi.spyOn(api, "accept").mockResolvedValue({} as never);
    render(<Harness detail={detail()} onMoved={() => {}} />);
    expect(land()).toBeEnabled();
    expect(land()).toHaveAttribute("data-variant", "primary");
    expect(send()).toHaveAttribute("data-variant", "secondary");
    await userEvent.click(box());
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    expect(feedback).not.toHaveBeenCalled();
    expect(accepted).not.toHaveBeenCalled();
  });

  it("makes Send back the main button once there are words, and greys Accept & land on main, with why as its title", async () => {
    render(<Harness detail={detail()} onMoved={() => {}} />);
    await userEvent.type(box(), "bug");
    expect(send()).toBeEnabled();
    expect(send()).toHaveAttribute("data-variant", "primary");
    expect(land()).toBeDisabled();
    // greyedReason shows only the main button's reason, and Send back is enabled: the words are the button's title.
    expect(land()).toHaveAttribute("title", "Send your feedback, or clear it first.");
  });

  it("Accept & land on main calls the API with land: true and reports it", async () => {
    const accepted = vi.spyOn(api, "accept").mockResolvedValue({} as never);
    const done = vi.fn();
    const onMoved = vi.fn();
    render(
      <LaneActionDoneProvider value={done}>
        <Harness detail={detail()} onMoved={onMoved} />
      </LaneActionDoneProvider>,
    );
    await userEvent.click(land());
    expect(accepted).toHaveBeenCalledWith("c1", { land: true });
    expect(done).toHaveBeenCalledWith("accept-land");
    expect(onMoved).toHaveBeenCalled();
  });

  it("shows a refused Accept & land on main in the form's error line", async () => {
    vi.spyOn(api, "accept").mockRejectedValue(new Error("Tests are failing on main."));
    const done = vi.fn();
    render(
      <LaneActionDoneProvider value={done}>
        <Harness detail={detail()} onMoved={() => {}} />
      </LaneActionDoneProvider>,
    );
    await userEvent.click(land());
    expect(await screen.findByRole("alert")).toHaveTextContent("Tests are failing on main.");
    expect(done).not.toHaveBeenCalled();
  });

  it("asks no keeper question: those are asked in Check", () => {
    const pending: CardDetail["pending"] = {
      id: "q1", kind: "question", issueIds: ["i1"],
      questions: [{ question: "Outcome: silent.", header: "Issue", multiSelect: false, options: [{ label: "Keep it as built", description: "" }] }],
    };
    render(<Harness detail={detail({ pending })} onMoved={() => {}} />);
    expect(screen.queryByText("Outcome: silent.")).not.toBeInTheDocument();
    expect(accept()).toBeEnabled();
  });
});

describe("TryItFeedback while the spec keeper works", () => {
  it("greys both buttons with the keeper's reason", () => {
    render(<Harness detail={detail({ turnRunning: true })} onMoved={() => {}} />);
    expect(accept()).toBeDisabled();
    expect(send()).toBeDisabled();
    expect(screen.getByText("The spec keeper is working. Wait for it to finish.")).toBeInTheDocument();
  });

  it("shows only your words in the box's place: the log above already says the keeper is reading them", () => {
    render(<Harness detail={detail({ turnRunning: true, sendBack: { text: "Not per printer" } })} onMoved={() => {}} />);
    expect(screen.queryByLabelText("What you found")).toBeNull();
    expect(screen.getByText("Not per printer")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/reading your feedback/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(send()).toBeDisabled();
  });
});

describe("TryItFeedback after a failed pick", () => {
  const failedPick = () =>
    detail({
      sendBack: { text: "Not per printer" },
      chat: [{ kind: "error", id: "e1", at: "t", message: "The pick failed", actions: ["retry", "back-to-build", "back-to-spec"] }],
    });

  it("shows the stored words with Edit, offers Retry, Back to Build and Back to Spec, and greys Accept with its reason", () => {
    render(<Harness detail={failedPick()} onMoved={() => {}} />);
    expect(screen.getByText("Not per printer")).toBeInTheDocument();
    for (const name of ["Retry", "Back to Build", "Back to Spec", "Edit"]) {
      expect(screen.getByRole("button", { name })).toBeEnabled();
    }
    expect(accept()).toBeDisabled();
    expect(screen.getByText("Send your feedback, or edit it away first.")).toBeInTheDocument();
  });

  it("Retry, Back to Build and Back to Spec call the shared calls and report onMoved", async () => {
    const retry = vi.spyOn(api, "retry").mockResolvedValue({} as never);
    const toBuild = vi.spyOn(api, "backToBuild").mockResolvedValue({} as never);
    const toSpec = vi.spyOn(api, "backToSpec").mockResolvedValue({} as never);
    const onMoved = vi.fn();
    render(<Harness detail={failedPick()} onMoved={onMoved} />);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledWith("c1");
    await userEvent.click(screen.getByRole("button", { name: "Back to Build" }));
    expect(toBuild).toHaveBeenCalledWith("c1");
    await userEvent.click(screen.getByRole("button", { name: "Back to Spec" }));
    expect(toSpec).toHaveBeenCalledWith("c1");
    expect(onMoved).toHaveBeenCalledTimes(3);
  });

  it("Edit calls the client and puts your words back in the box", async () => {
    const edit = vi.spyOn(api, "editSendBack").mockResolvedValue({} as never);
    const onMoved = vi.fn();
    render(<Harness detail={failedPick()} onMoved={onMoved} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(edit).toHaveBeenCalledWith("c1");
    await waitFor(() => expect(box()).toHaveValue("Not per printer"));
    expect(onMoved).toHaveBeenCalled();
  });

  it("Edit keeps words typed since the failed pick", async () => {
    vi.spyOn(api, "editSendBack").mockResolvedValue({} as never);
    render(<Harness detail={failedPick()} onMoved={() => {}} />);
    await userEvent.type(box(), "My new words");
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit" })).toBeEnabled());
    expect(box()).toHaveValue("My new words");
  });

  it("shows a refused Edit", async () => {
    vi.spyOn(api, "editSendBack").mockRejectedValue(new Error("Too late"));
    render(<Harness detail={failedPick()} onMoved={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too late");
  });
});

describe("TryItFeedback's keys", () => {
  it("sends back the two-line words on Enter after Shift+Enter, as a click would", async () => {
    const feedback = vi.spyOn(api, "feedback").mockResolvedValue({} as never);
    const onMoved = vi.fn();
    const done = vi.fn();
    render(
      <LaneActionDoneProvider value={done}>
        <Harness detail={detail()} onMoved={onMoved} />
      </LaneActionDoneProvider>,
    );
    await userEvent.type(box(), "one{Shift>}{Enter}{/Shift}two{Enter}");
    expect(feedback).toHaveBeenCalledTimes(1);
    expect(feedback).toHaveBeenCalledWith("c1", "one\ntwo");
    await waitFor(() => expect(box()).toHaveValue(""));
    expect(onMoved).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith("send-back");
  });

  it("does nothing on Enter while the box is empty: no send and no new line", async () => {
    const feedback = vi.spyOn(api, "feedback").mockResolvedValue({} as never);
    const onMoved = vi.fn();
    render(<Harness detail={detail()} onMoved={onMoved} />);
    await userEvent.type(box(), "{Enter}");
    expect(send()).toBeDisabled();
    expect(feedback).not.toHaveBeenCalled();
    expect(onMoved).not.toHaveBeenCalled();
    expect(box()).toHaveValue("");
  });
});

describe("TryItFeedback earlier feedback", () => {
  it("folds your earlier feedback shut, newest on top, as written", () => {
    const history = {
      plans: [],
      builds: [],
      checks: [],
      tryit: [
        { kind: "feedback" as const, text: "second\nline" },
        { kind: "feedback" as const, text: "first" },
      ],
    };
    render(<Harness detail={detail({ history })} onMoved={() => {}} />);
    const summary = screen.getByText("Your earlier feedback");
    expect(summary.closest("details")).not.toHaveAttribute("open");
    expect(screen.getAllByText(/^Feedback \d$/).map((h) => h.textContent)).toEqual(["Feedback 2", "Feedback 1"]);
    expect(screen.getByText(/second/).textContent).toBe("second\nline");
  });

  it("has no fold without feedback entries", () => {
    const history = { plans: [], builds: [], checks: [], tryit: [{ kind: "accepted" as const }] };
    render(<Harness detail={detail({ history })} onMoved={() => {}} />);
    expect(screen.queryByText("Your earlier feedback")).toBeNull();
  });
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: Try it's feedback lists the card's files.
describe("TryItFeedback's @ list", () => {
  it("lists the card's files over the box, and Enter picks without sending back", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue({
      entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] }],
      more: 0,
      from: "worktree",
      projectName: "m",
    });
    const feedback = vi.spyOn(api, "feedback").mockResolvedValue(undefined as never);
    render(<Harness detail={detail()} onMoved={() => {}} />);
    await userEvent.type(screen.getByLabelText("What you found"), "Broken in @conc");
    expect(files).toHaveBeenLastCalledWith({ cardId: "c1" }, "conc");
    const list = await screen.findByRole("listbox");
    expect(list.closest("[data-place]")).toHaveAttribute("data-place", "above");
    await userEvent.keyboard("{Enter}");
    expect(screen.getByLabelText("What you found")).toHaveValue("Broken in `docs/CONCEPT.md` ");
    expect(feedback).not.toHaveBeenCalled();
  });
});

// docs/specs/2026-12-14-commands-in-all-chats.md: Try it's feedback lists the hive entries only.
describe("TryItFeedback's / list", () => {
  it("lists /hive:accept-and-land and /hive:accept for /acc, both enabled, and asks Claude Code for nothing", async () => {
    const commands = vi.spyOn(api, "commands");
    render(<Harness detail={detail()} onMoved={() => {}} />);
    await userEvent.type(screen.getByRole("combobox", { name: "What you found" }), "/acc");
    const rows = await screen.findAllByRole("option");
    // Both start with it as "accept", so the shorter name comes first.
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^\/hive:acceptHive/),
      expect.stringMatching(/^\/hive:accept-and-landHive/),
    ]);
    for (const row of rows) {
      expect(row).not.toHaveAttribute("aria-disabled");
      expect(row).toHaveTextContent("Hive");
      expect(row).not.toHaveTextContent(/Yours|Claude Code/);
    }
    expect(commands).not.toHaveBeenCalled();
  });

  it("lists /hive:accept-and-land greyed with its reason partway, since the words before it count as feedback", async () => {
    render(<Harness detail={detail()} onMoved={() => {}} />);
    await userEvent.type(box(), "Looks good /acc");
    const row = await screen.findByRole("option", { name: /^\/hive:accept-and-land/ });
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(land()).toHaveAttribute("title", expect.stringContaining("feedback"));
    expect(row).toHaveTextContent(land().getAttribute("title")!);
    expect(row).toHaveAttribute("aria-selected", "false");
  });

  it("keeps Accept & land on main enabled and the main button while the box holds only /acc", async () => {
    render(<Harness detail={detail()} onMoved={() => {}} />);
    await userEvent.type(box(), "/acc");
    expect(land()).toBeEnabled();
    expect(land()).toHaveAttribute("data-variant", "primary");
    expect(send()).toBeDisabled();
    await userEvent.type(box(), "ept it broke");
    expect(land()).toBeDisabled();
    expect(send()).toBeEnabled();
  });

  it("presses the picked action and takes the word out of the box", async () => {
    const accepted = vi.spyOn(api, "accept").mockResolvedValue({} as never);
    render(<Harness detail={detail()} onMoved={() => {}} />);
    await userEvent.type(box(), "/hive:accept");
    await screen.findAllByRole("option");
    // /hive:accept ranks /hive:accept above /hive:accept-and-land: it equals the query.
    await userEvent.keyboard("{Enter}");
    expect(accepted).toHaveBeenCalledWith("c1");
    expect(box()).toHaveValue("");
  });

  it("keeps Send back greyed for a lone /hive:list, and enables it for /hive:read with a card", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [] });
    render(<Harness detail={detail()} onMoved={() => {}} />);
    await userEvent.type(box(), "/hive:list");
    expect(send()).toBeDisabled();
    await userEvent.clear(box());
    await userEvent.type(box(), "/hive:read abc12345 ");
    expect(send()).toBeEnabled();
  });

  it("lists /hive:list and /hive:read in the feedback box", async () => {
    vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [] });
    render(<Harness detail={detail()} onMoved={() => {}} />);
    await userEvent.type(box(), "/hive:");
    expect(await screen.findByRole("option", { name: /^\/hive:list/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^\/hive:read/ })).toBeInTheDocument();
  });
});

describe("TryItFeedback Accept & land on main with files", () => {
  it("shows both choices in the Send back row's confirm row, and passes the pick", async () => {
    const accepted = vi.spyOn(api, "accept").mockResolvedValue({} as never);
    const plan: ShipPlan = { base: "main", uncommitted: ["?? a.png"], unpushed: 0, tests: null, noTestsReason: null, checkoutBlocks: false, wouldQueue: null };
    function Files() {
      const [text, setText] = useState("");
      const tray = useImageTray();
      const actions = laneActionsFor(detail(), { hasFeedback: false, shipPlan: plan });
      return <TryItFeedback detail={detail()} text={text} setText={setText} tray={tray} actions={actions} calls={{}} onMoved={() => {}} />;
    }
    render(<Files />);
    await userEvent.click(land());
    const row = screen.getByRole("group", { name: "Confirm Accept & land on main" });
    expect(row).toHaveTextContent("?? a.png");
    expect(screen.getByRole("button", { name: "Commit them and land" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Commit them and land" }));
    expect(accepted).toHaveBeenCalledWith("c1", { land: true, commit: true });
  });
});
