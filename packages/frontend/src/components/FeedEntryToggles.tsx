import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

interface Toggles {
  state: Record<string, boolean>;
  set: (key: string, open: boolean) => void;
}

const Context = createContext<Toggles | null>(null);

/**
 * What you opened or closed in a feed, keyed by entry id. It lives above the entries, so a refetch that hands the page
 * a new entries array doesn't close what you opened.
 */
export function FeedTogglesProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Record<string, boolean>>({});
  const set = useCallback((key: string, open: boolean) => setState((s) => ({ ...s, [key]: open })), []);
  return <Context.Provider value={{ state, set }}>{children}</Context.Provider>;
}

/** An entry's toggle: its state (the default until you press it) and the function that flips it. */
export function useFeedToggle(key: string, defaultOpen: boolean): [boolean, () => void] {
  const toggles = useContext(Context);
  const [local, setLocal] = useState(defaultOpen);
  const open = toggles ? (toggles.state[key] ?? defaultOpen) : local;
  const flip = () => (toggles ? toggles.set(key, !open) : setLocal(!open));
  return [open, flip];
}
