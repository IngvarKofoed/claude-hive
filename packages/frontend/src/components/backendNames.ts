// Each hive's name, as the hive itself keeps it (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, The
// name, on the page). Built like reach: once the page starts (`<BackendNamesStartup />` in main.tsx), it reads
// `GET /api/backend` for each backend in the list, again on every stream open, and takes in `backend.updated` from that
// backend's stream. The hooks only read what it holds, so a component that names a hive starts nothing. What each hive
// last said is kept in localStorage, so a hive that can't be reached, and the page's first paint, show the name and not
// the label. A read that fails changes nothing.
import { useEffect, useSyncExternalStore } from "react";
import type { BackendInfo } from "@hive/shared";
import { BACKENDS, type Backend } from "../api/backend";
import { apiFor } from "../api/client";
import { onStreamOpen, subscribe as subscribeEvents } from "../api/events";

/** What each hive last said, keyed by its origin. */
export const NAMES_KEY = "hive.backendNames";

/** The words for a hive with no name and no label: the localhost page's own before its first read. */
const NO_NAME = "this hive";

interface Entry {
  backend: Backend;
  /** Bumped by every read and every event, so an older read in flight never undoes a newer answer. */
  seq: number;
  /** A test's fixed info, which reads leave alone; events still apply. */
  fixed: boolean;
  offs: (() => void)[];
}

const entries = new Map<string, Entry>();
let infos: Map<string, BackendInfo> | null = null;
const listeners = new Set<() => void>();
let version = 0;

function isInfo(value: unknown): value is BackendInfo {
  if (!value || typeof value !== "object") return false;
  const { name, label } = value as Record<string, unknown>;
  return (name === null || typeof name === "string") && (label === null || typeof label === "string");
}

/** The kept infos, read from localStorage on first use. */
function kept(): Map<string, BackendInfo> {
  if (infos) return infos;
  infos = new Map();
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(NAMES_KEY) ?? "{}");
    if (parsed && typeof parsed === "object") {
      for (const [origin, info] of Object.entries(parsed as Record<string, unknown>)) {
        if (isInfo(info)) infos.set(origin, { name: info.name, label: info.label });
      }
    }
  } catch {
    // Unreadable: start with none.
  }
  return infos;
}

function write() {
  try {
    localStorage.setItem(NAMES_KEY, JSON.stringify(Object.fromEntries(kept())));
  } catch {
    // Storage refuses: the names hold until the page reloads.
  }
}

function notify() {
  version += 1;
  for (const listener of [...listeners]) listener();
}

function apply(backend: Backend, info: BackendInfo) {
  const held = kept().get(backend.origin);
  if (held && held.name === info.name && held.label === info.label) return;
  kept().set(backend.origin, { name: info.name, label: info.label });
  write();
  notify();
}

function read(entry: Entry) {
  const mine = ++entry.seq;
  apiFor(entry.backend)
    .backendInfo()
    .then((info) => {
      if (mine !== entry.seq || entry.fixed || !isInfo(info)) return;
      apply(entry.backend, info);
    })
    .catch(() => {
      // A hive that can't be read, or one on an older version, keeps what this browser last saw.
    });
}

function entryOf(backend: Backend): Entry {
  let entry = entries.get(backend.origin);
  if (entry) return entry;
  entry = { backend, seq: 0, fixed: false, offs: [] };
  entries.set(backend.origin, entry);
  return entry;
}

