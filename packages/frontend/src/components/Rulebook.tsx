import { useCallback, useEffect, useRef, useState } from "react";
import {
  LANES,
  RULEBOOK_PATH,
  type ProjectSummary,
  type RoleInfo,
  type Rulebook as RulebookData,
  type RulebookGroup,
  type RulebookSaveBody,
} from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents, useStreamOpen } from "../api/events";
import { ago } from "./ago";
import { roleName } from "./sessionWords";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { TextBox } from "./ui/TextBox";
import styles from "./Rulebook.module.css";

interface DraftRule {
  key: number;
  text: string;
}
interface DraftGroup {
  key: number;
  role: string | null;
  rules: DraftRule[];
}
/** What Edit started from: the draft, the blob it read and the cleaned groups Save is compared with. */
interface Editing {
  groups: DraftGroup[];
  seen: string | null;
  base: string;
}

/** What Save would write: rules trimmed, blank rules and empty groups dropped. */
function clean(groups: { role: string | null; rules: string[] }[]): RulebookGroup[] {
  return groups
    .map((g) => ({ role: g.role, rules: g.rules.map((r) => r.trim()).filter((r) => r !== "") }))
    .filter((g) => g.rules.length > 0);
}
const cleanDraft = (groups: DraftGroup[]) => clean(groups.map((g) => ({ role: g.role, rules: g.rules.map((r) => r.text) })));

const short = (commit: string) => commit.slice(0, 7);
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const groupName = (role: string | null) => (role === null ? "Every role" : roleName(role));
const laneName = (lane: string) => LANES.find((l) => l.id === lane)?.name ?? lane;

/** Rules keep their line breaks, as a rule may hold `\n`. */
function RuleText({ text }: { text: string }) {
  return <li className={styles.rule}>{text}</li>;
}

type Outcome =
  | { kind: "saved"; text: string; checkout: string }
  | { kind: "same" }
  | { kind: "moved"; commit: string | null; at: string | null }
  | { kind: "error"; message: string };

