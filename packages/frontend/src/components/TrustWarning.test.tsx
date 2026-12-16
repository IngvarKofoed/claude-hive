import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, ProjectSummary } from "@hive/shared";
import { api } from "../api/client";
import { TrustWarning } from "./TrustWarning";

const project: ProjectSummary = { id: "p1", name: "flux", path: "~/work/flux", trustWarning: true, notify: true, notifyPhone: true, icon: null, color: "blue" };

afterEach(() => vi.restoreAllMocks());

describe("TrustWarning", () => {
  it("renders nothing for a trusted folder", () => {
    const { container } = render(<TrustWarning project={{ ...project, trustWarning: false }} onBoard={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("warns, and hands the board Check again returns to the callback", async () => {
    const board: BoardResponse = { projects: [{ ...project, trustWarning: false }], cards: [], chats: [] };
    const check = vi.spyOn(api, "checkProject").mockResolvedValue(board);
    const onBoard = vi.fn();
    render(<TrustWarning project={project} onBoard={onBoard} />);
    expect(screen.getByRole("alert")).toHaveTextContent("doesn't trust this folder");
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(check).toHaveBeenCalledWith("p1");
    expect(onBoard).toHaveBeenCalledWith(board);
  });

  it("shows why a check failed", async () => {
    vi.spyOn(api, "checkProject").mockRejectedValue(new Error("Probe failed."));
    render(<TrustWarning project={project} onBoard={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("Probe failed.")).toBeInTheDocument();
  });
});
