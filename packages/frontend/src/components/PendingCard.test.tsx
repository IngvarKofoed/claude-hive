import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PendingItem, SpecIssue } from "@hive/shared";
import { api } from "../api/client";
import { PendingCard } from "./PendingCard";
import { paste, picture, stubImages } from "./imageTestUtils";
import { COMMAND_WITHOUT_IMAGES } from "@hive/shared";

const question: PendingItem = {
  id: "q1",
  kind: "question",
  questions: [
    {
      question: "Which one?",
      header: "Pick",
      multiSelect: false,
      options: [
        { label: "A", description: "" },
        { label: "B", description: "" },
      ],
    },
  ],
};

afterEach(() => vi.restoreAllMocks());

describe("PendingCard", () => {
  it("sends through the answer function it is given, not api.answer", async () => {
    const answerApi = vi.spyOn(api, "answer").mockResolvedValue(undefined);
    const answer = vi.fn().mockResolvedValue(undefined);
    render(<PendingCard item={question} onError={() => {}} answer={answer} />);
    await userEvent.click(screen.getByRole("button", { name: "B" }));
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(answer).toHaveBeenCalledWith("q1", { answers: { "Which one?": "B" } });
    expect(answerApi).not.toHaveBeenCalled();
  });

  it("sends through api.answer when none is given", async () => {
    const answerApi = vi.spyOn(api, "answer").mockResolvedValue(undefined);
    render(<PendingCard item={question} onError={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "A" }));
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(answerApi).toHaveBeenCalledWith("q1", { answers: { "Which one?": "A" } });
  });

  it("sends a permission answer through the given function too", async () => {
    const answer = vi.fn().mockResolvedValue(undefined);
    const item: PendingItem = { id: "p1", kind: "permission", toolName: "Bash", detail: "ls" };
    render(<PendingCard item={item} onError={() => {}} answer={answer} />);
    await userEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(answer).toHaveBeenCalledWith("p1", { allow: true });
  });

  describe("Send & sign off", () => {
    const offering = { ...question, offersSignoff: true } as PendingItem;

    it("shows Send then Send & sign off, both secondary, disabled until answered, with their titles", async () => {
      render(<PendingCard item={offering} onError={() => {}} answer={vi.fn()} />);
      const send = screen.getByRole("button", { name: "Send" });
      const both = screen.getByRole("button", { name: "Send & sign off" });
      expect(send.compareDocumentPosition(both) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      for (const b of [send, both]) {
        expect(b).toHaveAttribute("data-variant", "secondary");
        expect(b).toBeDisabled();
      }
      expect(send).toHaveAttribute("title", "Send your answers. Once the review is applied, you press Sign off.");
      expect(both).toHaveAttribute(
        "title",
        "Send your answers. Once the review is applied, the card signs off and goes to Plan.",
      );
      await userEvent.click(screen.getByRole("button", { name: "A" }));
      expect(send).toBeEnabled();
      expect(both).toBeEnabled();
    });

    it("posts { answers } for Send and { answers, signoff: true } for Send & sign off", async () => {
      const answer = vi.fn().mockResolvedValue(undefined);
      const { unmount } = render(<PendingCard item={offering} onError={() => {}} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: "A" }));
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(answer).toHaveBeenLastCalledWith("q1", { answers: { "Which one?": "A" } });
      expect(Object.keys(answer.mock.calls[0]![1])).toEqual(["answers"]);
      unmount();
      render(<PendingCard item={offering} onError={() => {}} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: "B" }));
      await userEvent.click(screen.getByRole("button", { name: "Send & sign off" }));
      expect(answer).toHaveBeenLastCalledWith("q1", { answers: { "Which one?": "B" }, signoff: true });
    });

    it("disables both while sending", async () => {
      const answer = vi.fn(() => new Promise(() => {}));
      render(<PendingCard item={offering} onError={() => {}} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: "A" }));
      await userEvent.click(screen.getByRole("button", { name: "Send & sign off" }));
      expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Send & sign off" })).toBeDisabled();
    });

    it("keeps a single primary Send without the flag, and Allow/Deny on a permission", () => {
      const { unmount } = render(<PendingCard item={question} onError={() => {}} answer={vi.fn()} />);
      expect(screen.getByRole("button", { name: "Send" })).toHaveAttribute("data-variant", "primary");
      expect(screen.queryByRole("button", { name: "Send & sign off" })).toBeNull();
      unmount();
      const item: PendingItem = { id: "p1", kind: "permission", toolName: "Bash", detail: "ls" };
      render(<PendingCard item={item} onError={() => {}} answer={vi.fn()} />);
      expect(screen.getByRole("button", { name: "Allow" })).toHaveAttribute("data-variant", "primary");
      expect(screen.queryByRole("button", { name: "Send & sign off" })).toBeNull();
    });
  });

  describe("your own words or your picks", () => {
    const words = "Your own words for: Which one?";
    const twoQuestions: PendingItem = {
      id: "q2",
      kind: "question",
      questions: [
        {
          question: "Which one?",
          header: "Pick",
          multiSelect: false,
          options: [
            { label: "A", description: "" },
            { label: "B", description: "" },
          ],
        },
        {
          question: "Which seeds?",
          header: "Scope",
          multiSelect: true,
          options: [
            { label: "X", description: "" },
            { label: "Y", description: "" },
          ],
        },
      ],
    };

    it("un-picks an option when you type your own words, and sends the words", async () => {
      const answer = vi.fn().mockResolvedValue(undefined);
      render(<PendingCard item={question} onError={() => {}} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: "A" }));
      expect(screen.getByRole("button", { name: "A" })).toHaveAttribute("aria-pressed", "true");
      await userEvent.type(screen.getByLabelText(words), "Something else");
      expect(screen.getByRole("button", { name: "A" })).toHaveAttribute("aria-pressed", "false");
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(answer).toHaveBeenCalledWith("q1", { answers: { "Which one?": "Something else" } });
    });

    it("empties the words when you click an option, and sends the option", async () => {
      const answer = vi.fn().mockResolvedValue(undefined);
      render(<PendingCard item={question} onError={() => {}} answer={answer} />);
      await userEvent.type(screen.getByLabelText(words), "words");
      await userEvent.click(screen.getByRole("button", { name: "B" }));
      expect(screen.getByLabelText(words)).toHaveValue("");
      expect(screen.getByRole("button", { name: "B" })).toHaveAttribute("aria-pressed", "true");
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(answer).toHaveBeenCalledWith("q1", { answers: { "Which one?": "B" } });
    });

    it("only changes the question you touch", async () => {
      const answer = vi.fn().mockResolvedValue(undefined);
      render(<PendingCard item={twoQuestions} onError={() => {}} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: "A" }));
      await userEvent.type(screen.getByLabelText("Your own words for: Which seeds?"), "all of them");
      expect(screen.getByRole("button", { name: "A" })).toHaveAttribute("aria-pressed", "true");
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(answer).toHaveBeenCalledWith("q2", { answers: { "Which one?": "A", "Which seeds?": "all of them" } });
    });

    it("keeps multi-select picks for spaces only, un-picks on a letter, and brings nothing back when cleared", async () => {
      const multiItem: PendingItem = { ...twoQuestions, id: "q3", questions: [twoQuestions.questions![1]!] } as PendingItem;
      const field = "Your own words for: Which seeds?";
      const answer = vi.fn().mockResolvedValue(undefined);
      const { unmount } = render(<PendingCard item={multiItem} onError={() => {}} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: "X" }));
      await userEvent.click(screen.getByRole("button", { name: "Y" }));
      await userEvent.type(screen.getByLabelText(field), "   ");
      expect(screen.getByRole("button", { name: "X" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("button", { name: "Y" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(answer).toHaveBeenCalledWith("q3", { answers: { "Which seeds?": "X, Y" } });
      unmount();

      render(<PendingCard item={multiItem} onError={() => {}} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: "X" }));
      await userEvent.click(screen.getByRole("button", { name: "Y" }));
      await userEvent.type(screen.getByLabelText(field), "z");
      expect(screen.getByRole("button", { name: "X" })).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByRole("button", { name: "Y" })).toHaveAttribute("aria-pressed", "false");
      await userEvent.clear(screen.getByLabelText(field));
      expect(screen.getByRole("button", { name: "X" })).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByRole("button", { name: "Y" })).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    });

    const keeperIssue = {
      id: "iss-1",
      foundIn: "build",
      where: "Key decisions",
      problem: "p",
      guess: "g",
      status: "waiting",
      judgment: null,
      answer: null,
    } as unknown as SpecIssue;
    const keeperOptions = [
      { label: "Keep it as built", description: "" },
      { label: "Change the code", description: "" },
    ];
    const keeper = {
      id: "k9",
      kind: "question",
      issueIds: ["iss-1"],
      explained: [{ issue: keeperIssue, recommended: "Keep it as built", repeatOf: null }],
      questions: [{ question: "1. Order", header: "Spec issue", multiSelect: false, options: keeperOptions }],
    } as PendingItem;
    const signoffItem = { ...question, offersSignoff: true } as PendingItem;

    it.each([
      { name: "Send & sign off", item: signoffItem, pick: "A", q: "Which one?", send: "Send & sign off", extra: { signoff: true } },
      { name: "a spec keeper question", item: keeper, pick: "Change the code", q: "1. Order", send: "Send", extra: {} },
    ])("un-picks and sends the words: $name", async ({ item, pick, q, send, extra }) => {
      const answer = vi.fn().mockResolvedValue(undefined);
      render(<PendingCard item={item} onError={() => {}} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: pick }));
      await userEvent.type(screen.getByLabelText(`Your own words for: ${q}`), "my words");
      expect(screen.getByRole("button", { name: pick })).toHaveAttribute("aria-pressed", "false");
      await userEvent.click(screen.getByRole("button", { name: send }));
      expect(answer).toHaveBeenCalledWith(item.id, { answers: { [q]: "my words" }, ...extra });
    });
  });

  describe("Chat about this", () => {
    const open = async (answer = vi.fn().mockResolvedValue(undefined), onError = vi.fn()) => {
      render(<PendingCard item={question} onError={onError} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
      return { answer, onError };
    };

    it("swaps the options for a message box, and sends on a click or Enter but not Shift+Enter", async () => {
      const { answer } = await open();
      expect(screen.queryByRole("button", { name: "A" })).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Your own words for: Which one?")).not.toBeInTheDocument();
      const box = screen.getByLabelText("Your message");
      const send = screen.getByRole("button", { name: "Send" });
      expect(send).toBeDisabled();
      await userEvent.type(box, "  hmm  ");
      expect(send).toBeEnabled();
      await userEvent.click(send);
      expect(answer).toHaveBeenCalledWith("q1", { chat: "hmm" });
    });

    it("Enter sends and Shift+Enter adds a line", async () => {
      const { answer } = await open();
      const box = screen.getByLabelText("Your message");
      await userEvent.type(box, "one{Shift>}{Enter}{/Shift}two");
      expect(answer).not.toHaveBeenCalled();
      expect(box).toHaveValue("one\ntwo");
      await userEvent.type(box, "{Enter}");
      expect(answer).toHaveBeenCalledWith("q1", { chat: "one\ntwo" });
    });

    it("does not send on Enter during an IME composition", async () => {
      const { answer } = await open();
      const box = screen.getByLabelText("Your message");
      await userEvent.type(box, "x");
      fireEvent.keyDown(box, { key: "Enter", isComposing: true });
      expect(answer).not.toHaveBeenCalled();
    });

    it("does nothing on Enter while the message is empty: no send and no new line", async () => {
      const { answer } = await open();
      const box = screen.getByLabelText("Your message");
      await userEvent.type(box, "{Enter}");
      expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
      expect(answer).not.toHaveBeenCalled();
      expect(box).toHaveValue("");
    });

    it("keeps each question's header and text in view above the message box", async () => {
      const two: PendingItem = {
        id: "q2",
        kind: "question",
        questions: [
          { question: "Which one?", header: "Pick", multiSelect: false, options: [{ label: "A", description: "First" }] },
          { question: "How many?", header: "Count", multiSelect: true, options: [{ label: "1", description: "" }] },
        ],
      };
      render(<PendingCard item={two} onError={() => {}} answer={vi.fn()} />);
      await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
      for (const text of ["Pick", "Which one?", "Count", "How many?"]) expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByText("First")).not.toBeInTheDocument();
      expect(screen.queryByText("Pick any that apply.")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Your message")).toBeInTheDocument();
    });

    it("Back to the question restores the options with the pick as left", async () => {
      render(<PendingCard item={question} onError={() => {}} answer={vi.fn()} />);
      await userEvent.click(screen.getByRole("button", { name: "B" }));
      await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
      await userEvent.click(screen.getByRole("button", { name: "Back to the question" }));
      expect(screen.getByRole("button", { name: "B" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("button", { name: "A" })).toHaveAttribute("aria-pressed", "false");
    });

    it("reports a failed send, keeps the text and re-enables Send", async () => {
      const { onError } = await open(vi.fn().mockRejectedValue(new Error("nope")));
      const box = screen.getByLabelText("Your message");
      await userEvent.type(box, "hello");
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(onError).toHaveBeenCalledWith("nope");
      expect(box).toHaveValue("hello");
      expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    });

    // docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md, Chat about this on the phone.
    it("hands the talk to the chat's reply box when it's given talkInReplyBox, and opens no box of its own", async () => {
      const talkInReplyBox = vi.fn();
      render(<PendingCard item={question} onError={() => {}} answer={vi.fn()} talkInReplyBox={talkInReplyBox} />);
      await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
      expect(talkInReplyBox).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Back to the question" })).not.toBeInTheDocument();
      // The question card stays as it is: its options, its own words, Send and Chat about this.
      expect(screen.getByRole("button", { name: "A" })).toBeInTheDocument();
      expect(screen.getByLabelText("Your own words for: Which one?")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Chat about this" })).toBeInTheDocument();
    });

    it("is not offered on a keeper question, a question during a review, or a permission", () => {
      for (const extra of [{ issueIds: ["i1"] }, { duringReview: true }]) {
        const { unmount } = render(<PendingCard item={{ ...question, ...extra } as PendingItem} onError={() => {}} />);
        expect(screen.queryByRole("button", { name: "Chat about this" })).not.toBeInTheDocument();
        unmount();
      }
      const permission: PendingItem = { id: "p1", kind: "permission", toolName: "Bash", detail: "ls" };
      render(<PendingCard item={permission} onError={() => {}} />);
      expect(screen.queryByRole("button", { name: "Chat about this" })).not.toBeInTheDocument();
    });
  });

  describe("a keeper question with plain words", () => {
    const issue: SpecIssue = {
      id: "iss-7f3a",
      foundIn: "build",
      where: "Key decisions",
      problem: "Silent on order",
      guess: "Alphabetical",
      status: "waiting",
      judgment: {
        verdict: "spec-wrong",
        level: "changes-signoff",
        reason: "Notes iss-7f3a here",
        recommendation: "Keep it",
        repeats: null,
        plain: { headline: "Order of the list", spec: "Says nothing.", built: "Sorted A to Z.", advice: "Keep it.", specChanges: "a", codeChanges: "b" },
      },
      answer: null,
    };
    const options = [
      { label: "Keep it as built", description: "The spec follows the code." },
      { label: "Change the code", description: "The code follows the spec." },
    ];
    const explained: PendingItem = {
      id: "k1",
      kind: "question",
      issueIds: ["iss-7f3a"],
      explained: [{ issue, recommended: "Keep it as built", repeatOf: null }],
      questions: [{ question: "1. Order of the list", header: "Spec issue", multiSelect: false, options }],
    } as PendingItem;

    it("shows the headline, the parts, each choice, and (Recommended) inside the recommended button, with no tag", () => {
      render(<PendingCard item={explained} onError={() => {}} answer={vi.fn()} />);
      expect(screen.getByText("1. Order of the list")).toBeInTheDocument();
      expect(screen.getByText("What the spec says")).toBeInTheDocument();
      expect(screen.getByText("What was built")).toBeInTheDocument();
      expect(screen.getByText("The spec keeper recommends")).toBeInTheDocument();
      expect(screen.getByText(/The spec follows the code\./, { selector: "li" })).toBeInTheDocument();
      expect(screen.getByText(/The code follows the spec\./, { selector: "li" })).toBeInTheDocument();
      const keep = screen.getByRole("button", { name: "Keep it as built (Recommended)" });
      const change = screen.getByRole("button", { name: "Change the code" });
      expect(screen.queryByText("Recommended")).toBeNull();
      for (const button of [keep, change]) {
        expect(button).not.toHaveAttribute("aria-describedby");
        expect(button.className).not.toMatch(/recommended/);
      }
    });

    it("keeps the write-up in a closed Details and the issue id out of everything else", () => {
      const { container } = render(<PendingCard item={explained} onError={() => {}} answer={vi.fn()} />);
      const details = container.querySelector("details")!;
      expect(details).not.toHaveAttribute("open");
      expect(details).toHaveTextContent("Silent on order");
      expect(details).toHaveTextContent("Built as: Alphabetical");
      expect(details).toHaveTextContent("Notes iss-7f3a here");
      const outside = container.cloneNode(true) as HTMLElement;
      outside.querySelector("details")!.remove();
      expect(outside.textContent).not.toContain("iss-7f3a");
    });

    it("sends the picked label keyed by the headline question", async () => {
      const answer = vi.fn().mockResolvedValue(undefined);
      render(<PendingCard item={explained} onError={() => {}} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: "Change the code" }));
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(answer).toHaveBeenCalledWith("k1", { answers: { "1. Order of the list": "Change the code" } });
    });

    it("marks the recommended option pressed when picked, and it still reads (Recommended)", async () => {
      render(<PendingCard item={explained} onError={() => {}} answer={vi.fn()} />);
      const keep = screen.getByRole("button", { name: "Keep it as built (Recommended)" });
      await userEvent.click(keep);
      expect(keep).toHaveAttribute("aria-pressed", "true");
      expect(keep).toHaveTextContent(/^Keep it as built \(Recommended\)$/);
    });

    it("sends the recommended option as its bare label", async () => {
      const answer = vi.fn().mockResolvedValue(undefined);
      render(<PendingCard item={explained} onError={() => {}} answer={answer} />);
      await userEvent.click(screen.getByRole("button", { name: "Keep it as built (Recommended)" }));
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(answer).toHaveBeenCalledWith("k1", { answers: { "1. Order of the list": "Keep it as built" } });
    });

    it("starts each description line with the bare label", () => {
      render(<PendingCard item={explained} onError={() => {}} answer={vi.fn()} />);
      const lines = screen.getAllByRole("listitem").map((li) => li.textContent);
      expect(lines).toEqual([
        "Keep it as built: The spec follows the code.",
        "Change the code: The code follows the spec.",
      ]);
      for (const line of lines) expect(line).not.toContain("(Recommended)");
    });

    it("a blocked build's question marks Change the spec the same way", async () => {
      const answer = vi.fn().mockResolvedValue(undefined);
      const blocked = {
        ...explained,
        id: "b1",
        explained: [{ issue: { ...issue, foundIn: "build" }, recommended: "Change the spec", repeatOf: null }],
        questions: [
          {
            question: "1. Order of the list",
            header: "Spec issue",
            multiSelect: false,
            options: [
              { label: "Change the spec", description: "The spec follows the build." },
              { label: "Keep the spec", description: "The build follows the spec." },
            ],
          },
        ],
      } as PendingItem;
      render(<PendingCard item={blocked} onError={() => {}} answer={answer} />);
      expect(screen.getByRole("button", { name: "Keep the spec" })).toHaveTextContent(/^Keep the spec$/);
      expect(screen.queryByText("Recommended")).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Change the spec (Recommended)" }));
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(answer).toHaveBeenCalledWith("b1", { answers: { "1. Order of the list": "Change the spec" } });
    });

    it("keeps a keeper question's text and descriptions plain: `1.` and `**` stay literal", () => {
      const raw: PendingItem = {
        ...explained,
        questions: [
          {
            question: "1. Order of the **list**",
            header: "Spec issue",
            multiSelect: false,
            options: [{ label: "Keep it as built", description: "The spec follows **the code**." }, options[1]!],
          },
        ],
      } as PendingItem;
      const { container } = render(<PendingCard item={raw} onError={() => {}} answer={vi.fn()} />);
      expect(screen.getByText("1. Order of the **list**")).toBeInTheDocument();
      expect(screen.getByText(/The spec follows \*\*the code\*\*\./, { selector: "li" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Keep it as built (Recommended)" })).toHaveAttribute(
        "title",
        "The spec follows **the code**.",
      );
      expect(container.querySelector("[data-variant]:not(button)")).toBeNull();
      expect(container.querySelector("ol")).toBeNull();
      expect(screen.getByText("What the spec says")).toBeInTheDocument();
    });

    it("renders a keeper question without explained, and a session question, as before", () => {
      const old = { ...explained, explained: undefined } as PendingItem;
      for (const item of [old, question]) {
        const { container, unmount: done } = render(<PendingCard item={item} onError={() => {}} answer={vi.fn()} />);
        expect(screen.queryByText("Recommended")).toBeNull();
        expect(screen.queryByRole("button", { name: /\(Recommended\)$/ })).toBeNull();
        expect(container.querySelector("details")).toBeNull();
        expect(screen.queryByText("What the spec says")).toBeNull();
        done();
      }
      // The old keeper item's labels and the session's render as they are.
      render(<PendingCard item={old} onError={() => {}} answer={vi.fn()} />);
      expect(screen.getByRole("button", { name: "Keep it as built" })).toHaveTextContent(/^Keep it as built$/);
    });

    it("leaves a session's own (Recommended) label as it is: not doubled, and no tag", () => {
      const own = {
        ...question,
        questions: [
          {
            ...question.questions[0]!,
            options: [
              { label: "A (Recommended)", description: "" },
              { label: "B", description: "" },
            ],
          },
        ],
      } as PendingItem;
      render(<PendingCard item={own} onError={() => {}} answer={vi.fn()} />);
      expect(screen.getByRole("button", { name: "A (Recommended)" })).toHaveTextContent(/^A \(Recommended\)$/);
      expect(screen.getByRole("button", { name: "B" })).toHaveTextContent(/^B$/);
      expect(screen.queryByText("Recommended")).toBeNull();
    });
  });

  describe("Markdown in a session's question", () => {
    const rich: PendingItem = {
      id: "q3",
      kind: "question",
      questions: [
        {
          question: "Keep **bold** or use `code`?",
          header: "Style",
          multiSelect: false,
          options: [
            { label: "Bold", description: "Makes it **stand out** with `<strong>`." },
            { label: "Link", description: "See [the docs](https://docs.example/x)." },
          ],
        },
      ],
    };

    it("renders bold and code in the question's text and in each option's description", () => {
      const { container } = render(<PendingCard item={rich} onError={() => {}} answer={vi.fn()} />);
      const legend = container.querySelector("legend")!;
      expect(legend.querySelector("strong")).toHaveTextContent("bold");
      expect(legend.querySelector("code")).toHaveTextContent("code");
      expect(legend.querySelector("p")).toBeNull();
      const items = container.querySelectorAll("li");
      expect(items[0]!.querySelector("[data-variant=inline] strong")).toHaveTextContent("stand out");
      expect(items[0]!.querySelector("code")).toHaveTextContent("<strong>");
      expect(items[1]).toHaveTextContent("Link: See the docs.");
      expect(screen.getByRole("link", { name: "the docs" })).toHaveAttribute("target", "_blank");
    });

    it("gives an option button its description without Markdown syntax as its title", () => {
      render(<PendingCard item={rich} onError={() => {}} answer={vi.fn()} />);
      expect(screen.getByRole("button", { name: "Bold" })).toHaveAttribute("title", "Makes it stand out with <strong>.");
      expect(screen.getByRole("button", { name: "Link" })).toHaveAttribute("title", "See the docs.");
    });

    it("answers keyed by the question's raw text", async () => {
      const answer = vi.fn().mockResolvedValue(undefined);
      render(<PendingCard item={rich} onError={() => {}} answer={answer} />);
      expect(screen.getByLabelText("Your own words for: Keep **bold** or use `code`?")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Bold" }));
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(answer).toHaveBeenCalledWith("q3", { answers: { "Keep **bold** or use `code`?": "Bold" } });
    });

    it("keeps the formatted question in a div legend while you chat about it, with no nesting warning", async () => {
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const blocks: PendingItem = {
        ...rich,
        questions: [{ ...rich.questions[0]!, question: "Which **one**?\n\n- first\n- second" }],
      } as PendingItem;
      const { container } = render(<PendingCard item={blocks} onError={() => {}} answer={vi.fn()} />);
      await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
      expect(container.querySelector("legend")).toBeNull();
      const strong = container.querySelector("strong")!;
      expect(strong).toHaveTextContent("one");
      expect(strong.closest("p")).toBeNull();
      expect(strong.closest("div")).not.toBeNull();
      expect(container.querySelectorAll("li")).toHaveLength(2);
      expect(errors).not.toHaveBeenCalled();
    });
  });
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: Chat about this lists the files it's given.
describe("PendingCard's Chat about this @ list", () => {
  it.each([
    ["a card's", { cardId: "c1" }],
    ["a project chat's", { projectId: "p1", from: "checkout" }],
  ] as const)("passes on %s source", async (_name, source) => {
    const files = vi.spyOn(api, "files").mockResolvedValue({ entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] }], more: 0, from: "worktree", projectName: "flux" });
    render(<PendingCard item={question} files={source} onError={() => {}} answer={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    await userEvent.type(screen.getByLabelText("Your message"), "@conc");
    expect(files).toHaveBeenLastCalledWith(source, "conc");
    const list = await screen.findByRole("listbox");
    expect(list.closest("[data-place]")).toHaveAttribute("data-place", "above");
  });

  it("opens below its box in a chat's history, and above it elsewhere", async () => {
    vi.spyOn(api, "files").mockResolvedValue({ entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] }], more: 0, from: "worktree", projectName: "flux" });
    const { unmount } = render(<PendingCard item={question} files={{ cardId: "c1" }} inHistory onError={() => {}} answer={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    await userEvent.type(screen.getByLabelText("Your message"), "@conc");
    expect((await screen.findByRole("listbox")).closest("[data-place]")).toHaveAttribute("data-place", "below");
    unmount();
    render(<PendingCard item={question} files={{ cardId: "c1" }} onError={() => {}} answer={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    await userEvent.type(screen.getByLabelText("Your message"), "@conc");
    expect((await screen.findByRole("listbox")).closest("[data-place]")).toHaveAttribute("data-place", "above");
  });

  it("lists nothing without a source", async () => {
    const files = vi.spyOn(api, "files").mockResolvedValue({ entries: [{ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] }], more: 0, from: "worktree", projectName: "flux" });
    render(<PendingCard item={question} onError={() => {}} answer={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    await userEvent.type(screen.getByLabelText("Your message"), "@conc");
    expect(files).not.toHaveBeenCalled();
  });
});

// docs/specs/2026-12-14-commands-in-all-chats.md: Chat about this's / list.
describe("PendingCard's / list", () => {
  const talk = (over: Partial<Parameters<typeof PendingCard>[0]> = {}) =>
    render(
      <PendingCard
        item={question}
        onError={() => {}}
        answer={vi.fn().mockResolvedValue(undefined)}
        {...over}
      />,
    );
  const openChat = async () => {
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    return screen.getByRole("combobox", { name: "Your message" });
  };

  it("lists the hive entries it's given, presses one, and shows the caller's note under the box", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const press = vi.fn();
    talk({
      commands: {
        hive: [{ name: "hive:retry", label: "Retry", enabled: true, reason: null, press }],
        claude: { cardId: "c1" },
        note: <p>Confirm row goes here</p>,
      },
    });
    const box = await openChat();
    expect(screen.getByText("Confirm row goes here")).toBeInTheDocument();
    await userEvent.type(box, "/ret");
    await screen.findByRole("option", { name: /^\/hive:retry/ });
    await userEvent.keyboard("{Enter}");
    expect(press).toHaveBeenCalledTimes(1);
    expect(box).toHaveValue("");
  });

  it("sends /context as the question's chat, then empties the box and goes back to the question, which stays open", async () => {
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const answer = vi.fn().mockResolvedValue(undefined);
    talk({ answer, commands: { hive: [], claude: { cardId: "c1" } } });
    const box = await openChat();
    await userEvent.type(box, "/context ");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(answer).toHaveBeenCalledWith("q1", { chat: "/context" });
    expect(await screen.findByText("Which one?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "A" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Your message" })).toBeNull();
    // Chat about this opens with an empty box again.
    expect(await openChat()).toHaveValue("");
  });

  it("greys Send with the hint when a command carries an image", async () => {
    stubImages();
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    talk({ commands: { hive: [], claude: { cardId: "c1" } } });
    const box = await openChat();
    await userEvent.type(box, "/context ");
    paste(box, [picture()]);
    expect(await screen.findByText(COMMAND_WITHOUT_IMAGES)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("has no / list without commands", async () => {
    const found = vi.spyOn(api, "commands");
    talk();
    await userEvent.click(screen.getByRole("button", { name: "Chat about this" }));
    await userEvent.type(screen.getByLabelText("Your message"), "/con");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(found).not.toHaveBeenCalled();
  });

  it("passes cards through to its box, and doesn't grey /hive:read with an image as a command", async () => {
    stubImages();
    vi.spyOn(api, "commands").mockResolvedValue({ commands: [] });
    const read = vi.spyOn(api, "readableCards").mockResolvedValue({ cards: [{ id: "aaaa0000-1", title: "A card", lane: "spec", at: "2026-12-12T15:05:00.000Z" }] });
    talk({ commands: { hive: [], claude: null, cards: { projectId: "p1" } } });
    const box = await openChat();
    await userEvent.type(box, "/hive:read ");
    expect(await screen.findByRole("option", { name: /A card/ })).toBeInTheDocument();
    expect(read).toHaveBeenCalledWith({ projectId: "p1" });
    await userEvent.keyboard("{Escape}");
    await userEvent.type(box, "x");
    paste(box, [picture()]);
    await waitFor(() => expect(screen.getByRole("img", { name: "Image to send" })).toBeInTheDocument());
    expect(screen.queryByText(COMMAND_WITHOUT_IMAGES)).toBeNull();
  });
});