function start(backend: Backend) {
  const entry = entryOf(backend);
  if (entry.offs.length > 0) return;
  const e = entry;
  e.offs.push(
    onStreamOpen(() => read(e), backend),
    subscribeEvents((event) => {
      if (event.type !== "backend.updated") return;
      e.seq += 1;
      apply(backend, event.backend);
    }, backend),
  );
  read(e);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Read every listed hive's name now, on each stream open and from its events, for the page's life. Safe to repeat. */
export function startBackendNames() {
  for (const backend of BACKENDS) start(backend);
}

/** Mounted once in main.tsx: starts the names' reads. */
export function BackendNamesStartup(): null {
  useEffect(() => startBackendNames(), []);
  return null;
}

/** What a hive last said, kept or read; null before its first answer anywhere. */
function infoOf(backend: Backend): BackendInfo | null {
  return kept().get(backend.origin) ?? null;
}

/**
 * Pure: the name a hive shows. Its own name, else its label, else the label it reported (the localhost page's own
 * hive), else "this hive".
 */
export function shownName(backend: Backend, info: BackendInfo | null): string {
  return info?.name ?? backend.label ?? info?.label ?? NO_NAME;
}

/**
 * Pure: every hive's shown name in `list`, with its label after it, "Studio Mac (studio)", when two or more would show
 * the same name, compared without case.
 */
export function shownNames(list: readonly Backend[], infoOf: (backend: Backend) => BackendInfo | null): Map<Backend, string> {
  const plain = list.map((backend) => ({ backend, name: shownName(backend, infoOf(backend)) }));
  const counts = new Map<string, number>();
  for (const { name } of plain) counts.set(name.toLowerCase(), (counts.get(name.toLowerCase()) ?? 0) + 1);
  const out = new Map<Backend, string>();
  for (const { backend, name } of plain) {
    const label = backend.label ?? infoOf(backend)?.label ?? null;
    out.set(backend, (counts.get(name.toLowerCase()) ?? 0) > 1 && label ? `${name} (${label})` : name);
  }
  return out;
}

export interface BackendNames {
  /** A hive's shown name, with its label after it when another hive in the list shows the same. */
  nameOf: (backend: Backend) => string;
}

let namesSnapshot: { key: string; value: BackendNames } | null = null;

function names(): BackendNames {
  const key = `${version}\n${BACKENDS.map((b) => b.origin).join("\n")}`;
  if (namesSnapshot?.key === key) return namesSnapshot.value;
  const list = BACKENDS.slice();
  const shown = shownNames(list, infoOf);
  const value: BackendNames = {
    nameOf: (backend) => {
      const own = list.find((b) => b.origin === backend.origin);
      return (own && shown.get(own)) ?? shownName(backend, infoOf(backend));
    },
  };
  namesSnapshot = { key, value };
  return value;
}

/** A name lookup for lists: every hive's shown name. */
export function useBackendNames(): BackendNames {
  return useSyncExternalStore(subscribe, names);
}

/** One hive's shown name. */
export function useBackendName(backend: Backend): string {
  return useSyncExternalStore(subscribe, () => names().nameOf(backend));
}

export interface BackendInfos {
  /** What a hive last said, null before its first answer: Settings' rows show the name alone, with no label after. */
  infoOf: (backend: Backend) => BackendInfo | null;
}

let infosSnapshot: { version: number; value: BackendInfos } | null = null;

function infosNow(): BackendInfos {
  if (infosSnapshot?.version === version) return infosSnapshot.value;
  const held = new Map(kept());
  const value: BackendInfos = { infoOf: (backend) => held.get(backend.origin) ?? null };
  infosSnapshot = { version, value };
  return value;
}

/** Each hive's info as it last said it, for Settings → Hives. */
export function useBackendInfos(): BackendInfos {
  return useSyncExternalStore(subscribe, infosNow);
}

/** A hive answered a rename: show it at once, before its `backend.updated` arrives. */
export function noteBackendInfo(backend: Backend, info: BackendInfo) {
  entryOf(backend).seq += 1;
  apply(backend, info);
}

/** Tests: fix what a hive says, as the fixtures' `setName` does. Reads leave it alone; events still change it. */
export function setBackendInfoForTest(backend: Backend, info: BackendInfo) {
  const entry = entryOf(backend);
  entry.fixed = true;
  entry.seq += 1;
  apply(backend, info);
}

/** Tests: forget every hive's info, its reads and listeners, and read localStorage afresh. */
export function resetBackendNamesForTest() {
  for (const entry of entries.values()) for (const off of entry.offs) off();
  entries.clear();
  infos = null;
  namesSnapshot = null;
  infosSnapshot = null;
  notify();
}
