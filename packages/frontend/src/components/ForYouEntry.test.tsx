import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { ForYouItem } from "@hive/shared";
import { api } from "../api/client";
import { ForYouEntry } from "./ForYouEntry";

const item: ForYouItem = {
  card: { id: "c1", projectId: "p", title: "Seed it", lane: "tryit", state: "needs-you", moveError: null, queuePlace: null },
  projectName: "flux",
  projectColor: "amber",
  since: "2026-11-27T10:00:00Z",
  kind: "try-it",
  text: "Try it out",
  pending: null,
  actions: [],
  app: null,
};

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
    show({ ...item, actions: [accept], app: { url: "http://localhost:5231/" } });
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
    show({ ...item, actions: [accept], app: { url: "http://localhost:5231/" } });
    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(accepted).toHaveBeenCalledWith("c1");
    expect(screen.queryByRole("button", { name: /Land|Confirm/ })).toBeNull();
    accepted.mockRestore();
  });

  it("labels a Try it entry's card link Open the card", () => {
    show({ ...item, actions: [accept], app: { url: "http://localhost:5231/" } });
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
      app: { url: "http://localhost:5231/" },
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
    expect(screen.getAllByText("Recommended")).toHaveLength(1);
    expect(container.querySelector("details")).not.toHaveAttribute("open");
    await userEvent.click(screen.getByRole("button", { name: "Keep it as built" }));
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
});
