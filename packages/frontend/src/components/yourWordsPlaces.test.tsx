// Sent images in the places the lead wired after the two chunks (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md,
// Showing them): Try it's stored and earlier feedback, and the viewer holding Esc so a chat's reply isn't stopped.
import { useRef } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { joinImages, type CardDetail } from "@hive/shared";
import { imageUrl } from "../api/client";
import { useEscToStop } from "./escToStop";
import { EarlierFeedback } from "./TryItFeedback";
import { TextBox } from "./ui/TextBox";
import { YourWords } from "./YourWords";

const A = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
const B = "9f8e7d6c-5b4a-4c3d-9e2f-1a0b9c8d7e6f";

describe("Try it's earlier feedback", () => {
  it("shows each round's images above its words, never the markers", () => {
    const detail = {
      history: { plans: [], builds: [], checks: [], tryit: [{ kind: "feedback", text: joinImages("It crashes here.", [A]) }] },
    } as unknown as CardDetail;
    const { container } = render(<EarlierFeedback detail={detail} />);
    expect(container.querySelector("img")).toHaveAttribute("src", imageUrl(A));
    expect(screen.getByText("It crashes here.")).toBeInTheDocument();
    expect(screen.queryByText(/\[\[image:/)).toBeNull();
  });
});

describe("the viewer and Esc", () => {
  function Screen({ onEsc }: { onEsc: () => void }) {
    const replyRef = useRef<HTMLTextAreaElement>(null);
    useEscToStop(replyRef, true, onEsc);
    return (
      <div>
        <TextBox ref={replyRef} aria-label="Reply" onSend={() => {}} canSend={false} />
        <YourWords text={joinImages("Look", [A, B])} caption={{ who: "You", lane: "refine" }}>
          {(words) => <p>{words}</p>}
        </YourWords>
      </div>
    );
  }

  it("takes Esc while open, so the reply isn't stopped; once closed, Esc stops it again", async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const onEsc = vi.fn();
    render(<Screen onEsc={onEsc} />);
    await userEvent.click(screen.getByRole("button", { name: "Open image 1 of 2" }));
    const viewer = document.querySelector("dialog")!;
    expect(viewer).toHaveAttribute("data-takes-escape");
    expect(within(viewer).getByText(/1 of 2/)).toBeInTheDocument();
    // showModal moves the focus into the dialog in a browser, so Esc's keydown lands there.
    fireEvent.keyDown(viewer, { key: "Escape" });
    expect(onEsc).not.toHaveBeenCalled();
    expect(viewer).not.toHaveAttribute("data-takes-escape");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onEsc).toHaveBeenCalledTimes(1);
  });
});
