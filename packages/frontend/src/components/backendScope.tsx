// One backend's part of the page (docs/specs/2026-12-19-several-backends-in-one-page.md, The backend scope). Everything
// under a <BackendScope> reads its API, events, reach and links from `useBackend()`. Outside any scope it's the page's
// own backend, so a page with only its own, and every test that spies on `api`, work as before.
import { useMemo, type ReactNode } from "react";
import { namedPath } from "@hive/shared";
import { type Backend } from "../api/backend";
import { api as ownApi, apiFor, type Api } from "../api/client";
import { BackendContext, useScopeBackend } from "../api/scope";
import { useBackendName } from "./backendNames";
import { useBackendReach, type Reach } from "./backendReach";
import styles from "./backendScope.module.css";

export interface BackendValue {
  backend: Backend;
  api: Api;
  reach: Reach;
  /** A page path as this backend's address: `/on/<label>/…` when it has a label, else as it is. */
  path: (p: string) => string;
  /** "Can't reach studio." while the backend can't be reached, else null: a page scope's buttons grey with it. */
  cantReach: string | null;
  /**
   * The hive's shown name for "Can't reach …" words: its name, else its label
   * (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md); "this hive" for an unlabelled one before it
   * answers, which is never checked.
   */
  machine: string;
}

/** The words a greyed button says while its backend can't be reached. */
export function cantReachWords(machine: string): string {
  return `Can't reach ${machine}.`;
}

/** "a", "a and b", "a, b and c"; no names, nothing. */
export function listWords(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A page path as a backend's own address. Pure, for code outside a scope. */
export function pathFor(backend: Backend, p: string): string {
  return backend.label ? namedPath(backend.label, p) : p;
}

/** The enclosing scope's backend, its API, reach and address builder. */
export function useBackend(): BackendValue {
  const backend = useScopeBackend();
  const { reach } = useBackendReach(backend);
  const machine = useBackendName(backend);
  return useMemo(() => {
    return {
      backend,
      // The exported object for the page's own, so a test's `vi.spyOn(api, …)` reaches every call.
      api: backend.own ? ownApi : apiFor(backend),
      reach,
      path: (p: string) => pathFor(backend, p),
      cantReach: reach === "unreachable" ? cantReachWords(machine) : null,
      machine,
    };
  }, [backend, reach, machine]);
}

type RowsTag = "div" | "li" | "tbody" | "span";

/**
 * A part of the page that belongs to one backend. A page's scope (the card frame, a project chat, the Ideas page) has
 * no element of its own and never goes inert. A row's scope (`rows`) wraps a merged list's row in a `display: contents`
 * element, which carries `inert` and `data-unreachable` while the backend can't be reached, so the layout around it
 * doesn't change and its children grey.
 */
export function BackendScope({
  backend,
  rows,
  as = "div",
  children,
}: {
  backend: Backend;
  rows?: boolean;
  /** The row wrapper's element, so it stays valid inside a list or a table. */
  as?: RowsTag;
  children?: ReactNode;
}) {
  if (!rows) return <BackendContext.Provider value={backend}>{children}</BackendContext.Provider>;
  return (
    <BackendContext.Provider value={backend}>
      <Rows backend={backend} as={as}>
        {children}
      </Rows>
    </BackendContext.Provider>
  );
}

function Rows({ backend, as: Tag, children }: { backend: Backend; as: RowsTag; children?: ReactNode }) {
  const unreachable = useBackendReach(backend).reach === "unreachable";
  return (
    <Tag className={styles.rows} data-unreachable={unreachable || undefined} inert={unreachable || undefined}>
      {children}
    </Tag>
  );
}
