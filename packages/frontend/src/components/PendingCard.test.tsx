import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PendingItem } from "@hive/shared";
import { api } from "../api/client";
import { PendingCard } from "./PendingCard";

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
});
