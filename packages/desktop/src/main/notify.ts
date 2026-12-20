import type { AppNote, AppNoteAnswer } from "@hive/shared";

export const ANSWER_WAIT_MS = 8000;
export const REMEMBER_NOTES = 200;
const SETTINGS = "Allow Claude Hive in System Settings › Notifications.";
const SLOW = `macOS didn't show it. Answer its prompt, or ${SETTINGS.replace(/^Allow/, "allow")}`;

interface NotificationLike {
  on(event: "show" | "click" | "close", listener: () => void): unknown;
  on(event: "failed", listener: (event: unknown, error: string) => void): unknown;
  show(): void;
  close(): void;
}

export interface NotifierDeps {
  create(options: { title: string; subtitle: string; body: string; groupId: string }): NotificationLike;
  /** A click: the window comes forward and the page gets the path. */
  onClick(path: string): void;
  setTimeout?: typeof setTimeout;
  clearTimeout?: typeof clearTimeout;
}

/** Shows notes through Electron's Notification, answering each once and remembering the last 200 answers. */
export function createNotifier(deps: NotifierDeps) {
  const wait = deps.setTimeout ?? setTimeout;
  const unwait = deps.clearTimeout ?? clearTimeout;
  const held = new Set<NotificationLike>();
  const byTag = new Map<string, NotificationLike>();
  const answers = new Map<string, Promise<AppNoteAnswer>>();

  function show(note: AppNote): Promise<AppNoteAnswer> {
    const earlier = byTag.get(note.tag);
    if (earlier) {
      byTag.delete(note.tag);
      held.delete(earlier);
      earlier.close();
    }
    return new Promise<AppNoteAnswer>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const settle = (answer: AppNoteAnswer) => {
        if (timer) unwait(timer);
        timer = undefined;
        resolve(answer);
      };
      const n = deps.create({ title: note.title, subtitle: note.subtitle, body: note.body, groupId: note.tag });
      held.add(n);
      byTag.set(note.tag, n);
      const release = () => {
        held.delete(n);
        if (byTag.get(note.tag) === n) byTag.delete(note.tag);
      };
      n.on("show", () => settle({ ok: true }));
      n.on("failed", (_event, error) => {
        release();
        const said = String(error ?? "").trim().replace(/[.\s]+$/, "");
        settle({ ok: false, message: `${said || "macOS refused it"}. ${SETTINGS}` });
      });
      n.on("close", release);
      n.on("click", () => deps.onClick(note.path));
      timer = wait(() => settle({ ok: false, message: SLOW }), ANSWER_WAIT_MS);
      n.show();
    });
  }

  return {
    notify(note: AppNote): Promise<AppNoteAnswer> {
      const first = answers.get(note.id);
      if (first) return first;
      const answer = show(note);
      answers.set(note.id, answer);
      while (answers.size > REMEMBER_NOTES) answers.delete(answers.keys().next().value as string);
      return answer;
    },
  };
}