/** A project's rulebook on the Projects page: read it, edit it, save it to main. */
export function Rulebook({ project }: { project: ProjectSummary }) {
  const [view, setView] = useState<RulebookData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [roles, setRoles] = useState<RoleInfo[] | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const keys = useRef(0);
  const nextKey = () => ++keys.current;
  const busy = useRef(false);
  busy.current = editing !== null || saving;

  const load = useCallback(async () => {
    try {
      setView(await api.rulebook(project.id));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Unknown error");
    }
  }, [project.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let current = true;
    api
      .roles()
      .then((r) => {
        if (current) setRoles(r.roles);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);

  useStreamOpen(() => {
    if (!busy.current) void load();
  });
  useHiveEvents((event) => {
    if (event.type === "rulebook.updated" && event.projectId === project.id && !busy.current) void load();
  });

  function startEdit(from: RulebookGroup[], seen: string | null) {
    const groups = from.map((g) => ({ key: nextKey(), role: g.role, rules: g.rules.map((text) => ({ key: nextKey(), text })) }));
    setEditing({ groups, seen, base: JSON.stringify(clean(from)) });
    setOutcome(null);
  }
  function startEmpty() {
    setEditing({
      groups: [{ key: nextKey(), role: null, rules: [{ key: nextKey(), text: "" }] }],
      seen: view?.blob ?? null,
      base: "[]",
    });
    setOutcome(null);
  }
  const update = (fn: (groups: DraftGroup[]) => DraftGroup[]) => setEditing((e) => (e ? { ...e, groups: fn(e.groups) } : e));
  const setRule = (gk: number, rk: number, text: string) =>
    update((gs) => gs.map((g) => (g.key === gk ? { ...g, rules: g.rules.map((r) => (r.key === rk ? { ...r, text } : r)) } : g)));
  const removeRule = (gk: number, rk: number) =>
    update((gs) => gs.map((g) => (g.key === gk ? { ...g, rules: g.rules.filter((r) => r.key !== rk) } : g)));
  const addRule = (gk: number) =>
    update((gs) => gs.map((g) => (g.key === gk ? { ...g, rules: [...g.rules, { key: nextKey(), text: "" }] } : g)));
  const addGroup = (role: string | null) =>
    update((gs) => [...gs, { key: nextKey(), role, rules: [{ key: nextKey(), text: "" }] }]);

  const cleaned = editing ? cleanDraft(editing.groups) : [];
  const changed = editing ? JSON.stringify(cleaned) !== editing.base : false;
  const canSave = editing !== null && !saving && changed;
  const noRulebook = view !== null && view.blob === null && view.groups.length === 0;

  async function save(over?: true) {
    if (!editing || saving) return;
    const body: RulebookSaveBody = { groups: cleaned, seen: editing.seen, ...(over ? { over } : {}) };
    setSaving(true);
    setOutcome(null);
    try {
      const result = await api.saveRulebook(project.id, body);
      if (result.kind === "moved") {
        setOutcome({ kind: "moved", commit: result.commit, at: result.at });
        return;
      }
      setView(result.rulebook);
      setEditing(null);
      if (result.kind === "saved") {
        const text = result.pushed
          ? `Saved to main as ${short(result.commit)} and pushed. New sessions get it from now on.`
          : `Saved to main as ${short(result.commit)}. New sessions get it from now on.`;
        setOutcome({ kind: "saved", text, checkout: result.checkout });
      } else setOutcome({ kind: "same" });
    } catch (err) {
      const message = (err instanceof Error ? err.message : "Unknown error").replace(/\.\s*$/, "");
      setOutcome({ kind: "error", message });
    } finally {
      setSaving(false);
    }
  }

  async function cancel() {
    setEditing(null);
    setOutcome(null);
    await load();
  }

  const known = (role: string) => roles?.some((r) => r.name === role) ?? true;

  function RoleRow({ role }: { role: string | null }) {
    if (role === null) return <span className={styles.roleName}>Every role</span>;
    const info = roles?.find((r) => r.name === role);
    return (
      <>
        <span className={styles.roleName}>{roleName(role)}</span>
        {info ? <Chip>{info.lane ? laneName(info.lane) : "Across lanes"}</Chip> : null}
      </>
    );
  }

  function readingGroups(groups: RulebookGroup[]) {
    const sorted = [...groups.filter((g) => g.role === null), ...groups.filter((g) => g.role !== null)];
    return sorted.map((g) => (
      <div key={g.role ?? "every"} className={styles.group}>
        <div className={styles.groupHead}>
          <RoleRow role={g.role} />
          {g.role === null ? <span className={styles.note}>Every session in {project.name}</span> : null}
        </div>
        {g.role !== null && !known(g.role) ? (
          <p className={styles.warn}>
            No role is named <code className={styles.code}>{g.role}</code>: no session gets these rules
          </p>
        ) : null}
        <ul className={styles.rules}>
          {g.rules.map((rule, i) => (
            <RuleText key={i} text={rule} />
          ))}
        </ul>
      </div>
    ));
  }

  // The roles without a group, by lane in board order, then the ones across lanes.
  function addOptions() {
    if (!editing) return null;
    const taken = new Set(editing.groups.map((g) => g.role));
    const free = (roles ?? []).filter((r) => !taken.has(r.name));
    const sections: { label: string; roles: RoleInfo[] }[] = [];
    for (const lane of LANES) sections.push({ label: lane.name, roles: free.filter((r) => r.lane === lane.id) });
    sections.push({ label: "Across lanes", roles: free.filter((r) => r.lane === null) });
    return (
      <>
        {taken.has(null) ? null : <option value="@every">Every role</option>}
        {sections
          .filter((s) => s.roles.length > 0)
          .map((s) => (
            <optgroup key={s.label} label={s.label}>
              {s.roles.map((r) => (
                <option key={r.name} value={r.name}>
                  {roleName(r.name)}
                </option>
              ))}
            </optgroup>
          ))}
      </>
    );
  }

  let body;
  if (editing) {
    const options = addOptions();
    const reason = canSave || saving ? null : view?.blob === null && cleaned.length === 0 ? "Save is greyed out: write a rule first." : "Save is greyed out: nothing has changed yet.";
    const unread = view?.unread ?? 0;
    body = (
      <>
        {editing.groups.map((g) => (
          <div key={g.key} className={styles.group}>
            <div className={styles.groupHead}>
              <RoleRow role={g.role} />
              {g.role === null ? <span className={styles.note}>Every session in {project.name}</span> : null}
            </div>
            {g.rules.length === 0 ? (
              <p className={styles.warn}>
                No rules left: {g.role === null ? "every role" : roleName(g.role)} leaves the rulebook when you save.
              </p>
            ) : null}
            {g.rules.map((r) => (
              <div key={r.key} className={styles.editRule}>
                <TextBox
                  className={styles.box}
                  rows={2}
                  aria-label={`Rule for ${groupName(g.role)}`}
                  value={r.text}
                  disabled={saving}
                  onChange={(e) => setRule(g.key, r.key, e.target.value)}
                  onSend={() => void save()}
                  canSend={canSave}
                />
                <Button compact variant="ghost" disabled={saving} onClick={() => removeRule(g.key, r.key)}>
                  Remove
                </Button>
              </div>
            ))}
            <Button compact className={styles.add} disabled={saving} onClick={() => addRule(g.key)}>
              Add a rule
            </Button>
          </div>
        ))}
        {options ? (
          <label className={styles.addFor}>
            <span className={styles.note}>Add rules for</span>
            <select
              className={styles.select}
              value=""
              disabled={saving}
              onChange={(e) => {
                const v = e.target.value;
                if (v) addGroup(v === "@every" ? null : v);
              }}
            >
              <option value="">Choose…</option>
              {options}
            </select>
          </label>
        ) : null}
        {unread > 0 ? (
          <p className={styles.note}>
            The file has {unread} {plural(unread, "line that isn't a rule", "lines that aren't rules")}. Save rewrites it without{" "}
            {plural(unread, "it", "them")}.
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button compact variant="primary" disabled={!canSave} onClick={() => void save()}>
            Save
          </Button>
          <Button compact disabled={saving} onClick={() => void cancel()}>
            Cancel
          </Button>
        </div>
        {saving ? (
          <p className={styles.note} role="status">
            Saving: committing <code className={styles.code}>{RULEBOOK_PATH}</code> to main and pushing it…
          </p>
        ) : (
          <>
            {reason ? <p className={styles.note}>{reason}</p> : null}
            <p className={styles.note}>
              Save commits only <code className={styles.code}>{RULEBOOK_PATH}</code> to main and pushes it. Uncommitted
              changes in your checkout are never touched.
            </p>
          </>
        )}
        {outcome?.kind === "moved" ? (
          <div className={styles.problem} role="alert">
            <p>
              Not saved: the rulebook changed on main after you pressed Edit
              {outcome.commit || outcome.at
                ? ` (${[outcome.commit ? short(outcome.commit) : null, outcome.at ? ago(outcome.at, Date.now()) : null].filter(Boolean).join(", ")})`
                : ""}
              . Save over it to replace that version with yours, or Cancel to drop yours and see it.
            </p>
            <div className={styles.actions}>
              <Button compact disabled={saving} onClick={() => void save(true)}>
                Save over it
              </Button>
            </div>
          </div>
        ) : null}
        {outcome?.kind === "error" ? (
          <p className={styles.problem} role="alert">
            Not saved: {outcome.message}. Nothing reached main, and your edits are still here.
          </p>
        ) : null}
      </>
    );
  } else if (loadError && !view) {
    body = (
      <p className={styles.warn} role="alert">
        Couldn't load the rulebook: {loadError}
      </p>
    );
  } else if (!view) {
    body = <p className={styles.note}>Loading the rulebook…</p>;
  } else if (noRulebook) {
    body = (
      <>
        <p className={styles.note}>
          No rulebook yet. {project.name}'s sessions get their role prompt and the repo's CLAUDE.md, the same as every
          project's. Add a rule for every role, or for one role, such as the designer. Save creates{" "}
          <code className={styles.code}>{RULEBOOK_PATH}</code> on main.
        </p>
        <Button compact className={styles.add} onClick={startEmpty}>
          Add a rule
        </Button>
      </>
    );
  } else {
    const count = view.groups.reduce((n, g) => n + g.rules.length, 0);
    body = (
      <>
        <div className={styles.headLine}>
          <span className={styles.note}>
            <code className={styles.code}>{view.path}</code> on main · {count} {plural(count, "rule", "rules")}
            {view.changed ? ` · changed ${ago(view.changed.at, Date.now())}` : ""}
          </span>
          <Button compact onClick={() => startEdit(view.groups, view.blob)}>
            Edit
          </Button>
        </div>
        <p className={styles.note}>
          Each new session reads this from main when it starts: the rules for every role, and the rules for its own role,
          after its role prompt. A session already running keeps the rules it started with.
        </p>
        {readingGroups(view.groups)}
      </>
    );
  }

  return (
    <section className={styles.rulebook} aria-label="Rulebook">
      <h3 className={styles.legend}>Rulebook</h3>
      {outcome?.kind === "saved" ? (
        <p className={styles.saved} role="status">
          {outcome.text}{" "}
          {outcome.checkout === "updated"
            ? "Your checkout's main is up to date."
            : `Your checkout's main wasn't updated: ${outcome.checkout}.`}
        </p>
      ) : null}
      {outcome?.kind === "same" ? (
        <p className={styles.saved} role="status">
          Nothing to save: main already has this rulebook.
        </p>
      ) : null}
      {body}
    </section>
  );
}
