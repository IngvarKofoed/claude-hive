import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveOrder } from "../api/backend";
import { api } from "../api/client";
import { AddProject } from "./AddProject";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { BackendScope } from "./backendScope";

afterEach(() => vi.restoreAllMocks());

function setup() {
  const fx = installBackends([MAC, STUDIO]);
  const ownFolders = vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
  const studioFolders = fx.api(STUDIO).folders.mockResolvedValue({ folders: [], more: 0 });
  render(<AddProject id="add" onDone={() => {}} />);
  return { fx, ownFolders, studioFolders };
}

describe("Add project with two backends", () => {
  it("opens with On: the page's own machine first and picked", () => {
    setup();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.parentElement!.textContent)).toEqual(["mac", "studio"]);
    expect(radios[0]).toBeChecked();
    expect(radios[1]).not.toBeChecked();
    expect(screen.getByRole("group", { name: "On" })).toBeInTheDocument();
  });

  it("lists the hives by name and in the saved order, with the page's own still the default", () => {
    const { fx } = setup();
    fx.setName(STUDIO, "Studio Mac");
    act(() => saveOrder([STUDIO.name!, MAC.name!]));
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.parentElement!.textContent)).toEqual(["Studio Mac", "mac"]);
    expect(radios[1]).toBeChecked();
    fx.setReach(STUDIO, "unreachable");
    expect(screen.getByRole("radio", { name: /Studio Mac/ }).parentElement).toHaveAttribute("title", "Can't reach Studio Mac.");
  });

  it("greys a machine that can't be reached, with the reason", () => {
    const { fx } = setup();
    fx.setReach(STUDIO, "unreachable");
    const studio = screen.getByRole("radio", { name: /studio/ });
    expect(studio).toBeDisabled();
    expect(studio.parentElement).toHaveAttribute("title", "Can't reach studio.");
  });

  it("completes folders on, and adds to, the machine that's picked", async () => {
    const { ownFolders, studioFolders, fx } = setup();
    const ownAdd = vi.spyOn(api, "addProject");
    const studioAdd = fx.api(STUDIO).addProject.mockResolvedValue({ projects: [], cards: [], chats: [] });
    await userEvent.type(screen.getByLabelText("Project path"), "~/r");
    await waitFor(() => expect(ownFolders).toHaveBeenCalledWith("~/r"));
    expect(studioFolders).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: /studio/ }));
    await waitFor(() => expect(studioFolders).toHaveBeenCalledWith("~/r"));
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(studioAdd).toHaveBeenCalledWith({ path: "~/r", create: false }));
    expect(ownAdd).not.toHaveBeenCalled();
  });

  it("adds to the page's own machine when it's picked, from inside another machine's scope", async () => {
    const fx = installBackends([MAC, STUDIO]);
    const ownFolders = vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
    fx.api(STUDIO).folders.mockResolvedValue({ folders: [], more: 0 });
    const ownAdd = vi.spyOn(api, "addProject").mockResolvedValue({ projects: [], cards: [], chats: [] });
    const studioAdd = fx.api(STUDIO).addProject;
    render(
      <BackendScope backend={STUDIO}>
        <AddProject id="add" onDone={() => {}} />
      </BackendScope>,
    );
    expect(screen.getByRole("radio", { name: /mac/ })).toBeChecked();
    await userEvent.type(screen.getByLabelText("Project path"), "~/r");
    await waitFor(() => expect(ownFolders).toHaveBeenCalledWith("~/r"));
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(ownAdd).toHaveBeenCalledWith({ path: "~/r", create: false }));
    expect(studioAdd).not.toHaveBeenCalled();
  });

  it("has no On with one backend", () => {
    vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
    render(<AddProject id="add" onDone={() => {}} />);
    expect(screen.queryByRole("radio")).toBeNull();
  });

  describe("which machine it opens on", () => {
    it("is the first that answers when the page's own reads unreachable, and Add can be pressed", async () => {
      const fx = installBackends([MAC, STUDIO]);
      fx.setReach(MAC, "unreachable");
      vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
      fx.api(STUDIO).folders.mockResolvedValue({ folders: [], more: 0 });
      fx.api(STUDIO).addProject.mockResolvedValue({ projects: [], cards: [], chats: [] });
      render(<AddProject id="add" onDone={() => {}} />);
      expect(screen.getByRole("radio", { name: /studio/ })).toBeChecked();
      expect(screen.getByRole("radio", { name: /mac/ })).not.toBeChecked();
      await userEvent.type(screen.getByLabelText("Project path"), "~/r");
      expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
    });

    it("is the page's own while it answers", () => {
      installBackends([MAC, STUDIO]);
      vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
      render(<AddProject id="add" onDone={() => {}} />);
      expect(screen.getByRole("radio", { name: /mac/ })).toBeChecked();
    });

    it("follows reach until you pick, and then stays", async () => {
      const fx = installBackends([MAC, STUDIO]);
      vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
      fx.api(STUDIO).folders.mockResolvedValue({ folders: [], more: 0 });
      render(<AddProject id="add" onDone={() => {}} />);
      fx.setReach(MAC, "unreachable");
      expect(screen.getByRole("radio", { name: /studio/ })).toBeChecked();
      fx.setReach(MAC, "ok");
      expect(screen.getByRole("radio", { name: /mac/ })).toBeChecked();
      await userEvent.click(screen.getByRole("radio", { name: /studio/ }));
      fx.setReach(MAC, "unreachable");
      fx.setReach(MAC, "ok");
      expect(screen.getByRole("radio", { name: /studio/ })).toBeChecked();
    });

    it("stays on the machine it has asked once you type a path, as reach changes", async () => {
      const fx = installBackends([MAC, STUDIO]);
      const ownFolders = vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
      const studioFolders = fx.api(STUDIO).folders.mockResolvedValue({ folders: [], more: 0 });
      render(<AddProject id="add" onDone={() => {}} />);
      await userEvent.type(screen.getByLabelText("Project path"), "~/r");
      await waitFor(() => expect(ownFolders).toHaveBeenCalledWith("~/r"));
      fx.setReach(MAC, "unreachable");
      expect(screen.getByRole("radio", { name: /mac/ })).toBeChecked();
      expect(screen.getByRole("radio", { name: /studio/ })).not.toBeChecked();
      expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
      expect(studioFolders).not.toHaveBeenCalled();
    });

    it("sends Create folder to the machine that asked, though it reads unreachable meanwhile", async () => {
      const fx = installBackends([MAC, STUDIO]);
      vi.spyOn(api, "folders").mockResolvedValue({ folders: [], more: 0 });
      fx.api(STUDIO).folders.mockResolvedValue({ folders: [], more: 0 });
      const ownAdd = vi
        .spyOn(api, "addProject")
        .mockResolvedValueOnce({ missing: "/Users/me/new" })
        .mockResolvedValue({ projects: [], cards: [], chats: [] });
      const studioAdd = fx.api(STUDIO).addProject;
      render(<AddProject id="add" onDone={() => {}} />);
      await userEvent.type(screen.getByLabelText("Project path"), "~/new");
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
      await screen.findByRole("group", { name: "Create this folder" });
      fx.setReach(MAC, "unreachable");
      await userEvent.click(screen.getByRole("button", { name: "Create folder" }));
      await waitFor(() => expect(ownAdd).toHaveBeenLastCalledWith({ path: "~/new", create: true }));
      expect(studioAdd).not.toHaveBeenCalled();
    });
  });
});
