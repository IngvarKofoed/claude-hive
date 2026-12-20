import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { laneActions, whatYouGet, type ForYouItem, type MockupInfo } from "@hive/shared";
import { api, imageUrl } from "../api/client";
import { PHONE_QUERY } from "./phone";
import { mockMedia } from "../test-setup";
import { planWaitLine } from "./cardFixtures";
import { ForYouEntry, tagText } from "./ForYouEntry";
import styles from "./ForYouEntry.module.css";
import { MockupPanel } from "./MockupPanel";
import { SpecView } from "./SpecView";
import css from "./ForYouEntry.module.css?raw";

const item: ForYouItem = {
  card: { id: "c1", projectId: "p", title: "Seed it", lane: "tryit", state: "needs-you", moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null },
  projectName: "flux",
  projectColor: "amber",
  projectIcon: null,
  since: "2026-11-27T10:00:00Z",
  kind: "try-it",
  text: "Try it out",
  pending: null,
  actions: [],
  app: null,
  mockup: null,
  whatYouGet: null,
  idea: null,
};

describe("ForYouEntry, project icon", () => {
  const printer = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] } as ForYouItem["projectIcon"];

  it("draws the icon before the project's name, beside the stripe", () => {
    const { container } = render(
      <MemoryRouter>
        <ForYouEntry item={{ ...item, projectIcon: printer }} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    const title = screen.getByRole("link", { name: "Seed it" }).parentElement!;
    const svg = title.querySelector("svg")!;
    expect(svg).not.toBeNull();
    expect(svg.compareDocumentPosition(title.lastChild!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title.firstElementChild!.contains(svg)).toBe(true);
    expect(title).toHaveTextContent("flux · Seed it");
    expect(screen.getByRole("article")).toHaveAttribute("data-project-color", "amber");
    expect(container.querySelectorAll("svg").length).toBeGreaterThan(0);
  });
});

