import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AddProjectProvider, useAddProject } from "./addProjectContext";
import { NewIdeaProvider, useNewIdea } from "./newIdeaContext";

function Probe() {
  const { open, openAddProject, closeAddProject, setBusy, leave } = useAddProject();
  const newIdea = useNewIdea();
  return (
    <div>
      <p data-testid="dialog">{open ? "open" : "closed"}</p>
      <p data-testid="new-idea">{newIdea.open ? "open" : "closed"}</p>
      <button onClick={openAddProject}>open dialog</button>
      <button onClick={closeAddProject}>close dialog</button>
      <button onClick={() => setBusy(true)}>busy</button>
      <button onClick={() => setBusy(false)}>idle</button>
      <button onClick={leave}>leave</button>
      <button onClick={() => newIdea.openNewIdea()}>open new idea</button>
      <button onClick={() => newIdea.setBusy(true)}>new idea busy</button>
      <button onClick={() => newIdea.setBusy(false)}>new idea idle</button>
      <button onClick={() => newIdea.openNewIdea({ projectId: "p1", title: "From a cell" })}>open new idea preset</button>
    </div>
  );
}

function renderProbe() {
  render(
    <NewIdeaProvider>
      <AddProjectProvider>
        <Probe />
      </AddProjectProvider>
    </NewIdeaProvider>,
  );
}

const text = (id: string) => screen.getByTestId(id).textContent;
const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));

describe("AddProjectProvider", () => {
  it("opens the dialog, closing an open New idea", async () => {
    renderProbe();
    await click("open new idea");
    expect(text("new-idea")).toBe("open");
    await click("open dialog");
    expect(text("dialog")).toBe("open");
    expect(text("new-idea")).toBe("closed");
  });

  it("leaves New idea open while its request runs, and closes it once the request ended", async () => {
    renderProbe();
    await click("open new idea");
    await click("new idea busy");
    await click("open dialog");
    expect(text("dialog")).toBe("open");
    expect(text("new-idea")).toBe("open");

    await click("close dialog");
    await click("new idea idle");
    await click("open dialog");
    expect(text("new-idea")).toBe("closed");
  });

  it("closes the dialog when New idea opens, from any caller", async () => {
    renderProbe();
    await click("open dialog");
    await click("open new idea");
    expect(text("dialog")).toBe("closed");
    expect(text("new-idea")).toBe("open");

    await click("open dialog");
    expect(text("new-idea")).toBe("closed");
    await click("open new idea preset");
    expect(text("dialog")).toBe("closed");
  });

  it("closeAddProject closes it, unless a request runs", async () => {
    renderProbe();
    await click("open dialog");
    await click("busy");
    await click("close dialog");
    expect(text("dialog")).toBe("open");
    await click("idle");
    await click("close dialog");
    expect(text("dialog")).toBe("closed");
  });

  it("leaves the dialog open when New idea opens while a request runs", async () => {
    renderProbe();
    await click("open dialog");
    await click("busy");
    await click("open new idea");
    expect(text("dialog")).toBe("open");
    expect(text("new-idea")).toBe("open");
  });

  it("leave() closes it even while a request runs, and the next opening isn't busy", async () => {
    renderProbe();
    await click("open dialog");
    await click("busy");
    await click("leave");
    expect(text("dialog")).toBe("closed");
    await click("open dialog");
    await click("close dialog");
    expect(text("dialog")).toBe("closed");
  });

  it("is closed and does nothing outside a provider", async () => {
    render(
      <NewIdeaProvider>
        <Probe />
      </NewIdeaProvider>,
    );
    await click("open new idea");
    await click("open dialog");
    expect(text("dialog")).toBe("closed");
    // Its openAddProject is a no-op, so New idea isn't closed either.
    expect(text("new-idea")).toBe("open");
  });
});
