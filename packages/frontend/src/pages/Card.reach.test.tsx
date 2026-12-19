import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { CardDetail, PendingItem } from "@hive/shared";
import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { BackendScope } from "../components/backendScope";
import { CardBand } from "../components/CardBand";
import { cardDetail } from "../components/cardFixtures";
import { MiniTile } from "../components/MiniTile";
import { LaneView } from "./Card";
import { cardPageOf } from "./CardFrame";

// docs/specs/2026-12-19-several-backends-in-one-page.md, The backend scope: a card page of an unreachable backend
// greys what would send to it, with "Can't reach studio.", and keeps the reply box editable.
vi.mock("../components/Header", () => ({ Header: () => null }));

const CANT = "Can't reach studio.";
const question: PendingItem = {
  id: "q1",
  kind: "question",
  questions: [{ question: "Per printer?", header: "Scope", multiSelect: false, options: [{ label: "Yes", description: "" }] }],
};

function showIn(over: Partial<CardDetail>) {
  const detail = { ...cardDetail(), ...over };
  return render(
    <MemoryRouter>
      <BackendScope backend={STUDIO}>
        <LaneView live={{ detail, streaming: "", activity: null, activityWait: false }} onMoved={() => {}} />
      </BackendScope>
    </MemoryRouter>,
  );
}

describe("a card page while its backend can't be reached", () => {
  it("greys every lane action and Send, and keeps the reply box editable", async () => {
    const fx = installBackends([MAC, STUDIO]);
    showIn({ lane: "refine" });
    const bar = within(screen.getByRole("group", { name: "Lane actions" }));
    expect(bar.getByRole("button", { name: "Good · on to Mockup" })).toBeEnabled();
    fx.setReach(STUDIO, "unreachable");
    for (const button of bar.getAllByRole("button")) {
      expect(button).toBeDisabled();
    }
    expect(screen.getAllByText(CANT).length).toBeGreaterThan(0);
    const box = screen.getByRole("combobox", { name: "Your reply" });
    await userEvent.type(box, "still typing");
    expect(box).toHaveValue("still typing");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toHaveAttribute("title", CANT);
  });

  it("greys answering a question", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    showIn({ lane: "refine", pending: question, state: "needs-you" });
    const send = screen.getAllByRole("button", { name: "Send" }).find((b) => b.closest("fieldset, [class*=card]"));
    expect(send).toBeDisabled();
    expect(screen.getByRole("button", { name: "Chat about this" })).toBeDisabled();
  });

  it("greys Park and Delete card in the card's menu", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    render(
      <MemoryRouter>
        <BackendScope backend={STUDIO}>
          <CardBand
            detail={{ ...cardDetail(), lane: "refine" }}
            gone={false}
            reload={async () => {}}
            onParked={() => {}}
            page="lane"
            viewing={null}
            linkState={null}
          />
        </BackendScope>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Card menu" }));
    expect(screen.getByRole("button", { name: /^Park/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete card" })).toBeDisabled();
    expect(screen.getAllByText(CANT).length).toBe(2);
  });
});

describe("CardBand", () => {
  const band = (scope?: typeof STUDIO) => {
    const el = (
      <CardBand detail={cardDetail()} gone={false} reload={async () => {}} onParked={() => {}} page="lane" viewing={null} linkState={null} />
    );
    return render(<MemoryRouter>{scope ? <BackendScope backend={scope}>{el}</BackendScope> : el}</MemoryRouter>);
  };

  it("names the machine only while the page has more than one backend", () => {
    const { unmount } = band();
    expect(screen.queryByText("mac")).toBeNull();
    unmount();
    installBackends([MAC, STUDIO]);
    band(STUDIO);
    expect(screen.getByText("studio")).toBeInTheDocument();
  });
});

describe("a card's links in another backend's scope", () => {
  it("name the machine", () => {
    installBackends([MAC, STUDIO]);
    render(
      <MemoryRouter>
        <BackendScope backend={STUDIO}>
          <MiniTile card={{ ...cardDetail(), id: "c9", title: "Nine" } as never} projectColor="blue" projectIcon={null} />
        </BackendScope>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "/on/studio/cards/c9");
  });

  it("are the page's own, with no machine, outside a scope on a single backend", () => {
    render(
      <MemoryRouter>
        <MiniTile card={{ ...cardDetail(), id: "c9", title: "Nine" } as never} projectColor="blue" projectIcon={null} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "/cards/c9");
    void api;
  });
});

describe("the card frame's page matching", () => {
  it("reads the page with or without a machine named", () => {
    for (const prefix of ["", "/on/studio"]) {
      expect(cardPageOf(`${prefix}/cards/c1`)).toBe("lane");
      expect(cardPageOf(`${prefix}/cards/c1/history`)).toBe("history");
      expect(cardPageOf(`${prefix}/cards/c1/history/v2`)).toBe("history");
      expect(cardPageOf(`${prefix}/cards/c1/sessions/s1`)).toBe("sessions");
      expect(cardPageOf(`${prefix}/cards/c1/tokens`)).toBe("tokens");
    }
  });
});
