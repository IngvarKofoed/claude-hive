// Addresses that name a machine (docs/specs/2026-12-19-several-backends-in-one-page.md, Addresses). A card's, project
// chat's or Ideas page's address is `/on/<label>/…` on a page whose backends have labels. An address that names no
// machine on such a page, or one that names a machine the page doesn't have, is looked up on every backend at once and
// replaced with the page's own form for the backend that has it, keeping the location state that "back to Home" reads.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Outlet, useLocation, useNavigate, useParams } from "react-router";
import { BACKENDS, backendByLabel, ownBackend, type Backend } from "../api/backend";
import { apiFor, HttpError } from "../api/client";
import { onStreamOpen } from "../api/events";
import { BACKEND_SETTINGS } from "./BackendLine";
import { BackendScope, pathFor } from "./backendScope";
import { useBackendNames } from "./backendNames";
import { Header } from "./Header";
import { REACH_TIMEOUT_MS } from "./backendReach";
import styles from "./addressLookup.module.css";

/** What an unnamed address is about, which says how each backend is asked. */
export type Target =
  | { kind: "card"; id: string }
  | { kind: "chat"; id: string }
  | { kind: "project"; id: string };

/** The target of an unnamed page path, or null for a path no backend owns. Pure. */
export function targetOf(path: string): Target | null {
  const card = /^\/cards\/([^/]+)/.exec(path);
  if (card) return { kind: "card", id: decodeURIComponent(card[1]!) };
  const chat = /^\/projects\/[^/]+\/chat\/([^/]+)/.exec(path);
  if (chat) return { kind: "chat", id: decodeURIComponent(chat[1]!) };
  const project = /^\/projects\/([^/]+)\/(?:chat|ideas)\b/.exec(path);
  if (project) return { kind: "project", id: decodeURIComponent(project[1]!) };
  return null;
}

/** "a", "a and b", "a, b and c". */
function listWords(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

type Answer = "found" | "missing" | "unanswered";

/** Ask one backend whether it has the target: an HTTP error is an answer, no answer in 10 s isn't. */
async function ask(backend: Backend, target: Target): Promise<Answer> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REACH_TIMEOUT_MS);
  const api = apiFor(backend);
  try {
    if (target.kind === "card") await api.card(target.id, abort.signal);
    else if (target.kind === "chat") await api.projectChat(target.id, abort.signal);
    else {
      const { projects } = await api.listProjects(abort.signal);
      if (!projects.some((p) => p.id === target.id)) return "missing";
    }
    return "found";
  } catch (err) {
    return err instanceof HttpError ? "missing" : "unanswered";
  } finally {
    clearTimeout(timer);
  }
}

/**
 * `/cards/…` and `/projects/…` with no machine named: as they are on a page whose backend has no label, else looked up.
 */
export function UnnamedAddress() {
  return ownBackend().label === null ? <Outlet /> : <AddressLookup />;
}

/** `/on/:machine/…`: the routes inside that backend's scope, or looked up when the page doesn't have that machine. */
export function NamedAddress() {
  const { machine = "" } = useParams();
  const backend = backendByLabel(machine);
  if (!backend) return <AddressLookup machine={machine} />;
  return (
    <BackendScope backend={backend}>
      <Outlet />
    </BackendScope>
  );
}

/**
 * Asks every backend at once and replaces the address with the one that has it. Not found: the unknown machine's line,
 * the page's usual not found when every backend answered for an address that named none, or which backends couldn't
 * be checked, each asked again when its stream opens.
 */
export function AddressLookup({ machine }: { machine?: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { nameOf } = useBackendNames();
  const prefix = machine === undefined ? "" : `/on/${encodeURIComponent(machine)}`;
  const rest = location.pathname.startsWith(prefix) ? location.pathname.slice(prefix.length) || "/" : location.pathname;
  const target = targetOf(rest);
  const key = target ? `${target.kind}:${target.id}` : "";
  const [answers, setAnswers] = useState<Map<string, Answer>>(() => new Map());
  const stateRef = useRef(location.state);
  stateRef.current = location.state;
  const whereRef = useRef(`${rest}${location.search}${location.hash}`);
  whereRef.current = `${rest}${location.search}${location.hash}`;

  useEffect(() => {
    if (!target) return;
    let live = true;
    const answered = new Map<string, Answer>();
    setAnswers(new Map());
    const asking = new Set<string>();
    const probe = (backend: Backend) => {
      if (asking.has(backend.base)) return;
      asking.add(backend.base);
      void ask(backend, target).then((answer) => {
        asking.delete(backend.base);
        if (!live) return;
        if (answer === "found") {
          live = false;
          void navigate(pathFor(backend, whereRef.current), { replace: true, state: stateRef.current });
          return;
        }
        answered.set(backend.base, answer);
        setAnswers(new Map(answered));
      });
    };
    const offs = BACKENDS.map((backend) => {
      probe(backend);
      // A backend that didn't answer is asked again once its stream opens.
      return onStreamOpen(() => {
        if (answered.get(backend.base) === "unanswered") probe(backend);
      }, backend);
    });
    return () => {
      live = false;
      for (const off of offs) off();
    };
    // `key` stands for the target, which is rebuilt on every render.
  }, [key, navigate]);

  const settled = BACKENDS.every((b) => answers.has(b.base));
  const unanswered = BACKENDS.filter((b) => answers.get(b.base) === "unanswered");

  // Every backend answered that it has no such card, chat or project, for an address that named no machine: the
  // page's usual not found, from the page's own backend.
  if (target && settled && unanswered.length === 0 && machine === undefined) {
    return (
      <BackendScope backend={ownBackend()}>
        <Outlet />
      </BackendScope>
    );
  }

  let words: ReactNode = "Looking for it on every hive…";
  if (!target || (settled && unanswered.length === 0)) {
    words = (
      <>
        {machine ?? "That machine"} isn't one of this page's hives. <Link to={BACKEND_SETTINGS}>Settings</Link>
      </>
    );
  } else if (settled) {
    const missing = BACKENDS.filter((b) => answers.get(b.base) === "missing").map(nameOf);
    const couldnt = `${listWords(unanswered.map(nameOf))} couldn't be checked.`;
    words = missing.length ? `Not found on ${listWords(missing)}. ${couldnt}` : couldnt;
  }
  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>
        <p className={settled ? styles.line : styles.looking} role={settled ? "alert" : "status"}>
          {words}
        </p>
      </main>
    </div>
  );
}
