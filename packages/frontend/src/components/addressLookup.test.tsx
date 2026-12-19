import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardDetail } from "@hive/shared";

vi.mock("./Header", () => ({ Header: () => null }));

import { api, HttpError } from "../api/client";
import { NamedAddress, targetOf, UnnamedAddress } from "./addressLookup";
import { installBackends, LAPTOP, MAC, STUDIO } from "./backendFixtures";
import { useBackend } from "./backendScope";

afterEach(() => vi.restoreAllMocks());

const CARD = { id: "c1" } as unknown as CardDetail;
const missing = () => new HttpError("Not found", 404);

/** Where the page is, which backend's scope it's in, and the location state it kept. */
function Shown() {
  const location = useLocation();
  const { backend } = useBackend();
  return (
    <p data-testid="shown">
      {location.pathname} on {backend.label ?? "own"} with {JSON.stringify(location.state)}
    </p>
  );
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function show(path: string, state: unknown = null) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: path, state }]}>
      <Routes>
        <Route element={<UnnamedAddress />}>
          <Route path="cards/:id/*" element={<Shown />} />
          <Route path="projects/:projectId/chat/:chatId" element={<Shown />} />
          <Route path="projects/:projectId/ideas" element={<Shown />} />
        </Route>
        <Route path="/on/:machine" element={<NamedAddress />}>
          <Route path="cards/:id/*" element={<Shown />} />
          <Route path="projects/:projectId/chat/:chatId" element={<Shown />} />
          <Route path="projects/:projectId/ideas" element={<Shown />} />
        </Route>
        <Route path="/settings" element={<p>Settings page</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

describe("targetOf", () => {
  it("reads what an unnamed address is about", () => {
    expect(targetOf("/cards/c1/history")).toEqual({ kind: "card", id: "c1" });
    expect(targetOf("/projects/p1/chat/h1")).toEqual({ kind: "chat", id: "h1" });
    expect(targetOf("/projects/p1/chat")).toEqual({ kind: "project", id: "p1" });
    expect(targetOf("/projects/p1/ideas")).toEqual({ kind: "project", id: "p1" });
    expect(targetOf("/board")).toBeNull();
  });
});

describe("addresses on a page with labels", () => {
  it("opens a named address inside that backend's scope, asking nobody", () => {
    const fx = installBackends([MAC, STUDIO]);
    show("/on/studio/cards/c1");
    expect(screen.getByTestId("shown")).toHaveTextContent("/on/studio/cards/c1 on studio");
    expect(fx.api(STUDIO).card).not.toHaveBeenCalled();
  });

  it("looks an unnamed address up on every backend and replaces it with the named one, keeping location state", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "card").mockRejectedValue(missing());
    fx.api(STUDIO).card.mockResolvedValue(CARD);
    show("/cards/c1/history", { fromForYou: true });
    await waitFor(() =>
      expect(screen.getByTestId("shown")).toHaveTextContent('/on/studio/cards/c1/history on studio with {"fromForYou":true}'),
    );
    expect(api.card).toHaveBeenCalledWith("c1", expect.any(AbortSignal));
  });

  it("finds a chat by its id, and an Ideas page by its project", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "projectChat").mockResolvedValue({} as never);
    fx.api(STUDIO).projectChat.mockRejectedValue(missing());
    show("/projects/p1/chat/h1");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/on/mac/projects/p1/chat/h1"));
  });

  it("finds a project in each backend's list", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [] });
    fx.api(STUDIO).listProjects.mockResolvedValue({ projects: [{ id: "p1" } as never] });
    show("/projects/p1/ideas");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/on/studio/projects/p1/ideas"));
  });

  it("looks up a named address whose machine the page doesn't have, and says so when nobody has it", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "card").mockRejectedValue(missing());
    fx.api(STUDIO).card.mockRejectedValue(missing());
    show("/on/laptop/cards/c1");
    expect(await screen.findByText(/^laptop isn't one of this page's backends\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings#backend");
  });

  it("moves a removed machine's address to the backend that has the card", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "card").mockRejectedValue(missing());
    fx.api(STUDIO).card.mockResolvedValue(CARD);
    show("/on/laptop/cards/c1");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/on/studio/cards/c1"));
  });

  it("shows the page's usual not found, in its own scope, when every backend answered for an unnamed address", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "card").mockRejectedValue(missing());
    fx.api(STUDIO).card.mockRejectedValue(missing());
    show("/cards/c1");
    await waitFor(() => expect(screen.getByTestId("shown")).toHaveTextContent("/cards/c1 on mac"));
  });

  it("says which backends couldn't be checked, and asks one again when its stream opens", async () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    vi.spyOn(api, "card").mockRejectedValue(missing());
    fx.api(LAPTOP).card.mockRejectedValue(missing());
    fx.api(STUDIO).card.mockRejectedValue(new TypeError("Failed to fetch"));
    show("/cards/c1");
    expect(await screen.findByText("Not found on mac and laptop. studio couldn't be checked.")).toBeInTheDocument();
    fx.api(STUDIO).card.mockResolvedValue(CARD);
    fx.open(MAC);
    expect(fx.api(STUDIO).card).toHaveBeenCalledTimes(1);
    fx.open(STUDIO);
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/on/studio/cards/c1"));
  });
});

describe("addresses on a page with no labels", () => {
  it("renders an unnamed address as it is, asking nobody", () => {
    const card = vi.spyOn(api, "card");
    show("/cards/c1");
    expect(screen.getByTestId("shown")).toHaveTextContent("/cards/c1 on own");
    expect(card).not.toHaveBeenCalled();
  });

  it("turns a named address, this Mac's own included, into the unnamed one", async () => {
    vi.spyOn(api, "card").mockResolvedValue(CARD);
    show("/on/mac/cards/c1/tokens", { fromForYou: true });
    await waitFor(() => expect(screen.getByTestId("shown")).toHaveTextContent('/cards/c1/tokens on own with {"fromForYou":true}'));
  });
});
