import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { IssueStatus, SpecIssue } from "@hive/shared";
import { IssueParts, IssueWriteUp, askedInList } from "./IssueParts";

const issue = (over: Partial<SpecIssue> = {}): SpecIssue => ({
  id: "iss-1",
  foundIn: "build",
  where: "Key decisions",
  problem: "Silent on order",
  guess: "Alphabetical",
  status: "waiting",
  judgment: {
    verdict: "spec-wrong",
    level: "changes-signoff",
    reason: "The spec was silent",
    recommendation: "Keep it",
    repeats: null,
    plain: {
      headline: "Order of the list",
      spec: "It says **nothing** about order.",
      built: "Sorted A to Z.",
      advice: "Keep it, nobody sees it.",
      specChanges: "x",
      codeChanges: "y",
    },
  },
  answer: null,
  ...over,
});

describe("IssueParts", () => {
  it("draws the three parts as plain text, never Markdown", () => {
    render(<IssueParts issue={issue()} asked />);
    expect(screen.getByText("What the spec says")).toBeInTheDocument();
    expect(screen.getByText("What was built")).toBeInTheDocument();
    expect(screen.getByText("It says **nothing** about order.")).toBeInTheDocument();
    expect(screen.getByText("Sorted A to Z.")).toBeInTheDocument();
    expect(screen.getByText("Keep it, nobody sees it.")).toBeInTheDocument();
  });

  it("labels the advice by whether you are asked", () => {
    const { unmount } = render(<IssueParts issue={issue()} asked />);
    expect(screen.getByText("The spec keeper recommends")).toBeInTheDocument();
    unmount();
    render(<IssueParts issue={issue()} asked={false} />);
    expect(screen.getByText("The spec keeper decided")).toBeInTheDocument();
  });

  it("shows the repeat line only with repeatOf", () => {
    const { unmount } = render(<IssueParts issue={issue()} asked />);
    expect(screen.queryByText(/came back/)).toBeNull();
    unmount();
    render(<IssueParts issue={issue()} asked repeatOf="Order of items" />);
    expect(screen.getByText("This came back after it was settled once: Order of items.")).toBeInTheDocument();
  });

  it("draws nothing for an issue without plain words", () => {
    const { container } = render(<IssueParts issue={issue({ judgment: null })} asked />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("askedInList", () => {
  it("is true for waiting and answered issues, false otherwise", () => {
    expect(askedInList(issue({ status: "waiting" }))).toBe(true);
    expect(askedInList(issue({ status: "kept", answer: { choice: "keep", words: null } }))).toBe(true);
    for (const status of ["spec-fixed", "no-change", "sent", "fixed"] as IssueStatus[]) {
      expect(askedInList(issue({ status }))).toBe(false);
    }
  });
});

describe("IssueWriteUp", () => {
  it("shows where it was reported, the section, the problem, Built as and the keeper's notes", () => {
    const { unmount } = render(<IssueWriteUp issue={issue()} />);
    expect(screen.getByText("Reported in Build")).toBeInTheDocument();
    expect(screen.getByText("Key decisions")).toBeInTheDocument();
    expect(screen.getByText("Silent on order")).toBeInTheDocument();
    expect(screen.getByText("Built as: Alphabetical")).toBeInTheDocument();
    expect(screen.getByText("The spec keeper's notes:")).toBeInTheDocument();
    expect(screen.getByText("The spec was silent")).toBeInTheDocument();
    expect(screen.getByText("Keep it")).toBeInTheDocument();
    unmount();
    render(<IssueWriteUp issue={issue({ foundIn: "check" })} />);
    expect(screen.getByText("Reported in Check")).toBeInTheDocument();
  });

  it("leaves out an empty recommendation and, with no judgment, the notes", () => {
    const base = issue();
    const { unmount } = render(
      <IssueWriteUp issue={issue({ judgment: { ...base.judgment!, recommendation: "" } })} />,
    );
    expect(screen.getByText("The spec was silent")).toBeInTheDocument();
    expect(screen.queryByText("Keep it")).toBeNull();
    unmount();
    render(<IssueWriteUp issue={issue({ judgment: null })} />);
    expect(screen.queryByText(/notes/)).toBeNull();
  });
});
