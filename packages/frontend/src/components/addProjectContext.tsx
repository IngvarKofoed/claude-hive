import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNewIdea } from "./newIdeaContext";

/**
 * Whether the Add project dialog under the header's Projects selector is open
 * (docs/specs/2026-12-01-add-project-from-the-header-s-projects-s.md). It's held here, apart from the filter's
 * context, so a link on any page can open it without every filtered view re-rendering.
 */
export interface AddProjectValue {
  open: boolean;
  /**
   * Opens the dialog, closing New idea first: one header popover at a time, except while New idea's add or start
   * runs, when it stays open.
   */
  openAddProject: () => void;
  /** Closes the dialog, unless a request runs. */
  closeAddProject: () => void;
  /** The dialog says a request runs (true) or ended (false). While it runs, nothing closes the dialog but `leave`. */
  setBusy: (busy: boolean) => void;
  /** The page goes away: the dialog closes whatever runs. */
  leave: () => void;
}

const NOOP: AddProjectValue = {
  open: false,
  openAddProject: () => {},
  closeAddProject: () => {},
  setBusy: () => {},
  leave: () => {},
};
const AddProjectContext = createContext<AddProjectValue>(NOOP);

/** The Add project dialog's open state. Outside a provider it's always closed and does nothing. */
export function useAddProject(): AddProjectValue {
  return useContext(AddProjectContext);
}

/** Mounted inside `NewIdeaProvider`, since the two close each other. */
export function AddProjectProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // A ref, so closeAddProject stays one function and reads the latest value without a render.
  const busy = useRef(false);
  const { open: newIdeaOpen, closeNewIdea, isBusy: newIdeaBusy } = useNewIdea();

  const openAddProject = useCallback(() => {
    if (!newIdeaBusy()) closeNewIdea();
    setOpen(true);
  }, [closeNewIdea, newIdeaBusy]);

  const closeAddProject = useCallback(() => {
    if (!busy.current) setOpen(false);
  }, []);

  const setBusy = useCallback((next: boolean) => {
    busy.current = next;
  }, []);

  const leave = useCallback(() => {
    busy.current = false;
    setOpen(false);
  }, []);

  // Any way of opening New idea (the header's button, an Ideas cell, the Ideas page's field) closes the dialog,
  // unless a request runs.
  useEffect(() => {
    if (newIdeaOpen && !busy.current) setOpen(false);
  }, [newIdeaOpen]);

  const value = useMemo(
    () => ({ open, openAddProject, closeAddProject, setBusy, leave }),
    [open, openAddProject, closeAddProject, setBusy, leave],
  );
  return <AddProjectContext.Provider value={value}>{children}</AddProjectContext.Provider>;
}