describe("ForYouEntry", () => {
  it("carries its project's color as the stripe down its left edge, as a board tile does, with no dot", () => {
    const { container } = render(
      <MemoryRouter>
        <ForYouEntry item={item} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    const entry = screen.getByRole("article");
    expect(entry).toHaveAttribute("data-project-color", "amber");
    expect(container.querySelectorAll("[data-project-color]")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Seed it" }).parentElement).toHaveTextContent("flux · Seed it");
  });

  it("links the card's title to the card, and not the project's name", () => {
    render(
      <MemoryRouter>
        <ForYouEntry item={item} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Seed it" });
    expect(link).toHaveAttribute("href", "/cards/c1");
    expect(link).not.toHaveTextContent("flux");
  });

  const show = (entry: ForYouItem) =>
    render(
      <MemoryRouter>
        <ForYouEntry item={entry} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
  const accept = { id: "accept", label: "Accept", primary: false, enabled: true, reason: null } as const;

  it("shows a Try it entry's app link, opening the address in a new tab", () => {
    show({ ...item, actions: [accept], app: { url: "http://localhost:5231/", devicePort: null, deviceReason: null } });
    const link = screen.getByRole("link", { name: "http://localhost:5231/" });
    expect(link).toHaveAttribute("href", "http://localhost:5231/");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
  });

  it("shows the app's state line instead of a link", () => {
    const { unmount } = show({ ...item, actions: [accept], app: { line: "App stopped" } });
    expect(screen.getByText("App stopped")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /localhost|App stopped/ })).toBeNull();
    unmount();

    show({ ...item, app: null });
    expect(screen.queryByText(/^App /)).toBeNull();
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/cards/c1", "/cards/c1"]);
  });

  it("presses Accept through api.accept with no confirm step", async () => {
    const accepted = vi.spyOn(api, "accept").mockResolvedValue({} as Awaited<ReturnType<typeof api.accept>>);
    show({ ...item, actions: [accept], app: { url: "http://localhost:5231/", devicePort: null, deviceReason: null } });
    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(accepted).toHaveBeenCalledWith("c1");
    expect(screen.queryByRole("button", { name: /Land|Confirm/ })).toBeNull();
    accepted.mockRestore();
  });

  it("opens the confirm row for Accept & land on main, leaving api.accept uncalled until its button, and Cancel closes it", async () => {
    vi.spyOn(api, "shipPlan").mockResolvedValue({
      base: "origin/main", uncommitted: [], unpushed: 0, tests: "npm test", noTestsReason: null, checkoutBlocks: false, wouldQueue: null,
    });
    const accepted = vi.spyOn(api, "accept").mockResolvedValue({} as Awaited<ReturnType<typeof api.accept>>);
    const land = { id: "accept-land", label: "Accept & land on main", primary: true, enabled: true, reason: null } as const;
    show({ ...item, actions: [land, accept] });
    await userEvent.click(screen.getByRole("button", { name: "Accept & land on main" }));
    expect(await screen.findByRole("group", { name: "Accept Seed it and land it on main" })).toBeInTheDocument();
    expect(accepted).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group")).toBeNull();
    expect(accepted).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Accept & land on main" }));
    await screen.findByText(/Squash the card onto/);
    const row = screen.getByRole("group");
    await userEvent.click(within(row).getByRole("button", { name: "Accept & land on main" }));
    expect(accepted).toHaveBeenCalledWith("c1", { land: true });
    vi.restoreAllMocks();
  });

  it("labels a Try it entry's card link Open the card", () => {
    show({ ...item, actions: [accept], app: { url: "http://localhost:5231/", devicePort: null, deviceReason: null } });
    expect(screen.getByRole("link", { name: "Open the card" })).toHaveAttribute("href", "/cards/c1");
    expect(screen.queryByRole("link", { name: "Try it" })).toBeNull();
  });

  it("greys Accept with the card page's reason on a failed pick, beside Retry, Back to Build and Back to Spec", async () => {
    const backToBuild = vi.spyOn(api, "backToBuild").mockResolvedValue({} as Awaited<ReturnType<typeof api.backToBuild>>);
    show({
      ...item,
      kind: "stuck",
      text: "The spec keeper couldn't read your feedback.",
      actions: [
        { ...accept, enabled: false, reason: "Send your feedback, or edit it away first." },
        { id: "retry", label: "Retry", primary: false, enabled: true, reason: null },
        { id: "back-to-build", label: "Back to Build", primary: false, enabled: true, reason: null },
        { id: "back-to-spec", label: "Back to Spec", primary: false, enabled: true, reason: null },
      ],
      app: { url: "http://localhost:5231/", devicePort: null, deviceReason: null },
    });
    const entry = within(screen.getByRole("article"));
    expect(entry.getAllByRole("button").map((b) => b.textContent)).toEqual(["Accept", "Retry", "Back to Build", "Back to Spec"]);
    expect(entry.getByRole("button", { name: "Accept" })).toBeDisabled();
    expect(entry.getByText("Accept: Send your feedback, or edit it away first.")).toBeInTheDocument();
    await userEvent.click(entry.getByRole("button", { name: "Back to Build" }));
    expect(backToBuild).toHaveBeenCalledWith("c1");
    backToBuild.mockRestore();
  });

  it("offers Chat about this on a question, and sends it through api.answer", async () => {
    const answer = vi.spyOn(api, "answer").mockResolvedValue(undefined);
    const asking: ForYouItem = {
      ...item,
      lane: undefined,
      kind: "question",
      pending: {
        id: "q1",
        kind: "question",
        questions: [{ question: "Which?", header: "H", multiSelect: false, options: [{ label: "A", description: "" }] }],
      },
    } as ForYouItem;
    render(
      <MemoryRouter>
        <ForYouEntry item={asking} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    expect(screen.getByText("Which?")).toBeInTheDocument(); // the entry's question stays in view
    await userEvent.type(screen.getByLabelText("Your message"), "wait{Enter}");
    expect(answer).toHaveBeenCalledWith("q1", { chat: "wait" });
    answer.mockRestore();
  });

  // docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md: Home has no dock, so its own box opens on the phone too.
  it("opens Chat about this's own box on the phone too", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    const asking = {
      ...item,
      lane: undefined,
      kind: "question",
      pending: {
        id: "q1",
        kind: "question",
        questions: [{ question: "Which?", header: "H", multiSelect: false, options: [{ label: "A", description: "" }] }],
      },
    } as ForYouItem;
    render(
      <MemoryRouter>
        <ForYouEntry item={asking} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    expect(screen.getByLabelText("Your message")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to the question" })).toBeInTheDocument();
  });

  it("offers Send & sign off on a Spec question that offers it, and posts signoff through api.answer", async () => {
    const answer = vi.spyOn(api, "answer").mockResolvedValue(undefined);
    const asking = {
      ...item,
      kind: "question",
      pending: {
        id: "q1",
        kind: "question",
        offersSignoff: true,
        questions: [{ question: "Which?", header: "H", multiSelect: false, options: [{ label: "A", description: "" }] }],
      },
    } as ForYouItem;
    render(
      <MemoryRouter>
        <ForYouEntry item={asking} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "A" }));
    await userEvent.click(screen.getByRole("button", { name: "Send & sign off" }));
    expect(answer).toHaveBeenCalledWith("q1", { answers: { "Which?": "A" }, signoff: true });
    answer.mockRestore();
  });

  it("shows an explained keeper question as the card does, and answers through api.answer", async () => {
    const answer = vi.spyOn(api, "answer").mockResolvedValue(undefined);
    const issue = {
      id: "iss-1", foundIn: "build", where: "Key decisions", problem: "Silent on order", guess: "Alphabetical",
      status: "waiting", answer: null,
      judgment: {
        verdict: "spec-wrong", level: "changes-signoff", reason: "r", recommendation: "Keep it", repeats: null,
        plain: { headline: "Order of the list", spec: "Says nothing.", built: "Sorted A to Z.", advice: "Keep it.", specChanges: "a", codeChanges: "b" },
      },
    };
    const asking = {
      ...item,
      kind: "question",
      pending: {
        id: "q1",
        kind: "question",
        issueIds: ["iss-1"],
        explained: [{ issue, recommended: "Keep it as built", repeatOf: null }],
        questions: [
          {
            question: "1. Order of the list",
            header: "Spec issue",
            multiSelect: false,
            options: [
              { label: "Keep it as built", description: "d1" },
              { label: "Change the code", description: "d2" },
            ],
          },
        ],
      },
    } as unknown as ForYouItem;
    const { container } = render(
      <MemoryRouter>
        <ForYouEntry item={asking} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    expect(screen.getByText("1. Order of the list")).toBeInTheDocument();
    expect(screen.getByText("What the spec says")).toBeInTheDocument();
    const keep = screen.getByRole("button", { name: "Keep it as built (Recommended)" });
    expect(screen.queryByText("Recommended")).toBeNull();
    expect(container.querySelector("details")).not.toHaveAttribute("open");
    await userEvent.click(keep);
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(answer).toHaveBeenCalledWith("q1", { answers: { "1. Order of the list": "Keep it as built" } });
    answer.mockRestore();
  });

  it("renders Markdown in a waiting question's text, as the card does", () => {
    const asking: ForYouItem = {
      ...item,
      kind: "question",
      pending: {
        id: "q1",
        kind: "question",
        questions: [
          {
            question: "Keep **bold** in `code`?",
            header: "H",
            multiSelect: false,
            options: [{ label: "A", description: "Use **it**." }],
          },
        ],
      },
    } as ForYouItem;
    const { container } = show(asking);
    const legend = container.querySelector("legend")!;
    expect(legend.querySelector("strong")).toHaveTextContent("bold");
    expect(legend.querySelector("code")).toHaveTextContent("code");
    expect(legend).not.toHaveTextContent("**");
  });

  // docs/specs/2026-11-30-mockup-entry-on-for-you-links-to-the-moc.md
  describe("a Mockup entry", () => {
    const folder = "docs/mockups/font-c1";
    const named = (current: MockupInfo["current"]): MockupInfo => ({ folder, current, kept: null, files: ["index.html"] });
    const pages = named({ kind: "pages", page: `${folder}/index.html` });
    const keep = { id: "keep", label: "Good · keep in docs/mockups", primary: true, enabled: true, reason: null } as const;
    const dontKeep = { id: "dont-keep", label: "Good · don't keep", primary: false, enabled: true, reason: null } as const;
    const mockupItem: ForYouItem = {
      ...item,
      card: { ...item.card, lane: "mockup" },
      kind: "your-turn",
      text: "Reply to the designer, or say Good.",
      actions: [keep, dontKeep],
      mockup: pages,
    };
    const asking: ForYouItem = {
      ...mockupItem,
      kind: "question",
      pending: {
        id: "q1",
        kind: "question",
        questions: [{ question: "Field or slider?", header: "Look", multiSelect: false, options: [{ label: "Field", description: "" }] }],
      },
      actions: [],
      mockup: named(null),
    };
    const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

    it("links Open the mockup ↗ under its line and above the buttons, in a new tab, where the card page links", () => {
      show(mockupItem);
      const entry = within(screen.getByRole("article"));
      const text = entry.getByText("Reply to the designer, or say Good.");
      const link = entry.getByRole("link", { name: "Open the mockup ↗" });
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener");
      expect(follows(text, link)).toBe(true);
      expect(follows(link, entry.getAllByRole("button")[0]!)).toBe(true);

      const panel = render(<MockupPanel cardId="c1" mockup={pages} />);
      const panelHref = within(panel.container).getByRole("link", { name: "Open the mockup ↗" }).getAttribute("href");
      expect(link.getAttribute("href")).toBe(panelHref);
      expect(panelHref).toBe("/api/cards/c1/mockup/index.html");
    });

    it("opens a Claude Design link as it is, not through a hive route", () => {
      const url = "https://claude.ai/design/p/abc123";
      show({ ...mockupItem, mockup: named({ kind: "link", url }) });
      expect(screen.getByRole("link", { name: "Open the mockup ↗" })).toHaveAttribute("href", url);
    });

    it("says No mockup yet, muted, under a question asked before any mockup, with no link", () => {
      show(asking);
      const entry = within(screen.getByRole("article"));
      const line = entry.getByText("No mockup yet");
      expect(line).toHaveClass(styles.appLine!);
      expect(follows(entry.getByText("Field or slider?"), line)).toBe(true);
      expect(entry.queryByRole("link", { name: "Open the mockup ↗" })).toBeNull();
    });

    it("says No mockup yet for a Mockup card with no stored mockup", () => {
      show({ ...mockupItem, mockup: null });
      expect(screen.getByText("No mockup yet")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Open the mockup ↗" })).toBeNull();
    });

    it("still links the mockup on a stuck entry, above its buttons", () => {
      show({
        ...mockupItem,
        kind: "stuck",
        text: "The designer's turn failed.",
        actions: [keep, dontKeep, { id: "retry", label: "Retry", primary: false, enabled: true, reason: null }],
      });
      const entry = within(screen.getByRole("article"));
      const link = entry.getByRole("link", { name: "Open the mockup ↗" });
      expect(follows(link, entry.getAllByRole("button")[0]!)).toBe(true);
    });

    it("shows neither the link nor the line outside Mockup", () => {
      const { unmount } = show({ ...item, actions: [accept], mockup: pages });
      expect(screen.queryByText(/Open the mockup|No mockup yet/)).toBeNull();
      unmount();
      show({ ...mockupItem, card: { ...item.card, lane: "spec" }, kind: "sign-off", text: "Sign off.", actions: [], mockup: pages });
      expect(screen.queryByText(/Open the mockup|No mockup yet/)).toBeNull();
    });
  });

  // docs/specs/2026-12-01-what-you-get-on-home-s-refine-and-spec-e.md, The entry.
  describe("what you get", () => {
    const specText = [
      "# Printer font size",
      "",
      "Intro.",
      "",
      "## Outcome",
      "",
      "**What you get:**",
      "",
      "- **A size per printer,** from 8 to 24, set in `printer.fontSize` and kept when the printer is",
      "  renamed or moved to another room.",
      "- Existing printers get 12.",
      "",
      "**How to verify:**",
      "",
      "- Print a label at 20.",
      "",
      "## Key decisions",
      "",
      "- **Per printer** (new).",
    ].join("\n");
    const signOff = { id: "signoff", label: "Sign off", primary: true, enabled: true, reason: null } as const;
    const specItem: ForYouItem = {
      ...item,
      card: { ...item.card, lane: "spec" },
      kind: "sign-off",
      text: "Reviewed. Sign off, or reply to the spec writer.",
      actions: [signOff],
      whatYouGet: { from: "spec", markdown: whatYouGet(specText)!, nothingToTry: null },
    };
    const good = { id: "good", label: "Good · on to Mockup", primary: true, enabled: true, reason: null } as const;
    const briefItem: ForYouItem = {
      ...item,
      card: { ...item.card, lane: "refine" },
      kind: "your-turn",
      text: "Reply to the product owner, or say Good.",
      actions: [good],
      whatYouGet: { from: "brief", bullets: ["Each printer has its own size", "Sizes like **24** stay as typed"] },
    };
    const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

    it("shows a Spec entry's nothing-to-try line under What you get, and none without it", () => {
      const { unmount } = show({ ...specItem, whatYouGet: { from: "spec", markdown: "- Nothing visible.", nothingToTry: "It only changes roles." } });
      expect(screen.getByText("Nothing to try: It only changes roles.")).toBeInTheDocument();
      unmount();
      show(specItem);
      expect(screen.queryByText(/Nothing to try/)).toBeNull();
    });

    it("shows a Spec entry's What you get in a panel between its line and its buttons, bold as bold, a wrapped bullet whole", () => {
      show(specItem);
      const entry = within(screen.getByRole("article"));
      const panel = entry.getByRole("region", { name: "What you get" });
      expect(panel).toHaveClass(styles.whatYouGet!);
      expect(within(panel).getByRole("heading", { level: 3, name: "What you get" })).toBeInTheDocument();
      expect(follows(entry.getByText("Reviewed. Sign off, or reply to the spec writer."), panel)).toBe(true);
      expect(follows(panel, entry.getByRole("button", { name: "Sign off" }))).toBe(true);

      const items = within(panel).getAllByRole("listitem");
      expect(items).toHaveLength(2);
      expect(within(items[0]!).getByText("A size per printer,").tagName).toBe("STRONG");
      expect(within(items[0]!).getByText("printer.fontSize").tagName).toBe("CODE");
      expect(items[0]!.textContent).toContain("kept when the printer is\nrenamed or moved");
      expect(panel.querySelector("br")).toBeNull();
      expect(panel).not.toHaveTextContent("How to verify");
      expect(panel).not.toHaveTextContent("Per printer");
    });

    it("lists the same bullets, in the same words and markup, as the card page's Spec view shows under What you get", () => {
      show(specItem);
      const panelList = within(screen.getByRole("region", { name: "What you get" })).getByRole("list");

      const view = render(<SpecView spec={{ path: "docs/specs/font.md", text: specText }} />);
      // The open chapters come first, and the Outcome's first list is What you get.
      const viewList = view.container.querySelector("ul")!;
      expect(viewList.previousElementSibling).toHaveTextContent("What you get:");
      expect(panelList.innerHTML).toBe(viewList.innerHTML);
    });

    it("shows a Refine entry's What done looks like as plain bullets, one item each", () => {
      show(briefItem);
      const panel = screen.getByRole("region", { name: "What done looks like" });
      expect(within(panel).getByRole("heading", { level: 3, name: "What done looks like" })).toBeInTheDocument();
      const items = within(panel).getAllByRole("listitem");
      expect(items.map((li) => li.textContent)).toEqual(["Each printer has its own size", "Sizes like **24** stay as typed"]);
      expect(panel.querySelector("strong")).toBeNull();
      expect(within(panel).getByRole("list")).toHaveClass(styles.whatYouGetList!);
      expect(follows(panel, screen.getByRole("button", { name: "Good · on to Mockup" }))).toBe(true);
    });

    it("says No spec yet or No brief yet, muted, with no panel", () => {
      const { unmount } = show({ ...specItem, kind: "your-turn", whatYouGet: { line: "No spec yet" } });
      expect(screen.getByText("No spec yet")).toHaveClass(styles.appLine!);
      expect(screen.queryByRole("region")).toBeNull();
      unmount();

      show({ ...briefItem, whatYouGet: { line: "No brief yet" } });
      expect(screen.getByText("No brief yet")).toHaveClass(styles.appLine!);
      expect(screen.queryByRole("region")).toBeNull();
    });

    it("sits under a question's card, and above a stuck entry's error line and buttons", async () => {
      const { unmount } = show({
        ...specItem,
        kind: "question",
        pending: {
          id: "q1",
          kind: "question",
          questions: [{ question: "What should existing printers get?", header: "Default", multiSelect: false, options: [{ label: "12", description: "" }] }],
        },
        actions: [],
      });
      let entry = within(screen.getByRole("article"));
      expect(follows(entry.getByText("What should existing printers get?"), entry.getByRole("region", { name: "What you get" })))
        .toBe(true);
      unmount();

      vi.spyOn(api, "retry").mockRejectedValue(new Error("The retry failed."));
      const retry = { id: "retry", label: "Retry", primary: false, enabled: true, reason: null } as const;
      show({ ...specItem, kind: "stuck", text: "The spec writer's turn failed.", actions: [retry] });
      entry = within(screen.getByRole("article"));
      await userEvent.click(entry.getByRole("button", { name: "Retry" }));
      const panel = entry.getByRole("region", { name: "What you get" });
      expect(follows(entry.getByText("The spec writer's turn failed."), panel)).toBe(true);
      expect(follows(panel, await entry.findByRole("alert"))).toBe(true);
      expect(follows(panel, entry.getByRole("button", { name: "Retry" }))).toBe(true);
    });

    it("shows no panel and no line on a Try it, Mockup or Ship entry", () => {
      for (const lane of ["tryit", "mockup", "ship"] as const) {
        const { unmount } = show({ ...item, card: { ...item.card, lane }, whatYouGet: null });
        expect(screen.queryByRole("region")).toBeNull();
        expect(screen.queryByText(/^(No spec yet|No brief yet|Nothing under)/)).toBeNull();
        unmount();
      }
    });
  });

  describe("an action its session says to wait on", () => {
    const good = {
      id: "good", label: "Good · on to Mockup", primary: true, enabled: true, reason: null,
      confirm: "The product owner is waiting for your reply: where the guidance lives",
    } as const;
    const entry: ForYouItem = { ...item, card: { ...item.card, lane: "refine" }, kind: "your-turn", actions: [good] };

    it("opens the confirm row instead of calling, and the row's button calls", async () => {
      const call = vi.spyOn(api, "good").mockResolvedValue(undefined as never);
      show(entry);
      await userEvent.click(screen.getByRole("button", { name: "Good · on to Mockup" }));
      expect(call).not.toHaveBeenCalled();
      const row = screen.getByRole("group", { name: "Confirm Good · on to Mockup" });
      expect(row).toHaveTextContent("The product owner is waiting for your reply: where the guidance lives");
      await userEvent.click(within(row).getByRole("button", { name: "Good · on to Mockup" }));
      expect(call).toHaveBeenCalledWith("c1", { skipMockup: false });
    });

    it("Cancel closes the row without calling", async () => {
      const call = vi.spyOn(api, "good").mockResolvedValue(undefined as never);
      show(entry);
      await userEvent.click(screen.getByRole("button", { name: "Good · on to Mockup" }));
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("group", { name: "Confirm Good · on to Mockup" })).toBeNull();
      expect(call).not.toHaveBeenCalled();
    });

    it("labels a ready entry, and links it to the chat", () => {
      show({ ...entry, kind: "ready", actions: [{ ...good, confirm: undefined }] });
      expect(screen.getByText("Refine · ready")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Open the chat" })).toBeInTheDocument();
    });
  });

  // Park is a card control in the card's ☰, and on Home only on a plan's wait
  // (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md).
  describe("a plan that waits", () => {
    const wait = planWaitLine();
    const waitEntry: ForYouItem = {
      ...item,
      card: { ...item.card, lane: "plan" },
      kind: "plan-waits",
      actions: laneActions({
        lane: "plan", lastChat: wait, branch: "hive/x", turnRunning: false, pending: false, spec: null, landing: false,
        shipPlan: null, hasFeedback: false,
      }),
    };

    it("is tagged Plan · waits, and offers Park, Retry and Back to Spec in that order", () => {
      expect(tagText(waitEntry)).toBe("Plan · waits");
      show(waitEntry);
      expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Park", "Retry", "Back to Spec"]);
      expect(screen.getByRole("link", { name: "Open the card" })).toBeInTheDocument();
    });

    it("asks Park's question naming the card it waits for, then calls api.park", async () => {
      const call = vi.spyOn(api, "park").mockResolvedValue(undefined as never);
      show(waitEntry);
      await userEvent.click(screen.getByRole("button", { name: "Park" }));
      expect(call).not.toHaveBeenCalled();
      const row = screen.getByRole("group", { name: "Confirm Park" });
      expect(row).toHaveTextContent("Park this card? It goes back to Ideas and waits for “Phase 1”. Its work is kept on hive/x.");
      await userEvent.click(within(row).getByRole("button", { name: "Park" }));
      expect(call).toHaveBeenCalledWith("c1");
    });
  });

  // docs/specs/2026-12-03-pause-before-build.md
  describe("a paused card", () => {
    const pausedEntry: ForYouItem = {
      ...item,
      card: { ...item.card, lane: "plan", paused: true },
      kind: "paused",
      text: "Paused before the planner. Resume when you want it planned and built.",
      actions: laneActions({
        lane: "plan", paused: true, lastChat: null, turnRunning: false, pending: false, spec: null, landing: false,
        shipPlan: null, hasFeedback: false,
      }),
    };

    it("is tagged Plan · paused, links Open the card, and offers Resume then Back to Spec", () => {
      expect(tagText(pausedEntry)).toBe("Plan · paused");
      show(pausedEntry);
      expect(screen.getByText("Plan · paused")).toBeInTheDocument();
      expect(screen.getByText("Paused before the planner. Resume when you want it planned and built.")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Open the card" })).toHaveAttribute("href", "/cards/c1");
      expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Resume", "Back to Spec"]);
    });

    it("presses Resume through api.resume, without asking", async () => {
      const resume = vi.spyOn(api, "resume").mockResolvedValue(undefined as never);
      show(pausedEntry);
      await userEvent.click(screen.getByRole("button", { name: "Resume" }));
      expect(resume).toHaveBeenCalledWith("c1");
      resume.mockRestore();
    });
  });

  describe("a ready idea", () => {
    const ready: ForYouItem = {
      ...item,
      card: { ...item.card, lane: "ideas", title: "Phase 2", waitsFor: { id: "w1", title: "Phase 1", lane: "done" } },
      kind: "ready",
      text: "“Phase 1” is on main. Start it when you're ready.",
      actions: [{ id: "start", label: "Start", primary: true, enabled: true, reason: null }],
      idea: "Add the second screen.\nKeep it small.",
    };

    it("says Ideas · ready, shows the idea in its panel, and links Open the card", () => {
      show(ready);
      expect(screen.getByText("Ideas · ready")).toBeInTheDocument();
      expect(screen.getByText("“Phase 1” is on main. Start it when you're ready.")).toBeInTheDocument();
      const panel = screen.getByRole("region", { name: "The idea" });
      expect(within(panel).getByRole("heading", { name: "The idea" })).toBeInTheDocument();
      expect(panel.textContent).toContain("Add the second screen.\nKeep it small.");
      expect(screen.getByRole("link", { name: "Open the card" })).toHaveAttribute("href", "/cards/c1");
      expect(screen.queryByRole("link", { name: "Open the chat" })).toBeNull();
    });

    it("shows a pasted image as a thumbnail, not as marker text", () => {
      const id = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
      show({ ...ready, idea: `Add it.\n\n[[image:${id}]]` });
      const panel = screen.getByRole("region", { name: "The idea" });
      expect(panel.querySelector("img")?.getAttribute("src")).toBe(imageUrl(id));
      expect(panel.textContent).not.toContain("[[image");
    });

    it("has no panel for an entry with no idea", () => {
      show({ ...ready, idea: null });
      expect(screen.queryByRole("region", { name: "The idea" })).toBeNull();
    });

    it("presses Start as the move to Refine", async () => {
      const move = vi.spyOn(api, "moveCard").mockResolvedValue(undefined);
      show(ready);
      await userEvent.click(screen.getByRole("button", { name: "Start" }));
      expect(move).toHaveBeenCalledWith("c1", { lane: "refine" });
    });
  });
});

describe("ForYouEntry's pause switch", () => {
  const signOff = { id: "signoff", label: "Sign off", primary: true, enabled: true, reason: null } as const;
  const review = { id: "review", label: "Review", primary: false, enabled: true, reason: null } as const;
  const render1 = (entry: ForYouItem) =>
    render(
      <MemoryRouter>
        <ForYouEntry item={entry} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
  const specItem: ForYouItem = {
    ...item, card: { ...item.card, lane: "spec", pauseBeforePlanner: true }, kind: "sign-off", actions: [review, signOff],
  };

  it("sits right after Sign off in the actions row, showing the card's value", () => {
    render1(specItem);
    const sw = screen.getByRole("switch", { name: "Pause before the planner" });
    expect(sw).toBeChecked();
    const row = sw.closest("label")!.parentElement;
    expect(screen.getByRole("button", { name: "Sign off" }).nextElementSibling).toBe(row);
    // Centred on the buttons' vertical middle, not stretched to the top of the row.
    expect(row).toHaveClass(styles.inlinePause!);
    expect(css).toMatch(/\.inlinePause\s*\{\s*align-self:\s*center;/);
  });

  it("is full size on the phone, in a row of its own under the actions", () => {
    mockMedia({ [PHONE_QUERY]: true });
    render1(specItem);
    const sw = screen.getByRole("switch", { name: "Pause before the planner" });
    expect(sw.closest("label")).not.toHaveAttribute("data-compact");
    expect(screen.getByRole("button", { name: "Sign off" }).nextElementSibling).not.toBe(sw.closest("label")!.parentElement);
  });

  it("is absent from other entries, and from a Spec entry without Sign off", () => {
    const { unmount } = render1({ ...item, actions: [accept()] });
    expect(screen.queryByRole("switch")).toBeNull();
    unmount();
    render1({ ...specItem, actions: [review] });
    expect(screen.queryByRole("switch")).toBeNull();
  });

  function accept() {
    return { id: "accept", label: "Accept", primary: false, enabled: true, reason: null } as const;
  }
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: Chat about this on Home lists the card's files.
describe("ForYouEntry's Chat about this @ list", () => {
  it("lists the entry's card's files", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue({ entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] }], more: 0, from: "worktree", projectName: "flux" });
    const asking = {
      ...item,
      kind: "question",
      pending: {
        id: "q1",
        kind: "question",
        questions: [{ question: "Which?", header: "H", multiSelect: false, options: [{ label: "A", description: "" }] }],
      },
    } as ForYouItem;
    render(
      <MemoryRouter>
        <ForYouEntry item={asking} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    await userEvent.type(screen.getByLabelText("Your message"), "@conc");
    expect(files).toHaveBeenLastCalledWith({ cardId: "c1" }, "conc");
    // On Home the question isn't in a chat's history: the list opens above the box, as a chat's box's does.
    const list = await screen.findByRole("listbox");
    expect(list.closest("[data-place]")).toHaveAttribute("data-place", "above");
    files.mockRestore();
  });
});

// docs/specs/2026-12-14-commands-in-all-chats.md: Chat about this's / list on Home.
describe("ForYouEntry's / list", () => {
  const asking = (lane: ForYouItem["card"]["lane"], actions: ForYouItem["actions"] = []): ForYouItem => ({
    ...item,
    card: { ...item.card, lane },
    kind: "question",
    actions,
    pending: {
      id: "q1",
      kind: "question",
      questions: [{ question: "Which?", header: "Pick", multiSelect: false, options: [{ label: "A", description: "" }] }],
    },
  });
  const open = async (entry: ForYouItem) => {
    render(
      <MemoryRouter>
        <ForYouEntry item={entry} nowMs={Date.parse("2026-11-27T11:00:00Z")} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    return screen.getByRole("combobox", { name: "Your message" });
  };
  const land = { id: "land", label: "Land on main", primary: true, enabled: true, reason: null } as const;

  it("opens LandConfirm for /hive:land in a Ship entry, as the button does", async () => {
    vi.spyOn(api, "shipPlan").mockResolvedValue({
      base: "origin/main", uncommitted: [], unpushed: 0, tests: "npm test", noTestsReason: null, checkoutBlocks: false, wouldQueue: null,
    });
    const lands = vi.spyOn(api, "land").mockResolvedValue({} as Awaited<ReturnType<typeof api.land>>);
    const box = await open(asking("ship", [land]));
    await userEvent.type(box, "/land");
    await screen.findByRole("option", { name: /^\/hive:land/ });
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText(/Squash the card onto/)).toBeInTheDocument();
    expect(lands).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("fetches no Claude commands for a Plan entry's list, and lists only the hive entries", async () => {
    const commands = vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const retry = { id: "retry", label: "Retry", primary: false, enabled: true, reason: null } as const;
    const box = await open(asking("plan", [retry]));
    await userEvent.type(box, "/");
    expect(await screen.findByRole("option", { name: /^\/hive:retry/ })).toBeInTheDocument();
    expect(commands).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("fetches the card's commands for a Refine entry's list", async () => {
    const commands = vi.spyOn(api, "commands").mockResolvedValue({
      commands: [{ name: "context", description: "Show context usage", argumentHint: "", aliases: [], builtin: true }],
    });
    const box = await open(asking("refine"));
    await userEvent.type(box, "/con");
    expect(await screen.findByRole("option", { name: /^\/context/ })).toBeInTheDocument();
    expect(commands).toHaveBeenCalledWith({ cardId: "c1" });
    vi.restoreAllMocks();
  });

  it("lists /hive:list and /hive:read, and the card list asks for the entry's card", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const read = vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [{ id: "eeee5555-1", title: "Another one", lane: "build", at: "2026-12-12T15:05:00.000Z" }] });
    const retry = { id: "retry", label: "Retry", primary: false, enabled: true, reason: null } as const;
    const box = await open(asking("plan", [retry]));
    await userEvent.type(box, "/hive:read ");
    expect(await screen.findByRole("option", { name: /Another one/ })).toBeInTheDocument();
    expect(read).toHaveBeenCalledWith({ cardId: expect.any(String) });
    await userEvent.clear(box);
    await userEvent.type(box, "/hive:l");
    expect(await screen.findByRole("option", { name: /^\/hive:list/ })).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});
